import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import { paiseToIndianWords } from '../../shared/amountInWords.js';
import { type InvoiceTemplateLayoutStyle } from '../../shared/types.js';
import { bpsToPercentString, formatInrPaise, paiseToDecimalString } from '../engine/money.js';
import { decryptSensitiveText } from '../utils/crypto.js';
import {
  buildPreviewInvoicePdfPayload,
  loadInvoicePdfPayload,
  splitLineItemDisplay,
  type InvoicePdfOptions,
  type PdfInvoiceDataPayload,
  type PreviewInvoicePdfParams,
} from './invoicePdfData.js';
import { renderPdfTermsAndFooter } from './invoicePdfFooter.js';
import {
  drawBrandTopChrome,
  drawBusinessMonogram,
  drawStatusPill,
  drawVectorQr,
  getPalette,
  type PdfTone,
} from './invoicePdfStyles.js';
import { PDF_SEAL_MARKER } from '../utils/sealVerifier.js';

export type { InvoicePdfOptions, PreviewInvoicePdfParams };

export function generateInvoicePdfBuffer(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  options?: InvoicePdfOptions
): Promise<{ buffer: Buffer; invoiceNumber: string }> {
  const payload = loadInvoicePdfPayload(db, businessId, invoiceId);
  return renderInvoicePdfFromRecords(db, businessId, payload, options);
}

export function generatePreviewInvoicePdfBuffer(
  db: DatabaseSync,
  businessId: number,
  params: PreviewInvoicePdfParams,
  options?: InvoicePdfOptions
): Promise<{ buffer: Buffer; invoiceNumber: string }> {
  const payload = buildPreviewInvoicePdfPayload(db, businessId, params);
  return renderInvoicePdfFromRecords(db, businessId, payload, options);
}

function renderInvoicePdfFromRecords(
  db: DatabaseSync,
  businessId: number,
  data: PdfInvoiceDataPayload,
  options?: InvoicePdfOptions
): Promise<{ buffer: Buffer; invoiceNumber: string }> {
  const { invoice, taxDetails, tdsDetails, items, payments, sealProof } = data;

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
    options?.printerFriendly ? 'PRINTER_FRIENDLY' : template?.layout_style || 'EXECUTIVE_BAND'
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
  const showSignature =
    template?.show_signature !== undefined ? template.show_signature === 1 : true;
  const showStamp =
    template?.show_stamp !== undefined
      ? template.show_stamp === 1
      : invoice.biz_show_stamp !== undefined
        ? invoice.biz_show_stamp === 1
        : true;
  const showQr = template?.show_qr_code !== undefined ? template.show_qr_code === 1 : true;

  const decryptedAccountNumber = bankAccount
    ? decryptSensitiveText(bankAccount.account_number_encrypted, `bank_accounts:${bankAccount.id}`)
    : null;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 36,
      bufferPages: true,
      info: {
        Title: `Invoice ${String(invoice.invoice_number)}`,
        ...(sealProof
          ? {
              Keywords: `${PDF_SEAL_MARKER}${Buffer.from(JSON.stringify(sealProof), 'utf8').toString('base64')}`,
            }
          : {}),
      },
    });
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
    const docType = String(invoice.document_type || 'INVOICE');
    const isGstEnabled = taxDetails?.gst_enabled === 1;
    const isComposition = taxDetails?.registration_type === 'COMPOSITION';
    const gstActive = Boolean(showTax && isGstEnabled && !isComposition);
    const allItemsNonTaxable =
      items.length > 0 &&
      items.every((it) => it.gst_taxability === 'EXEMPT' || it.gst_taxability === 'NON_GST');

    const invoiceHeading =
      options?.documentTitleOverride ||
      (docType === 'CREDIT_NOTE'
        ? 'CREDIT NOTE'
        : docType === 'DEBIT_NOTE'
          ? 'DEBIT NOTE'
          : !isGstEnabled
            ? 'INVOICE'
            : isComposition || (allItemsNonTaxable && taxDetails?.supply_type !== 'ZERO_RATED')
              ? 'BILL OF SUPPLY'
              : showTax
                ? 'TAX INVOICE'
                : 'INVOICE');

    const drawPageChrome = () => {
      drawBrandTopChrome(doc, palette, left, rightEdge);
    };

    drawPageChrome();

    const revisionNum = Number(invoice.revision_number || 0);
    const revSuffix = revisionNum > 0 ? ` (Internal Rev ${revisionNum})` : '';
    const statusText = String(invoice.status || '').replace(/_/g, ' ');
    const showStatus = statusText !== '' && statusText !== 'ISSUED';
    const metaLines: Array<[string, string]> = [
      [
        options?.documentNumberLabelOverride ||
          (docType === 'CREDIT_NOTE'
            ? 'Credit Note:'
            : docType === 'DEBIT_NOTE'
              ? 'Debit Note:'
              : 'Invoice No:'),
        String(invoice.invoice_number),
      ],
      ...(invoice.original_invoice_number
        ? ([
            [
              'Orig. Invoice:',
              `${invoice.original_invoice_number}${invoice.original_invoice_date ? ` (${invoice.original_invoice_date})` : ''}`,
            ],
          ] as Array<[string, string]>)
        : []),
      ...(revisionNum > 0
        ? ([['Revision:', `Internal Rev ${revisionNum}`]] as Array<[string, string]>)
        : []),
      [options?.documentDateLabelOverride || 'Invoice Date:', String(invoice.invoice_date)],
      [options?.dueDateLabelOverride || 'Due Date:', String(invoice.due_date || 'On Receipt')],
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
      ...(invoice.client_gstin
        ? [`GSTIN: ${invoice.client_gstin}`]
        : isGstEnabled
          ? ['GSTIN: Unregistered']
          : []),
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
    if (isGstEnabled && taxDetails) {
      supplyRows.push(['Supply Type', String(taxDetails.supply_type).replace(/_/g, ' ')]);
      supplyRows.push([
        'Reverse Charge',
        taxDetails.reverse_charge === 1 || invoice.reverse_charge === 1 ? 'Yes' : 'No',
      ]);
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
        .fillColor(palette.headerText)
        .text(invoiceHeading, left, bannerY + 5, { width: pageWidth, align: 'center' });

      const topRowY = bannerY + 22;
      const splitX = left + pageWidth * 0.56;
      const leftW = splitX - left;
      const rightW = rightEdge - splitX;

      const addrH = doc.heightOfString(String(invoice.biz_address || ''), { width: leftW - 18 });
      const supH = Math.max(84, 34 + addrH + 34);
      doc.font('Helvetica-Bold').fontSize(8.3);
      const measuredMetaRows = metaLines.map(([k, v]) => {
        const vh = doc.heightOfString(v, { width: rightW - 88 });
        return { k, v, h: Math.max(14, vh + 3) };
      });
      const metaContentH = measuredMetaRows.reduce((acc, r) => acc + r.h, 0);
      const metaH = Math.max(supH, 16 + metaContentH + 8);

      doc.rect(left, topRowY, leftW, metaH).stroke(palette.border);
      doc.rect(splitX, topRowY, rightW, metaH).stroke(palette.border);

      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .fillColor(palette.inkPrimary)
        .text(bizDisplay, left + 9, topRowY + 8, { width: leftW - 18 });
      doc
        .font('Helvetica')
        .fontSize(8.2)
        .fillColor(palette.inkSecondary)
        .text(String(invoice.biz_address || ''), left + 9, doc.y + 2, { width: leftW - 18 });
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(palette.inkPrimary)
        .text(bizTaxLineParts.join('  |  '), left + 9, doc.y + 3, { width: leftW - 18 });
      if (invoice.biz_email || invoice.biz_phone) {
        doc
          .font('Helvetica')
          .fontSize(7.8)
          .fillColor(palette.inkMuted)
          .text(
            [invoice.biz_email, invoice.biz_phone].filter(Boolean).join('  |  '),
            left + 9,
            doc.y + 2,
            {
              width: leftW - 18,
            }
          );
      }

      let my = topRowY + 10;
      for (const { k, v, h } of measuredMetaRows) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(palette.inkMuted)
          .text(k, splitX + 9, my, { width: 72 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.3)
          .fillColor(palette.inkPrimary)
          .text(v, splitX + 79, my, { width: rightW - 88, align: 'right' });
        my += h;
      }

      // Second Ruled Grid: Buyer & Supply Details
      const row2Y = topRowY + metaH;
      const buyerAddrH = doc.heightOfString(String(invoice.client_address || ''), {
        width: leftW - 18,
      });
      const row2H = Math.max(76, 30 + buyerAddrH + 34, 24 + supplyRows.length * 13 + 8);

      doc.rect(left, row2Y, leftW, row2H).stroke(palette.border);
      doc.rect(splitX, row2Y, rightW, row2H).stroke(palette.border);

      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor(palette.inkMuted)
        .text('BUYER (BILL TO)', left + 9, row2Y + 7);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(palette.inkPrimary)
        .text(String(invoice.client_name), left + 9, row2Y + 19, { width: leftW - 18 });
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(palette.inkSecondary)
        .text(String(invoice.client_address || ''), left + 9, doc.y + 2, { width: leftW - 18 });
      doc
        .font('Helvetica')
        .fontSize(7.8)
        .fillColor(palette.inkSecondary)
        .text(
          `State: ${invoice.client_state_name} (${invoice.client_state_code})   |   ${clientTaxIdLine}`,
          left + 9,
          doc.y + 3,
          { width: leftW - 18 }
        );

      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor(palette.inkMuted)
        .text('SUPPLY & DURATION', splitX + 9, row2Y + 7);
      let sry = row2Y + 20;
      for (const [k, v] of supplyRows) {
        doc
          .font('Helvetica')
          .fontSize(7.8)
          .fillColor(palette.inkMuted)
          .text(k, splitX + 9, sry, { width: 82 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor(palette.inkPrimary)
          .text(v, splitX + 90, sry, { width: rightW - 99, align: 'right' });
        sry += 13;
      }
      afterPartnerY = row2Y + row2H + 10;
    } else if (palette.style === 'MINIMAL_SLATE' || palette.style === 'PRINTER_FRIENDLY') {
      // Open Clean Minimal / Printer-Friendly Layout
      const headerY = 24;
      doc
        .font('Helvetica-Bold')
        .fontSize(17)
        .fillColor(palette.inkPrimary)
        .text(bizDisplay, left, headerY, {
          width: 315,
        });
      doc
        .font('Helvetica')
        .fontSize(8.3)
        .fillColor(palette.inkMuted)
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
        .fillColor(palette.inkPrimary)
        .text(`# ${invoice.invoice_number}${revSuffix}`, rightEdge - 190, headerY + 24, {
          width: 190,
          align: 'right',
        });
      if (showStatus) {
        doc
          .font('Helvetica')
          .fontSize(8.2)
          .fillColor(palette.inkMuted)
          .text(`Status: ${statusText}`, rightEdge - 190, headerY + 39, {
            width: 190,
            align: 'right',
          });
      }

      // Soft Mint Metadata Strip
      const stripY = Math.max(leftBottomY, headerY + (showStatus ? 56 : 44)) + 10;
      doc
        .roundedRect(left, stripY, pageWidth, 34, 4)
        .fillAndStroke(palette.softFill, palette.softBorder);
      const minimalPeriod =
        billingPeriodText ||
        (invoice.duration_months
          ? `${invoice.duration_months} Month${Number(invoice.duration_months) === 1 ? '' : 's'}`
          : '');
      const stripItems: Array<[string, string]> = [
        ['INVOICE DATE', String(invoice.invoice_date)],
        ['DUE DATE', String(invoice.due_date || 'On Receipt')],
        ...(minimalPeriod
          ? ([['BILLING PERIOD', String(minimalPeriod)]] as Array<[string, string]>)
          : []),
      ];
      const cellW = pageWidth / stripItems.length;
      stripItems.forEach(([lbl, val], idx) => {
        const cx = left + idx * cellW + 10;
        doc
          .font('Helvetica-Bold')
          .fontSize(6.8)
          .fillColor(palette.secondary)
          .text(lbl, cx, stripY + 6, {
            width: cellW - 14,
          });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.2)
          .fillColor(palette.inkPrimary)
          .text(val, cx, stripY + 17, {
            width: cellW - 14,
            ellipsis: true,
          });
      });

      // Open Two-Column Recipient & Supply Block
      const partnerY = stripY + 46;
      const colW = (pageWidth - 20) / 2;
      const rightColX = left + colW + 20;

      doc
        .font('Helvetica-Bold')
        .fontSize(7.6)
        .fillColor(palette.primary)
        .text('BILLED TO', left, partnerY);
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor(palette.inkPrimary)
        .text(String(invoice.client_name), left, partnerY + 13, { width: colW });
      doc
        .font('Helvetica')
        .fontSize(8.3)
        .fillColor(palette.inkMuted)
        .text(String(invoice.client_address || ''), left, doc.y + 2, { width: colW });
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(palette.inkSecondary)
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
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(palette.inkSubtle)
          .text(k, rightColX, sry, { width: 88 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.2)
          .fillColor(palette.inkPrimary)
          .text(v, rightColX + 88, sry, { width: colW - 88, align: 'right' });
        sry += 13;
      }

      afterPartnerY = Math.max(leftColEnd, sry) + 12;
      doc
        .moveTo(left, afterPartnerY - 4)
        .lineTo(rightEdge, afterPartnerY - 4)
        .strokeColor(palette.ruleDefault)
        .lineWidth(0.75)
        .stroke();
    } else {
      // EXECUTIVE_BAND Layout (Default)
      const headerY = 24;
      const metaW = 224;
      const leftHeaderW = pageWidth - metaW - 12;
      const monoSize = 28;
      const bizX = left + monoSize + 9;
      const bizW = leftHeaderW - monoSize - 9;
      drawBusinessMonogram(doc, bizDisplay, left, headerY + 1, monoSize, palette);
      doc
        .font('Helvetica-Bold')
        .fontSize(16)
        .fillColor(palette.inkPrimary)
        .text(bizDisplay, bizX, headerY, {
          width: bizW,
        });

      let hy = doc.y + 3;
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(palette.inkMuted)
        .text(String(invoice.biz_address || ''), bizX, hy, {
          width: bizW,
        });
      hy = doc.y + 4;
      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(palette.inkSecondary)
        .text(bizTaxLineParts.join('   |   '), bizX, hy, {
          width: bizW,
        });
      hy = doc.y + 2;
      if (invoice.biz_email || invoice.biz_phone) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(palette.inkSubtle)
          .text([invoice.biz_email, invoice.biz_phone].filter(Boolean).join('   •   '), bizX, hy, {
            width: bizW,
          });
        hy = doc.y + 2;
      }

      const metaX = rightEdge - metaW;
      doc.font('Helvetica-Bold').fontSize(8.3);
      const measuredMetaRows = metaLines.map(([k, v]) => {
        const vh = doc.heightOfString(v, { width: metaW - 84 });
        return { k, v, h: Math.max(13.5, vh + 3) };
      });
      const metaContentH = measuredMetaRows.reduce((acc, r) => acc + r.h, 0);
      const metaBoxH = 32 + metaContentH + 6;
      doc
        .roundedRect(metaX, headerY, metaW, metaBoxH, 4)
        .fillAndStroke('#ffffff', palette.headerBorder);
      doc.rect(metaX + 0.5, headerY + 0.5, metaW - 1, 24).fill(palette.headerBg);
      doc
        .moveTo(metaX, headerY + 25)
        .lineTo(metaX + metaW, headerY + 25)
        .strokeColor(palette.headerBorder)
        .lineWidth(0.75)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(11.5)
        .fillColor(palette.headerText)
        .text(invoiceHeading, metaX + 10, headerY + 7, { width: metaW - 20, align: 'right' });

      if (showStatus) {
        const rawStatus = String(invoice.status || '').toUpperCase();
        const statusTone: PdfTone =
          rawStatus === 'PAID'
            ? 'success'
            : rawStatus === 'PARTIALLY_PAID'
              ? 'warning'
              : rawStatus === 'CANCELLED'
                ? 'danger'
                : 'neutral';
        drawStatusPill(doc, statusText, metaX + 8 + 70, headerY + 5.5, palette, statusTone);
      }

      let my = headerY + 32;
      for (const { k, v, h } of measuredMetaRows) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(palette.inkSubtle)
          .text(k, metaX + 10, my, { width: 66 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.3)
          .fillColor(palette.inkPrimary)
          .text(v, metaX + 74, my, {
            width: metaW - 84,
            align: 'right',
          });
        my += h;
      }

      const partnerY = Math.max(hy, headerY + metaBoxH) + 12;
      const colGap = 11;
      const cardW = (pageWidth - colGap) / 2;
      const rightCardX = left + cardW + colGap;

      const billAddrH = doc.heightOfString(String(invoice.client_address || ''), {
        width: cardW - 20,
      });
      const billMinH = Math.max(84, 38 + billAddrH + 34);
      const supplyMinH = 26 + supplyRows.length * 12.2 + 6;
      const cardH = Math.max(billMinH, supplyMinH);

      // Left Card: BILL TO
      doc.roundedRect(left, partnerY, cardW, cardH, 4).fillAndStroke('#ffffff', palette.border);
      if (!palette.inkSaver) {
        doc.rect(left + 0.5, partnerY + 0.5, cardW - 1, 18).fill(palette.cardHeaderFill);
      }
      doc
        .moveTo(left, partnerY + 18)
        .lineTo(left + cardW, partnerY + 18)
        .strokeColor(palette.ruleSubtle)
        .lineWidth(0.5)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor(palette.inkSecondary)
        .text('BILL TO (RECIPIENT)', left + 10, partnerY + 5);

      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor(palette.inkPrimary)
        .text(String(invoice.client_name), left + 10, partnerY + 24, { width: cardW - 20 });
      doc
        .font('Helvetica')
        .fontSize(8.4)
        .fillColor(palette.inkMuted)
        .text(String(invoice.client_address || ''), left + 10, doc.y + 2, { width: cardW - 20 });
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(palette.inkSecondary)
        .text(
          `State: ${invoice.client_state_name} (${invoice.client_state_code})`,
          left + 10,
          doc.y + 3,
          { width: cardW - 20 }
        );
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(palette.inkPrimary)
        .text(clientTaxIdLine, left + 10, doc.y + 2, { width: cardW - 20 });

      // Right Card: SUPPLY & COMPLIANCE DETAILS
      doc
        .roundedRect(rightCardX, partnerY, cardW, cardH, 4)
        .fillAndStroke('#ffffff', palette.border);
      if (!palette.inkSaver) {
        doc.rect(rightCardX + 0.5, partnerY + 0.5, cardW - 1, 18).fill(palette.cardHeaderFill);
      }
      doc
        .moveTo(rightCardX, partnerY + 18)
        .lineTo(rightCardX + cardW, partnerY + 18)
        .strokeColor(palette.ruleSubtle)
        .lineWidth(0.5)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor(palette.inkSecondary)
        .text('SUPPLY & COMPLIANCE DETAILS', rightCardX + 10, partnerY + 5);

      let sry = partnerY + 23;
      for (const [k, v] of supplyRows) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor(palette.inkSubtle)
          .text(k, rightCardX + 10, sry, { width: 82 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.1)
          .fillColor(palette.inkPrimary)
          .text(v, rightCardX + 92, sry, { width: cardW - 102, align: 'right' });
        sry += 12.2;
      }

      afterPartnerY = partnerY + cardH + 10;
    }

    // =========================================================================
    // LINE ITEMS TABLE (Shared Across Templates, Style-Aware Chrome)
    // =========================================================================
    const cols = gstActive
      ? showSac
        ? [
            { label: '#', x: left, w: 20, align: 'center' as const },
            { label: 'Description', x: left + 20, w: 156, align: 'left' as const },
            { label: 'SAC', x: left + 176, w: 40, align: 'left' as const },
            { label: 'Qty', x: left + 216, w: 40, align: 'right' as const },
            { label: 'Rate', x: left + 256, w: 52, align: 'right' as const },
            { label: 'Taxable', x: left + 308, w: 60, align: 'right' as const },
            { label: 'GST %', x: left + 368, w: 36, align: 'right' as const },
            { label: 'Tax Amt', x: left + 404, w: 51, align: 'right' as const },
            { label: 'Total', x: left + 455, w: 68.28, align: 'right' as const },
          ]
        : [
            { label: '#', x: left, w: 20, align: 'center' as const },
            { label: 'Description', x: left + 20, w: 196, align: 'left' as const },
            { label: 'Qty', x: left + 216, w: 40, align: 'right' as const },
            { label: 'Rate', x: left + 256, w: 52, align: 'right' as const },
            { label: 'Taxable', x: left + 308, w: 60, align: 'right' as const },
            { label: 'GST %', x: left + 368, w: 36, align: 'right' as const },
            { label: 'Tax Amt', x: left + 404, w: 51, align: 'right' as const },
            { label: 'Total', x: left + 455, w: 68.28, align: 'right' as const },
          ]
      : showSac
        ? [
            { label: '#', x: left, w: 20, align: 'center' as const },
            { label: 'Description', x: left + 20, w: 279, align: 'left' as const },
            { label: 'SAC', x: left + 299, w: 44, align: 'left' as const },
            { label: 'Qty', x: left + 343, w: 44, align: 'right' as const },
            { label: 'Rate', x: left + 387, w: 62, align: 'right' as const },
            { label: 'Amount', x: left + 449, w: 74.28, align: 'right' as const },
          ]
        : [
            { label: '#', x: left, w: 20, align: 'center' as const },
            { label: 'Description', x: left + 20, w: 323, align: 'left' as const },
            { label: 'Qty', x: left + 343, w: 44, align: 'right' as const },
            { label: 'Rate', x: left + 387, w: 62, align: 'right' as const },
            { label: 'Amount', x: left + 449, w: 74.28, align: 'right' as const },
          ];

    const drawTableHeader = (y: number) => {
      const headerH = 23;
      if (palette.minimalOpen) {
        if (!palette.inkSaver) {
          doc.rect(left, y, pageWidth, headerH).fill(palette.tableHeaderBg);
        }
        doc
          .moveTo(left, y)
          .lineTo(rightEdge, y)
          .strokeColor(palette.headerBorder)
          .lineWidth(1.25)
          .stroke();
        doc
          .moveTo(left, y + headerH)
          .lineTo(rightEdge, y + headerH)
          .strokeColor(palette.border)
          .lineWidth(0.75)
          .stroke();
      } else if (palette.fullFrame) {
        doc.rect(left, y, pageWidth, headerH).fillAndStroke(palette.tableHeaderBg, palette.border);
      } else {
        doc
          .rect(left, y, pageWidth, headerH)
          .fillAndStroke(palette.tableHeaderBg, palette.softBorder);
      }
      doc.font('Helvetica-Bold').fontSize(7.6).fillColor(palette.tableHeaderText);
      for (const col of cols) {
        doc.text(col.label, col.x + 3, y + 7.5, { width: col.w - 6, align: col.align });
      }
      return y + headerH;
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
        .strokeColor(palette.verticalGrid ? palette.border : palette.ruleDefault)
        .lineWidth(0.6)
        .stroke();
      doc
        .moveTo(left, tableY + bannerH)
        .lineTo(rightEdge, tableY + bannerH)
        .strokeColor(palette.verticalGrid ? palette.border : palette.ruleDefault)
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
        .fillColor(palette.inkSecondary)
        .text(title, left + 6, tableY + 5, { width: 260 });
      if (subtotalPaise !== null) {
        doc
          .font('Helvetica-Bold')
          .fontSize(7.4)
          .fillColor(palette.inkPrimary)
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
      const subLabelW = cols[1].w - 13;
      doc.font('Helvetica').fontSize(7.0);
      const measuredSubs = subEntries.map((sub) => {
        const displayLabel = sub.dateText ? `${sub.label} (${sub.dateText})` : sub.label;
        const h = doc.heightOfString(displayLabel, { width: subLabelW });
        return { ...sub, displayLabel, height: Math.max(9, h) };
      });
      const subBlockH =
        measuredSubs.length > 0
          ? 3 + measuredSubs.reduce((acc, s) => acc + s.height + 1.5, -1.5)
          : 0;
      const descHeight = headH + subBlockH;
      const rowHeight = Math.max(20, descHeight + 9);
      return { headline, measuredSubs, subLabelW, headH, rowHeight };
    };

    sections.forEach((section, sectionIdx) => {
      if (section.title && section.rows.length > 0) {
        closeVerticalGridSegment(segmentStartY, tableY);
        const firstLayout = measureRowLayout(section.rows[0]);
        const sectionGap = sectionIdx > 0 ? 10 : 0;
        if (tableY + sectionGap + 18 + firstLayout.rowHeight > 765) {
          startNewTablePage();
        } else if (sectionGap > 0) {
          tableY += sectionGap;
          segmentStartY = tableY;
        }
        drawSectionBanner(section.title, section.subtotalPaise);
      }

      section.rows.forEach((item, indexInSection) => {
        const { headline, measuredSubs, subLabelW, headH, rowHeight } = measureRowLayout(item);

        if (tableY + rowHeight > 765) {
          startNewTablePage();
        }

        if (indexInSection % 2 === 1 && !palette.verticalGrid && !palette.inkSaver) {
          doc.rect(left, tableY, pageWidth, rowHeight).fill(palette.zebraBg);
        }

        const qtyStr = (item.quantity_milli / 1000).toFixed(
          item.quantity_milli % 1000 === 0 ? 0 : 2
        );
        const rateStr = formatInrPaise(item.unit_price_paise, '');
        const gstStr = showTax ? bpsToPercentString(item.gst_rate_bps) : '-';
        const taxAmtStr = showTax ? formatInrPaise(item.total_gst_paise, '') : '0.00';
        const totalStr = formatInrPaise(
          gstActive ? item.line_total_paise : item.taxable_value_paise,
          ''
        );

        const cellY = tableY + 5;
        doc.font('Helvetica').fontSize(8.2).fillColor(palette.inkMuted);
        doc.text(String(indexInSection + 1), cols[0].x + 2, cellY, {
          width: cols[0].w - 4,
          align: 'center',
        });

        const qtyColIdx = showSac ? 3 : 2;
        const rateColIdx = qtyColIdx + 1;
        const taxableColIdx = qtyColIdx + 2;

        doc.font('Helvetica-Bold').fontSize(8.2).fillColor(palette.inkPrimary);
        doc.text(headline, cols[1].x + 3, cellY, { width: cols[1].w - 6 });
        if (measuredSubs.length > 0) {
          const subStartY = cellY + headH + 2.5;
          let sy = subStartY;
          for (const sub of measuredSubs) {
            doc
              .font('Helvetica')
              .fontSize(7.0)
              .fillColor(palette.inkMuted)
              .text(sub.displayLabel, cols[1].x + 10, sy, { width: subLabelW });
            if (sub.qtyText) {
              doc
                .font('Helvetica')
                .fontSize(6.9)
                .fillColor(palette.inkMuted)
                .text(sub.qtyText, cols[qtyColIdx].x + 3, sy, {
                  width: cols[qtyColIdx].w - 6,
                  align: 'right',
                });
            }
            if (sub.rateText) {
              doc
                .font('Helvetica')
                .fontSize(6.9)
                .fillColor(palette.inkMuted)
                .text(sub.rateText, cols[rateColIdx].x + 3, sy, {
                  width: cols[rateColIdx].w - 6,
                  align: 'right',
                });
            }
            if (sub.amountText) {
              doc
                .font('Helvetica')
                .fontSize(6.9)
                .fillColor(palette.inkSecondary)
                .text(sub.amountText, cols[taxableColIdx].x + 3, sy, {
                  width: cols[taxableColIdx].w - 6,
                  align: 'right',
                });
            }
            sy += sub.height + 1.5;
          }
          const subEndY = sy - 1.5;
          doc
            .moveTo(cols[1].x + 6, subStartY + 1)
            .lineTo(cols[1].x + 6, subEndY)
            .strokeColor(palette.ruleDefault)
            .lineWidth(0.9)
            .stroke();
        }
        doc.fontSize(8.2);

        doc.font('Helvetica').fillColor(palette.inkSecondary);
        let ci = 2;
        if (showSac) {
          doc.text(item.sac_code || '-', cols[ci].x + 3, cellY, { width: cols[ci].w - 6 });
          ci++;
        }
        doc.text(qtyStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
        ci++;
        doc.text(rateStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
        ci++;
        if (gstActive) {
          doc.text(formatInrPaise(item.taxable_value_paise, ''), cols[ci].x + 3, cellY, {
            width: cols[ci].w - 6,
            align: 'right',
          });
          ci++;
          doc.text(gstStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
          ci++;
          doc.text(taxAmtStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });
          ci++;
        }
        doc.font('Helvetica-Bold').fillColor(palette.inkPrimary);
        doc.text(totalStr, cols[ci].x + 3, cellY, { width: cols[ci].w - 6, align: 'right' });

        tableY += rowHeight;
        doc
          .moveTo(left, tableY)
          .lineTo(rightEdge, tableY)
          .strokeColor(palette.verticalGrid ? palette.border : palette.ruleSubtle)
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

      if (cursorY + boxH > 765) {
        doc.addPage();
        drawPageChrome();
        cursorY = 24;
      }

      if (palette.inkSaver) {
        doc.roundedRect(left, cursorY, pageWidth, boxH, 3).fillAndStroke('#ffffff', palette.border);
      } else if (palette.fullFrame) {
        doc.rect(left, cursorY, pageWidth, boxH).fillAndStroke(palette.softFill, palette.border);
      } else {
        doc
          .roundedRect(left, cursorY, pageWidth, boxH, 3)
          .fillAndStroke(palette.softFill, palette.softBorder);
        doc.rect(left, cursorY, 3, boxH).fill(palette.secondary);
      }

      doc
        .font('Helvetica-Bold')
        .fontSize(8.2)
        .fillColor(palette.inkPrimary)
        .text('NET PAYABLE IN WORDS: ', left + 10, cursorY + 7, {
          continued: true,
          width: pageWidth - 20,
        });
      doc.font('Helvetica').fillColor(palette.inkSecondary).text(netWords);

      if (grossWords) {
        doc
          .font('Helvetica-Bold')
          .fontSize(7.6)
          .fillColor(palette.inkSubtle)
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
    const leftPaneW = 246;
    const rightPaneX = left + leftPaneW + 12;
    const rightPaneW = pageWidth - leftPaneW - 12;

    // 1) Pre-build Totals Summary rows to compute exact Row 1 height
    const totalsRows: Array<{
      label: string;
      val: string;
      bold?: boolean;
      color?: string;
      highlight?: boolean;
    }> = [
      {
        label: gstActive ? 'Taxable Amount' : 'Subtotal',
        val: formatInrPaise(invoice.taxable_value_paise),
      },
    ];
    if (gstActive && taxDetails) {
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
    if (
      showTds &&
      tdsDetails &&
      tdsDetails.tds_applicable === 1 &&
      tdsDetails.tds_amount_paise > 0
    ) {
      totalsRows.push({
        label: `Less: TDS (${tdsDetails.tds_section || 'TDS'} @ ${bpsToPercentString(tdsDetails.rate_bps)})`,
        val: `-${formatInrPaise(tdsDetails.tds_amount_paise)}`,
        color: palette.warning,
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
      color: palette.success,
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

    if (cursorY + row1H + 14 > 780) {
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
        .strokeColor(palette.ruleSubtle)
        .lineWidth(0.5)
        .stroke();
      doc
        .font('Helvetica-Bold')
        .fontSize(7.8)
        .fillColor(palette.inkSecondary)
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
        doc
          .font('Helvetica-Bold')
          .fontSize(8.2)
          .fillColor(palette.inkPrimary)
          .text(bankAccount.bank_name, left + 10, by, {
            width: bankTextW,
          });
        by = doc.y + 2;
        doc.font('Helvetica').fontSize(7.7).fillColor(palette.inkSecondary);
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
          doc.font('Helvetica').fillColor(palette.inkMuted);
          by = doc.y + 2;
        }
        if (bankAccount.payment_instructions && by < row1Y + row1H - 18) {
          doc
            .fontSize(7.2)
            .fillColor(palette.inkSubtle)
            .text(bankAccount.payment_instructions, left + 10, by + 2, {
              width: bankTextW,
              height: row1Y + row1H - by - 6,
              ellipsis: true,
            });
        }
      } else if (showQr) {
        doc
          .font('Helvetica')
          .fontSize(7.8)
          .fillColor(palette.inkMuted)
          .text(
            `Scan the QR code to verify invoice ${invoice.invoice_number} details offline.`,
            left + 10,
            row1Y + 32,
            { width: leftPaneW - qrBoxSize - 30 }
          );
      }

      if (showQr) {
        const qrX = hasBankInfo
          ? left + leftPaneW - qrBoxSize - 10
          : left + leftPaneW - qrBoxSize - 14;
        const qrY = row1Y + 26;
        const hasPaidInFull =
          String(invoice.status || '') === 'PAID' ||
          (Number(invoice.actual_cash_received_paise || 0) > 0 &&
            Number(invoice.remaining_balance_paise || 0) <= 0);
        const payPaise =
          invoice.remaining_balance_paise > 0
            ? invoice.remaining_balance_paise
            : invoice.net_payable_paise;
        const hasUpiQr = Boolean(!hasPaidInFull && showUpi && bankAccount?.upi_id && payPaise > 0);
        const sigSuffix = sealProof
          ? `|SEAL:${sealProof.digest.slice(0, 12)}|FP:${sealProof.signerFingerprint.slice(0, 12)}|SIG:${sealProof.signature.slice(0, 24)}`
          : invoice.digitally_signed === 1 && invoice.signature_digest
            ? `|SEAL:${String(invoice.signature_digest).slice(0, 12)}`
            : '';
        const qrPayload = hasUpiQr
          ? `upi://pay?pa=${encodeURIComponent(bankAccount!.upi_id)}&pn=${encodeURIComponent(bizDisplay)}&am=${paiseToDecimalString(payPaise)}&cu=INR&tn=${encodeURIComponent(`Inv ${invoice.invoice_number}`)}`
          : sealProof
            ? `LEKHYRA-SEAL|INV:${invoice.invoice_number}|DT:${invoice.invoice_date}|NET:${paiseToDecimalString(invoice.net_payable_paise)}|FP:${sealProof.signerFingerprint}|DIGEST:${sealProof.digest}|SIG:${sealProof.signature}`
            : `LEKHYRA|INV:${invoice.invoice_number}|DT:${invoice.invoice_date}|NET:${paiseToDecimalString(invoice.net_payable_paise)}|GSTIN:${taxDetails?.gstin || 'NA'}|PAN:${invoice.biz_pan || 'NA'}${sigSuffix}`;

        drawVectorQr(doc, qrPayload, qrX, qrY, qrBoxSize, palette.inkPrimary);
        doc
          .roundedRect(qrX - 3, qrY - 3, qrBoxSize + 6, qrBoxSize + 6, 2)
          .strokeColor(palette.ruleDefault)
          .lineWidth(0.75)
          .stroke();

        doc
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .fillColor(palette.inkPrimary)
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
            .fillColor(palette.inkMuted)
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
      doc
        .roundedRect(totalsBoxX, row1Y, totalsBoxW, row1H, 4)
        .fillAndStroke('#ffffff', palette.border);
    }

    const innerTotalsPad = Math.max(10, Math.floor((row1H - totalsRows.length * 16) / 2));
    let sy = row1Y + innerTotalsPad;
    for (const row of totalsRows) {
      if (row.highlight && !palette.inkSaver) {
        doc.rect(totalsBoxX + 1, sy - 3, totalsBoxW - 2, 18).fill(palette.headerBg);
        doc.rect(totalsBoxX + 1, sy - 3, 3, 18).fill(palette.primary);
      } else if (row.highlight && palette.inkSaver) {
        doc
          .moveTo(totalsBoxX + 6, sy - 3)
          .lineTo(totalsBoxX + totalsBoxW - 6, sy - 3)
          .strokeColor(palette.border)
          .lineWidth(0.6)
          .stroke();
      }
      doc
        .font(row.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(row.highlight ? 9.2 : 8.3)
        .fillColor(row.color || palette.inkPrimary);
      doc.text(row.label, totalsBoxX + 10, sy, { width: 135, align: 'left' });
      doc.text(row.val, totalsBoxX + 145, sy, { width: totalsBoxW - 155, align: 'right' });
      sy += 16;
    }

    const statutoryDeclarations: string[] = [];
    if (isComposition) {
      statutoryDeclarations.push(
        'Composition taxable person, not eligible to collect tax on supplies.'
      );
    }
    if (taxDetails?.supply_type === 'ZERO_RATED') {
      statutoryDeclarations.push(
        invoice.lut_arn
          ? `Supply meant for export / SEZ under LUT without payment of IGST (LUT ARN: ${invoice.lut_arn}).`
          : 'Supply meant for export / SEZ without payment of IGST.'
      );
    }
    if (invoice.is_pure_agent_reimbursement === 1) {
      statutoryDeclarations.push(
        'Reimbursable expenses recovered strictly as Pure Agent under CGST Rule 33 (actual third-party outlays without markup).'
      );
    }
    const mergedFooterNotes = [template?.footer_notes?.trim(), ...statutoryDeclarations]
      .filter(Boolean)
      .join('\n');

    renderPdfTermsAndFooter({
      doc,
      palette,
      drawPageChrome,
      left,
      pageWidth,
      rightEdge,
      leftPaneW,
      rightPaneX,
      rightPaneW,
      row1Y,
      row1H,
      bizDisplay,
      showSignature,
      showStamp,
      templateFooterNotes: mergedFooterNotes || null,
      invoice,
      payments,
    });

    const pageRange = doc.bufferedPageRange();
    if (pageRange.count > 1) {
      for (
        let pageIdx = pageRange.start;
        pageIdx < pageRange.start + pageRange.count;
        pageIdx += 1
      ) {
        doc.switchToPage(pageIdx);
        doc
          .font('Helvetica')
          .fontSize(6.8)
          .fillColor(palette.inkSubtle)
          .text(`Page ${pageIdx - pageRange.start + 1} of ${pageRange.count}`, left, 804, {
            width: pageWidth,
            align: 'right',
            lineBreak: false,
          });
      }
    }

    if (String(invoice.status || '').toUpperCase() === 'CANCELLED') {
      const { start, count } = doc.bufferedPageRange();
      const watermarkColor = palette.inkSaver ? palette.border : palette.danger;
      const watermarkOpacity = palette.inkSaver ? 0.1 : 0.12;
      for (let pageIdx = start; pageIdx < start + count; pageIdx += 1) {
        doc.switchToPage(pageIdx);
        const cx = doc.page.width / 2;
        const cy = doc.page.height / 2;
        doc.save();
        doc.fillOpacity(watermarkOpacity);
        doc.rotate(-40, { origin: [cx, cy] });
        doc
          .font('Helvetica-Bold')
          .fontSize(78)
          .fillColor(watermarkColor)
          .text('CANCELLED', cx - 260, cy - 28, {
            width: 520,
            align: 'center',
            lineBreak: false,
          });
        doc.restore();
      }
    }

    doc.end();
  });
}
