import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import { paiseToIndianWords } from '../../shared/amountInWords.js';
import {
  type InvoiceTemplateLayoutStyle,
} from '../../shared/types.js';
import {
  calculateInvoiceFinancials,
  type InvoiceCalculationInput,
} from '../engine/calculator.js';
import { bpsToPercentString, formatInrPaise, paiseToDecimalString } from '../engine/money.js';
import { decryptSensitiveText } from '../utils/crypto.js';
import { drawVectorQr, getPalette } from './invoicePdfStyles.js';

export interface InvoicePdfOptions {
  templateIdOverride?: number | null;
  printerFriendly?: boolean;
}

function formatLineItemDate(iso: string | null | undefined): string | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return null;
  const [y, m, d] = iso.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return iso.trim();
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

interface PdfSubEntry {
  label: string;
  dateText: string | null;
  amountText: string | null;
}

function splitLineItemDisplay(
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
    .map((label) => ({ label, dateText: null, amountText: null }));

  if (subItemsJson) {
    try {
      const parsed = JSON.parse(subItemsJson);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          const lbl = typeof entry?.label === 'string' ? entry.label.trim() : '';
          if (!lbl) continue;
          const dateText = formatLineItemDate(entry?.date);
          const amtNum = Number(entry?.amountPaise);
          const amountText =
            Number.isFinite(amtNum) && amtNum > 0
              ? formatInrPaise(Math.round(amtNum), '')
              : null;
          subEntries.push({ label: lbl, dateText, amountText });
        }
      }
    } catch {
      // ignore malformed sub_items_json
    }
  }

  return {
    headline: formattedDate ? `${title} (${formattedDate})` : title,
    subEntries,
  };
}

export function generateInvoicePdfBuffer(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  options?: InvoicePdfOptions
): Promise<{ buffer: Buffer; invoiceNumber: string }> {
  const invoice = db
    .prepare(
      `SELECT i.*, b.name AS biz_name, b.legal_name AS biz_legal_name, b.address AS biz_address,
              b.pan AS biz_pan, b.signatory_name AS biz_signatory_name,
              b.signature_image_data AS biz_signature_image_data, b.email AS biz_email, b.phone AS biz_phone,
              b.state_code AS biz_state_code, b.state_name AS biz_state_name,
              c.name AS client_name, c.billing_address AS client_address, c.email AS client_email,
              c.phone AS client_phone, c.pan AS client_pan, c.gstin AS client_gstin,
              c.state_code AS client_state_code, c.state_name AS client_state_name
       FROM invoices i
       JOIN businesses b ON b.id = i.business_id
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as Record<string, any> | undefined;

  if (!invoice) {
    throw new Error(`Invoice ${invoiceId} not found for business ${businessId}`);
  }

  const taxDetails = db
    .prepare('SELECT * FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as Record<string, any> | undefined;

  const tdsDetails = db
    .prepare('SELECT * FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?')
    .get(invoiceId, businessId) as Record<string, any> | undefined;

  const items = db
    .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND business_id = ? ORDER BY id ASC')
    .all(invoiceId, businessId) as Record<string, any>[];

  return renderInvoicePdfFromRecords(
    db,
    businessId,
    { invoice, taxDetails, tdsDetails, items },
    options
  );
}

export interface PreviewInvoicePdfParams {
  clientId: number;
  templateId?: number | null;
  bankAccountId?: number | null;
  invoiceNumber?: string | null;
  dueDate?: string | null;
  billingPeriodFrom?: string | null;
  billingPeriodTo?: string | null;
  durationMonths?: number | null;
  billingPeriodLabel?: string | null;
  notes?: string | null;
  revisionNumber?: number;
  calcInput: InvoiceCalculationInput;
}

export function generatePreviewInvoicePdfBuffer(
  db: DatabaseSync,
  businessId: number,
  params: PreviewInvoicePdfParams,
  options?: InvoicePdfOptions
): Promise<{ buffer: Buffer; invoiceNumber: string }> {
  const business = db
    .prepare('SELECT * FROM businesses WHERE id = ?')
    .get(businessId) as Record<string, any> | undefined;
  if (!business) {
    throw new Error(`Business ${businessId} not found`);
  }

  const client = db
    .prepare('SELECT * FROM clients WHERE id = ? AND business_id = ?')
    .get(params.clientId, businessId) as Record<string, any> | undefined;
  if (!client) {
    throw new Error(`Client ${params.clientId} not found for business ${businessId}`);
  }

  const calc = calculateInvoiceFinancials(db, params.calcInput);
  const seqNum = Number(business.next_invoice_seq || 1);
  const padding = Number(business.seq_padding || 4);
  const prefix = String(business.invoice_prefix || 'INV');
  const defaultNum = `${prefix}-${calc.financialYear}-${String(seqNum).padStart(padding, '0')}`;
  const previewNumber = params.invoiceNumber?.trim() || `${defaultNum} (PREVIEW)`;
  const resolvedBankId = params.bankAccountId ?? client.preferred_bank_account_id ?? null;

  const invoice: Record<string, any> = {
    invoice_number: previewNumber,
    financial_year: calc.financialYear,
    invoice_date: params.calcInput.invoiceDate,
    due_date: params.dueDate ?? null,
    billing_period_from: params.billingPeriodFrom ?? null,
    billing_period_to: params.billingPeriodTo ?? null,
    duration_months: params.durationMonths ?? null,
    billing_period_label: params.billingPeriodLabel ?? null,
    status: 'PREVIEW',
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

  const taxDetails: Record<string, any> = {
    gst_enabled: calc.gstEnabled ? 1 : 0,
    gstin: calc.gstin,
    supply_type: calc.supplyType,
    cgst_paise: calc.cgstPaise,
    sgst_paise: calc.sgstPaise,
    igst_paise: calc.igstPaise,
    total_gst_paise: calc.gstAmountPaise,
  };

  const tdsDetails: Record<string, any> = {
    tds_applicable: calc.tds.tdsApplicable ? 1 : 0,
    tds_section: calc.tds.tdsSection,
    rate_bps: calc.tds.rateBps,
    tds_amount_paise: calc.tds.tdsAmountPaise,
  };

  const items: Record<string, any>[] = calc.items.map((item) => ({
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

  return renderInvoicePdfFromRecords(
    db,
    businessId,
    { invoice, taxDetails, tdsDetails, items },
    options
  );
}

function renderInvoicePdfFromRecords(
  db: DatabaseSync,
  businessId: number,
  data: {
    invoice: Record<string, any>;
    taxDetails: Record<string, any> | undefined;
    tdsDetails: Record<string, any> | undefined;
    items: Record<string, any>[];
  },
  options?: InvoicePdfOptions
): Promise<{ buffer: Buffer; invoiceNumber: string }> {
  const { invoice, taxDetails, tdsDetails, items } = data;

  const requestedTemplateId = options?.templateIdOverride ?? invoice.template_id;
  const template =
    (requestedTemplateId
      ? (db
          .prepare('SELECT * FROM invoice_templates WHERE id = ? AND business_id = ?')
          .get(requestedTemplateId, businessId) as Record<string, any> | undefined)
      : undefined) ||
    (db
      .prepare(
        'SELECT * FROM invoice_templates WHERE business_id = ? ORDER BY is_default DESC, id ASC LIMIT 1'
      )
      .get(businessId) as Record<string, any> | undefined);

  const bankAccount = invoice.bank_account_id
    ? (db
        .prepare('SELECT * FROM bank_accounts WHERE id = ? AND business_id = ?')
        .get(invoice.bank_account_id, businessId) as Record<string, any> | undefined)
    : (db
        .prepare(
          'SELECT * FROM bank_accounts WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1'
        )
        .get(businessId) as Record<string, any> | undefined);

  const layoutStyle = (
    options?.printerFriendly
      ? 'PRINTER_FRIENDLY'
      : template?.layout_style || 'EXECUTIVE_BAND'
  ) as InvoiceTemplateLayoutStyle;
  const palette = getPalette(layoutStyle);

  const showTax = template ? template.show_tax_section === 1 : true;
  const showBank = template ? template.show_bank_section === 1 : true;
  const showUpi = template ? template.show_upi === 1 : true;
  const showTds = template ? template.show_tds_section === 1 : true;
  const showSac = template ? template.show_sac_code === 1 : true;
  const showPos = template ? template.show_place_of_supply === 1 : true;
  const showRounding = template ? template.show_rounding_adjustment === 1 : true;
  const showAmountInWords =
    template?.show_amount_in_words !== undefined ? template.show_amount_in_words === 1 : true;
  const showSignature = template?.show_signature !== undefined ? template.show_signature === 1 : true;
  const showQr = template?.show_qr_code !== undefined ? template.show_qr_code === 1 : true;

  const decryptedAccountNumber = bankAccount
    ? decryptSensitiveText(bankAccount.account_number_encrypted)
    : null;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => {
      resolve({
        buffer: Buffer.concat(chunks),
        invoiceNumber: String(invoice.invoice_number),
      });
    });
    doc.on('error', reject);

    const left = 36;
    const pageWidth = doc.page.width - left * 2; // ~523.28
    const rightEdge = left + pageWidth;
    const bizDisplay = String(invoice.biz_legal_name || invoice.biz_name);
    const invoiceHeading = showTax && taxDetails?.gst_enabled === 1 ? 'TAX INVOICE' : 'INVOICE';

    const drawPageChrome = () => {
      if (palette.inkSaver) {
        doc.moveTo(left, 14).lineTo(rightEdge, 14).strokeColor('#d1d5db').lineWidth(0.75).stroke();
      } else if (palette.style === 'EXECUTIVE_BAND') {
        doc.rect(0, 0, doc.page.width, 3).fill('#93c5fd');
        doc.rect(0, 3, doc.page.width, 1).fill('#bfdbfe');
      } else if (palette.style === 'MINIMAL_SLATE') {
        doc.rect(0, 0, doc.page.width, 3).fill('#99f6e4');
      } else {
        doc.rect(0, 0, doc.page.width, 2).fill('#94a3b8');
      }
    };

    drawPageChrome();

    const revisionNum = Number(invoice.revision_number || 0);
    const revSuffix = revisionNum > 0 ? ` (Rev ${revisionNum})` : '';
    const statusText = String(invoice.status || '').replace(/_/g, ' ');
    const showStatus = statusText !== '' && statusText !== 'ISSUED';
    const metaLines: Array<[string, string]> = [
      ['Invoice No:', String(invoice.invoice_number)],
      ...(revisionNum > 0 ? ([['Revision:', `Rev ${revisionNum}`]] as Array<[string, string]>) : []),
      ['Invoice Date:', String(invoice.invoice_date)],
      ['Due Date:', String(invoice.due_date || 'On Receipt')],
      ...(showStatus ? ([['Status:', statusText]] as Array<[string, string]>) : []),
    ];

    const bizTaxLineParts: string[] = [];
    if (showTax && taxDetails?.gstin) {
      bizTaxLineParts.push(`GSTIN: ${taxDetails.gstin}`);
    }
    if (invoice.biz_pan) {
      bizTaxLineParts.push(`PAN: ${invoice.biz_pan}`);
    }
    bizTaxLineParts.push(`State: ${invoice.biz_state_name} (${invoice.biz_state_code})`);

    const clientTaxIdParts: string[] = [
      `GSTIN: ${invoice.client_gstin || 'Unregistered'}`,
      ...(invoice.client_pan ? [`PAN: ${invoice.client_pan}`] : []),
    ];
    const clientTaxIdLine = clientTaxIdParts.join('   |   ');

    const billingPeriodText =
      invoice.billing_period_label ||
      [invoice.billing_period_from, invoice.billing_period_to].filter(Boolean).join(' to ');

    const supplyRows: Array<[string, string]> = [];
    if (billingPeriodText) {
      supplyRows.push(['Billing Period', String(billingPeriodText)]);
    }
    if (invoice.duration_months && !invoice.billing_period_label) {
      supplyRows.push([
        'Duration',
        `${invoice.duration_months} Month${Number(invoice.duration_months) === 1 ? '' : 's'}`,
      ]);
    }
    if (showPos) {
      supplyRows.push([
        'Place of Supply',
        `${invoice.place_of_supply_state_name} (${invoice.place_of_supply_state_code})`,
      ]);
    }
    if (showTax && taxDetails) {
      supplyRows.push(['Supply Type', String(taxDetails.supply_type).replace(/_/g, ' ')]);
    }
    if (invoice.currency && String(invoice.currency).toUpperCase() !== 'INR') {
      supplyRows.push(['Currency', String(invoice.currency).toUpperCase()]);
    }
    if (showTds && tdsDetails?.tds_applicable === 1 && tdsDetails?.tds_section) {
      supplyRows.push([
        'TDS Section',
        `${tdsDetails.tds_section} @ ${bpsToPercentString(tdsDetails.rate_bps)}`,
      ]);
    }

    // =========================================================================
    // TOP HEADER & PARTNER BLOCKS (Per Template Layout Style)
    // =========================================================================
    let afterPartnerY: number;

    if (palette.style === 'CLASSIC_LEDGER') {
      // Classic Indian CA Statutory Boxed Ledger Header
      const bannerY = 22;
      doc.rect(left, bannerY, pageWidth, 22).fillAndStroke(palette.headerBg, palette.border);
      doc
        .font('Helvetica-Bold')
        .fontSize(11.5)
        .fillColor('#0f172a')
        .text(invoiceHeading, left, bannerY + 5, { width: pageWidth, align: 'center' });

      const topRowY = bannerY + 22;
      const splitX = left + pageWidth * 0.56;
      const leftW = splitX - left;
      const rightW = rightEdge - splitX;

      const addrH = doc.heightOfString(String(invoice.biz_address || ''), { width: leftW - 18 });
      const supH = Math.max(84, 34 + addrH + 34);
      const metaH = Math.max(supH, 16 + metaLines.length * 14 + 8);

      doc.rect(left, topRowY, leftW, metaH).stroke('#334155');
      doc.rect(splitX, topRowY, rightW, metaH).stroke('#334155');

      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .fillColor('#0f172a')
        .text(bizDisplay, left + 9, topRowY + 8, { width: leftW - 18 });
      doc
        .font('Helvetica')
        .fontSize(8.2)
        .fillColor('#334155')
        .text(String(invoice.biz_address || ''), left + 9, doc.y + 2, { width: leftW - 18 });
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#0f172a')
        .text(bizTaxLineParts.join('  |  '), left + 9, doc.y + 3, { width: leftW - 18 });
      if (invoice.biz_email || invoice.biz_phone) {
        doc
          .font('Helvetica')
          .fontSize(7.8)
          .fillColor('#475569')
          .text([invoice.biz_email, invoice.biz_phone].filter(Boolean).join('  |  '), left + 9, doc.y + 2, {
            width: leftW - 18,
          });
      }

      let my = topRowY + 10;
      for (const [k, v] of metaLines) {
        doc.font('Helvetica').fontSize(8).fillColor('#475569').text(k, splitX + 9, my, { width: 82 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.3)
          .fillColor('#0f172a')
          .text(v, splitX + 90, my, { width: rightW - 99, align: 'right' });
        my += 14;
      }

      // Second Ruled Grid: Buyer & Supply Details
      const row2Y = topRowY + metaH;
      const buyerAddrH = doc.heightOfString(String(invoice.client_address || ''), {
        width: leftW - 18,
      });
      const row2H = Math.max(76, 30 + buyerAddrH + 34, 24 + supplyRows.length * 13 + 8);

      doc.rect(left, row2Y, leftW, row2H).stroke('#334155');
      doc.rect(splitX, row2Y, rightW, row2H).stroke('#334155');

      doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#475569').text('BUYER (BILL TO)', left + 9, row2Y + 7);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text(String(invoice.client_name), left + 9, row2Y + 19, { width: leftW - 18 });
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#334155')
        .text(String(invoice.client_address || ''), left + 9, doc.y + 2, { width: leftW - 18 });
      doc
        .font('Helvetica')
        .fontSize(7.8)
        .fillColor('#334155')
        .text(
          `State: ${invoice.client_state_name} (${invoice.client_state_code})   |   ${clientTaxIdLine}`,
          left + 9,
          doc.y + 3,
          { width: leftW - 18 }
        );

      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor('#475569')
        .text('SUPPLY & DURATION', splitX + 9, row2Y + 7);
      let sry = row2Y + 20;
      for (const [k, v] of supplyRows) {
        doc.font('Helvetica').fontSize(7.8).fillColor('#475569').text(k, splitX + 9, sry, { width: 82 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor('#0f172a')
          .text(v, splitX + 90, sry, { width: rightW - 99, align: 'right' });
        sry += 13;
      }
      afterPartnerY = row2Y + row2H + 10;
    } else if (palette.style === 'MINIMAL_SLATE' || palette.style === 'PRINTER_FRIENDLY') {
      // Open Clean Minimal / Printer-Friendly Layout
      const headerY = 24;
      doc.font('Helvetica-Bold').fontSize(17).fillColor('#0f172a').text(bizDisplay, left, headerY, {
        width: 315,
      });
      doc
        .font('Helvetica')
        .fontSize(8.3)
        .fillColor('#475569')
        .text(String(invoice.biz_address || ''), left, doc.y + 3, { width: 315 });
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(palette.primary)
        .text(bizTaxLineParts.join('   •   '), left, doc.y + 4, { width: 320 });
      const leftBottomY = doc.y + 3;

      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor(palette.primary)
        .text(invoiceHeading, rightEdge - 190, headerY, { width: 190, align: 'right' });
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor('#0f172a')
        .text(`# ${invoice.invoice_number}${revSuffix}`, rightEdge - 190, headerY + 24, {
          width: 190,
          align: 'right',
        });
      if (showStatus) {
        doc
          .font('Helvetica')
          .fontSize(8.2)
          .fillColor('#475569')
          .text(`Status: ${statusText}`, rightEdge - 190, headerY + 39, {
            width: 190,
            align: 'right',
          });
      }

      // Soft Mint Metadata Strip
      const stripY = Math.max(leftBottomY, headerY + (showStatus ? 56 : 44)) + 10;
      doc.roundedRect(left, stripY, pageWidth, 34, 4).fillAndStroke(palette.softFill, palette.softBorder);
      const minimalPeriod =
        billingPeriodText ||
        (invoice.duration_months
          ? `${invoice.duration_months} Month${Number(invoice.duration_months) === 1 ? '' : 's'}`
          : '');
      const stripItems: Array<[string, string]> = [
        ['INVOICE DATE', String(invoice.invoice_date)],
        ['DUE DATE', String(invoice.due_date || 'On Receipt')],
        ...(minimalPeriod ? ([['BILLING PERIOD', String(minimalPeriod)]] as Array<[string, string]>) : []),
      ];
      const cellW = pageWidth / stripItems.length;
      stripItems.forEach(([lbl, val], idx) => {
        const cx = left + idx * cellW + 10;
        doc.font('Helvetica-Bold').fontSize(6.8).fillColor(palette.secondary).text(lbl, cx, stripY + 6, {
          width: cellW - 14,
        });
        doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#0f172a').text(val, cx, stripY + 17, {
          width: cellW - 14,
          ellipsis: true,
        });
      });

      // Open Two-Column Recipient & Supply Block
      const partnerY = stripY + 46;
      const colW = (pageWidth - 20) / 2;
      const rightColX = left + colW + 20;

      doc.font('Helvetica-Bold').fontSize(7.6).fillColor(palette.primary).text('BILLED TO', left, partnerY);
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor('#0f172a')
        .text(String(invoice.client_name), left, partnerY + 13, { width: colW });
      doc
        .font('Helvetica')
        .fontSize(8.3)
        .fillColor('#475569')
        .text(String(invoice.client_address || ''), left, doc.y + 2, { width: colW });
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#334155')
        .text(
          `State: ${invoice.client_state_name} (${invoice.client_state_code}) • ${clientTaxIdLine.replace(/\s+\|\s+/g, ' • ')}`,
          left,
          doc.y + 3,
          { width: colW }
        );
      const leftColEnd = doc.y;

      doc
        .font('Helvetica-Bold')
        .fontSize(7.6)
        .fillColor(palette.primary)
        .text('SUPPLY & COMPLIANCE', rightColX, partnerY);
      let sry = partnerY + 13;
      for (const [k, v] of supplyRows) {
        doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(k, rightColX, sry, { width: 88 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.2)
          .fillColor('#0f172a')
          .text(v, rightColX + 88, sry, { width: colW - 88, align: 'right' });
        sry += 13;
      }

      afterPartnerY = Math.max(leftColEnd, sry) + 12;
      doc
        .moveTo(left, afterPartnerY - 4)
        .lineTo(rightEdge, afterPartnerY - 4)
        .strokeColor('#cbd5e1')
        .lineWidth(0.75)
        .stroke();
    } else {
      // EXECUTIVE_BAND Layout (Default)
      const headerY = 24;
      doc.font('Helvetica-Bold').fontSize(16.5).fillColor('#0f172a').text(bizDisplay, left, headerY, {
        width: 300,
      });

      let hy = doc.y + 3;
      doc.font('Helvetica').fontSize(8.5).fillColor('#475569').text(String(invoice.biz_address || ''), left, hy, {
        width: 300,
      });
      hy = doc.y + 4;
      doc.font('Helvetica-Bold').fontSize(8.3).fillColor('#1e293b').text(bizTaxLineParts.join('   |   '), left, hy, {
        width: 305,
      });
      hy = doc.y + 2;
      if (invoice.biz_email || invoice.biz_phone) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#64748b')
          .text([invoice.biz_email, invoice.biz_phone].filter(Boolean).join('   •   '), left, hy, {
            width: 305,
          });
        hy = doc.y + 2;
      }

      const metaW = 202;
      const metaX = rightEdge - metaW;
      const metaBoxH = 32 + metaLines.length * 13.5 + 6;
      doc.roundedRect(metaX, headerY, metaW, metaBoxH, 4).fillAndStroke('#ffffff', palette.headerBorder);
      doc.rect(metaX + 0.5, headerY + 0.5, metaW - 1, 24).fill(palette.headerBg);
      doc
        .moveTo(metaX, headerY + 25)
        .lineTo(metaX + metaW, headerY + 25)
        .strokeColor(palette.headerBorder)
        .lineWidth(0.75)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor(palette.headerText)
        .text(invoiceHeading, metaX + 10, headerY + 6.5, { width: metaW - 20, align: 'right' });

      let my = headerY + 32;
      for (const [k, v] of metaLines) {
        doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(k, metaX + 10, my, { width: 78 });
        doc.font('Helvetica-Bold').fontSize(8.4).fillColor('#0f172a').text(v, metaX + 86, my, {
          width: metaW - 96,
          align: 'right',
        });
        my += 13.5;
      }

      const partnerY = Math.max(hy, headerY + metaBoxH) + 12;
      const colGap = 11;
      const cardW = (pageWidth - colGap) / 2;
      const rightCardX = left + cardW + colGap;

      const billAddrH = doc.heightOfString(String(invoice.client_address || ''), { width: cardW - 20 });
      const billMinH = Math.max(84, 38 + billAddrH + 34);
      const supplyMinH = 30 + supplyRows.length * 13.5 + 8;
      const cardH = Math.max(billMinH, supplyMinH);

      // Left Card: BILL TO
      doc.roundedRect(left, partnerY, cardW, cardH, 4).fillAndStroke('#ffffff', palette.border);
      if (!palette.inkSaver) {
        doc.rect(left + 0.5, partnerY + 0.5, cardW - 1, 18).fill(palette.cardHeaderFill);
      }
      doc
        .moveTo(left, partnerY + 18)
        .lineTo(left + cardW, partnerY + 18)
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor('#334155')
        .text('BILL TO (RECIPIENT)', left + 10, partnerY + 5);

      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#0f172a')
        .text(String(invoice.client_name), left + 10, partnerY + 24, { width: cardW - 20 });
      doc
        .font('Helvetica')
        .fontSize(8.4)
        .fillColor('#475569')
        .text(String(invoice.client_address || ''), left + 10, doc.y + 2, { width: cardW - 20 });
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#334155')
        .text(
          `State: ${invoice.client_state_name} (${invoice.client_state_code})`,
          left + 10,
          doc.y + 3,
          { width: cardW - 20 }
        );
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#1e293b')
        .text(clientTaxIdLine, left + 10, doc.y + 2, { width: cardW - 20 });

      // Right Card: SUPPLY & COMPLIANCE DETAILS
      doc.roundedRect(rightCardX, partnerY, cardW, cardH, 4).fillAndStroke('#ffffff', palette.border);
      if (!palette.inkSaver) {
        doc.rect(rightCardX + 0.5, partnerY + 0.5, cardW - 1, 18).fill(palette.cardHeaderFill);
      }
      doc
        .moveTo(rightCardX, partnerY + 18)
        .lineTo(rightCardX + cardW, partnerY + 18)
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor('#334155')
        .text('SUPPLY & COMPLIANCE DETAILS', rightCardX + 10, partnerY + 5);

      let sry = partnerY + 25;
      for (const [k, v] of supplyRows) {
        doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(k, rightCardX + 10, sry, { width: 82 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.1)
          .fillColor('#0f172a')
          .text(v, rightCardX + 92, sry, { width: cardW - 102, align: 'right' });
        sry += 13.5;
      }

      afterPartnerY = partnerY + cardH + 14;
    }

    // =========================================================================
    // LINE ITEMS TABLE (Shared Across Templates, Style-Aware Chrome)
    // =========================================================================
    const cols = showSac
      ? [
          { label: '#', x: left, w: 20, align: 'center' as const },
          { label: 'Description', x: left + 20, w: 148, align: 'left' as const },
          { label: 'SAC', x: left + 168, w: 44, align: 'left' as const },
          { label: 'Qty', x: left + 212, w: 32, align: 'right' as const },
          { label: 'Rate', x: left + 244, w: 56, align: 'right' as const },
          { label: 'Taxable', x: left + 300, w: 64, align: 'right' as const },
          { label: 'GST %', x: left + 364, w: 38, align: 'right' as const },
          { label: 'Tax Amt', x: left + 402, w: 53, align: 'right' as const },
          { label: 'Total', x: left + 455, w: 68.28, align: 'right' as const },
        ]
      : [
          { label: '#', x: left, w: 20, align: 'center' as const },
          { label: 'Description', x: left + 20, w: 192, align: 'left' as const },
          { label: 'Qty', x: left + 212, w: 32, align: 'right' as const },
          { label: 'Rate', x: left + 244, w: 56, align: 'right' as const },
          { label: 'Taxable', x: left + 300, w: 64, align: 'right' as const },
          { label: 'GST %', x: left + 364, w: 38, align: 'right' as const },
          { label: 'Tax Amt', x: left + 402, w: 53, align: 'right' as const },
          { label: 'Total', x: left + 455, w: 68.28, align: 'right' as const },
        ];

    const drawTableHeader = (y: number) => {
      if (palette.minimalOpen) {
        if (!palette.inkSaver) {
          doc.rect(left, y, pageWidth, 21).fill(palette.tableHeaderBg);
        }
        doc.moveTo(left, y).lineTo(rightEdge, y).strokeColor(palette.headerBorder).lineWidth(1.25).stroke();
        doc.moveTo(left, y + 21).lineTo(rightEdge, y + 21).strokeColor('#94a3b8').lineWidth(0.75).stroke();
      } else if (palette.fullFrame) {
        doc.rect(left, y, pageWidth, 21).fillAndStroke(palette.tableHeaderBg, palette.border);
      } else {
        doc.rect(left, y, pageWidth, 21).fillAndStroke(palette.tableHeaderBg, palette.softBorder);
      }
      doc.font('Helvetica-Bold').fontSize(7.8).fillColor(palette.tableHeaderText);
      for (const col of cols) {
        doc.text(col.label, col.x + 3, y + 6.5, { width: col.w - 6, align: col.align });
      }
      return y + 21;
    };

    let tableY = drawTableHeader(afterPartnerY);
    let segmentStartY = tableY;

    const closeVerticalGridSegment = (fromY: number, toY: number) => {
      if (!palette.verticalGrid || toY <= fromY) return;
      for (const col of cols) {
        doc
          .moveTo(col.x, fromY)
          .lineTo(col.x, toY)
          .strokeColor(palette.border)
          .lineWidth(0.55)
          .stroke();
      }
      doc
        .moveTo(rightEdge, fromY)
        .lineTo(rightEdge, toY)
        .strokeColor(palette.border)
        .lineWidth(0.55)
        .stroke();
    };

    const startNewTablePage = () => {
      closeVerticalGridSegment(segmentStartY, tableY);
      doc.addPage();
      drawPageChrome();
      tableY = drawTableHeader(24);
      segmentStartY = tableY;
    };

    const drawSectionBanner = (title: string, subtotalPaise: number | null) => {
      const bannerH = 18;
      if (!palette.inkSaver) {
        doc.rect(left, tableY, pageWidth, bannerH).fill(palette.cardHeaderFill);
      }
      doc
        .moveTo(left, tableY)
        .lineTo(rightEdge, tableY)
        .strokeColor(palette.verticalGrid ? palette.border : '#cbd5e1')
        .lineWidth(0.6)
        .stroke();
      doc
        .moveTo(left, tableY + bannerH)
        .lineTo(rightEdge, tableY + bannerH)
        .strokeColor(palette.verticalGrid ? palette.border : '#cbd5e1')
        .lineWidth(0.6)
        .stroke();
      if (palette.verticalGrid) {
        doc
          .moveTo(left, tableY)
          .lineTo(left, tableY + bannerH)
          .strokeColor(palette.border)
          .lineWidth(0.55)
          .stroke();
        doc
          .moveTo(rightEdge, tableY)
          .lineTo(rightEdge, tableY + bannerH)
          .strokeColor(palette.border)
          .lineWidth(0.55)
          .stroke();
      }
      doc
        .font('Helvetica-Bold')
        .fontSize(7.4)
        .fillColor('#334155')
        .text(title, left + 6, tableY + 5, { width: 260 });
      if (subtotalPaise !== null) {
        doc
          .font('Helvetica-Bold')
          .fontSize(7.4)
          .fillColor('#0f172a')
          .text(`Subtotal: ${formatInrPaise(subtotalPaise)}`, rightEdge - 190, tableY + 5, {
            width: 184,
            align: 'right',
          });
      }
      tableY += bannerH;
      segmentStartY = tableY;
    };

    const isExpenseRow = (it: Record<string, any>) =>
      it.item_kind === 'EXPENSE' ||
      Boolean(it.item_date) ||
      (typeof it.sub_items_json === 'string' && it.sub_items_json.trim().length > 2);

    const serviceItems = items.filter((it) => !isExpenseRow(it));
    const expenseItems = items.filter((it) => isExpenseRow(it));
    const sumSectionTotal = (rows: Record<string, any>[]) =>
      rows.reduce(
        (acc, it) => acc + Number(showTax ? it.line_total_paise : it.taxable_value_paise || 0),
        0
      );

    const sections: Array<{
      title: string | null;
      rows: Record<string, any>[];
      subtotalPaise: number | null;
    }> =
      serviceItems.length > 0 && expenseItems.length > 0
        ? [
            {
              title: 'SERVICES & CONSULTANCY',
              rows: serviceItems,
              subtotalPaise: sumSectionTotal(serviceItems),
            },
            {
              title: 'REIMBURSABLE EXPENSES',
              rows: expenseItems,
              subtotalPaise: sumSectionTotal(expenseItems),
            },
          ]
        : expenseItems.length > 0
          ? [
              {
                title: 'REIMBURSABLE EXPENSES',
                rows: expenseItems,
                subtotalPaise: sumSectionTotal(expenseItems),
              },
            ]
          : [{ title: null, rows: serviceItems, subtotalPaise: null }];

    const measureRowLayout = (item: Record<string, any>) => {
      const { headline, subEntries } = splitLineItemDisplay(
        item.description,
        item.item_date,
        item.sub_items_json
      );
      doc.font('Helvetica-Bold').fontSize(8.2);
      const headH = doc.heightOfString(headline, {
        width: cols[1].w - 6,
      });
      const hasAnyAmount = subEntries.some((s) => s.amountText !== null);
      const amtColW = hasAnyAmount ? 46 : 0;
      const subLabelW = cols[1].w - 15 - amtColW;
      doc.font('Helvetica').fontSize(7.2);
      const measuredSubs = subEntries.map((sub) => {
        const displayLabel = sub.dateText ? `${sub.label} (${sub.dateText})` : sub.label;
        const h = doc.heightOfString(displayLabel, { width: subLabelW });
        return { ...sub, displayLabel, height: Math.max(9.5, h) };
      });
      const subBlockH =
        measuredSubs.length > 0
          ? 3 + measuredSubs.reduce((acc, s) => acc + s.height + 2, -2)
          : 0;
      const descHeight = headH + subBlockH;
      const rowHeight = Math.max(20, descHeight + 9);
      return { headline, measuredSubs, subLabelW, amtColW, headH, rowHeight };
    };

    sections.forEach((section, sectionIdx) => {
      if (section.title && section.rows.length > 0) {
        closeVerticalGridSegment(segmentStartY, tableY);
        const firstLayout = measureRowLayout(section.rows[0]);
        const sectionGap = sectionIdx > 0 ? 10 : 0;
        if (tableY + sectionGap + 18 + firstLayout.rowHeight > 685) {
          startNewTablePage();
        } else if (sectionGap > 0) {
          tableY += sectionGap;
          segmentStartY = tableY;
        }
        drawSectionBanner(section.title, section.subtotalPaise);
      }

      section.rows.forEach((item, indexInSection) => {
        const { headline, measuredSubs, subLabelW, amtColW, headH, rowHeight } =
          measureRowLayout(item);

        if (tableY + rowHeight > 685) {
          startNewTablePage();
        }

        if (indexInSection % 2 === 1 && !palette.verticalGrid && !palette.inkSaver) {
          doc.rect(left, tableY, pageWidth, rowHeight).fill(palette.zebraBg);
        }

        const qtyStr = (item.quantity_milli / 1000).toFixed(item.quantity_milli % 1000 === 0 ? 0 : 2);
        const rateStr = formatInrPaise(item.unit_price_paise, '');
        const gstStr = showTax ? bpsToPercentString(item.gst_rate_bps) : '-';
        const taxAmtStr = showTax ? formatInrPaise(item.total_gst_paise, '') : '0.00';
        const totalStr = formatInrPaise(showTax ? item.line_total_paise : item.taxable_value_paise, '');

        const cellY = tableY + 5;
        doc.font('Helvetica').fontSize(8.2).fillColor('#475569');
        doc.text(String(indexInSection + 1), cols[0].x + 2, cellY, {
          width: cols[0].w - 4,
          align: 'center',
        });

        doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#0f172a');
        doc.text(headline, cols[1].x + 3, cellY, { width: cols[1].w - 6 });
        if (measuredSubs.length > 0) {
          const subStartY = cellY + headH + 2.5;
          let sy = subStartY;
          for (const sub of measuredSubs) {
            doc
              .font('Helvetica')
              .fontSize(7.2)
              .fillColor('#475569')
              .text(sub.displayLabel, cols[1].x + 10, sy, { width: subLabelW });
            if (sub.amountText && amtColW > 0) {
              doc
                .font('Helvetica')
                .fontSize(7.2)
                .fillColor('#334155')
                .text(sub.amountText, cols[1].x + cols[1].w - amtColW - 4, sy, {
                  width: amtColW,
                  align: 'right',
                });
            }
            sy += sub.height + 2;
          }
          const subEndY = sy - 2;
          doc
            .moveTo(cols[1].x + 6, subStartY + 1)
            .lineTo(cols[1].x + 6, subEndY)
            .strokeColor('#cbd5e1')
            .lineWidth(0.9)
            .stroke();
        }
        doc.fontSize(8.2);

        doc.font('Helvetica').fillColor('#334155');
        let ci = 2;
        if (showSac) {
          doc.text(item.sac_code || '-', cols[ci].x + 3, cellY, { width: cols[ci].w - 6 });
          ci++;
        }
        doc.text(qtyStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
        ci++;
        doc.text(rateStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
        ci++;
        doc.text(formatInrPaise(item.taxable_value_paise, ''), cols[ci].x + 3, cellY, {
          width: cols[ci].w - 6,
          align: 'right',
        });
        ci++;
        doc.text(gstStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
        ci++;
        doc.text(taxAmtStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
        ci++;
        doc.font('Helvetica-Bold').fillColor('#0f172a');
        doc.text(totalStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });

        tableY += rowHeight;
        doc
          .moveTo(left, tableY)
          .lineTo(rightEdge, tableY)
          .strokeColor(palette.verticalGrid ? palette.border : '#e2e8f0')
          .lineWidth(0.5)
          .stroke();
      });
    });

    closeVerticalGridSegment(segmentStartY, tableY);

    // =========================================================================
    // AMOUNT IN WORDS BAR
    // =========================================================================
    let cursorY = tableY + 12;
    if (showAmountInWords) {
      const netWords = paiseToIndianWords(invoice.net_payable_paise);
      const hasTds =
        showTds && tdsDetails && tdsDetails.tds_applicable === 1 && tdsDetails.tds_amount_paise > 0;
      const grossWords = hasTds ? paiseToIndianWords(invoice.gross_invoice_amount_paise) : null;

      const wordsH = doc.heightOfString(`NET PAYABLE IN WORDS: ${netWords}`, {
        width: pageWidth - 24,
      });
      const grossH = grossWords
        ? doc.heightOfString(`GROSS INVOICE VALUE IN WORDS: ${grossWords}`, {
            width: pageWidth - 24,
          })
        : 0;
      const boxH = Math.max(28, 12 + wordsH + (grossH ? grossH + 4 : 0));

      if (cursorY + boxH > 720) {
        doc.addPage();
        drawPageChrome();
        cursorY = 24;
      }

      if (palette.inkSaver) {
        doc.roundedRect(left, cursorY, pageWidth, boxH, 3).fillAndStroke('#ffffff', palette.border);
      } else if (palette.fullFrame) {
        doc.rect(left, cursorY, pageWidth, boxH).fillAndStroke('#f8fafc', palette.border);
      } else {
        doc.roundedRect(left, cursorY, pageWidth, boxH, 3).fillAndStroke(palette.softFill, palette.softBorder);
        doc.rect(left, cursorY, 3, boxH).fill(palette.secondary);
      }

      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor('#0f172a')
        .text('NET PAYABLE IN WORDS: ', left + 10, cursorY + 7, {
          continued: true,
          width: pageWidth - 20,
        });
      doc.font('Helvetica').fillColor('#1e293b').text(netWords);

      if (grossWords) {
        doc
          .font('Helvetica-Bold')
          .fontSize(7.6)
          .fillColor('#64748b')
          .text('GROSS INVOICE VALUE IN WORDS: ', left + 10, doc.y + 3, {
            continued: true,
            width: pageWidth - 20,
          });
        doc.font('Helvetica').text(grossWords);
      }
      cursorY += boxH + 12;
    }

    // =========================================================================
    // LOWER GRID: Left (Bank + Vector QR) | Right (Totals + Authorised Signatory)
    // =========================================================================
    if (cursorY > 480) {
      doc.addPage();
      drawPageChrome();
      cursorY = 24;
    }

    const leftPaneW = 246;
    const rightPaneX = left + leftPaneW + 12;
    const rightPaneW = pageWidth - leftPaneW - 12;

    // 1) Pre-build Totals Summary rows to compute exact Row 1 height
    const totalsRows: Array<{ label: string; val: string; bold?: boolean; color?: string; highlight?: boolean }> = [
      { label: 'Taxable Amount', val: formatInrPaise(invoice.taxable_value_paise) },
    ];
    if (showTax && taxDetails) {
      if (taxDetails.cgst_paise > 0 || taxDetails.supply_type === 'INTRA_STATE') {
        totalsRows.push({ label: 'CGST', val: formatInrPaise(taxDetails.cgst_paise) });
        totalsRows.push({ label: 'SGST / UTGST', val: formatInrPaise(taxDetails.sgst_paise) });
      }
      if (taxDetails.igst_paise > 0 || taxDetails.supply_type === 'INTER_STATE') {
        totalsRows.push({ label: 'IGST', val: formatInrPaise(taxDetails.igst_paise) });
      }
      if (
        taxDetails.total_gst_paise === 0 &&
        taxDetails.supply_type !== 'INTRA_STATE' &&
        taxDetails.supply_type !== 'INTER_STATE'
      ) {
        totalsRows.push({ label: `Tax (${taxDetails.supply_type})`, val: formatInrPaise(0) });
      }
    }
    if (showRounding && invoice.rounding_adjustment_paise !== 0) {
      totalsRows.push({
        label: 'Rounding Adjustment',
        val: formatInrPaise(invoice.rounding_adjustment_paise),
      });
    }
    totalsRows.push({
      label: 'Gross Invoice Value',
      val: formatInrPaise(invoice.gross_invoice_amount_paise),
      bold: true,
    });
    if (showTds && tdsDetails && tdsDetails.tds_applicable === 1 && tdsDetails.tds_amount_paise > 0) {
      totalsRows.push({
        label: `Less: TDS (${tdsDetails.tds_section || 'TDS'} @ ${bpsToPercentString(tdsDetails.rate_bps)})`,
        val: `-${formatInrPaise(tdsDetails.tds_amount_paise)}`,
        color: '#b45309',
      });
    }
    totalsRows.push({
      label: 'Net Amount Payable',
      val: formatInrPaise(invoice.net_payable_paise),
      bold: true,
      color: palette.primary,
      highlight: true,
    });
    totalsRows.push({
      label: 'Cash Received',
      val: formatInrPaise(invoice.actual_cash_received_paise),
      color: '#15803d',
    });
    totalsRows.push({
      label: 'Remaining Balance',
      val: formatInrPaise(invoice.remaining_balance_paise),
      bold: true,
    });

    const totalsBoxH = 12 + totalsRows.length * 16 + 8;
    const hasBankBox = Boolean((showBank && bankAccount) || showQr);
    const bankMinH = hasBankBox ? 148 : 0;
    const row1H = Math.max(bankMinH, totalsBoxH);

    if (cursorY + row1H + 20 > 775) {
      doc.addPage();
      drawPageChrome();
      cursorY = 24;
    }

    const row1Y = cursorY;

    // 2) Render Left Box of Row 1 (Bank + Vector QR), matching row1H
    if (hasBankBox) {
      const qrBoxSize = 72;
      const hasBankInfo = Boolean(showBank && bankAccount);
      const bankTextW = showQr ? leftPaneW - qrBoxSize - 26 : leftPaneW - 20;

      if (palette.fullFrame) {
        doc.rect(left, row1Y, leftPaneW, row1H).fillAndStroke('#ffffff', palette.border);
      } else {
        doc.roundedRect(left, row1Y, leftPaneW, row1H, 4).fillAndStroke('#ffffff', palette.border);
      }
      if (!palette.inkSaver) {
        doc.rect(left + 0.5, row1Y + 0.5, leftPaneW - 1, 18).fill(palette.cardHeaderFill);
      }
      doc
        .moveTo(left, row1Y + 18)
        .lineTo(left + leftPaneW, row1Y + 18)
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor('#334155')
        .text(
          hasBankInfo && showQr
            ? 'BANK REMITTANCE & SCAN QR'
            : hasBankInfo
              ? 'BANK & PAYMENT DETAILS'
              : 'INVOICE VERIFICATION QR',
          left + 10,
          row1Y + 5
        );

      if (hasBankInfo && bankAccount) {
        let by = row1Y + 25;
        doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#0f172a').text(bankAccount.bank_name, left + 10, by, {
          width: bankTextW,
        });
        by = doc.y + 2;
        doc.font('Helvetica').fontSize(7.7).fillColor('#334155');
        doc.text(`Holder: ${bankAccount.account_holder}`, left + 10, by, { width: bankTextW });
        by = doc.y + 2;
        doc.text(`A/C: ${decryptedAccountNumber}`, left + 10, by, { width: bankTextW });
        by = doc.y + 2;
        doc.text(`IFSC: ${bankAccount.ifsc}`, left + 10, by, { width: bankTextW });
        by = doc.y + 2;
        if (bankAccount.branch) {
          doc.text(`Branch: ${bankAccount.branch}`, left + 10, by, { width: bankTextW });
          by = doc.y + 2;
        }
        if (bankAccount.swift_bic) {
          doc.text(`SWIFT: ${bankAccount.swift_bic}`, left + 10, by, { width: bankTextW });
          by = doc.y + 2;
        }
        if (showUpi && bankAccount.upi_id) {
          doc
            .font('Helvetica-Bold')
            .fillColor(palette.primary)
            .text(`UPI: ${bankAccount.upi_id}`, left + 10, by, { width: bankTextW });
          doc.font('Helvetica').fillColor('#475569');
          by = doc.y + 2;
        }
        if (bankAccount.payment_instructions && by < row1Y + row1H - 18) {
          doc.fontSize(7.2).fillColor('#64748b').text(bankAccount.payment_instructions, left + 10, by + 2, {
            width: bankTextW,
            height: row1Y + row1H - by - 6,
            ellipsis: true,
          });
        }
      } else if (showQr) {
        doc
          .font('Helvetica')
          .fontSize(7.8)
          .fillColor('#475569')
          .text(
            `Scan the QR code to verify invoice ${invoice.invoice_number} details offline.`,
            left + 10,
            row1Y + 32,
            { width: leftPaneW - qrBoxSize - 30 }
          );
      }

      if (showQr) {
        const qrX = hasBankInfo ? left + leftPaneW - qrBoxSize - 10 : left + leftPaneW - qrBoxSize - 14;
        const qrY = row1Y + 26;
        const payPaise =
          invoice.remaining_balance_paise > 0
            ? invoice.remaining_balance_paise
            : invoice.net_payable_paise;
        const hasUpiQr = Boolean(showUpi && bankAccount?.upi_id && payPaise > 0);
        const sigSuffix =
          invoice.digitally_signed === 1 && invoice.signature_digest
            ? `|SIG:${String(invoice.signature_digest).slice(0, 8)}`
            : '';
        const qrPayload = hasUpiQr
          ? `upi://pay?pa=${encodeURIComponent(bankAccount!.upi_id)}&pn=${encodeURIComponent(bizDisplay)}&am=${paiseToDecimalString(payPaise)}&cu=INR&tn=${encodeURIComponent(`Inv ${invoice.invoice_number}`)}`
          : `LEKHYRA|INV:${invoice.invoice_number}|DT:${invoice.invoice_date}|NET:${paiseToDecimalString(invoice.net_payable_paise)}|GSTIN:${taxDetails?.gstin || 'NA'}|PAN:${invoice.biz_pan || 'NA'}${sigSuffix}`;

        drawVectorQr(doc, qrPayload, qrX, qrY, qrBoxSize);
        doc
          .roundedRect(qrX - 3, qrY - 3, qrBoxSize + 6, qrBoxSize + 6, 2)
          .strokeColor('#cbd5e1')
          .lineWidth(0.75)
          .stroke();

        doc
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .fillColor('#1e293b')
          .text(
            hasUpiQr ? 'SCAN TO PAY VIA UPI' : 'INVOICE QR VERIFY',
            qrX - 5,
            qrY + qrBoxSize + 6,
            { width: qrBoxSize + 10, align: 'center' }
          );
        if (hasUpiQr) {
          doc
            .font('Helvetica')
            .fontSize(6.5)
            .fillColor('#475569')
            .text(formatInrPaise(payPaise), qrX - 5, qrY + qrBoxSize + 15, {
              width: qrBoxSize + 10,
              align: 'center',
            });
        }
      }
    }

    // 3) Render Right Box of Row 1 (Totals Summary), matched to exact same height row1H
    const totalsBoxX = hasBankBox ? rightPaneX : left;
    const totalsBoxW = hasBankBox ? rightPaneW : pageWidth;
    if (palette.fullFrame) {
      doc.rect(totalsBoxX, row1Y, totalsBoxW, row1H).fillAndStroke('#ffffff', palette.border);
    } else {
      doc.roundedRect(totalsBoxX, row1Y, totalsBoxW, row1H, 4).fillAndStroke('#ffffff', '#cbd5e1');
    }

    const innerTotalsPad = Math.max(10, Math.floor((row1H - totalsRows.length * 16) / 2));
    let sy = row1Y + innerTotalsPad;
    for (const row of totalsRows) {
      if (row.highlight && !palette.inkSaver) {
        doc.rect(totalsBoxX + 1, sy - 3, totalsBoxW - 2, 18).fill(palette.softFill);
      } else if (row.highlight && palette.inkSaver) {
        doc
          .moveTo(totalsBoxX + 6, sy - 3)
          .lineTo(totalsBoxX + totalsBoxW - 6, sy - 3)
          .strokeColor('#6b7280')
          .lineWidth(0.6)
          .stroke();
      }
      doc
        .font(row.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(row.highlight ? 9.2 : 8.3)
        .fillColor(row.color || '#0f172a');
      doc.text(row.label, totalsBoxX + 10, sy, { width: 135, align: 'left' });
      doc.text(row.val, totalsBoxX + 145, sy, { width: totalsBoxW - 155, align: 'right' });
      sy += 16;
    }

    // =========================================================================
    // ROW 2: Left (Unboxed Hanging-Indent Payment Terms) | Right (Signature Box)
    // Both columns start at exact same row2Y and share equal height row2H
    // =========================================================================
    const rawTerms = [template?.footer_notes?.trim(), invoice.notes?.trim()]
      .filter(Boolean)
      .join('\n');
    const bulletLines = rawTerms
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:\d+\.|[•*-])\s*/, '').trim())
      .filter(Boolean);

    const hasTerms = bulletLines.length > 0;
    const termsColW = showSignature ? leftPaneW : pageWidth;
    const bulletTextOffset = 10;
    const bulletTextW = termsColW - bulletTextOffset - 2;

    let measuredTermsH = 0;
    if (hasTerms) {
      doc.font('Helvetica').fontSize(6.8);
      measuredTermsH = 18; // title + divider spacing
      for (const b of bulletLines) {
        measuredTermsH += doc.heightOfString(b, { width: bulletTextW, lineGap: 1.5 }) + 3.5;
      }
      measuredTermsH += 4;
    }

    const sigMinH = showSignature ? 122 : 0;
    const row2H = Math.max(sigMinH, measuredTermsH);
    let row2Y = row1Y + row1H + 12;

    if ((hasTerms || showSignature) && row2Y + row2H + 26 > 775) {
      doc.addPage();
      drawPageChrome();
      row2Y = 24;
    }

    if (hasTerms) {
      doc
        .font('Helvetica-Bold')
        .fontSize(7.4)
        .fillColor('#334155')
        .text('PAYMENT TERMS & CONDITIONS', left, row2Y + 2, { width: termsColW });
      doc
        .moveTo(left, row2Y + 13)
        .lineTo(left + termsColW - 4, row2Y + 13)
        .strokeColor('#e2e8f0')
        .lineWidth(0.5)
        .stroke();

      let ty = row2Y + 18;
      for (const bullet of bulletLines) {
        doc
          .font('Helvetica-Bold')
          .fontSize(6.8)
          .fillColor('#64748b')
          .text('•', left + 1, ty, { width: 8 });
        doc
          .font('Helvetica')
          .fontSize(6.8)
          .fillColor('#475569')
          .text(bullet, left + bulletTextOffset, ty, {
            width: bulletTextW,
            lineGap: 1.5,
            align: 'left',
          });
        ty = doc.y + 3.5;
      }
    }

    if (showSignature) {
      const sigY = row2Y;
      const sigH = row2H;
      if (palette.fullFrame) {
        doc.rect(rightPaneX, sigY, rightPaneW, sigH).fillAndStroke('#ffffff', palette.border);
      } else {
        doc.roundedRect(rightPaneX, sigY, rightPaneW, sigH, 4).fillAndStroke('#ffffff', '#cbd5e1');
      }
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#334155')
        .text(`For ${bizDisplay}`, rightPaneX + 10, sigY + 8, {
          width: rightPaneW - 20,
          align: 'right',
        });

      const rawSigImg = invoice.biz_signature_image_data
        ? String(invoice.biz_signature_image_data).trim()
        : '';
      const imgMatch = rawSigImg.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i);
      if (imgMatch) {
        try {
          const imgBuf = Buffer.from(imgMatch[2].replace(/\s+/g, ''), 'base64');
          doc.image(imgBuf, rightPaneX + 10, sigY + 22, {
            fit: [108, Math.max(60, sigH - 60)],
            valign: 'center',
          });
        } catch {
          // Ignore malformed uploaded signature image cleanly
        }
      }

      if (invoice.digitally_signed === 1) {
        const sealW = 136;
        const sealX = rightPaneX + rightPaneW - sealW - 10;
        const sealY = sigY + 22;
        const sealFill = palette.inkSaver ? '#ffffff' : '#ecfdf5';
        const sealBorder = palette.inkSaver ? '#4b5563' : '#10b981';
        const sealTitleColor = palette.inkSaver ? '#111827' : '#047857';
        const sealBodyColor = palette.inkSaver ? '#374151' : '#065f46';
        doc.roundedRect(sealX, sealY, sealW, 56, 3).fillAndStroke(sealFill, sealBorder);
        doc
          .font('Helvetica-Bold')
          .fontSize(6.4)
          .fillColor(sealTitleColor)
          .text('DIGITALLY SIGNED BY TENANT', sealX + 6, sealY + 5, { width: sealW - 12 });
        doc
          .font('Helvetica')
          .fontSize(6.1)
          .fillColor(sealBodyColor)
          .text(`Tenant: ${invoice.signed_by || bizDisplay}`, sealX + 6, sealY + 15, {
            width: sealW - 12,
            ellipsis: true,
          })
          .text(
            `At: ${String(invoice.signed_at || '').slice(0, 19).replace('T', ' ')}Z`,
            sealX + 6,
            sealY + 24,
            { width: sealW - 12 }
          )
          .text(
            `Key: ${String(invoice.signer_fingerprint || '').slice(0, 16)}`,
            sealX + 6,
            sealY + 33,
            { width: sealW - 12 }
          )
          .text(
            `Ed25519 · ${String(invoice.signature_digest || '').slice(0, 12)}`,
            sealX + 6,
            sealY + 42,
            { width: sealW - 12 }
          );
      }

      const lineY = sigY + sigH - 30;
      doc
        .moveTo(rightPaneX + 114, lineY)
        .lineTo(rightPaneX + rightPaneW - 10, lineY)
        .strokeColor('#94a3b8')
        .lineWidth(0.75)
        .stroke();

      doc
        .font('Helvetica')
        .fontSize(6.4)
        .fillColor('#94a3b8')
        .text('Company Stamp / Seal', rightPaneX + 10, sigY + sigH - 16, {
          width: 96,
          align: 'left',
        });

      const customSig = invoice.biz_signatory_name ? String(invoice.biz_signatory_name).trim() : '';
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor('#0f172a')
        .text(customSig || 'Authorised Signatory', rightPaneX + 108, lineY + 4, {
          width: rightPaneW - 118,
          align: 'right',
        });
      if (invoice.digitally_signed === 1) {
        doc
          .font('Helvetica')
          .fontSize(6.1)
          .fillColor(palette.inkSaver ? '#374151' : '#047857')
          .text('Digitally signed — no physical signature required', rightPaneX + 108, lineY + 15, {
            width: rightPaneW - 118,
            align: 'right',
          });
      } else if (customSig) {
        doc
          .font('Helvetica')
          .fontSize(7.2)
          .fillColor('#64748b')
          .text('Authorised Signatory', rightPaneX + 108, lineY + 15, {
            width: rightPaneW - 118,
            align: 'right',
          });
      }
    }

    const blockBottomY =
      hasTerms || showSignature ? row2Y + row2H : row1Y + row1H;
    const discY = Math.max(blockBottomY + 10, 782);
    doc
      .moveTo(left, discY - 5)
      .lineTo(rightEdge, discY - 5)
      .strokeColor('#e2e8f0')
      .lineWidth(0.5)
      .stroke();
    doc
      .font('Helvetica-Oblique')
      .fontSize(7.2)
      .fillColor('#64748b')
      .text(
        invoice.digitally_signed === 1
          ? 'This invoice is digitally signed by the authorized tenant entity; no physical signature is required.'
          : 'This is a computer-generated invoice.',
        left,
        discY,
        { width: pageWidth, align: 'center' }
      );

    doc.end();
  });
}
