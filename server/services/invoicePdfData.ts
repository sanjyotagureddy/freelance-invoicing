import type { DatabaseSync } from 'node:sqlite';
import type { BusinessRow, ClientRow, DbRow } from '../db/rowTypes.js';
import { calculateInvoiceFinancials, type InvoiceCalculationInput } from '../engine/calculator.js';
import { formatInrPaise } from '../engine/money.js';
import { buildInvoiceSealProof } from './signatureService.js';
import { notFound } from '../utils/errors.js';
import type { InvoiceDocumentType, InvoiceSealProofDTO } from '../../shared/types.js';
import { FUEL_TYPE_LABELS, formatQuantityMilli, parseSubItemsJson } from '../../shared/subItems.js';

export interface InvoicePdfOptions {
  templateIdOverride?: number | null;
  printerFriendly?: boolean;
  documentTitleOverride?: string;
  documentNumberLabelOverride?: string;
  documentDateLabelOverride?: string;
  dueDateLabelOverride?: string;
}

export interface PreviewInvoicePdfParams {
  clientId: number;
  templateId?: number | null;
  bankAccountId?: number | null;
  invoiceNumber?: string | null;
  dueDate?: string | null;
  statusOverride?: string;
  billingPeriodFrom?: string | null;
  billingPeriodTo?: string | null;
  durationMonths?: number | null;
  billingPeriodLabel?: string | null;
  documentType?: InvoiceDocumentType;
  originalInvoiceId?: number | null;
  isPureAgentReimbursement?: boolean;
  notes?: string | null;
  revisionNumber?: number;
  calcInput: InvoiceCalculationInput;
}

export interface PdfSubEntry {
  label: string;
  dateText: string | null;
  qtyText: string | null;
  rateText: string | null;
  amountText: string | null;
}

export interface PdfInvoiceDataPayload {
  invoice: Record<string, any>;
  taxDetails: Record<string, any> | undefined;
  tdsDetails: Record<string, any> | undefined;
  items: Array<Record<string, any>>;
  payments: Array<Record<string, any>>;
  sealProof: InvoiceSealProofDTO | null;
}

export function formatLineItemDate(
  iso: string | null | undefined,
  shortYear = false
): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return null;
  const [y, m, d] = iso.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return iso.trim();
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: shortYear ? '2-digit' : 'numeric',
    timeZone: 'UTC',
  });
}

export function splitLineItemDisplay(
  description: unknown,
  itemDate?: string | null,
  subItemsJson?: string | null
): {
  headline: string;
  subEntries: PdfSubEntry[];
} {
  const rawLines = String(description || '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line, idx, arr) => line.trim().length > 0 || (idx > 0 && idx < arr.length - 1));
  const title = rawLines[0]?.trim() || 'Service';
  const formattedDate = formatLineItemDate(itemDate);

  const subEntries: PdfSubEntry[] = rawLines
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((label) => ({ label, dateText: null, qtyText: null, rateText: null, amountText: null }));

  for (const entry of parseSubItemsJson(subItemsJson)) {
    const dateText = formatLineItemDate(entry.date, true);
    const fuelLabel = entry.fuelType ? FUEL_TYPE_LABELS[entry.fuelType] : null;
    const label = fuelLabel ? `${entry.label} [${fuelLabel}]` : entry.label;
    const unitClean = entry.unit?.trim() || '';
    const qtyText =
      entry.quantityMilli !== null && entry.quantityMilli > 0
        ? `${formatQuantityMilli(entry.quantityMilli)}${unitClean ? ` ${unitClean}` : ''}`
        : null;
    const rateText =
      entry.unitPricePaise !== null && entry.unitPricePaise >= 0
        ? `${formatInrPaise(entry.unitPricePaise, '')}${unitClean ? `/${unitClean}` : ''}`
        : null;
    const amountText =
      entry.amountPaise !== null && entry.amountPaise > 0
        ? formatInrPaise(entry.amountPaise, '')
        : null;
    subEntries.push({ label, dateText, qtyText, rateText, amountText });
  }

  return {
    headline: formattedDate ? `${title} (${formattedDate})` : title,
    subEntries,
  };
}

export function loadInvoicePdfPayload(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): PdfInvoiceDataPayload {
  const invoice = db
    .prepare(
      `SELECT i.*, b.name AS biz_name, b.legal_name AS biz_legal_name, b.address AS biz_address,
              b.pan AS biz_pan, b.signatory_name AS biz_signatory_name,
              b.signature_image_data AS biz_signature_image_data, b.show_stamp AS biz_show_stamp,
              b.email AS biz_email, b.phone AS biz_phone,
              b.state_code AS biz_state_code, b.state_name AS biz_state_name,
              c.name AS client_name, c.billing_address AS client_address, c.email AS client_email,
              c.phone AS client_phone, c.pan AS client_pan, c.gstin AS client_gstin,
              c.state_code AS client_state_code, c.state_name AS client_state_name,
              orig.invoice_number AS original_invoice_number,
              orig.invoice_date AS original_invoice_date
       FROM invoices i
       JOIN businesses b ON b.id = i.business_id
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       LEFT JOIN invoices orig ON orig.id = i.original_invoice_id AND orig.business_id = i.business_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as DbRow | undefined;

  if (!invoice) {
    throw notFound(`Invoice ${invoiceId} not found for business ${businessId}`);
  }

  const taxDetails = db
    .prepare('SELECT * FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as DbRow | undefined;

  const tdsDetails = db
    .prepare('SELECT * FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as DbRow | undefined;

  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND business_id = ? ORDER BY id ASC')
    .all(invoiceId, businessId) as DbRow[];

  const payments = db
    .prepare(
      `SELECT p.id, p.payment_date, pa.allocated_paise AS amount_paise, p.payment_mode, p.reference_number, p.notes
       FROM payment_allocations pa
       JOIN payments p ON p.id = pa.payment_id AND p.business_id = pa.business_id
       WHERE pa.invoice_id = ? AND pa.business_id = ? AND COALESCE(p.is_reversed, 0) = 0
       ORDER BY p.payment_date ASC, p.id ASC`
    )
    .all(invoiceId, businessId) as DbRow[];

  const sealProof =
    invoice.digitally_signed === 1 ? buildInvoiceSealProof(db, businessId, invoiceId) : null;

  return { invoice, taxDetails, tdsDetails, items, payments, sealProof };
}

export function buildPreviewInvoicePdfPayload(
  db: DatabaseSync,
  businessId: number,
  params: PreviewInvoicePdfParams
): PdfInvoiceDataPayload {
  const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as
    BusinessRow | undefined;
  if (!business) {
    throw notFound(`Business ${businessId} not found`);
  }

  const client = db
    .prepare('SELECT * FROM clients WHERE id = ? AND business_id = ?')
    .get(params.clientId, businessId) as ClientRow | undefined;
  if (!client) {
    throw notFound(`Client ${params.clientId} not found for business ${businessId}`);
  }

  const calc = calculateInvoiceFinancials(db, params.calcInput);
  const docType: InvoiceDocumentType = params.documentType || 'INVOICE';
  const origInvoice =
    params.originalInvoiceId && (docType === 'CREDIT_NOTE' || docType === 'DEBIT_NOTE')
      ? (db
          .prepare(
            'SELECT invoice_number, invoice_date FROM invoices WHERE id = ? AND business_id = ?'
          )
          .get(params.originalInvoiceId, businessId) as
          { invoice_number: string; invoice_date: string } | undefined)
      : undefined;
  const seqNum = Number(business.next_invoice_seq || 1);
  const padding = Number(business.seq_padding || 4);
  const prefix =
    docType === 'CREDIT_NOTE'
      ? 'CN'
      : docType === 'DEBIT_NOTE'
        ? 'DN'
        : String(business.invoice_prefix || 'INV');
  const defaultNum = `${prefix}-${calc.financialYear}-${String(seqNum).padStart(padding, '0')}`;
  const previewNumber = params.invoiceNumber?.trim() || `${defaultNum} (PREVIEW)`;
  const resolvedBankId = params.bankAccountId ?? client.preferred_bank_account_id ?? null;

  const invoice: DbRow = {
    invoice_number: previewNumber,
    document_type: docType,
    original_invoice_id: params.originalInvoiceId ?? null,
    original_invoice_number: origInvoice?.invoice_number ?? null,
    original_invoice_date: origInvoice?.invoice_date ?? null,
    reverse_charge: calc.reverseCharge ? 1 : 0,
    is_pure_agent_reimbursement: params.isPureAgentReimbursement ? 1 : 0,
    lut_arn: calc.lutArn,
    financial_year: calc.financialYear,
    invoice_date: params.calcInput.invoiceDate,
    due_date: params.dueDate ?? null,
    billing_period_from: params.billingPeriodFrom ?? null,
    billing_period_to: params.billingPeriodTo ?? null,
    duration_months: params.durationMonths ?? null,
    billing_period_label: params.billingPeriodLabel ?? null,
    status: params.statusOverride ?? 'PREVIEW',
    revision_number: params.revisionNumber ?? 0,
    template_id: params.templateId ?? null,
    bank_account_id: resolvedBankId,
    place_of_supply_state_code: calc.placeOfSupplyStateCode,
    place_of_supply_state_name: calc.placeOfSupplyStateName,
    taxable_value_paise: calc.taxableValuePaise,
    rounding_adjustment_paise: calc.roundingAdjustmentPaise,
    gross_invoice_amount_paise: calc.grossInvoiceAmountPaise,
    net_payable_paise: calc.netPayablePaise,
    actual_cash_received_paise: 0,
    remaining_balance_paise: calc.netPayablePaise,
    currency: 'INR',
    notes: params.notes ?? null,
    digitally_signed: 0,
    biz_name: business.name,
    biz_legal_name: business.legal_name,
    biz_address: business.address,
    biz_pan: business.pan,
    biz_signatory_name: business.signatory_name,
    biz_signature_image_data: business.signature_image_data,
    biz_show_stamp: business.show_stamp ?? 1,
    biz_email: business.email,
    biz_phone: business.phone,
    biz_state_code: business.state_code,
    biz_state_name: business.state_name,
    client_name: client.name,
    client_address: client.billing_address,
    client_email: client.email,
    client_phone: client.phone,
    client_pan: client.pan,
    client_gstin: client.gstin,
    client_state_code: client.state_code,
    client_state_name: client.state_name,
  };

  const taxDetails: DbRow = {
    gst_enabled: calc.gstEnabled ? 1 : 0,
    gstin: calc.gstin,
    registration_type: calc.registrationType,
    supply_type: calc.supplyType,
    reverse_charge: calc.reverseCharge ? 1 : 0,
    cgst_paise: calc.cgstPaise,
    sgst_paise: calc.sgstPaise,
    igst_paise: calc.igstPaise,
    total_gst_paise: calc.gstAmountPaise,
  };

  const tdsDetails: DbRow = {
    tds_applicable: calc.tds.tdsApplicable ? 1 : 0,
    tds_section: calc.tds.tdsSection,
    rate_bps: calc.tds.rateBps,
    tds_amount_paise: calc.tds.tdsAmountPaise,
  };

  const items: DbRow[] = calc.items.map((item) => ({
    item_kind: item.itemKind,
    description: item.description,
    item_date: item.itemDate,
    sub_items_json: item.subItems.length > 0 ? JSON.stringify(item.subItems) : null,
    sac_code: item.sacCode,
    quantity_milli: item.quantityMilli,
    unit_price_paise: item.unitPricePaise,
    gst_rate_bps: item.gstRateBps,
    taxable_value_paise: item.taxableValuePaise,
    total_gst_paise: item.totalGstPaise,
    line_total_paise: item.lineTotalPaise,
  }));

  return { invoice, taxDetails, tdsDetails, items, payments: [], sealProof: null };
}
