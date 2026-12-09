import type { DatabaseSync } from 'node:sqlite';
import type { PaymentAllocationDTO, PaymentDTO, PaymentMode } from '../../shared/types.js';
import type { IdRow, InvoiceRow, PaymentRow } from '../db/rowTypes.js';
import { logAudit, withTransaction } from '../db/database.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

export interface PaymentAllocationInput {
  invoiceId: number;
  amountPaise: number;
}

export interface RecordClientPaymentInput {
  clientId: number;
  bankAccountId?: number | null;
  paymentDate: string;
  amountPaise: number;
  paymentMode: PaymentMode;
  referenceNumber?: string | null;
  notes?: string | null;
  idempotencyKey?: string | null;
  allocations?: PaymentAllocationInput[];
}

export interface ListPaymentsFilter {
  clientId?: number;
  includeReversed?: boolean;
  unappliedOnly?: boolean;
  fromDate?: string;
  toDate?: string;
}

function assertBusinessExists(db: DatabaseSync, businessId: number): void {
  const row = db
    .prepare('SELECT id FROM businesses WHERE id = ? AND deleted_at IS NULL')
    .get(businessId) as IdRow | undefined;
  if (!row) throw notFound('Business not found');
}

export function getInvoiceAllocatedTotalPaise(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(pa.allocated_paise), 0) AS total_paid
       FROM payment_allocations pa
       JOIN payments p ON p.id = pa.payment_id
       WHERE pa.invoice_id = ? AND pa.business_id = ? AND p.is_reversed = 0`
    )
    .get(invoiceId, businessId) as { total_paid: number };
  return Number(row?.total_paid || 0);
}

export function getInvoiceCreditedTotalPaise(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(net_payable_paise), 0) AS total
       FROM invoices
       WHERE business_id = ? AND original_invoice_id = ? AND document_type = 'CREDIT_NOTE'
         AND status NOT IN ('CANCELLED', 'DRAFT')`
    )
    .get(businessId, invoiceId) as { total: number } | undefined;
  return Number(row?.total || 0);
}

export function recalculateInvoicePaymentStatus(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): InvoiceRow {
  const invoice = db
    .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
    .get(invoiceId, businessId) as InvoiceRow | undefined;
  if (!invoice) throw notFound('Invoice not found');

  const actualCash = getInvoiceAllocatedTotalPaise(db, businessId, invoiceId);
  const creditedTotal =
    invoice.document_type === 'CREDIT_NOTE'
      ? 0
      : getInvoiceCreditedTotalPaise(db, businessId, invoiceId);
  const remaining =
    invoice.document_type === 'CREDIT_NOTE'
      ? 0
      : Math.max(0, invoice.net_payable_paise - creditedTotal - actualCash);
  const newStatus =
    invoice.status === 'CANCELLED' || invoice.status === 'DRAFT'
      ? invoice.status
      : remaining <= 0
        ? 'PAID'
        : actualCash > 0
          ? 'PARTIALLY_PAID'
          : 'ISSUED';

  db.prepare(
    `UPDATE invoices
     SET actual_cash_received_paise = ?, remaining_balance_paise = ?, status = ?, updated_at = datetime('now')
     WHERE id = ? AND business_id = ?`
  ).run(actualCash, remaining, newStatus, invoiceId, businessId);

  return db
    .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
    .get(invoiceId, businessId) as unknown as InvoiceRow;
}

export function getPaymentAllocations(
  db: DatabaseSync,
  businessId: number,
  paymentId: number
): PaymentAllocationDTO[] {
  return db
    .prepare(
      `SELECT pa.id, pa.business_id, pa.payment_id, pa.invoice_id, pa.allocated_paise, pa.created_at,
              i.invoice_number, i.invoice_date, i.due_date, i.net_payable_paise, i.remaining_balance_paise
       FROM payment_allocations pa
       JOIN invoices i ON i.id = pa.invoice_id AND i.business_id = pa.business_id
       WHERE pa.payment_id = ? AND pa.business_id = ?
       ORDER BY i.invoice_date ASC, pa.id ASC`
    )
    .all(paymentId, businessId) as unknown as PaymentAllocationDTO[];
}

export function getPaymentDetail(
  db: DatabaseSync,
  businessId: number,
  paymentId: number
): PaymentDTO {
  assertBusinessExists(db, businessId);
  const row = db
    .prepare(
      `SELECT p.*, c.name AS client_name, ba.bank_name, ba.account_number_last4
       FROM payments p
       JOIN clients c ON c.id = p.client_id AND c.business_id = p.business_id
       LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id AND ba.business_id = p.business_id
       WHERE p.id = ? AND p.business_id = ?`
    )
    .get(paymentId, businessId) as unknown as PaymentDTO | undefined;
  if (!row) throw notFound('Payment not found');
  return {
    ...row,
    allocations: getPaymentAllocations(db, businessId, paymentId),
  };
}

export function listPayments(
  db: DatabaseSync,
  businessId: number,
  filter: ListPaymentsFilter = {}
): PaymentDTO[] {
  assertBusinessExists(db, businessId);
  const clauses: string[] = ['p.business_id = ?'];
  const params: Array<string | number> = [businessId];

  if (filter.clientId) {
    clauses.push('p.client_id = ?');
    params.push(filter.clientId);
  }
  if (!filter.includeReversed) {
    clauses.push('p.is_reversed = 0');
  }
  if (filter.unappliedOnly) {
    clauses.push('p.unapplied_paise > 0 AND p.is_reversed = 0');
  }
  if (filter.fromDate) {
    clauses.push('p.payment_date >= ?');
    params.push(filter.fromDate);
  }
  if (filter.toDate) {
    clauses.push('p.payment_date <= ?');
    params.push(filter.toDate);
  }

  const rows = db
    .prepare(
      `SELECT p.*, c.name AS client_name, ba.bank_name, ba.account_number_last4
       FROM payments p
       JOIN clients c ON c.id = p.client_id AND c.business_id = p.business_id
       LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id AND ba.business_id = p.business_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY p.payment_date DESC, p.id DESC`
    )
    .all(...params) as unknown as PaymentDTO[];

  if (rows.length === 0) return [];

  const allocRows = db
    .prepare(
      `SELECT pa.id, pa.business_id, pa.payment_id, pa.invoice_id, pa.allocated_paise, pa.created_at,
              i.invoice_number, i.invoice_date, i.due_date, i.net_payable_paise, i.remaining_balance_paise
       FROM payment_allocations pa
       JOIN invoices i ON i.id = pa.invoice_id AND i.business_id = pa.business_id
       WHERE pa.business_id = ?
       ORDER BY i.invoice_date ASC, pa.id ASC`
    )
    .all(businessId) as unknown as PaymentAllocationDTO[];

  const byPayment = new Map<number, PaymentAllocationDTO[]>();
  for (const alloc of allocRows) {
    const list = byPayment.get(alloc.payment_id) ?? [];
    list.push(alloc);
    byPayment.set(alloc.payment_id, list);
  }

  return rows.map((r) => ({
    ...r,
    allocations: byPayment.get(r.id) ?? [],
  }));
}

export function recordClientPayment(
  db: DatabaseSync,
  businessId: number,
  data: RecordClientPaymentInput,
  actorUsername: string,
  options: { strictOverpaymentError?: boolean } = {}
): {
  payment: PaymentDTO;
  invoices: InvoiceRow[];
  idempotentReplay: boolean;
} {
  assertBusinessExists(db, businessId);

  if (!Number.isInteger(data.amountPaise) || data.amountPaise <= 0) {
    throw badRequest('Payment amount must be a positive integer in paise.', 'VALIDATION_ERROR', [
      { field: 'amountPaise', message: 'Payment amount must be greater than zero.' },
    ]);
  }

  const client = db
    .prepare('SELECT id FROM clients WHERE id = ? AND business_id = ?')
    .get(data.clientId, businessId) as IdRow | undefined;
  if (!client) throw notFound('Client not found for this business');

  const bankAccountId = data.bankAccountId ?? null;
  if (bankAccountId !== null) {
    const bank = db
      .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ?')
      .get(bankAccountId, businessId) as IdRow | undefined;
    if (!bank) {
      throw badRequest('Bank account does not belong to this business');
    }
  }

  const idempotencyKey =
    typeof data.idempotencyKey === 'string' && data.idempotencyKey.trim().length > 0
      ? data.idempotencyKey.trim()
      : null;

  const rawAllocations = data.allocations ?? [];
  const seenInvoices = new Set<number>();
  for (const alloc of rawAllocations) {
    if (!Number.isInteger(alloc.invoiceId) || alloc.invoiceId <= 0) {
      throw badRequest('Invalid invoiceId in payment allocations.');
    }
    if (!Number.isInteger(alloc.amountPaise) || alloc.amountPaise <= 0) {
      throw badRequest('Each allocation amount must be a positive integer in paise.');
    }
    if (seenInvoices.has(alloc.invoiceId)) {
      throw badRequest(`Duplicate invoiceId ${alloc.invoiceId} in payment allocations.`);
    }
    seenInvoices.add(alloc.invoiceId);
  }

  const totalAllocated = rawAllocations.reduce((sum, a) => sum + a.amountPaise, 0);
  if (totalAllocated > data.amountPaise) {
    throw badRequest(
      `Total allocated amount (${totalAllocated} paise) exceeds payment amount (${data.amountPaise} paise).`,
      'OVER_ALLOCATION_NOT_ALLOWED',
      [
        {
          field: 'allocations',
          message: 'Total allocated amount cannot exceed the payment amount.',
        },
      ]
    );
  }

  return withTransaction(db, () => {
    if (idempotencyKey) {
      const existing = db
        .prepare('SELECT id FROM payments WHERE business_id = ? AND idempotency_key = ?')
        .get(businessId, idempotencyKey) as IdRow | undefined;
      if (existing) {
        const payment = getPaymentDetail(db, businessId, existing.id);
        const invIds = (payment.allocations ?? []).map((a) => a.invoice_id);
        const invoices = invIds.map(
          (invId) =>
            db
              .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
              .get(invId, businessId) as unknown as InvoiceRow
        );
        return { payment, invoices, idempotentReplay: true };
      }
    }

    for (const alloc of rawAllocations) {
      const inv = db
        .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
        .get(alloc.invoiceId, businessId) as InvoiceRow | undefined;
      if (!inv) {
        throw notFound(`Invoice ${alloc.invoiceId} not found`);
      }
      if (inv.client_id !== data.clientId) {
        throw badRequest(`Invoice ${inv.invoice_number} does not belong to the selected client.`);
      }
      if (inv.status === 'CANCELLED') {
        throw badRequest('Cannot record payment on a cancelled invoice');
      }
      if (inv.status === 'DRAFT') {
        throw badRequest('Draft invoices must be issued before recording payments');
      }

      const alreadyPaid = getInvoiceAllocatedTotalPaise(db, businessId, inv.id);
      const remainingBefore = Math.max(0, inv.net_payable_paise - alreadyPaid);
      if (remainingBefore <= 0 || alloc.amountPaise > remainingBefore) {
        if (options.strictOverpaymentError) {
          throw badRequest(
            `Payment amount (${alloc.amountPaise} paise) exceeds remaining payable balance (${remainingBefore} paise).`,
            'OVERPAYMENT_NOT_ALLOWED',
            [
              {
                field: 'amountPaise',
                message: `Cannot exceed remaining payable balance of Rs ${(remainingBefore / 100).toFixed(2)}.`,
              },
            ]
          );
        }
        throw badRequest(
          `Allocation for ${inv.invoice_number} (${alloc.amountPaise} paise) exceeds remaining payable balance (${remainingBefore} paise).`,
          'OVER_ALLOCATION_NOT_ALLOWED',
          [
            {
              field: 'allocations',
              message: `Allocation for ${inv.invoice_number} cannot exceed Rs ${(remainingBefore / 100).toFixed(2)}.`,
            },
          ]
        );
      }
    }

    const unappliedPaise = data.amountPaise - totalAllocated;
    const primaryInvoiceId = rawAllocations.length === 1 ? rawAllocations[0].invoiceId : null;

    const payInfo = db
      .prepare(
        `INSERT INTO payments (
          business_id, invoice_id, client_id, bank_account_id, payment_date,
          amount_paise, unapplied_paise, payment_mode, reference_number, notes, idempotency_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        businessId,
        primaryInvoiceId,
        data.clientId,
        bankAccountId,
        data.paymentDate,
        data.amountPaise,
        unappliedPaise,
        data.paymentMode,
        data.referenceNumber ?? null,
        data.notes ?? null,
        idempotencyKey
      );

    const paymentId = Number(payInfo.lastInsertRowid);
    const updatedInvoices: InvoiceRow[] = [];

    for (const alloc of rawAllocations) {
      db.prepare(
        `INSERT INTO payment_allocations (business_id, payment_id, invoice_id, allocated_paise)
         VALUES (?, ?, ?, ?)`
      ).run(businessId, paymentId, alloc.invoiceId, alloc.amountPaise);

      updatedInvoices.push(recalculateInvoicePaymentStatus(db, businessId, alloc.invoiceId));
    }

    logAudit(db, {
      businessId,
      entityType: 'payment',
      entityId: paymentId,
      action: 'RECORD_PAYMENT',
      changedBy: actorUsername,
      newValues: {
        clientId: data.clientId,
        amountPaise: data.amountPaise,
        unappliedPaise,
        allocations: rawAllocations,
      },
    });

    return {
      payment: getPaymentDetail(db, businessId, paymentId),
      invoices: updatedInvoices,
      idempotentReplay: false,
    };
  });
}

export function applyUnappliedPayment(
  db: DatabaseSync,
  businessId: number,
  paymentId: number,
  allocations: PaymentAllocationInput[],
  actorUsername: string
): {
  payment: PaymentDTO;
  invoices: InvoiceRow[];
} {
  assertBusinessExists(db, businessId);
  if (!allocations || allocations.length === 0) {
    throw badRequest('At least one invoice allocation is required.');
  }

  const seenInvoices = new Set<number>();
  for (const alloc of allocations) {
    if (!Number.isInteger(alloc.invoiceId) || alloc.invoiceId <= 0) {
      throw badRequest('Invalid invoiceId in payment allocations.');
    }
    if (!Number.isInteger(alloc.amountPaise) || alloc.amountPaise <= 0) {
      throw badRequest('Each allocation amount must be a positive integer in paise.');
    }
    if (seenInvoices.has(alloc.invoiceId)) {
      throw badRequest(`Duplicate invoiceId ${alloc.invoiceId} in payment allocations.`);
    }
    seenInvoices.add(alloc.invoiceId);
  }

  const totalToAllocate = allocations.reduce((sum, a) => sum + a.amountPaise, 0);

  return withTransaction(db, () => {
    const payment = db
      .prepare('SELECT * FROM payments WHERE id = ? AND business_id = ?')
      .get(paymentId, businessId) as PaymentRow | undefined;
    if (!payment) throw notFound('Payment not found');
    if (payment.is_reversed === 1) {
      throw conflict('Reversed payments cannot be allocated.');
    }
    if (totalToAllocate > payment.unapplied_paise) {
      throw badRequest(
        `Requested allocation (${totalToAllocate} paise) exceeds unapplied payment balance (${payment.unapplied_paise} paise).`,
        'OVER_ALLOCATION_NOT_ALLOWED'
      );
    }

    const updatedInvoices: InvoiceRow[] = [];

    for (const alloc of allocations) {
      const inv = db
        .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
        .get(alloc.invoiceId, businessId) as InvoiceRow | undefined;
      if (!inv) throw notFound(`Invoice ${alloc.invoiceId} not found`);
      if (inv.client_id !== payment.client_id) {
        throw badRequest(`Invoice ${inv.invoice_number} does not belong to the payment client.`);
      }
      if (inv.status === 'CANCELLED' || inv.status === 'DRAFT') {
        throw badRequest(
          `Invoice ${inv.invoice_number} cannot receive allocations in ${inv.status} status.`
        );
      }

      const alreadyPaid = getInvoiceAllocatedTotalPaise(db, businessId, inv.id);
      const remainingBefore = Math.max(0, inv.net_payable_paise - alreadyPaid);
      if (remainingBefore <= 0 || alloc.amountPaise > remainingBefore) {
        throw badRequest(
          `Allocation for ${inv.invoice_number} (${alloc.amountPaise} paise) exceeds remaining payable balance (${remainingBefore} paise).`,
          'OVER_ALLOCATION_NOT_ALLOWED'
        );
      }

      db.prepare(
        `INSERT INTO payment_allocations (business_id, payment_id, invoice_id, allocated_paise)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(payment_id, invoice_id) DO UPDATE SET
           allocated_paise = allocated_paise + excluded.allocated_paise`
      ).run(businessId, paymentId, alloc.invoiceId, alloc.amountPaise);

      updatedInvoices.push(recalculateInvoicePaymentStatus(db, businessId, alloc.invoiceId));
    }

    const newUnapplied = payment.unapplied_paise - totalToAllocate;
    db.prepare('UPDATE payments SET unapplied_paise = ? WHERE id = ? AND business_id = ?').run(
      newUnapplied,
      paymentId,
      businessId
    );

    logAudit(db, {
      businessId,
      entityType: 'payment',
      entityId: paymentId,
      action: 'ALLOCATE_PAYMENT',
      changedBy: actorUsername,
      oldValues: { unappliedPaise: payment.unapplied_paise },
      newValues: { unappliedPaise: newUnapplied, allocations },
    });

    return {
      payment: getPaymentDetail(db, businessId, paymentId),
      invoices: updatedInvoices,
    };
  });
}

export function reversePayment(
  db: DatabaseSync,
  businessId: number,
  paymentId: number,
  actorUsername: string,
  reason: string,
  expectedInvoiceId?: number
): {
  payment: PaymentDTO;
  invoices: InvoiceRow[];
} {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3 || trimmedReason.length > 500) {
    throw badRequest('Reversal reason must be 3 to 500 characters.', 'VALIDATION_ERROR', [
      { field: 'reason', message: 'Reversal reason must be 3 to 500 characters.' },
    ]);
  }

  assertBusinessExists(db, businessId);

  return withTransaction(db, () => {
    const payment = db
      .prepare('SELECT * FROM payments WHERE id = ? AND business_id = ?')
      .get(paymentId, businessId) as PaymentRow | undefined;
    if (!payment) {
      throw notFound(
        expectedInvoiceId ? 'Payment entry not found for this invoice.' : 'Payment entry not found.'
      );
    }

    const allocRows = db
      .prepare('SELECT * FROM payment_allocations WHERE payment_id = ? AND business_id = ?')
      .all(paymentId, businessId) as Array<{ invoice_id: number; allocated_paise: number }>;

    const affectedInvoiceIds = Array.from(
      new Set<number>([
        ...allocRows.map((a) => a.invoice_id),
        ...(payment.invoice_id ? [payment.invoice_id] : []),
      ])
    );

    if (expectedInvoiceId !== undefined && !affectedInvoiceIds.includes(expectedInvoiceId)) {
      throw notFound('Payment entry not found for this invoice.');
    }

    for (const invId of affectedInvoiceIds) {
      const inv = db
        .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
        .get(invId, businessId) as InvoiceRow | undefined;
      if (inv && inv.status === 'CANCELLED') {
        throw conflict('Payments cannot be reversed on a cancelled invoice.');
      }
    }

    if (payment.is_reversed === 1) {
      throw conflict('Payment entry has already been reversed.');
    }

    db.prepare(
      `UPDATE payments
       SET is_reversed = 1, reversed_at = datetime('now'), reversed_by = ?, reversal_reason = ?
       WHERE id = ? AND business_id = ?`
    ).run(actorUsername, trimmedReason, paymentId, businessId);

    const updatedInvoices: InvoiceRow[] = [];
    for (const invId of affectedInvoiceIds) {
      updatedInvoices.push(recalculateInvoicePaymentStatus(db, businessId, invId));
    }

    logAudit(db, {
      businessId,
      entityType: 'payment',
      entityId: paymentId,
      action: 'REVERSE_PAYMENT',
      changedBy: actorUsername,
      reason: trimmedReason,
      oldValues: {
        amountPaise: payment.amount_paise,
        unappliedPaise: payment.unapplied_paise,
        affectedInvoiceIds,
      },
      newValues: {
        isReversed: 1,
        affectedInvoiceIds,
      },
    });

    return {
      payment: getPaymentDetail(db, businessId, paymentId),
      invoices: updatedInvoices,
    };
  });
}
