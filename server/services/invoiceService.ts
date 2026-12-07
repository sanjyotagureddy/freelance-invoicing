import type { DatabaseSync } from 'node:sqlite';
import type {
  DiscountType,
  InvoiceDocumentType,
  PricingMode,
  RoundingMode,
  SupplyType,
  TdsDeductionMode,
} from '../../shared/types.js';
import { logAudit, withTransaction } from '../db/database.js';
import type { IdRow, InvoiceRow, PaymentMode, PaymentRow } from '../db/rowTypes.js';
import { calculateInvoiceFinancials, type InvoiceLineInput } from '../engine/calculator.js';
import {
  allocateInvoiceNumber,
  assertBusinessExists,
  captureInvoiceSnapshot,
  findInvoiceById,
  getInvoiceDetailRecords,
  getInvoiceRevisions,
  getLatestIssuedInvoiceDate,
  listInvoicesByBusiness,
  resolveInvoiceParties,
  syncInvoiceDerivedRecords,
} from '../repositories/invoiceRepository.js';
import { toPublicBankAccount } from '../routes/routeHelpers.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { digitallySignInvoice, verifyInvoiceSignature } from './signatureService.js';

export interface InvoiceRequestInput {
  clientId: number;
  templateId?: number | null;
  bankAccountId?: number | null;
  invoiceNumber?: string;
  invoiceDate: string;
  dueDate?: string | null;
  billingPeriodFrom?: string | null;
  billingPeriodTo?: string | null;
  durationMonths?: number | null;
  billingPeriodLabel?: string | null;
  status: 'DRAFT' | 'ISSUED';
  documentType?: InvoiceDocumentType;
  originalInvoiceId?: number | null;
  reverseCharge?: boolean;
  isPureAgentReimbursement?: boolean;
  lutArn?: string | null;
  placeOfSupplyStateCode?: string | null;
  supplyTypeOverride?: SupplyType | null;
  supplyTypeOverrideReason?: string | null;
  supplyTypeAuthorizedBy?: string | null;
  pricingMode?: PricingMode;
  roundingMode?: RoundingMode;
  discountType: DiscountType;
  discountValue: number;
  items: InvoiceLineInput[];
  tds?: {
    tdsRuleId?: number | null;
    deductionMode?: TdsDeductionMode;
    rateBps?: number | null;
    customBasePaise?: number | null;
    enforceThreshold?: boolean;
    isOverridden?: boolean;
    overrideReason?: string | null;
    authorizedBy?: string | null;
  };
  notes?: string | null;
  digitallySign?: boolean;
}

export interface InvoiceRevisionInput extends InvoiceRequestInput {
  revisionReason?: string;
}

export interface RecordPaymentInput {
  bankAccountId?: number | null;
  paymentDate: string;
  amountPaise: number;
  paymentMode: PaymentMode;
  referenceNumber?: string | null;
  notes?: string | null;
}

function buildCalcInput(businessId: number, data: InvoiceRequestInput) {
  return {
    businessId,
    clientId: data.clientId,
    invoiceDate: data.invoiceDate,
    placeOfSupplyStateCode: data.placeOfSupplyStateCode,
    supplyTypeOverride: data.supplyTypeOverride,
    supplyTypeOverrideReason: data.supplyTypeOverrideReason,
    supplyTypeAuthorizedBy: data.supplyTypeAuthorizedBy,
    pricingMode: data.pricingMode,
    roundingMode: data.roundingMode,
    discountType: data.discountType,
    discountValue: data.discountValue,
    items: data.items,
    tds: data.tds,
    reverseCharge: data.reverseCharge,
    lutArn: data.lutArn,
  };
}

export function previewInvoiceCalculation(
  db: DatabaseSync,
  businessId: number,
  data: InvoiceRequestInput
) {
  assertBusinessExists(db, businessId);
  return calculateInvoiceFinancials(db, buildCalcInput(businessId, data));
}

export function listInvoices(db: DatabaseSync, businessId: number) {
  assertBusinessExists(db, businessId);
  return listInvoicesByBusiness(db, businessId);
}

export function getInvoiceDetail(db: DatabaseSync, businessId: number, invoiceId: number) {
  const records = getInvoiceDetailRecords(db, businessId, invoiceId);
  if (!records) {
    throw notFound('Invoice not found');
  }
  return {
    invoice: records.invoice,
    items: records.items,
    taxDetails: records.taxDetails,
    tdsDetails: records.tdsDetails,
    payments: records.payments,
    revisions: getInvoiceRevisions(db, businessId, invoiceId),
    originalInvoice: records.originalInvoice,
    linkedNotes: records.linkedNotes,
    bankAccount: records.bankRow ? toPublicBankAccount(records.bankRow) : null,
    signatureVerification: verifyInvoiceSignature(db, businessId, invoiceId),
  };
}

export function createInvoice(
  db: DatabaseSync,
  businessId: number,
  data: InvoiceRequestInput,
  actorUsername: string
) {
  assertBusinessExists(db, businessId);
  const { client, bankAccountId, templateId } = resolveInvoiceParties(db, businessId, data);
  const documentType: InvoiceDocumentType = data.documentType || 'INVOICE';
  let originalInvoiceId: number | null = null;
  if (documentType === 'CREDIT_NOTE' || documentType === 'DEBIT_NOTE') {
    if (!data.originalInvoiceId) {
      throw badRequest(
        `An original issued invoice must be selected when creating a ${documentType === 'CREDIT_NOTE' ? 'Credit Note' : 'Debit Note'}.`
      );
    }
    const orig = findInvoiceById(db, businessId, data.originalInvoiceId);
    if (!orig || orig.document_type !== 'INVOICE') {
      throw notFound('Original tax invoice not found');
    }
    if (orig.status === 'DRAFT' || orig.status === 'CANCELLED') {
      throw badRequest('Credit/Debit Notes can only reference an issued invoice.');
    }
    if (orig.client_id !== data.clientId) {
      throw badRequest('Credit/Debit Note client must match the original invoice client.');
    }
    originalInvoiceId = orig.id;
  }

  const calc = calculateInvoiceFinancials(db, buildCalcInput(businessId, data));
  const warnings: string[] = [];
  if (data.status !== 'DRAFT' && documentType === 'INVOICE') {
    const latestIssuedDate = getLatestIssuedInvoiceDate(db, businessId);
    if (latestIssuedDate && data.invoiceDate < latestIssuedDate) {
      warnings.push(
        `Invoice date (${data.invoiceDate}) is earlier than the latest issued invoice date (${latestIssuedDate}).`
      );
    }
  }

  const invoice = withTransaction(db, () => {
    const invoiceNumber = allocateInvoiceNumber(
      db,
      businessId,
      calc.financialYear,
      data.status === 'DRAFT',
      data.invoiceNumber,
      documentType
    );

    const invInfo = db
      .prepare(
        `INSERT INTO invoices (
          business_id, client_id, template_id, bank_account_id, invoice_number,
          invoice_date, due_date, billing_period_from, billing_period_to,
          duration_months, billing_period_label, financial_year, place_of_supply_state_code,
          place_of_supply_state_name, status, document_type, original_invoice_id,
          reverse_charge, is_pure_agent_reimbursement, lut_arn,
          currency, pricing_mode, discount_type,
          discount_value, service_value_paise, discount_paise, taxable_value_paise,
          gst_amount_paise, rounding_mode, rounding_adjustment_paise,
          gross_invoice_amount_paise, tds_deduction_paise, net_payable_paise,
          actual_cash_received_paise, tds_credit_receivable_paise, remaining_balance_paise, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(
        businessId,
        data.clientId,
        templateId,
        bankAccountId,
        invoiceNumber,
        data.invoiceDate,
        data.dueDate ?? null,
        data.billingPeriodFrom ?? null,
        data.billingPeriodTo ?? null,
        data.durationMonths ?? null,
        data.billingPeriodLabel ?? null,
        calc.financialYear,
        calc.placeOfSupplyStateCode,
        calc.placeOfSupplyStateName,
        data.status,
        documentType,
        originalInvoiceId,
        calc.reverseCharge ? 1 : 0,
        data.isPureAgentReimbursement ? 1 : 0,
        calc.lutArn,
        calc.pricingMode,
        data.discountType,
        data.discountValue,
        calc.serviceValuePaise,
        calc.discountPaise,
        calc.taxableValuePaise,
        calc.gstAmountPaise,
        calc.roundingMode,
        calc.roundingAdjustmentPaise,
        calc.grossInvoiceAmountPaise,
        calc.tdsDeductionPaise,
        calc.netPayablePaise,
        calc.tdsCreditReceivablePaise,
        documentType === 'CREDIT_NOTE' ? 0 : calc.remainingBalancePaise,
        data.notes ?? null
      );
    const invoiceId = Number(invInfo.lastInsertRowid);
    syncInvoiceDerivedRecords(
      db,
      businessId,
      invoiceId,
      client,
      data.invoiceDate,
      calc,
      false,
      data.status === 'DRAFT'
    );

    if (calc.isSupplyTypeOverridden) {
      logAudit(db, {
        businessId,
        entityType: 'invoice_tax_details',
        entityId: invoiceId,
        action: 'SUPPLY_TYPE_OVERRIDE',
        changedBy: calc.supplyTypeAuthorizedBy || actorUsername,
        reason: calc.supplyTypeOverrideReason,
        oldValues: { autoDeterminedSupplyType: calc.autoDeterminedSupplyType },
        newValues: { supplyType: calc.supplyType },
      });
    }

    if (calc.tds.isOverridden) {
      logAudit(db, {
        businessId,
        entityType: 'invoice_tds_details',
        entityId: invoiceId,
        action: 'TDS_OVERRIDE',
        changedBy: calc.tds.authorizedBy || actorUsername,
        reason: calc.tds.overrideReason,
        newValues: calc.tds,
      });
    }

    logAudit(db, {
      businessId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'CREATE',
      changedBy: actorUsername,
      newValues: {
        invoiceNumber,
        gross: calc.grossInvoiceAmountPaise,
        gst: calc.gstAmountPaise,
        tds: calc.tdsDeductionPaise,
        netPayable: calc.netPayablePaise,
      },
    });

    if (data.digitallySign && data.status !== 'DRAFT') {
      digitallySignInvoice(db, businessId, invoiceId, actorUsername);
    }

    return db
      .prepare('SELECT * FROM invoices WHERE id = ?')
      .get(invoiceId) as unknown as InvoiceRow;
  });

  return { invoice, calculation: calc, warnings };
}

export function updateOrReviseInvoice(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  data: InvoiceRevisionInput,
  actorUsername: string
) {
  assertBusinessExists(db, businessId);
  const existing = findInvoiceById(db, businessId, invoiceId);
  if (!existing) {
    throw notFound('Invoice not found');
  }
  if (existing.status === 'CANCELLED') {
    throw conflict('Cancelled invoices cannot be modified.');
  }

  const revisionReason = data.revisionReason || 'Invoice revised by user';
  const { client, bankAccountId, templateId } = resolveInvoiceParties(db, businessId, data);
  const calc = calculateInvoiceFinancials(db, buildCalcInput(businessId, data));
  const warnings: string[] = [];
  if (data.status !== 'DRAFT') {
    const latestIssuedDate = getLatestIssuedInvoiceDate(db, businessId, invoiceId);
    if (latestIssuedDate && data.invoiceDate < latestIssuedDate) {
      warnings.push(
        `Invoice date (${data.invoiceDate}) is earlier than the latest issued invoice date (${latestIssuedDate}).`
      );
    }
  }

  const result = withTransaction(db, () => {
    const payRow = db
      .prepare(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE invoice_id = ? AND business_id = ? AND is_reversed = 0'
      )
      .get(invoiceId, businessId) as { total_paid: number };
    const actualCash = Number(payRow.total_paid || 0);
    if (calc.netPayablePaise < actualCash) {
      throw badRequest(
        `Revised net payable cannot be less than cash already received (${actualCash} paise).`
      );
    }

    if (existing.status === 'DRAFT') {
      const promoteToIssued = data.status === 'ISSUED';
      const docType: InvoiceDocumentType = existing.document_type || 'INVOICE';
      const nextInvoiceNumber =
        promoteToIssued && String(existing.invoice_number).startsWith('DRAFT')
          ? allocateInvoiceNumber(
              db,
              businessId,
              calc.financialYear,
              false,
              data.invoiceNumber,
              docType
            )
          : String(existing.invoice_number);

      db.prepare(
        `UPDATE invoices SET
          client_id = ?, template_id = ?, bank_account_id = ?, invoice_number = ?, invoice_date = ?, due_date = ?,
          billing_period_from = ?, billing_period_to = ?, duration_months = ?, billing_period_label = ?,
          financial_year = ?, place_of_supply_state_code = ?, place_of_supply_state_name = ?,
          status = ?, reverse_charge = ?, is_pure_agent_reimbursement = ?, lut_arn = ?,
          pricing_mode = ?, discount_type = ?, discount_value = ?,
          service_value_paise = ?, discount_paise = ?, taxable_value_paise = ?, gst_amount_paise = ?,
          rounding_mode = ?, rounding_adjustment_paise = ?, gross_invoice_amount_paise = ?,
          tds_deduction_paise = ?, net_payable_paise = ?, actual_cash_received_paise = 0,
          tds_credit_receivable_paise = ?, remaining_balance_paise = ?, notes = ?,
          updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      ).run(
        data.clientId,
        templateId,
        bankAccountId,
        nextInvoiceNumber,
        data.invoiceDate,
        data.dueDate ?? null,
        data.billingPeriodFrom ?? null,
        data.billingPeriodTo ?? null,
        data.durationMonths ?? null,
        data.billingPeriodLabel ?? null,
        calc.financialYear,
        calc.placeOfSupplyStateCode,
        calc.placeOfSupplyStateName,
        data.status,
        calc.reverseCharge ? 1 : 0,
        data.isPureAgentReimbursement ? 1 : 0,
        calc.lutArn,
        calc.pricingMode,
        data.discountType,
        data.discountValue,
        calc.serviceValuePaise,
        calc.discountPaise,
        calc.taxableValuePaise,
        calc.gstAmountPaise,
        calc.roundingMode,
        calc.roundingAdjustmentPaise,
        calc.grossInvoiceAmountPaise,
        calc.tdsDeductionPaise,
        calc.netPayablePaise,
        calc.tdsCreditReceivablePaise,
        docType === 'CREDIT_NOTE' ? 0 : calc.netPayablePaise,
        data.notes ?? null,
        invoiceId,
        businessId
      );

      syncInvoiceDerivedRecords(
        db,
        businessId,
        invoiceId,
        client,
        data.invoiceDate,
        calc,
        true,
        data.status === 'DRAFT'
      );

      if (data.digitallySign && data.status === 'ISSUED') {
        digitallySignInvoice(db, businessId, invoiceId, actorUsername);
      }

      logAudit(db, {
        businessId,
        entityType: 'invoice',
        entityId: invoiceId,
        action: promoteToIssued ? 'ISSUE_DRAFT' : 'UPDATE_DRAFT',
        changedBy: actorUsername,
        newValues: {
          invoiceNumber: nextInvoiceNumber,
          status: data.status,
          netPayable: calc.netPayablePaise,
        },
      });

      return {
        invoice: db
          .prepare('SELECT * FROM invoices WHERE id = ?')
          .get(invoiceId) as unknown as InvoiceRow,
        revisions: getInvoiceRevisions(db, businessId, invoiceId),
      };
    }

    const oldRev = Number(existing.revision_number || 0);
    const baselineExists = db
      .prepare(
        'SELECT 1 FROM invoice_revisions WHERE business_id = ? AND invoice_id = ? AND revision_number = ?'
      )
      .get(businessId, invoiceId, oldRev);
    const oldSnapshot = captureInvoiceSnapshot(db, businessId, invoiceId);
    if (!baselineExists && oldSnapshot) {
      db.prepare(
        `INSERT INTO invoice_revisions (
          business_id, invoice_id, revision_number, revision_reason, revised_by, snapshot_json
        ) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        businessId,
        invoiceId,
        oldRev,
        oldRev === 0 ? 'Original invoice' : existing.last_revision_reason || 'Prior revision',
        actorUsername,
        JSON.stringify(oldSnapshot)
      );
    }

    const nextRev = oldRev + 1;
    const remaining = calc.netPayablePaise - actualCash;
    const nextStatus = actualCash > 0 ? (remaining <= 0 ? 'PAID' : 'PARTIALLY_PAID') : data.status;

    db.prepare(
      `UPDATE invoices SET
        client_id = ?, template_id = ?, bank_account_id = ?, invoice_date = ?, due_date = ?,
        billing_period_from = ?, billing_period_to = ?, duration_months = ?, billing_period_label = ?,
        financial_year = ?, place_of_supply_state_code = ?, place_of_supply_state_name = ?,
        status = ?, reverse_charge = ?, is_pure_agent_reimbursement = ?, lut_arn = ?,
        pricing_mode = ?, discount_type = ?, discount_value = ?,
        service_value_paise = ?, discount_paise = ?, taxable_value_paise = ?, gst_amount_paise = ?,
        rounding_mode = ?, rounding_adjustment_paise = ?, gross_invoice_amount_paise = ?,
        tds_deduction_paise = ?, net_payable_paise = ?, actual_cash_received_paise = ?,
        tds_credit_receivable_paise = ?, remaining_balance_paise = ?, notes = ?,
        digitally_signed = 0, signed_at = NULL, signed_by = NULL,
        signature_digest = NULL, signature_value = NULL, signer_fingerprint = NULL,
        revision_number = ?, last_revision_reason = ?, last_revised_at = datetime('now'),
        updated_at = datetime('now')
       WHERE id = ? AND business_id = ?`
    ).run(
      data.clientId,
      templateId,
      bankAccountId,
      data.invoiceDate,
      data.dueDate ?? null,
      data.billingPeriodFrom ?? null,
      data.billingPeriodTo ?? null,
      data.durationMonths ?? null,
      data.billingPeriodLabel ?? null,
      calc.financialYear,
      calc.placeOfSupplyStateCode,
      calc.placeOfSupplyStateName,
      nextStatus,
      calc.reverseCharge ? 1 : 0,
      data.isPureAgentReimbursement ? 1 : 0,
      calc.lutArn,
      calc.pricingMode,
      data.discountType,
      data.discountValue,
      calc.serviceValuePaise,
      calc.discountPaise,
      calc.taxableValuePaise,
      calc.gstAmountPaise,
      calc.roundingMode,
      calc.roundingAdjustmentPaise,
      calc.grossInvoiceAmountPaise,
      calc.tdsDeductionPaise,
      calc.netPayablePaise,
      actualCash,
      calc.tdsCreditReceivablePaise,
      existing.document_type === 'CREDIT_NOTE' ? 0 : remaining,
      data.notes ?? null,
      nextRev,
      revisionReason,
      invoiceId,
      businessId
    );

    syncInvoiceDerivedRecords(db, businessId, invoiceId, client, data.invoiceDate, calc, true);

    if (data.digitallySign && nextStatus !== 'DRAFT') {
      digitallySignInvoice(db, businessId, invoiceId, actorUsername);
    }

    const newSnapshot = captureInvoiceSnapshot(db, businessId, invoiceId);
    db.prepare(
      `INSERT INTO invoice_revisions (
        business_id, invoice_id, revision_number, revision_reason, revised_by, snapshot_json
      ) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      businessId,
      invoiceId,
      nextRev,
      revisionReason,
      actorUsername,
      JSON.stringify(newSnapshot)
    );

    logAudit(db, {
      businessId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'REVISE',
      changedBy: actorUsername,
      reason: revisionReason,
      oldValues: {
        revisionNumber: oldRev,
        gross: existing.gross_invoice_amount_paise,
        netPayable: existing.net_payable_paise,
      },
      newValues: {
        revisionNumber: nextRev,
        gross: calc.grossInvoiceAmountPaise,
        gst: calc.gstAmountPaise,
        tds: calc.tdsDeductionPaise,
        netPayable: calc.netPayablePaise,
      },
    });

    return {
      invoice: db
        .prepare('SELECT * FROM invoices WHERE id = ?')
        .get(invoiceId) as unknown as InvoiceRow,
      revisions: getInvoiceRevisions(db, businessId, invoiceId),
    };
  });

  return {
    invoice: result.invoice,
    revisions: result.revisions,
    calculation: calc,
    warnings,
  };
}

export function recordInvoicePayment(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  data: RecordPaymentInput,
  actorUsername: string
) {
  assertBusinessExists(db, businessId);
  const invoice = findInvoiceById(db, businessId, invoiceId);
  if (!invoice) throw notFound('Invoice not found');
  if (invoice.status === 'CANCELLED') {
    throw badRequest('Cannot record payment on a cancelled invoice');
  }
  if (invoice.status === 'DRAFT') {
    throw badRequest('Draft invoices must be issued before recording payments');
  }

  const bankAccountId = data.bankAccountId ?? invoice.bank_account_id ?? null;
  if (bankAccountId) {
    const bank = db
      .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ?')
      .get(bankAccountId, businessId) as IdRow | undefined;
    if (!bank) {
      throw badRequest('Bank account does not belong to this business');
    }
  }

  return withTransaction(db, () => {
    const preSumRow = db
      .prepare(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE invoice_id = ? AND business_id = ? AND is_reversed = 0'
      )
      .get(invoiceId, businessId) as { total_paid: number };

    const alreadyPaid = Number(preSumRow.total_paid || 0);
    const remainingBefore = Math.max(0, invoice.net_payable_paise - alreadyPaid);
    if (remainingBefore <= 0 || data.amountPaise > remainingBefore) {
      throw badRequest(
        `Payment amount (${data.amountPaise} paise) exceeds remaining payable balance (${remainingBefore} paise).`,
        'OVERPAYMENT_NOT_ALLOWED',
        [
          {
            field: 'amountPaise',
            message: `Cannot exceed remaining payable balance of Rs ${(remainingBefore / 100).toFixed(2)}.`,
          },
        ]
      );
    }

    const payInfo = db
      .prepare(
        `INSERT INTO payments (
          business_id, invoice_id, client_id, bank_account_id, payment_date,
          amount_paise, payment_mode, reference_number, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        businessId,
        invoiceId,
        invoice.client_id,
        bankAccountId,
        data.paymentDate,
        data.amountPaise,
        data.paymentMode,
        data.referenceNumber ?? null,
        data.notes ?? null
      );

    const sumRow = db
      .prepare(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE invoice_id = ? AND business_id = ? AND is_reversed = 0'
      )
      .get(invoiceId, businessId) as { total_paid: number };

    const actualCash = Number(sumRow.total_paid || 0);
    const remaining = Math.max(0, invoice.net_payable_paise - actualCash);
    const newStatus = remaining <= 0 ? 'PAID' : actualCash > 0 ? 'PARTIALLY_PAID' : 'ISSUED';

    db.prepare(
      `UPDATE invoices SET actual_cash_received_paise = ?, remaining_balance_paise = ?,
       status = ?, updated_at = datetime('now')
       WHERE id = ? AND business_id = ?`
    ).run(actualCash, remaining, newStatus, invoiceId, businessId);

    logAudit(db, {
      businessId,
      entityType: 'payment',
      entityId: Number(payInfo.lastInsertRowid),
      action: 'RECORD_PAYMENT',
      changedBy: actorUsername,
      newValues: {
        invoiceId,
        amountPaise: data.amountPaise,
        actualCash,
        remaining,
        newStatus,
      },
    });

    return {
      payment: db
        .prepare('SELECT * FROM payments WHERE id = ?')
        .get(Number(payInfo.lastInsertRowid)) as unknown as PaymentRow,
      invoice: db
        .prepare('SELECT * FROM invoices WHERE id = ?')
        .get(invoiceId) as unknown as InvoiceRow,
    };
  });
}

export function reverseInvoicePayment(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  paymentId: number,
  actorUsername: string,
  reason: string
): { payment: PaymentRow; invoice: InvoiceRow } {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3 || trimmedReason.length > 500) {
    throw badRequest('Reversal reason must be 3 to 500 characters.', 'VALIDATION_ERROR', [
      { field: 'reason', message: 'Reversal reason must be 3 to 500 characters.' },
    ]);
  }

  assertBusinessExists(db, businessId);
  const invoice = findInvoiceById(db, businessId, invoiceId);
  if (!invoice) throw notFound('Invoice not found');
  if (invoice.status === 'CANCELLED') {
    throw conflict('Payments cannot be reversed on a cancelled invoice.');
  }

  return withTransaction(db, () => {
    const payment = db
      .prepare('SELECT * FROM payments WHERE id = ? AND invoice_id = ? AND business_id = ?')
      .get(paymentId, invoiceId, businessId) as PaymentRow | undefined;
    if (!payment) {
      throw notFound('Payment entry not found for this invoice.');
    }
    if (payment.is_reversed === 1) {
      throw conflict('Payment entry has already been reversed.');
    }

    db.prepare(
      `UPDATE payments
       SET is_reversed = 1, reversed_at = datetime('now'), reversed_by = ?, reversal_reason = ?
       WHERE id = ? AND invoice_id = ? AND business_id = ?`
    ).run(actorUsername, trimmedReason, paymentId, invoiceId, businessId);

    const sumRow = db
      .prepare(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE invoice_id = ? AND business_id = ? AND is_reversed = 0'
      )
      .get(invoiceId, businessId) as { total_paid: number };

    const actualCash = Number(sumRow.total_paid || 0);
    const remaining = Math.max(0, invoice.net_payable_paise - actualCash);
    const newStatus = remaining <= 0 ? 'PAID' : actualCash > 0 ? 'PARTIALLY_PAID' : 'ISSUED';

    db.prepare(
      `UPDATE invoices SET actual_cash_received_paise = ?, remaining_balance_paise = ?,
       status = ?, updated_at = datetime('now')
       WHERE id = ? AND business_id = ?`
    ).run(actualCash, remaining, newStatus, invoiceId, businessId);

    logAudit(db, {
      businessId,
      entityType: 'payment',
      entityId: paymentId,
      action: 'REVERSE_PAYMENT',
      changedBy: actorUsername,
      reason: trimmedReason,
      oldValues: {
        invoiceId,
        amountPaise: payment.amount_paise,
        previousStatus: invoice.status,
      },
      newValues: {
        invoiceId,
        actualCash,
        remaining,
        newStatus,
      },
    });

    return {
      payment: db
        .prepare('SELECT * FROM payments WHERE id = ?')
        .get(paymentId) as unknown as PaymentRow,
      invoice: db
        .prepare('SELECT * FROM invoices WHERE id = ?')
        .get(invoiceId) as unknown as InvoiceRow,
    };
  });
}

export function cancelInvoice(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  actorUsername: string,
  reason?: string
): InvoiceRow {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3 || trimmedReason.length > 500) {
    throw badRequest('Cancellation reason must be 3 to 500 characters.', 'VALIDATION_ERROR', [
      { field: 'reason', message: 'Cancellation reason must be 3 to 500 characters.' },
    ]);
  }

  return withTransaction(db, () => {
    const invoice = findInvoiceById(db, businessId, invoiceId);
    if (!invoice) throw notFound('Invoice not found');
    if (invoice.status === 'CANCELLED') {
      throw conflict('Invoice is already cancelled.');
    }

    const activePayRow = db
      .prepare(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE invoice_id = ? AND business_id = ? AND is_reversed = 0'
      )
      .get(invoiceId, businessId) as { total_paid: number };
    const activePaid = Number(activePayRow?.total_paid || 0);
    if (invoice.status === 'PAID' || invoice.status === 'PARTIALLY_PAID' || activePaid > 0) {
      throw conflict(
        'Cannot cancel an invoice that has active recorded payments. Reverse all recorded payments first.'
      );
    }

    db.prepare(
      `UPDATE invoices SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ? AND business_id = ?`
    ).run(invoiceId, businessId);
    logAudit(db, {
      businessId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'CANCEL',
      changedBy: actorUsername,
      reason: trimmedReason,
    });

    return db
      .prepare('SELECT * FROM invoices WHERE id = ?')
      .get(invoiceId) as unknown as InvoiceRow;
  });
}

export function signInvoice(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  actorUsername: string,
  signerName?: string
) {
  const signatureVerification = withTransaction(db, () =>
    digitallySignInvoice(db, businessId, invoiceId, actorUsername, signerName)
  );
  const invoice = findInvoiceById(db, businessId, invoiceId);
  return { invoice, signatureVerification };
}

export function changeInvoiceTemplate(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  templateId: number | null,
  actorUsername: string
): InvoiceRow {
  const existing = db
    .prepare(
      'SELECT id, invoice_number, template_id FROM invoices WHERE id = ? AND business_id = ?'
    )
    .get(invoiceId, businessId) as
    { id: number; invoice_number: string; template_id: number | null } | undefined;
  if (!existing) throw notFound('Invoice not found');

  if (templateId !== null) {
    if (!Number.isInteger(templateId) || templateId <= 0) {
      throw badRequest('Invalid template ID');
    }
    const tmpl = db
      .prepare('SELECT id, name FROM invoice_templates WHERE id = ? AND business_id = ?')
      .get(templateId, businessId) as { id: number; name: string } | undefined;
    if (!tmpl) {
      throw badRequest('Template does not belong to this business');
    }
  }

  withTransaction(db, () => {
    db.prepare(
      "UPDATE invoices SET template_id = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?"
    ).run(templateId, invoiceId, businessId);
    logAudit(db, {
      businessId,
      entityType: 'invoice',
      entityId: invoiceId,
      action: 'TEMPLATE_CHANGED',
      changedBy: actorUsername,
      oldValues: { template_id: existing.template_id },
      newValues: { template_id: templateId },
    });
  });

  return findInvoiceById(db, businessId, invoiceId)!;
}
