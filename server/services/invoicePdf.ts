import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import { STATUTORY_DISCLAIMER } from '../../shared/types.js';
import { bpsToPercentString, formatInrPaise } from '../engine/money.js';
import { decryptSensitiveText } from '../utils/crypto.js';

export function generateInvoicePdfBuffer(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): Promise<{ buffer: Buffer; invoiceNumber: string }> {
  const invoice = db
    .prepare(
      `SELECT i.*, b.name AS biz_name, b.legal_name AS biz_legal_name, b.address AS biz_address,
              b.pan AS biz_pan, b.email AS biz_email, b.phone AS biz_phone,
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

  const template =
    (invoice.template_id
      ? (db
          .prepare('SELECT * FROM invoice_templates WHERE id = ? AND business_id = ?')
          .get(invoice.template_id, businessId) as Record<string, any> | undefined)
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

  const showTax = template ? template.show_tax_section === 1 : true;
  const showBank = template ? template.show_bank_section === 1 : true;
  const showUpi = template ? template.show_upi === 1 : true;
  const showTds = template ? template.show_tds_section === 1 : true;
  const showSac = template ? template.show_sac_code === 1 : true;
  const showPos = template ? template.show_place_of_supply === 1 : true;
  const showRounding = template ? template.show_rounding_adjustment === 1 : true;

  const decryptedAccountNumber = bankAccount
    ? decryptSensitiveText(bankAccount.account_number_encrypted)
    : null;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => {
      resolve({
        buffer: Buffer.concat(chunks),
        invoiceNumber: String(invoice.invoice_number),
      });
    });
    doc.on('error', reject);

    const pageWidth = doc.page.width - 80;

    // Header
    doc.font('Helvetica-Bold').fontSize(18).fillColor('#0f172a').text(invoice.biz_legal_name || invoice.biz_name, 40, 40);
    doc.font('Helvetica').fontSize(9).fillColor('#475569').text(invoice.biz_address, 40, 62, { width: 290 });
    let headerLeftY = doc.y + 4;
    if (showTax && taxDetails?.gstin) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#1e293b').text(`GSTIN: ${taxDetails.gstin}`, 40, headerLeftY);
      headerLeftY += 13;
    }
    if (invoice.biz_pan) {
      doc.font('Helvetica').fontSize(9).fillColor('#475569').text(`PAN: ${invoice.biz_pan}`, 40, headerLeftY);
      headerLeftY += 13;
    }
    if (invoice.biz_email || invoice.biz_phone) {
      doc.text([invoice.biz_email, invoice.biz_phone].filter(Boolean).join(' | '), 40, headerLeftY);
      headerLeftY += 13;
    }

    // Invoice Title & Meta (Right)
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#1d4ed8').text(
      showTax && taxDetails?.gst_enabled === 1 ? 'TAX INVOICE' : 'INVOICE',
      350,
      40,
      { width: 205, align: 'right' }
    );
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text(`# ${invoice.invoice_number}`, 350, 66, { width: 205, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor('#475569')
      .text(`Date: ${invoice.invoice_date}`, 350, 82, { width: 205, align: 'right' })
      .text(`Financial Year: ${invoice.financial_year}`, 350, 95, { width: 205, align: 'right' });
    if (invoice.due_date) {
      doc.text(`Due Date: ${invoice.due_date}`, 350, 108, { width: 205, align: 'right' });
    }
    doc.text(`Status: ${invoice.status}`, 350, invoice.due_date ? 121 : 108, { width: 205, align: 'right' });

    const topDividerY = Math.max(headerLeftY, 140) + 8;
    doc.moveTo(40, topDividerY).lineTo(40 + pageWidth, topDividerY).strokeColor('#cbd5e1').stroke();

    // Bill To & Place of Supply
    const billY = topDividerY + 12;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#64748b').text('BILL TO', 40, billY);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#0f172a').text(invoice.client_name, 40, billY + 14);
    doc.font('Helvetica').fontSize(9).fillColor('#475569').text(invoice.client_address, 40, billY + 29, { width: 260 });
    let billLeftY = doc.y + 3;
    if (invoice.client_gstin) {
      doc.text(`Client GSTIN: ${invoice.client_gstin}`, 40, billLeftY);
      billLeftY += 12;
    }
    if (invoice.client_pan) {
      doc.text(`Client PAN: ${invoice.client_pan}`, 40, billLeftY);
      billLeftY += 12;
    }

    if (showPos) {
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#64748b').text('SUPPLY DETAILS', 330, billY);
      doc.font('Helvetica').fontSize(9).fillColor('#1e293b')
        .text(
          `Place of Supply: ${invoice.place_of_supply_state_name} (${invoice.place_of_supply_state_code})`,
          330,
          billY + 15,
          { width: 225 }
        );
      if (showTax && taxDetails) {
        doc.text(`Supply Type: ${taxDetails.supply_type.replace('_', ' ')}`, 330, doc.y + 3, { width: 225 });
        doc.text(`Pricing Mode: ${taxDetails.pricing_mode}`, 330, doc.y + 3, { width: 225 });
      }
    }

    // Line items table
    let tableY = Math.max(billLeftY, doc.y) + 18;
    const cols = showSac
      ? [
          { label: 'Description', x: 40, w: 175, align: 'left' as const },
          { label: 'SAC', x: 215, w: 50, align: 'left' as const },
          { label: 'Qty', x: 265, w: 35, align: 'right' as const },
          { label: 'Taxable', x: 300, w: 72, align: 'right' as const },
          { label: 'GST', x: 372, w: 42, align: 'right' as const },
          { label: 'Tax Amt', x: 414, w: 65, align: 'right' as const },
          { label: 'Total', x: 479, w: 76, align: 'right' as const },
        ]
      : [
          { label: 'Description', x: 40, w: 225, align: 'left' as const },
          { label: 'Qty', x: 265, w: 35, align: 'right' as const },
          { label: 'Taxable', x: 300, w: 72, align: 'right' as const },
          { label: 'GST', x: 372, w: 42, align: 'right' as const },
          { label: 'Tax Amt', x: 414, w: 65, align: 'right' as const },
          { label: 'Total', x: 479, w: 76, align: 'right' as const },
        ];

    doc.rect(40, tableY, pageWidth, 22).fill('#f1f5f9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1e293b');
    for (const col of cols) {
      doc.text(col.label, col.x + 3, tableY + 7, { width: col.w - 6, align: col.align });
    }
    tableY += 26;

    doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
    for (const item of items) {
      if (tableY > 680) {
        doc.addPage();
        tableY = 40;
      }
      const qtyStr = (item.quantity_milli / 1000).toFixed(item.quantity_milli % 1000 === 0 ? 0 : 2);
      const gstStr = showTax ? bpsToPercentString(item.gst_rate_bps) : '-';
      const taxAmtStr = showTax ? formatInrPaise(item.total_gst_paise, '') : '0.00';
      const totalStr = formatInrPaise(showTax ? item.line_total_paise : item.taxable_value_paise, '');

      const descHeight = doc.heightOfString(item.description, { width: cols[0].w - 6 });
      const rowHeight = Math.max(18, descHeight + 6);

      doc.text(item.description, cols[0].x + 3, tableY, { width: cols[0].w - 6 });
      let ci = 1;
      if (showSac) {
        doc.text(item.sac_code || '-', cols[ci].x + 3, tableY, { width: cols[ci].w - 6 });
        ci++;
      }
      doc.text(qtyStr, cols[ci].x + 3, tableY, { width: cols[ci].w - 6, align: 'right' });
      ci++;
      doc.text(formatInrPaise(item.taxable_value_paise, ''), cols[ci].x + 3, tableY, {
        width: cols[ci].w - 6,
        align: 'right',
      });
      ci++;
      doc.text(gstStr, cols[ci].x + 3, tableY, { width: cols[ci].w - 6, align: 'right' });
      ci++;
      doc.text(taxAmtStr, cols[ci].x + 3, tableY, { width: cols[ci].w - 6, align: 'right' });
      ci++;
      doc.text(totalStr, cols[ci].x + 3, tableY, { width: cols[ci].w - 6, align: 'right' });

      tableY += rowHeight;
      doc.moveTo(40, tableY - 2).lineTo(40 + pageWidth, tableY - 2).strokeColor('#e2e8f0').stroke();
    }

    // Summary & Bank Details side-by-side
    let bottomY = tableY + 14;
    if (bottomY > 600) {
      doc.addPage();
      bottomY = 40;
    }

    // Left: Bank & Payment Instructions
    if (showBank && bankAccount) {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#0f172a').text('BANK & PAYMENT DETAILS', 40, bottomY);
      let by = bottomY + 15;
      doc.font('Helvetica').fontSize(8.5).fillColor('#334155');
      doc.text(`Account Holder: ${bankAccount.account_holder}`, 40, by, { width: 260 });
      by = doc.y + 2;
      doc.text(`Bank Name: ${bankAccount.bank_name}${bankAccount.branch ? ` (${bankAccount.branch})` : ''}`, 40, by, { width: 260 });
      by = doc.y + 2;
      doc.text(`Account Number: ${decryptedAccountNumber}`, 40, by, { width: 260 });
      by = doc.y + 2;
      doc.text(`IFSC Code: ${bankAccount.ifsc}`, 40, by, { width: 260 });
      by = doc.y + 2;
      if (bankAccount.swift_bic) {
        doc.text(`SWIFT/BIC: ${bankAccount.swift_bic}`, 40, by, { width: 260 });
        by = doc.y + 2;
      }
      if (showUpi && bankAccount.upi_id) {
        doc.font('Helvetica-Bold').text(`UPI ID: ${bankAccount.upi_id}`, 40, by, { width: 260 });
        doc.font('Helvetica');
        by = doc.y + 2;
      }
      if (bankAccount.payment_instructions) {
        doc.text(`Instructions: ${bankAccount.payment_instructions}`, 40, by + 2, { width: 260 });
      }
    }

    // Right: Tax & Totals Breakdown
    let sy = bottomY;
    const summaryLabelX = 320;
    const summaryValX = 450;
    const drawSummaryRow = (label: string, val: string, bold = false, color = '#0f172a') => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(color);
      doc.text(label, summaryLabelX, sy, { width: 125, align: 'left' });
      doc.text(val, summaryValX, sy, { width: 105, align: 'right' });
      sy += 15;
    };

    drawSummaryRow('Taxable Amount', formatInrPaise(invoice.taxable_value_paise));
    if (showTax && taxDetails) {
      if (taxDetails.cgst_paise > 0 || taxDetails.supply_type === 'INTRA_STATE') {
        drawSummaryRow('CGST', formatInrPaise(taxDetails.cgst_paise));
        drawSummaryRow('SGST / UTGST', formatInrPaise(taxDetails.sgst_paise));
      }
      if (taxDetails.igst_paise > 0 || taxDetails.supply_type === 'INTER_STATE') {
        drawSummaryRow('IGST', formatInrPaise(taxDetails.igst_paise));
      }
      if (taxDetails.total_gst_paise === 0 && taxDetails.supply_type !== 'INTRA_STATE' && taxDetails.supply_type !== 'INTER_STATE') {
        drawSummaryRow(`Tax (${taxDetails.supply_type})`, formatInrPaise(0));
      }
    }
    if (showRounding && invoice.rounding_adjustment_paise !== 0) {
      drawSummaryRow('Rounding Adjustment', formatInrPaise(invoice.rounding_adjustment_paise));
    }
    doc.moveTo(summaryLabelX, sy - 2).lineTo(555, sy - 2).strokeColor('#cbd5e1').stroke();
    sy += 3;
    drawSummaryRow('Gross Invoice Value', formatInrPaise(invoice.gross_invoice_amount_paise), true);

    if (showTds && tdsDetails && tdsDetails.tds_applicable === 1 && tdsDetails.tds_amount_paise > 0) {
      drawSummaryRow(
        `Less: TDS (${tdsDetails.tds_section || 'TDS'} @ ${bpsToPercentString(tdsDetails.rate_bps)})`,
        `-${formatInrPaise(tdsDetails.tds_amount_paise)}`,
        false,
        '#b45309'
      );
      doc.moveTo(summaryLabelX, sy - 2).lineTo(555, sy - 2).strokeColor('#94a3b8').stroke();
      sy += 4;
      drawSummaryRow('Net Amount Payable', formatInrPaise(invoice.net_payable_paise), true, '#1d4ed8');
    } else {
      drawSummaryRow('Net Amount Payable', formatInrPaise(invoice.net_payable_paise), true, '#1d4ed8');
    }

    drawSummaryRow('Cash Received', formatInrPaise(invoice.actual_cash_received_paise), false, '#15803d');
    drawSummaryRow('Remaining Balance', formatInrPaise(invoice.remaining_balance_paise), true);

    // Footer & Disclaimer
    const footerY = Math.max(sy, doc.y) + 25;
    if (template?.footer_notes) {
      doc.font('Helvetica').fontSize(8.5).fillColor('#475569').text(template.footer_notes, 40, footerY, { width: pageWidth });
    }
    doc.font('Helvetica-Oblique').fontSize(7.5).fillColor('#64748b').text(STATUTORY_DISCLAIMER, 40, Math.max(doc.y + 10, 745), {
      width: pageWidth,
    });

    doc.end();
  });
}
