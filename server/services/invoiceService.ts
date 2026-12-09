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
import type { InvoiceRow, PaymentMode, PaymentRow } from '../db/rowTypes.js';
import {
  getInvoiceAllocatedTotalPaise,
  recalculateInvoicePaymentStatus,
  recordClientPayment,
  reversePayment,
} from './paymentService.js';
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
  listInvoicesPaginated,
  resolveInvoiceParties,
  syncInvoiceDerivedRecords,
  type InvoiceListQueryOptions,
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
    documentType: data.documentType,
    originalInvoiceId: data.originalInvoiceId,
    reverseCharge: data.reverseCharge,
    lutArn: data.lutArn,
  };
}

function validateCreditNoteConstraints(
  db: DatabaseSync,
  businessId: number,
  orig: InvoiceRow,
  invoiceDate: string,
  placeOfSupplyStateCode: string,
  grossInvoiceAmountPaise: number,
  taxableValuePaise: number,
  excludeInvoiceId?: number
) {
  if (invoiceDate < orig.invoice_date) {
    throw badRequest(
      `Credit Note date (${invoiceDate}) cannot be earlier than the original invoice date (${orig.invoice_date}).`
    );
  }
  if (placeOfSupplyStateCode !== orig.place_of_supply_state_code) {
    throw badRequest(
      `Credit Note place of supply (${placeOfSupplyStateCode}) must match the original invoice place of supply (${orig.place_of_supply_state_code}).`
    );
  }
  const priorCnAgg = db
    .prepare(
      `SELECT COALESCE(SUM(gross_invoice_amount_paise), 0) AS credited_gross,
              COALESCE(SUM(taxable_value_paise), 0) AS credited_taxable
       FROM invoices
       WHERE business_id = ? AND original_invoice_id = ? AND document_type = 'CREDIT_NOTE'
         AND status != 'CANCELLED'
         AND (? IS NULL OR id != ?)`
    )
    .get(businessId, orig.id, excludeInvoiceId ?? null, excludeInvoiceId ?? null) as {
    credited_gross: number;
    credited_taxable: number;
  };
  if (
    priorCnAgg.credited_gross + grossInvoiceAmountPaise > orig.gross_invoice_amount_paise ||
    priorCnAgg.credited_taxable + taxableValuePaise > orig.taxable_value_paise
  ) {
    throw badRequest('Cumulative Credit Notes cannot exceed 100% of the original invoice amount.');
  }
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

export function listInvoicesWithPagination(
  db: DatabaseSync,
  businessId: number,
  options: InvoiceListQueryOptions
) {
  assertBusinessExists(db, businessId);
  return listInvoicesPaginated(db, businessId, options);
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
  let origInvoice: InvoiceRow | null = null;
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
    origInvoice = orig;
  }

  const calc = calculateInvoiceFinancials(db, buildCalcInput(businessId, data));
  if (documentType === 'CREDIT_NOTE' && origInvoice) {
    validateCreditNoteConstraints(
      db,
      businessId,
      origInvoice,
      data.invoiceDate,
      calc.placeOfSupplyStateCode,
      calc.grossInvoiceAmountPaise,
      calc.taxableValuePaise
    );
  }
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

    if (documentType === 'CREDIT_NOTE' && data.status !== 'DRAFT' && originalInvoiceId) {
      recalculateInvoicePaymentStatus(db, businessId, originalInvoiceId);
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
  const effectiveDocType: InvoiceDocumentType = existing.document_type || 'INVOICE';
  const effectiveOriginalId = existing.original_invoice_id ?? data.originalInvoiceId ?? null;
  const calc = calculateInvoiceFinancials(
    db,
    buildCalcInput(businessId, {
      ...data,
      documentType: effectiveDocType,
      originalInvoiceId: effectiveOriginalId,
    })
  );
  if (effectiveDocType === 'CREDIT_NOTE' && effectiveOriginalId) {
    const orig = findInvoiceById(db, businessId, effectiveOriginalId);
    if (orig) {
      validateCreditNoteConstraints(
        db,
        businessId,
        orig,
        data.invoiceDate,
        calc.placeOfSupplyStateCode,
        calc.grossInvoiceAmountPaise,
        calc.taxableValuePaise,
        invoiceId
      );
    }
  }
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
    const actualCash = getInvoiceAllocatedTotalPaise(db, businessId, invoiceId);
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

      if (docType === 'CREDIT_NOTE' && data.status !== 'DRAFT' && effectiveOriginalId) {
        recalculateInvoicePaymentStatus(db, businessId, effectiveOriginalId);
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

    if (existing.document_type === 'CREDIT_NOTE' && existing.original_invoice_id) {
      recalculateInvoicePaymentStatus(db, businessId, existing.original_invoice_id);
    } else if (existing.document_type === 'INVOICE') {
      recalculateInvoicePaymentStatus(db, businessId, invoiceId);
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
  const result = recordClientPayment(
    db,
    businessId,
    {
      clientId: invoice.client_id,
      bankAccountId,
      paymentDate: data.paymentDate,
      amountPaise: data.amountPaise,
      paymentMode: data.paymentMode,
      referenceNumber: data.referenceNumber ?? null,
      notes: data.notes ?? null,
      allocations: [{ invoiceId, amountPaise: data.amountPaise }],
    },
    actorUsername,
    { strictOverpaymentError: true }
  );

  return {
    payment: result.payment as unknown as PaymentRow,
    invoice: result.invoices[0],
  };
}

export function reverseInvoicePayment(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  paymentId: number,
  actorUsername: string,
  reason: string
): { payment: PaymentRow; invoice: InvoiceRow } {
  const invoice = findInvoiceById(db, businessId, invoiceId);
  if (!invoice) throw notFound('Invoice not found');
  const result = reversePayment(db, businessId, paymentId, actorUsername, reason, invoiceId);
  const updatedInvoice =
    result.invoices.find((inv) => inv.id === invoiceId) ??
    (findInvoiceById(db, businessId, invoiceId) as InvoiceRow);
  return {
    payment: result.payment as unknown as PaymentRow,
    invoice: updatedInvoice,
  };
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

    const activeCn = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM invoices
         WHERE business_id = ? AND original_invoice_id = ? AND document_type = 'CREDIT_NOTE'
           AND status != 'CANCELLED'`
      )
      .get(businessId, invoiceId) as { cnt: number };
    if (activeCn.cnt > 0) {
      throw conflict(
        'Cannot cancel an invoice that has active Credit Notes. Cancel the Credit Notes first.'
      );
    }

    const activePaid = getInvoiceAllocatedTotalPaise(db, businessId, invoiceId);
    if (invoice.status === 'PAID' || invoice.status === 'PARTIALLY_PAID' || activePaid > 0) {
      throw conflict(
        'Cannot cancel an invoice that has active recorded payments. Reverse all recorded payments first.'
      );
    }

    db.prepare(
      `UPDATE invoices SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ? AND business_id = ?`
    ).run(invoiceId, businessId);
    if (invoice.document_type === 'CREDIT_NOTE' && invoice.original_invoice_id) {
      recalculateInvoicePaymentStatus(db, businessId, invoice.original_invoice_id);
    }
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
