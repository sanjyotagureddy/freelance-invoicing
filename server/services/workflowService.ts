import type { DatabaseSync } from 'node:sqlite';
import type {
  QuoteDTO,
  QuoteStatus,
  QuoteType,
  RecurringFrequency,
  RecurringInvoiceDTO,
} from '../../shared/types.js';
import { logAudit, withTransaction } from '../db/database.js';
import { calculateInvoiceFinancials } from '../engine/calculator.js';
import { assertBusinessExists, resolveInvoiceParties } from '../repositories/invoiceRepository.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { generatePreviewInvoicePdfBuffer } from './invoicePdf.js';
import { createInvoice, type InvoiceRequestInput } from './invoiceService.js';

export interface QuoteCreateInput extends Omit<InvoiceRequestInput, 'status' | 'documentType'> {
  quoteType: QuoteType;
  quoteNumber?: string;
  validUntil?: string | null;
  status?: 'DRAFT' | 'SENT';
}

export interface RecurringCreateInput extends Omit<
  InvoiceRequestInput,
  'status' | 'documentType' | 'invoiceNumber' | 'invoiceDate'
> {
  title: string;
  frequency: RecurringFrequency;
  startDate: string;
  endDate?: string | null;
  dueDays?: number;
  autoIssue?: boolean;
}

export interface RecurringUpdatePatch {
  title?: string;
  frequency?: RecurringFrequency;
  nextRunDate?: string;
  endDate?: string | null;
  dueDays?: number;
  autoIssue?: boolean;
  isActive?: boolean;
}

function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function addMonthsClampedIso(iso: string, monthsToAdd: number): string {
  const [yStr, mStr, dStr] = iso.slice(0, 10).split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);
  const targetFirst = new Date(Date.UTC(y, m + monthsToAdd, 1));
  const lastDay = new Date(
    Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const finalDay = Math.min(d, lastDay);
  return new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), finalDay))
    .toISOString()
    .slice(0, 10);
}

export function computeNextRunDate(currentIso: string, frequency: RecurringFrequency): string {
  if (frequency === 'WEEKLY') return addDaysIso(currentIso, 7);
  if (frequency === 'MONTHLY') return addMonthsClampedIso(currentIso, 1);
  if (frequency === 'QUARTERLY') return addMonthsClampedIso(currentIso, 3);
  return addMonthsClampedIso(currentIso, 12);
}

function allocateQuoteNumber(
  db: DatabaseSync,
  businessId: number,
  financialYear: string,
  quoteType: QuoteType,
  manualNumber?: string | null
): string {
  const existsStmt = db.prepare('SELECT 1 FROM quotes WHERE business_id = ? AND quote_number = ?');
  const trimmed = manualNumber?.trim();
  if (trimmed) {
    if (existsStmt.get(businessId, trimmed)) {
      throw conflict(`Quote/Proforma number "${trimmed}" already exists for this business.`);
    }
    return trimmed;
  }
  const prefix = quoteType === 'ESTIMATE' ? 'EST' : quoteType === 'PROFORMA' ? 'PI' : 'QT';
  let seq = 1;
  let candidate = `${prefix}-${financialYear}-${String(seq).padStart(4, '0')}`;
  while (existsStmt.get(businessId, candidate)) {
    seq += 1;
    candidate = `${prefix}-${financialYear}-${String(seq).padStart(4, '0')}`;
  }
  return candidate;
}

export function listQuotes(db: DatabaseSync, businessId: number): QuoteDTO[] {
  assertBusinessExists(db, businessId);
  return db
    .prepare(
      `SELECT q.*, c.name AS client_name, inv.invoice_number AS converted_invoice_number
       FROM quotes q
       JOIN clients c ON c.id = q.client_id AND c.business_id = q.business_id
       LEFT JOIN invoices inv ON inv.id = q.converted_invoice_id AND inv.business_id = q.business_id
       WHERE q.business_id = ?
       ORDER BY q.quote_date DESC, q.id DESC`
    )
    .all(businessId) as unknown as QuoteDTO[];
}

export function createQuote(
  db: DatabaseSync,
  businessId: number,
  input: QuoteCreateInput,
  actorUsername: string
): QuoteDTO {
  assertBusinessExists(db, businessId);
  const { bankAccountId, templateId } = resolveInvoiceParties(db, businessId, {
    clientId: input.clientId,
    bankAccountId: input.bankAccountId,
    templateId: input.templateId,
  });

  const calc = calculateInvoiceFinancials(db, {
    businessId,
    clientId: input.clientId,
    invoiceDate: input.invoiceDate,
    placeOfSupplyStateCode: input.placeOfSupplyStateCode,
    supplyTypeOverride: input.supplyTypeOverride,
    supplyTypeOverrideReason: input.supplyTypeOverrideReason,
    supplyTypeAuthorizedBy: input.supplyTypeAuthorizedBy,
    pricingMode: input.pricingMode,
    roundingMode: input.roundingMode,
    discountType: input.discountType,
    discountValue: input.discountValue,
    items: input.items,
    tds: input.tds,
    reverseCharge: input.reverseCharge,
    lutArn: input.lutArn,
  });

  const payloadSnapshot: Omit<InvoiceRequestInput, 'status' | 'invoiceNumber'> = {
    clientId: input.clientId,
    templateId,
    bankAccountId,
    invoiceDate: input.invoiceDate,
    dueDate: input.dueDate ?? null,
    billingPeriodFrom: input.billingPeriodFrom ?? null,
    billingPeriodTo: input.billingPeriodTo ?? null,
    durationMonths: input.durationMonths ?? null,
    billingPeriodLabel: input.billingPeriodLabel ?? null,
    documentType: 'INVOICE',
    reverseCharge: input.reverseCharge,
    isPureAgentReimbursement: input.isPureAgentReimbursement,
    lutArn: input.lutArn ?? null,
    placeOfSupplyStateCode: calc.placeOfSupplyStateCode,
    supplyTypeOverride: input.supplyTypeOverride ?? null,
    supplyTypeOverrideReason: input.supplyTypeOverrideReason ?? null,
    supplyTypeAuthorizedBy: input.supplyTypeAuthorizedBy ?? null,
    pricingMode: calc.pricingMode,
    roundingMode: calc.roundingMode,
    discountType: input.discountType,
    discountValue: input.discountValue,
    items: input.items,
    tds: input.tds,
    notes: input.notes ?? null,
  };

  return withTransaction(db, () => {
    const quoteNumber = allocateQuoteNumber(
      db,
      businessId,
      calc.financialYear,
      input.quoteType,
      input.quoteNumber
    );
    const info = db
      .prepare(
        `INSERT INTO quotes (
          business_id, client_id, template_id, bank_account_id, quote_number, quote_type,
          status, quote_date, valid_until, place_of_supply_state_code, place_of_supply_state_name,
          taxable_value_paise, gst_amount_paise, gross_amount_paise, tds_amount_paise,
          net_payable_paise, payload_json, notes
        ) VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        businessId,
        input.clientId,
        templateId,
        bankAccountId,
        quoteNumber,
        input.quoteType,
        input.invoiceDate,
        input.validUntil ?? input.dueDate ?? null,
        calc.placeOfSupplyStateCode,
        calc.placeOfSupplyStateName,
        calc.taxableValuePaise,
        calc.gstAmountPaise,
        calc.grossInvoiceAmountPaise,
        calc.tdsDeductionPaise,
        calc.netPayablePaise,
        JSON.stringify(payloadSnapshot),
        input.notes ?? null
      );

    const quoteId = Number(info.lastInsertRowid);
    if (input.status === 'SENT') {
      db.prepare("UPDATE quotes SET status = 'SENT' WHERE id = ? AND business_id = ?").run(
        quoteId,
        businessId
      );
    }
    logAudit(db, {
      businessId,
      entityType: 'quote',
      entityId: quoteId,
      action: 'CREATE',
      changedBy: actorUsername,
      newValues: { quoteNumber, quoteType: input.quoteType, gross: calc.grossInvoiceAmountPaise },
    });

    return db
      .prepare(
        `SELECT q.*, c.name AS client_name, NULL AS converted_invoice_number
         FROM quotes q
         JOIN clients c ON c.id = q.client_id AND c.business_id = q.business_id
         WHERE q.id = ? AND q.business_id = ?`
      )
      .get(quoteId, businessId) as unknown as QuoteDTO;
  });
}

export function updateQuoteStatus(
  db: DatabaseSync,
  businessId: number,
  quoteId: number,
  status: Exclude<QuoteStatus, 'CONVERTED'>,
  actorUsername: string
): QuoteDTO {
  assertBusinessExists(db, businessId);
  const existing = db
    .prepare('SELECT * FROM quotes WHERE id = ? AND business_id = ?')
    .get(quoteId, businessId) as unknown as QuoteDTO | undefined;
  if (!existing) throw notFound('Quote / Proforma not found');
  if (existing.status === 'CONVERTED') {
    throw badRequest('Converted quotes cannot change status.');
  }

  db.prepare(
    "UPDATE quotes SET status = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?"
  ).run(status, quoteId, businessId);

  logAudit(db, {
    businessId,
    entityType: 'quote',
    entityId: quoteId,
    action: 'UPDATE_STATUS',
    changedBy: actorUsername,
    oldValues: { status: existing.status },
    newValues: { status },
  });

  return db
    .prepare(
      `SELECT q.*, c.name AS client_name, inv.invoice_number AS converted_invoice_number
       FROM quotes q
       JOIN clients c ON c.id = q.client_id AND c.business_id = q.business_id
       LEFT JOIN invoices inv ON inv.id = q.converted_invoice_id AND inv.business_id = q.business_id
       WHERE q.id = ? AND q.business_id = ?`
    )
    .get(quoteId, businessId) as unknown as QuoteDTO;
}

export function deleteQuote(
  db: DatabaseSync,
  businessId: number,
  quoteId: number,
  actorUsername: string
): void {
  assertBusinessExists(db, businessId);
  const existing = db
    .prepare('SELECT * FROM quotes WHERE id = ? AND business_id = ?')
    .get(quoteId, businessId) as unknown as QuoteDTO | undefined;
  if (!existing) throw notFound('Quote / Proforma not found');
  if (existing.status === 'CONVERTED') {
    throw badRequest('Converted quotes cannot be deleted because an invoice references them.');
  }

  db.prepare('DELETE FROM quotes WHERE id = ? AND business_id = ?').run(quoteId, businessId);
  logAudit(db, {
    businessId,
    entityType: 'quote',
    entityId: quoteId,
    action: 'DELETE',
    changedBy: actorUsername,
    oldValues: { quoteNumber: existing.quote_number },
  });
}

export function convertQuoteToInvoice(
  db: DatabaseSync,
  businessId: number,
  quoteId: number,
  opts: { invoiceDate?: string; dueDate?: string | null; status?: 'DRAFT' | 'ISSUED' },
  actorUsername: string
) {
  assertBusinessExists(db, businessId);
  const existing = db
    .prepare('SELECT * FROM quotes WHERE id = ? AND business_id = ?')
    .get(quoteId, businessId) as unknown as QuoteDTO | undefined;
  if (!existing) throw notFound('Quote / Proforma not found');
  if (existing.status === 'CONVERTED' || existing.converted_invoice_id) {
    throw conflict('This quote/proforma has already been converted into an invoice.');
  }
  if (existing.status === 'DECLINED') {
    throw badRequest('Declined quotes cannot be converted directly.');
  }

  const stored = JSON.parse(existing.payload_json) as Omit<InvoiceRequestInput, 'status'>;
  const targetInvoiceDate = opts.invoiceDate || new Date().toISOString().slice(0, 10);
  const targetStatus = opts.status === 'ISSUED' ? 'ISSUED' : 'DRAFT';

  return withTransaction(db, () => {
    const created = createInvoice(
      db,
      businessId,
      {
        ...stored,
        invoiceDate: targetInvoiceDate,
        dueDate: opts.dueDate !== undefined ? opts.dueDate : stored.dueDate,
        status: targetStatus,
        documentType: 'INVOICE',
        invoiceNumber: undefined,
      },
      actorUsername
    );

    db.prepare(
      `UPDATE quotes
       SET status = 'CONVERTED', converted_invoice_id = ?, converted_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND business_id = ?`
    ).run(created.invoice.id, quoteId, businessId);

    logAudit(db, {
      businessId,
      entityType: 'quote',
      entityId: quoteId,
      action: 'CONVERT_TO_INVOICE',
      changedBy: actorUsername,
      newValues: {
        quoteNumber: existing.quote_number,
        invoiceId: created.invoice.id,
        invoiceNumber: created.invoice.invoice_number,
        invoiceStatus: targetStatus,
      },
    });

    const quote = db
      .prepare(
        `SELECT q.*, c.name AS client_name, inv.invoice_number AS converted_invoice_number
         FROM quotes q
         JOIN clients c ON c.id = q.client_id AND c.business_id = q.business_id
         LEFT JOIN invoices inv ON inv.id = q.converted_invoice_id AND inv.business_id = q.business_id
         WHERE q.id = ? AND q.business_id = ?`
      )
      .get(quoteId, businessId) as unknown as QuoteDTO;

    return { quote, invoice: created.invoice };
  });
}

export function generateQuotePdfBuffer(
  db: DatabaseSync,
  businessId: number,
  quoteId: number,
  options?: { printerFriendly?: boolean }
) {
  assertBusinessExists(db, businessId);
  const quote = db
    .prepare('SELECT * FROM quotes WHERE id = ? AND business_id = ?')
    .get(quoteId, businessId) as unknown as QuoteDTO | undefined;
  if (!quote) throw notFound('Quote / Proforma not found');

  const stored = JSON.parse(quote.payload_json) as Omit<InvoiceRequestInput, 'status'>;
  const heading =
    quote.quote_type === 'ESTIMATE'
      ? 'ESTIMATE'
      : quote.quote_type === 'PROFORMA'
        ? 'PROFORMA INVOICE'
        : 'QUOTATION';
  const numLabel =
    quote.quote_type === 'ESTIMATE'
      ? 'Estimate No:'
      : quote.quote_type === 'PROFORMA'
        ? 'Proforma No:'
        : 'Quote No:';

  return generatePreviewInvoicePdfBuffer(
    db,
    businessId,
    {
      clientId: quote.client_id,
      templateId: quote.template_id,
      bankAccountId: quote.bank_account_id,
      invoiceNumber: quote.quote_number,
      dueDate: quote.valid_until,
      statusOverride: quote.status,
      billingPeriodFrom: stored.billingPeriodFrom ?? null,
      billingPeriodTo: stored.billingPeriodTo ?? null,
      durationMonths: stored.durationMonths ?? null,
      billingPeriodLabel: stored.billingPeriodLabel ?? null,
      documentType: 'INVOICE',
      isPureAgentReimbursement: Boolean(stored.isPureAgentReimbursement),
      notes: quote.notes,
      calcInput: {
        businessId,
        clientId: quote.client_id,
        invoiceDate: quote.quote_date,
        placeOfSupplyStateCode: stored.placeOfSupplyStateCode,
        supplyTypeOverride: stored.supplyTypeOverride,
        supplyTypeOverrideReason: stored.supplyTypeOverrideReason,
        supplyTypeAuthorizedBy: stored.supplyTypeAuthorizedBy,
        pricingMode: stored.pricingMode,
        roundingMode: stored.roundingMode,
        discountType: stored.discountType,
        discountValue: stored.discountValue,
        items: stored.items,
        tds: stored.tds,
        reverseCharge: stored.reverseCharge,
        lutArn: stored.lutArn,
      },
    },
    {
      templateIdOverride: quote.template_id,
      printerFriendly: options?.printerFriendly,
      documentTitleOverride: heading,
      documentNumberLabelOverride: numLabel,
      documentDateLabelOverride: 'Date:',
      dueDateLabelOverride: 'Valid Until:',
    }
  );
}

export function listRecurringInvoices(db: DatabaseSync, businessId: number): RecurringInvoiceDTO[] {
  assertBusinessExists(db, businessId);
  return db
    .prepare(
      `SELECT r.*, c.name AS client_name
       FROM recurring_invoices r
       JOIN clients c ON c.id = r.client_id AND c.business_id = r.business_id
       WHERE r.business_id = ?
       ORDER BY r.is_active DESC, r.next_run_date ASC, r.id DESC`
    )
    .all(businessId) as unknown as RecurringInvoiceDTO[];
}

export function createRecurringInvoice(
  db: DatabaseSync,
  businessId: number,
  input: RecurringCreateInput,
  actorUsername: string
): RecurringInvoiceDTO {
  assertBusinessExists(db, businessId);
  const { bankAccountId, templateId } = resolveInvoiceParties(db, businessId, {
    clientId: input.clientId,
    bankAccountId: input.bankAccountId,
    templateId: input.templateId,
  });

  const calc = calculateInvoiceFinancials(db, {
    businessId,
    clientId: input.clientId,
    invoiceDate: input.startDate,
    placeOfSupplyStateCode: input.placeOfSupplyStateCode,
    supplyTypeOverride: input.supplyTypeOverride,
    supplyTypeOverrideReason: input.supplyTypeOverrideReason,
    supplyTypeAuthorizedBy: input.supplyTypeAuthorizedBy,
    pricingMode: input.pricingMode,
    roundingMode: input.roundingMode,
    discountType: input.discountType,
    discountValue: input.discountValue,
    items: input.items,
    tds: input.tds,
    reverseCharge: input.reverseCharge,
    lutArn: input.lutArn,
  });

  const payloadSnapshot: Omit<InvoiceRequestInput, 'status' | 'invoiceDate' | 'invoiceNumber'> = {
    clientId: input.clientId,
    templateId,
    bankAccountId,
    dueDate: null,
    billingPeriodFrom: null,
    billingPeriodTo: null,
    durationMonths: input.durationMonths ?? null,
    billingPeriodLabel: input.billingPeriodLabel ?? null,
    documentType: 'INVOICE',
    reverseCharge: input.reverseCharge,
    isPureAgentReimbursement: input.isPureAgentReimbursement,
    lutArn: input.lutArn ?? null,
    placeOfSupplyStateCode: calc.placeOfSupplyStateCode,
    supplyTypeOverride: input.supplyTypeOverride ?? null,
    supplyTypeOverrideReason: input.supplyTypeOverrideReason ?? null,
    supplyTypeAuthorizedBy: input.supplyTypeAuthorizedBy ?? null,
    pricingMode: calc.pricingMode,
    roundingMode: calc.roundingMode,
    discountType: input.discountType,
    discountValue: input.discountValue,
    items: input.items,
    tds: input.tds,
    notes: input.notes ?? null,
  };

  const info = db
    .prepare(
      `INSERT INTO recurring_invoices (
        business_id, client_id, template_id, bank_account_id, title, frequency,
        start_date, next_run_date, end_date, due_days, auto_issue,
        payload_json, estimated_gross_paise, notes, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run(
      businessId,
      input.clientId,
      templateId,
      bankAccountId,
      input.title.trim(),
      input.frequency,
      input.startDate,
      input.startDate,
      input.endDate ?? null,
      Math.max(0, Math.min(365, Math.trunc(input.dueDays ?? 15))),
      input.autoIssue ? 1 : 0,
      JSON.stringify(payloadSnapshot),
      calc.grossInvoiceAmountPaise,
      input.notes ?? null
    );

  const recurringId = Number(info.lastInsertRowid);
  logAudit(db, {
    businessId,
    entityType: 'recurring_invoice',
    entityId: recurringId,
    action: 'CREATE',
    changedBy: actorUsername,
    newValues: { title: input.title, frequency: input.frequency, startDate: input.startDate },
  });

  return db
    .prepare(
      `SELECT r.*, c.name AS client_name
       FROM recurring_invoices r
       JOIN clients c ON c.id = r.client_id AND c.business_id = r.business_id
       WHERE r.id = ? AND r.business_id = ?`
    )
    .get(recurringId, businessId) as unknown as RecurringInvoiceDTO;
}

export function updateRecurringInvoice(
  db: DatabaseSync,
  businessId: number,
  recurringId: number,
  patch: RecurringUpdatePatch,
  actorUsername: string
): RecurringInvoiceDTO {
  assertBusinessExists(db, businessId);
  const existing = db
    .prepare('SELECT * FROM recurring_invoices WHERE id = ? AND business_id = ?')
    .get(recurringId, businessId) as unknown as RecurringInvoiceDTO | undefined;
  if (!existing) throw notFound('Recurring invoice schedule not found');

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  const nextFrequency = patch.frequency ?? existing.frequency;
  const nextRunDate = patch.nextRunDate ?? existing.next_run_date;
  const nextEndDate = patch.endDate !== undefined ? patch.endDate : existing.end_date;
  const nextDueDays =
    patch.dueDays !== undefined
      ? Math.max(0, Math.min(365, Math.trunc(patch.dueDays)))
      : existing.due_days;
  const nextAutoIssue =
    patch.autoIssue !== undefined ? (patch.autoIssue ? 1 : 0) : existing.auto_issue;
  const nextActive = patch.isActive !== undefined ? (patch.isActive ? 1 : 0) : existing.is_active;

  db.prepare(
    `UPDATE recurring_invoices
     SET title = ?, frequency = ?, next_run_date = ?, end_date = ?, due_days = ?,
         auto_issue = ?, is_active = ?, updated_at = datetime('now')
     WHERE id = ? AND business_id = ?`
  ).run(
    nextTitle,
    nextFrequency,
    nextRunDate,
    nextEndDate,
    nextDueDays,
    nextAutoIssue,
    nextActive,
    recurringId,
    businessId
  );

  logAudit(db, {
    businessId,
    entityType: 'recurring_invoice',
    entityId: recurringId,
    action: 'UPDATE',
    changedBy: actorUsername,
    oldValues: { is_active: existing.is_active, next_run_date: existing.next_run_date },
    newValues: { is_active: nextActive, next_run_date: nextRunDate },
  });

  return db
    .prepare(
      `SELECT r.*, c.name AS client_name
       FROM recurring_invoices r
       JOIN clients c ON c.id = r.client_id AND c.business_id = r.business_id
       WHERE r.id = ? AND r.business_id = ?`
    )
    .get(recurringId, businessId) as unknown as RecurringInvoiceDTO;
}

export function deleteRecurringInvoice(
  db: DatabaseSync,
  businessId: number,
  recurringId: number,
  actorUsername: string
): void {
  assertBusinessExists(db, businessId);
  const existing = db
    .prepare('SELECT * FROM recurring_invoices WHERE id = ? AND business_id = ?')
    .get(recurringId, businessId) as unknown as RecurringInvoiceDTO | undefined;
  if (!existing) throw notFound('Recurring invoice schedule not found');

  db.prepare('DELETE FROM recurring_invoices WHERE id = ? AND business_id = ?').run(
    recurringId,
    businessId
  );
  logAudit(db, {
    businessId,
    entityType: 'recurring_invoice',
    entityId: recurringId,
    action: 'DELETE',
    changedBy: actorUsername,
    oldValues: { title: existing.title },
  });
}

export function runDueRecurringInvoices(
  db: DatabaseSync,
  businessId: number,
  actorUsername: string,
  referenceDateIso = new Date().toISOString().slice(0, 10)
): {
  generated: Array<{
    recurringId: number;
    title: string;
    invoiceId: number;
    invoiceNumber: string;
    runDate: string;
  }>;
  count: number;
} {
  assertBusinessExists(db, businessId);
  const dueSchedules = db
    .prepare(
      `SELECT * FROM recurring_invoices
       WHERE business_id = ? AND is_active = 1 AND next_run_date <= ?
       ORDER BY next_run_date ASC, id ASC`
    )
    .all(businessId, referenceDateIso) as unknown as RecurringInvoiceDTO[];

  if (dueSchedules.length === 0) {
    return { generated: [], count: 0 };
  }

  const generated: Array<{
    recurringId: number;
    title: string;
    invoiceId: number;
    invoiceNumber: string;
    runDate: string;
  }> = [];

  withTransaction(db, () => {
    for (const sched of dueSchedules) {
      const basePayload = JSON.parse(sched.payload_json) as Omit<
        InvoiceRequestInput,
        'status' | 'invoiceDate'
      >;
      let runDate = sched.next_run_date;
      let iterations = 0;
      let lastGeneratedDate = sched.last_run_date;
      let stoppedByEndDate = false;

      while (runDate <= referenceDateIso && iterations < 12) {
        if (sched.end_date && runDate > sched.end_date) {
          stoppedByEndDate = true;
          break;
        }
        const dueDate = sched.due_days > 0 ? addDaysIso(runDate, sched.due_days) : runDate;
        const created = createInvoice(
          db,
          businessId,
          {
            ...basePayload,
            invoiceDate: runDate,
            dueDate,
            status: sched.auto_issue === 1 ? 'ISSUED' : 'DRAFT',
            documentType: 'INVOICE',
            invoiceNumber: undefined,
            notes: basePayload.notes
              ? `${basePayload.notes}\nAuto-generated from recurring schedule: ${sched.title}`
              : `Auto-generated from recurring schedule: ${sched.title}`,
          },
          actorUsername
        );
        generated.push({
          recurringId: sched.id,
          title: sched.title,
          invoiceId: created.invoice.id,
          invoiceNumber: created.invoice.invoice_number,
          runDate,
        });
        lastGeneratedDate = runDate;
        runDate = computeNextRunDate(runDate, sched.frequency);
        iterations += 1;
      }

      const deactivate = stoppedByEndDate || (sched.end_date !== null && runDate > sched.end_date);
      db.prepare(
        `UPDATE recurring_invoices
         SET next_run_date = ?, last_run_date = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      ).run(runDate, lastGeneratedDate, deactivate ? 0 : 1, sched.id, businessId);
    }
  });

  return { generated, count: generated.length };
}
