import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import { paiseToIndianWords } from '../../shared/amountInWords.js';
import { STATUTORY_DISCLAIMER } from '../../shared/types.js';
import { formatInrPaise } from '../engine/money.js';
import { notFound } from '../utils/errors.js';

export function generatePaymentReceiptPdfBuffer(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  paymentId: number
): Promise<{ buffer: Buffer; receiptNumber: string }> {
  const row = db
    .prepare(
      `SELECT p.*,
              i.invoice_number, i.invoice_date, i.net_payable_paise,
              i.actual_cash_received_paise, i.remaining_balance_paise, i.status AS invoice_status,
              c.name AS client_name, c.billing_address AS client_address,
              c.pan AS client_pan, c.gstin AS client_gstin,
              b.name AS biz_name, b.legal_name AS biz_legal_name, b.address AS biz_address,
              b.pan AS biz_pan, b.email AS biz_email, b.phone AS biz_phone,
              b.signatory_name AS biz_signatory_name,
              ba.bank_name, ba.account_number_last4, ba.ifsc,
              gc.gstin AS biz_gstin
       FROM payments p
       JOIN invoices i ON i.id = p.invoice_id AND i.business_id = p.business_id
       JOIN clients c ON c.id = p.client_id AND c.business_id = p.business_id
       JOIN businesses b ON b.id = p.business_id AND b.deleted_at IS NULL
       LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id AND ba.business_id = p.business_id
       LEFT JOIN gst_configurations gc ON gc.business_id = p.business_id AND gc.is_active = 1
       WHERE p.id = ? AND p.invoice_id = ? AND p.business_id = ?`
    )
    .get(paymentId, invoiceId, businessId) as Record<string, any> | undefined;

  if (!row) {
    throw notFound('Payment entry not found for this invoice.');
  }

  const receiptNumber = `RCPT-${String(paymentId).padStart(5, '0')}`;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 42,
      info: {
        Title: `Payment Receipt ${receiptNumber}`,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => {
      resolve({ buffer: Buffer.concat(chunks), receiptNumber });
    });
    doc.on('error', reject);

    const left = 42;
    const pageWidth = doc.page.width - left * 2;
    const bizDisplay = String(row.biz_legal_name || row.biz_name);
    const amountWords = paiseToIndianWords(Number(row.amount_paise || 0));

    // Top accent rule
    doc.rect(0, 0, doc.page.width, 4).fill('#0f766e');

    // Header
    doc
      .font('Helvetica-Bold')
      .fontSize(16)
      .fillColor('#0f172a')
      .text('PAYMENT RECEIPT', left, 32, { align: 'left' });
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#0f766e')
      .text(receiptNumber, left, 35, { width: pageWidth, align: 'right' });

    doc.font('Helvetica-Bold').fontSize(11).fillColor('#1e293b').text(bizDisplay, left, 60);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#475569')
      .text(String(row.biz_address || ''), left, 76, { width: pageWidth * 0.62 });

    const bizTaxMeta = [
      row.biz_gstin ? `GSTIN: ${row.biz_gstin}` : null,
      row.biz_pan ? `PAN: ${row.biz_pan}` : null,
      row.biz_email ? String(row.biz_email) : null,
      row.biz_phone ? String(row.biz_phone) : null,
    ]
      .filter(Boolean)
      .join('  •  ');
    if (bizTaxMeta) {
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#64748b')
        .text(bizTaxMeta, left, doc.y + 3);
    }

    const dividerY = Math.max(doc.y + 14, 126);
    doc
      .moveTo(left, dividerY)
      .lineTo(left + pageWidth, dividerY)
      .strokeColor('#cbd5e1')
      .lineWidth(0.75)
      .stroke();

    // Receipt Details & Client Box
    const boxY = dividerY + 14;
    const halfWidth = (pageWidth - 16) / 2;

    doc.roundedRect(left, boxY, halfWidth, 96, 6).fillAndStroke('#f8fafc', '#cbd5e1');
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#64748b')
      .text('RECEIVED FROM', left + 12, boxY + 10);
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#0f172a')
      .text(String(row.client_name), left + 12, boxY + 24, { width: halfWidth - 24 });
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(String(row.client_address || ''), left + 12, boxY + 40, {
        width: halfWidth - 24,
        height: 36,
      });
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#475569')
      .text(
        [
          row.client_gstin ? `GSTIN: ${row.client_gstin}` : null,
          row.client_pan ? `PAN: ${row.client_pan}` : null,
        ]
          .filter(Boolean)
          .join('  |  ') || 'Unregistered / Individual',
        left + 12,
        boxY + 78,
        { width: halfWidth - 24 }
      );

    const rightX = left + halfWidth + 16;
    doc.roundedRect(rightX, boxY, halfWidth, 96, 6).fillAndStroke('#f8fafc', '#cbd5e1');
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#64748b')
      .text('RECEIPT SUMMARY', rightX + 12, boxY + 10);

    const receiptMeta: Array<[string, string]> = [
      ['Payment Date:', String(row.payment_date)],
      ['Payment Mode:', String(row.payment_mode || 'NEFT')],
      ['Reference / UTR:', String(row.reference_number || '-')],
      ['Invoice Reference:', `${row.invoice_number} (${row.invoice_date})`],
    ];
    let my = boxY + 25;
    for (const [k, v] of receiptMeta) {
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#475569')
        .text(k, rightX + 12, my);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#0f172a')
        .text(v, rightX + 95, my, { width: halfWidth - 107, align: 'right' });
      my += 16;
    }

    // Highlight Amount Box
    const amtBoxY = boxY + 114;
    doc.roundedRect(left, amtBoxY, pageWidth, 68, 6).fillAndStroke('#f0fdfa', '#5eead4');
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#0f766e')
      .text('AMOUNT RECEIVED (INR)', left + 16, amtBoxY + 12);
    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor('#0f172a')
      .text(formatInrPaise(Number(row.amount_paise || 0)), left + 16, amtBoxY + 10, {
        width: pageWidth - 32,
        align: 'right',
      });
    doc
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(`In words: ${amountWords}`, left + 16, amtBoxY + 40, {
        width: pageWidth - 32,
      });

    // Invoice Settlement Breakdown
    const settleY = amtBoxY + 86;
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text('Settlement & Deposit Details', left, settleY);

    const detailRows: Array<[string, string]> = [
      ['Invoice Net Payable:', formatInrPaise(Number(row.net_payable_paise || 0))],
      ['Cumulative Cash Received:', formatInrPaise(Number(row.actual_cash_received_paise || 0))],
      ['Remaining Balance Due:', formatInrPaise(Number(row.remaining_balance_paise || 0))],
      [
        'Receiving Bank Account:',
        row.bank_name
          ? `${row.bank_name} (XXXX${row.account_number_last4 || ''}${row.ifsc ? `, IFSC: ${row.ifsc}` : ''})`
          : 'Not specified',
      ],
      ['Receipt Status:', row.is_reversed === 1 ? 'REVERSED' : 'CONFIRMED'],
    ];

    let dy = settleY + 20;
    for (const [label, val] of detailRows) {
      doc.rect(left, dy, pageWidth, 22).fillAndStroke('#ffffff', '#e2e8f0');
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#475569')
        .text(label, left + 10, dy + 6);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(row.is_reversed === 1 && label === 'Receipt Status:' ? '#b91c1c' : '#0f172a')
        .text(val, left + 180, dy + 6, { width: pageWidth - 190, align: 'right' });
      dy += 22;
    }

    if (row.notes) {
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#334155')
        .text('Notes:', left, dy + 14);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#475569')
        .text(String(row.notes), left, dy + 27, { width: pageWidth });
    }

    if (row.is_reversed === 1) {
      doc.save();
      doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc
        .font('Helvetica-Bold')
        .fontSize(54)
        .fillColor('#dc2626')
        .fillOpacity(0.16)
        .text('REVERSED', 110, doc.page.height / 2 - 30, { align: 'center', width: 380 });
      doc.restore();
    }

    // Signatory & Disclaimer Footer
    const footerY = doc.page.height - 96;
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(
        row.biz_signatory_name
          ? `For ${bizDisplay} — Authorized Signatory: ${row.biz_signatory_name}`
          : `For ${bizDisplay} (Computer-generated receipt)`,
        left,
        footerY
      );
    doc
      .font('Helvetica')
      .fontSize(7.2)
      .fillColor('#64748b')
      .text(STATUTORY_DISCLAIMER, left, footerY + 20, { width: pageWidth });

    doc.end();
  });
}
