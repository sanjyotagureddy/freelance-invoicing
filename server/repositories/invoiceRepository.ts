import type { DatabaseSync } from 'node:sqlite';
import type {
  BankAccountRow,
  ClientRow,
  IdRow,
  InvoiceItemRow,
  InvoiceRevisionRow,
  InvoiceRow,
  InvoiceTaxDetailRow,
  InvoiceTdsDetailRow,
  PaymentRow,
} from '../db/rowTypes.js';
import type { InvoiceDocumentType } from '../../shared/types.js';
import type { calculateInvoiceFinancials } from '../engine/calculator.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

export interface InvoicePartyInput {
  clientId: number;
  bankAccountId?: number | null;
  templateId?: number | null;
}

export interface InvoiceSummaryQueryRow extends InvoiceRow {
  client_name: string;
  client_pan: string | null;
  client_gstin: string | null;
  supply_type: string | null;
  cgst_paise: number | null;
  sgst_paise: number | null;
  igst_paise: number | null;
  tds_section: string | null;
  tds_rate_bps: number | null;
  tds_deduction_mode: string | null;
}

export interface InvoiceDetailHeaderRow extends InvoiceRow {
  client_name: string;
  client_pan: string | null;
  client_gstin: string | null;
  client_address: string;
}

export interface InvoicePaymentJoinedRow extends PaymentRow {
  bank_name: string | null;
  account_number_last4: string | null;
}

export function assertBusinessExists(db: DatabaseSync, businessId: number): void {
  const row = db
    .prepare('SELECT id FROM businesses WHERE id = ? AND deleted_at IS NULL')
    .get(businessId) as IdRow | undefined;
  if (!row) {
    throw notFound(`Business ${businessId} not found`);
  }
}

export interface InvoiceListQueryOptions {
  page?: number;
  pageSize?: number;
  status?: string;
  clientId?: number;
  fromDate?: string;
  toDate?: string;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export function listInvoicesPaginated(
  db: DatabaseSync,
  businessId: number,
  options: InvoiceListQueryOptions = {}
): { invoices: InvoiceSummaryQueryRow[]; total: number; page: number; pageSize: number } {
  const clauses: string[] = ['i.business_id = ?'];
  const params: Array<string | number> = [businessId];

  if (options.status === 'OPEN') {
    clauses.push("i.status IN ('ISSUED', 'PARTIALLY_PAID')");
  } else if (options.status === 'OVERDUE') {
    const todayIso = new Date().toISOString().slice(0, 10);
    clauses.push(
      "i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.remaining_balance_paise > 0 AND i.due_date IS NOT NULL AND i.due_date != '' AND i.due_date < ?"
    );
    params.push(todayIso);
  } else if (options.status && options.status !== 'ALL') {
    clauses.push('i.status = ?');
    params.push(options.status);
  }

  if (options.clientId && Number.isInteger(options.clientId) && options.clientId > 0) {
    clauses.push('i.client_id = ?');
    params.push(options.clientId);
  }
  if (options.fromDate) {
    clauses.push('i.invoice_date >= ?');
    params.push(options.fromDate);
  }
  if (options.toDate) {
    clauses.push('i.invoice_date <= ?');
    params.push(options.toDate);
  }
  if (options.search?.trim()) {
    const pattern = `%${options.search.trim().toLowerCase()}%`;
    clauses.push('(LOWER(i.invoice_number) LIKE ? OR LOWER(c.name) LIKE ?)');
    params.push(pattern, pattern);
  }

  const whereSql = clauses.join(' AND ');
  const totalRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM invoices i
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       WHERE ${whereSql}`
    )
    .get(...params) as { cnt: number };
  const total = Number(totalRow?.cnt || 0);

  const sortColMap: Record<string, string> = {
    invoice_number: 'i.invoice_number',
    invoice_date: 'i.invoice_date',
    gross_invoice_amount_paise: 'i.gross_invoice_amount_paise',
    net_payable_paise: 'i.net_payable_paise',
    remaining_balance_paise: 'i.remaining_balance_paise',
  };
  const sortExpr = sortColMap[options.sortBy || ''] || 'i.invoice_date';
  const sortDir = options.sortDir === 'asc' ? 'ASC' : 'DESC';

  const pageSize = Math.min(200, Math.max(1, Math.trunc(options.pageSize || 25)));
  const page = Math.max(1, Math.trunc(options.page || 1));
  const offset = (page - 1) * pageSize;

  const invoices = db
    .prepare(
      `SELECT i.*, c.name AS client_name, c.pan AS client_pan, c.gstin AS client_gstin,
              itd.supply_type, itd.cgst_paise, itd.sgst_paise, itd.igst_paise,
              itds.tds_section, itds.rate_bps AS tds_rate_bps, itds.deduction_mode AS tds_deduction_mode
       FROM invoices i
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       LEFT JOIN invoice_tax_details itd ON itd.invoice_id = i.id AND itd.business_id = i.business_id
       LEFT JOIN invoice_tds_details itds ON itds.invoice_id = i.id AND itds.business_id = i.business_id
       WHERE ${whereSql}
       ORDER BY ${sortExpr} ${sortDir}, i.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as unknown as InvoiceSummaryQueryRow[];

  return { invoices, total, page, pageSize };
}

export function listInvoicesByBusiness(
  db: DatabaseSync,
  businessId: number
): InvoiceSummaryQueryRow[] {
  return db
    .prepare(
      `SELECT i.*, c.name AS client_name, c.pan AS client_pan, c.gstin AS client_gstin,
              itd.supply_type, itd.cgst_paise, itd.sgst_paise, itd.igst_paise,
              itds.tds_section, itds.rate_bps AS tds_rate_bps, itds.deduction_mode AS tds_deduction_mode
       FROM invoices i
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       LEFT JOIN invoice_tax_details itd ON itd.invoice_id = i.id AND itd.business_id = i.business_id
       LEFT JOIN invoice_tds_details itds ON itds.invoice_id = i.id AND itds.business_id = i.business_id
       WHERE i.business_id = ?
       ORDER BY i.invoice_date DESC, i.id DESC`
    )
    .all(businessId) as unknown as InvoiceSummaryQueryRow[];
}

export function findInvoiceById(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): InvoiceRow | undefined {
  return db
    .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
    .get(invoiceId, businessId) as InvoiceRow | undefined;
}

export function findInvoiceWithClient(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): InvoiceDetailHeaderRow | undefined {
  return db
    .prepare(
      `SELECT i.*, c.name AS client_name, c.pan AS client_pan, c.gstin AS client_gstin,
              c.billing_address AS client_address
       FROM invoices i
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as InvoiceDetailHeaderRow | undefined;
}

export function getInvoiceRevisions(db: DatabaseSync, businessId: number, invoiceId: number) {
  const rows = db
    .prepare(
      `SELECT id, revision_number, revision_reason, revised_by, snapshot_json, created_at
       FROM invoice_revisions
       WHERE invoice_id = ? AND business_id = ?
       ORDER BY revision_number DESC, id DESC`
    )
    .all(invoiceId, businessId) as unknown as InvoiceRevisionRow[];

  return rows.map((r) => {
    let snapshot: unknown;
    try {
      snapshot = JSON.parse(r.snapshot_json);
    } catch {
      snapshot = null;
    }
    return {
      id: r.id,
      revision_number: r.revision_number,
      revision_reason: r.revision_reason,
      revised_by: r.revised_by,
      created_at: r.created_at,
      snapshot,
    };
  });
}

export function captureInvoiceSnapshot(db: DatabaseSync, businessId: number, invoiceId: number) {
  const invoice = findInvoiceById(db, businessId, invoiceId);
  if (!invoice) return null;
  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND business_id = ? ORDER BY id ASC')
    .all(invoiceId, businessId) as unknown as InvoiceItemRow[];
  const taxDetails = db
    .prepare('SELECT * FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as InvoiceTaxDetailRow | undefined;
  const tdsDetails = db
    .prepare('SELECT * FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as InvoiceTdsDetailRow | undefined;
  return { invoice, items, taxDetails, tdsDetails };
}

export function getInvoiceDetailRecords(db: DatabaseSync, businessId: number, invoiceId: number) {
  const invoice = findInvoiceWithClient(db, businessId, invoiceId);
  if (!invoice) return null;

  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND business_id = ? ORDER BY id ASC')
    .all(invoiceId, businessId) as unknown as InvoiceItemRow[];
  const taxDetails = db
    .prepare('SELECT * FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as InvoiceTaxDetailRow | undefined;
  const tdsDetails = db
    .prepare('SELECT * FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as InvoiceTdsDetailRow | undefined;
  const payments = db
    .prepare(
      `SELECT p.*, pa.allocated_paise, ba.bank_name, ba.account_number_last4
       FROM payment_allocations pa
       JOIN payments p ON p.id = pa.payment_id AND p.business_id = pa.business_id
       LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id AND ba.business_id = p.business_id
       WHERE pa.invoice_id = ? AND pa.business_id = ?
       ORDER BY p.payment_date DESC, p.id DESC`
    )
    .all(invoiceId, businessId) as unknown as InvoicePaymentJoinedRow[];
  const bankRow = invoice.bank_account_id
    ? (db
        .prepare('SELECT * FROM bank_accounts WHERE id = ? AND business_id = ?')
        .get(invoice.bank_account_id, businessId) as BankAccountRow | undefined)
    : undefined;

  const originalInvoice = invoice.original_invoice_id
    ? (db
        .prepare(
          'SELECT id, invoice_number, invoice_date, document_type, status, gross_invoice_amount_paise FROM invoices WHERE id = ? AND business_id = ?'
        )
        .get(invoice.original_invoice_id, businessId) as Record<string, unknown> | undefined)
    : undefined;
  const linkedNotes = db
    .prepare(
      `SELECT id, invoice_number, invoice_date, document_type, status, gross_invoice_amount_paise, net_payable_paise
       FROM invoices
       WHERE business_id = ? AND original_invoice_id = ? AND status != 'CANCELLED'
       ORDER BY id ASC`
    )
    .all(businessId, invoiceId) as Array<Record<string, unknown>>;

  return {
    invoice,
    items,
    taxDetails,
    tdsDetails,
    payments,
    bankRow,
    originalInvoice: originalInvoice ?? null,
    linkedNotes,
  };
}

export function resolveInvoiceParties(
  db: DatabaseSync,
  businessId: number,
  data: InvoicePartyInput
): { client: ClientRow; bankAccountId: number | null; templateId: number | null } {
  const client = db
    .prepare('SELECT * FROM clients WHERE id = ? AND business_id = ?')
    .get(data.clientId, businessId) as ClientRow | undefined;
  if (!client) {
    throw notFound('Client not found for this business');
  }

  let bankAccountId = data.bankAccountId ?? client.preferred_bank_account_id ?? null;
  if (bankAccountId) {
    const bank = db
      .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ? AND is_active = 1')
      .get(bankAccountId, businessId);
    if (!bank) {
      throw badRequest('Selected bank account does not belong to this business');
    }
  } else {
    const defBank = db
      .prepare(
        'SELECT id FROM bank_accounts WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1'
      )
      .get(businessId) as IdRow | undefined;
    bankAccountId = defBank?.id ?? null;
  }

  let templateId = data.templateId ?? null;
  if (templateId) {
    const tmpl = db
      .prepare('SELECT id FROM invoice_templates WHERE id = ? AND business_id = ?')
      .get(templateId, businessId);
    if (!tmpl) {
      throw badRequest('Template does not belong to this business');
    }
  } else {
    const defTmpl = db
      .prepare(
        'SELECT id FROM invoice_templates WHERE business_id = ? ORDER BY is_default DESC, id ASC LIMIT 1'
      )
      .get(businessId) as IdRow | undefined;
    templateId = defTmpl?.id ?? null;
  }

  return { client, bankAccountId, templateId };
}

const GST_RULE_46_REGEX = /^[A-Za-z0-9-/]+$/;

export function validateGstRule46InvoiceNumber(rawNumber: string, field = 'invoiceNumber'): string {
  const trimmed = rawNumber.trim();
  if (!trimmed || trimmed.length > 16 || !GST_RULE_46_REGEX.test(trimmed)) {
    throw badRequest(
      `Invoice number "${trimmed}" violates GST Rule 46(b): max 16 characters, letters, digits, hyphen (-), and slash (/) only.`,
      'VALIDATION_ERROR',
      [
        {
          field,
          message:
            'GST Rule 46(b): must be 1–16 characters using only A–Z, 0–9, hyphen (-), or slash (/).',
        },
      ]
    );
  }
  return trimmed;
}

export function getLatestIssuedInvoiceDate(
  db: DatabaseSync,
  businessId: number,
  excludeInvoiceId?: number
): string | null {
  const row = excludeInvoiceId
    ? (db
        .prepare(
          `SELECT MAX(invoice_date) AS max_date
           FROM invoices
           WHERE business_id = ? AND id != ? AND status NOT IN ('DRAFT', 'CANCELLED')`
        )
        .get(businessId, excludeInvoiceId) as { max_date: string | null } | undefined)
    : (db
        .prepare(
          `SELECT MAX(invoice_date) AS max_date
           FROM invoices
           WHERE business_id = ? AND status NOT IN ('DRAFT', 'CANCELLED')`
        )
        .get(businessId) as { max_date: string | null } | undefined);
  return row?.max_date ?? null;
}

export function allocateInvoiceNumber(
  db: DatabaseSync,
  businessId: number,
  financialYear: string,
  isDraft: boolean,
  manualNumber?: string | null,
  documentType: InvoiceDocumentType = 'INVOICE'
): string {
  const existsStmt = db.prepare(
    'SELECT 1 FROM invoices WHERE business_id = ? AND invoice_number = ?'
  );
  const trimmedManual = manualNumber?.trim();
  if (trimmedManual) {
    const validated = isDraft ? trimmedManual : validateGstRule46InvoiceNumber(trimmedManual);
    if (existsStmt.get(businessId, validated)) {
      throw conflict(`Invoice number "${validated}" already exists for this business.`);
    }
    return validated;
  }

  if (isDraft) {
    const draftPrefix =
      documentType === 'CREDIT_NOTE'
        ? 'DRAFT-CN'
        : documentType === 'DEBIT_NOTE'
          ? 'DRAFT-DN'
          : 'DRAFT';
    let draftSeq = 1;
    let candidate = `${draftPrefix}-${financialYear}-${String(draftSeq).padStart(4, '0')}`;
    while (existsStmt.get(businessId, candidate)) {
      draftSeq += 1;
      candidate = `${draftPrefix}-${financialYear}-${String(draftSeq).padStart(4, '0')}`;
    }
    return candidate;
  }

  if (documentType === 'CREDIT_NOTE' || documentType === 'DEBIT_NOTE') {
    const notePrefix = documentType === 'CREDIT_NOTE' ? 'CN' : 'DN';
    let noteSeq = 1;
    let candidate = `${notePrefix}-${financialYear}-${String(noteSeq).padStart(4, '0')}`;
    while (existsStmt.get(businessId, candidate)) {
      noteSeq += 1;
      candidate = `${notePrefix}-${financialYear}-${String(noteSeq).padStart(4, '0')}`;
    }
    validateGstRule46InvoiceNumber(candidate, 'invoiceNumber');
    return candidate;
  }

  const bizMeta = db
    .prepare('SELECT invoice_prefix, next_invoice_seq, seq_padding FROM businesses WHERE id = ?')
    .get(businessId) as
    | {
        invoice_prefix: string;
        next_invoice_seq: number;
        seq_padding: number;
      }
    | undefined;
  const prefix = bizMeta?.invoice_prefix || 'INV';
  const pad = bizMeta?.seq_padding || 4;
  let seqNum = Math.max(1, bizMeta?.next_invoice_seq || 1);
  let invoiceNumber = `${prefix}-${financialYear}-${String(seqNum).padStart(pad, '0')}`;
  while (existsStmt.get(businessId, invoiceNumber)) {
    seqNum += 1;
    invoiceNumber = `${prefix}-${financialYear}-${String(seqNum).padStart(pad, '0')}`;
  }
  validateGstRule46InvoiceNumber(invoiceNumber, 'invoiceNumber');
  db.prepare('UPDATE businesses SET next_invoice_seq = ? WHERE id = ?').run(seqNum + 1, businessId);
  return invoiceNumber;
}

export function syncInvoiceDerivedRecords(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  client: ClientRow,
  invoiceDate: string,
  calc: ReturnType<typeof calculateInvoiceFinancials>,
  replaceExisting: boolean,
  skipTdsLedger = false
): void {
  if (replaceExisting) {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ? AND business_id = ?').run(
      invoiceId,
      businessId
    );
    db.prepare('DELETE FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?').run(
      invoiceId,
      businessId
    );
    db.prepare('DELETE FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?').run(
      invoiceId,
      businessId
    );
  }

  const insertItem = db.prepare(
    `INSERT INTO invoice_items (
      business_id, invoice_id, service_id, item_kind, description, item_date, sub_items_json, sac_code, quantity_milli,
      unit_price_paise, discount_paise, pricing_mode, gst_taxability, gst_rate_id,
      gst_rate_bps, service_value_paise, taxable_value_paise, cgst_paise, sgst_paise,
      igst_paise, total_gst_paise, line_total_paise
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const item of calc.items) {
    insertItem.run(
      businessId,
      invoiceId,
      item.serviceId,
      item.itemKind,
      item.description,
      item.itemDate,
      item.subItems.length > 0 ? JSON.stringify(item.subItems) : null,
      item.sacCode,
      item.quantityMilli,
      item.unitPricePaise,
      item.lineDiscountPaise + item.allocatedInvoiceDiscountPaise,
      item.pricingMode,
      item.gstTaxability,
      item.gstRateId,
      item.gstRateBps,
      item.serviceValuePaise,
      item.taxableValuePaise,
      item.cgstPaise,
      item.sgstPaise,
      item.igstPaise,
      item.totalGstPaise,
      item.lineTotalPaise
    );
  }

  db.prepare(
    `INSERT INTO invoice_tax_details (
      business_id, invoice_id, gst_enabled, gstin, registration_type,
      business_state_code, business_state_name, place_of_supply_state_code,
      place_of_supply_state_name, supply_type, auto_determined_supply_type,
      is_supply_type_overridden, reverse_charge, override_reason, authorized_by, pricing_mode,
      taxable_amount_paise, cgst_paise, sgst_paise, igst_paise, total_gst_paise,
      rounding_adjustment_paise, gross_invoice_amount_paise, tax_breakdown_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    businessId,
    invoiceId,
    calc.gstEnabled ? 1 : 0,
    calc.gstin,
    calc.registrationType,
    calc.businessStateCode,
    calc.businessStateName,
    calc.placeOfSupplyStateCode,
    calc.placeOfSupplyStateName,
    calc.supplyType,
    calc.autoDeterminedSupplyType,
    calc.isSupplyTypeOverridden ? 1 : 0,
    calc.reverseCharge ? 1 : 0,
    calc.supplyTypeOverrideReason,
    calc.supplyTypeAuthorizedBy,
    calc.pricingMode,
    calc.taxableValuePaise,
    calc.cgstPaise,
    calc.sgstPaise,
    calc.igstPaise,
    calc.gstAmountPaise,
    calc.roundingAdjustmentPaise,
    calc.grossInvoiceAmountPaise,
    JSON.stringify(calc.rateBreakdown)
  );

  db.prepare(
    `INSERT INTO invoice_tds_details (
      business_id, invoice_id, tds_applicable, tds_rule_id, tds_name, tds_section,
      deduction_mode, rate_bps, threshold_paise, threshold_exceeded,
      deduction_base_paise, custom_base_paise, tds_amount_paise, net_payable_paise,
      is_overridden, override_reason, authorized_by, financial_year
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    businessId,
    invoiceId,
    calc.tds.tdsApplicable ? 1 : 0,
    calc.tds.tdsRuleId,
    calc.tds.tdsName,
    calc.tds.tdsSection,
    calc.tds.deductionMode,
    calc.tds.rateBps,
    calc.tds.thresholdPaise,
    calc.tds.thresholdExceeded ? 1 : 0,
    calc.tds.deductionBasePaise,
    calc.tds.customBasePaise,
    calc.tds.tdsAmountPaise,
    calc.netPayablePaise,
    calc.tds.isOverridden ? 1 : 0,
    calc.tds.overrideReason,
    calc.tds.authorizedBy,
    calc.financialYear
  );

  const existingTdsTx = db
    .prepare(
      'SELECT id, deducted_amount_paise, certificate_id, reconciliation_status FROM tds_transactions WHERE invoice_id = ? AND business_id = ?'
    )
    .get(invoiceId, businessId) as
    | {
        id: number;
        deducted_amount_paise: number;
        certificate_id: number | null;
        reconciliation_status: string;
      }
    | undefined;

  if (!skipTdsLedger && calc.tds.tdsApplicable && calc.tds.tdsAmountPaise > 0) {
    if (existingTdsTx) {
      const nextReconcileStatus =
        existingTdsTx.deducted_amount_paise !== calc.tds.tdsAmountPaise &&
        existingTdsTx.reconciliation_status === 'RECONCILED' &&
        !existingTdsTx.certificate_id
          ? 'PENDING'
          : existingTdsTx.reconciliation_status;
      db.prepare(
        `UPDATE tds_transactions
         SET client_id = ?, tds_rule_id = ?, tds_section = ?, tds_rate_bps = ?,
             deduction_base_paise = ?, deducted_amount_paise = ?, deduction_date = ?,
             financial_year = ?, client_pan = ?, reconciliation_status = ?, updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      ).run(
        client.id,
        calc.tds.tdsRuleId,
        calc.tds.tdsSection || 'CUSTOM',
        calc.tds.rateBps,
        calc.tds.deductionBasePaise,
        calc.tds.tdsAmountPaise,
        invoiceDate,
        calc.financialYear,
        client.pan ?? null,
        nextReconcileStatus,
        existingTdsTx.id,
        businessId
      );
    } else {
      db.prepare(
        `INSERT INTO tds_transactions (
          business_id, client_id, invoice_id, tds_rule_id, tds_section, tds_rate_bps,
          deduction_base_paise, deducted_amount_paise, deduction_date, financial_year,
          client_pan, form_16a_received, reconciliation_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PENDING')`
      ).run(
        businessId,
        client.id,
        invoiceId,
        calc.tds.tdsRuleId,
        calc.tds.tdsSection || 'CUSTOM',
        calc.tds.rateBps,
        calc.tds.deductionBasePaise,
        calc.tds.tdsAmountPaise,
        invoiceDate,
        calc.financialYear,
        client.pan ?? null
      );
    }
  } else if (existingTdsTx) {
    db.prepare('DELETE FROM tds_transactions WHERE id = ? AND business_id = ?').run(
      existingTdsTx.id,
      businessId
    );
  }
}
