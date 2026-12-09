import type PDFKit from 'pdfkit';
import { formatInrPaise } from '../engine/money.js';
import { formatLineItemDate } from './invoicePdfData.js';
import type { StylePalette } from './invoicePdfStyles.js';

export interface RenderPdfFooterParams {
  doc: PDFKit.PDFDocument;
  palette: StylePalette;
  drawPageChrome: () => void;
  left: number;
  pageWidth: number;
  rightEdge: number;
  leftPaneW: number;
  rightPaneX: number;
  rightPaneW: number;
  row1Y: number;
  row1H: number;
  bizDisplay: string;
  showSignature: boolean;
  showStamp?: boolean;
  templateFooterNotes?: string | null;
  invoice: Record<string, any>;
  payments?: Array<Record<string, any>>;
}

function renderPdfPaymentReceipts(params: {
  doc: PDFKit.PDFDocument;
  palette: StylePalette;
  drawPageChrome: () => void;
  left: number;
  pageWidth: number;
  startY: number;
  invoice: Record<string, any>;
  payments: Array<Record<string, any>>;
}): number {
  const { doc, palette, drawPageChrome, left, pageWidth, startY, invoice, payments } = params;
  if (!payments || payments.length === 0) return startY;

  const dateW = 68;
  const methodW = 72;
  const amountW = 92;
  const detailsW = pageWidth - 20 - dateW - methodW - amountW - 18;
  const headerH = 18;
  const colHeadH = 15;

  const measuredRows = payments.map((p) => {
    const detailsParts = [
      p.reference_number ? `Ref: ${String(p.reference_number).trim()}` : null,
      p.notes ? String(p.notes).trim() : null,
    ].filter(Boolean) as string[];
    const detailsText = detailsParts.join('  •  ') || '—';
    doc.font('Helvetica').fontSize(7.5);
    const textH = doc.heightOfString(detailsText, { width: detailsW });
    const rowH = Math.max(16, textH + 6);
    return {
      dateText: formatLineItemDate(p.payment_date) || String(p.payment_date || ''),
      methodText: String(p.payment_mode || '').replace(/_/g, ' '),
      detailsText,
      amountText: formatInrPaise(Number(p.amount_paise || 0)),
      rowH,
    };
  });

  const firstBlockMinH = headerH + colHeadH + (measuredRows[0]?.rowH || 16) + 8;
  let cursorY = startY;
  if (cursorY + firstBlockMinH + 14 > 775) {
    doc.addPage();
    drawPageChrome();
    cursorY = 24;
  }

  const drawBoxHeader = (boxY: number, isContinuation: boolean) => {
    const label = isContinuation ? 'PAYMENT RECEIPTS LOG (CONTINUED)' : 'PAYMENT RECEIPTS LOG';
    if (!palette.inkSaver) {
      doc.rect(left + 0.5, boxY + 0.5, pageWidth - 1, headerH).fill(palette.cardHeaderFill);
    }
    doc
      .moveTo(left, boxY)
      .lineTo(left + pageWidth, boxY)
      .strokeColor(palette.border)
      .lineWidth(0.75)
      .stroke();
    doc
      .moveTo(left, boxY + headerH)
      .lineTo(left + pageWidth, boxY + headerH)
      .strokeColor(palette.ruleSubtle)
      .lineWidth(0.5)
      .stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .fillColor(palette.inkSecondary)
      .text(label, left + 10, boxY + 5, { width: pageWidth * 0.55 });

    const remaining = Number(invoice.remaining_balance_paise || 0);
    const statusLabel =
      remaining <= 0
        ? `${payments.length} Receipt(s) • Paid in Full (${formatInrPaise(Number(invoice.actual_cash_received_paise || 0))})`
        : `${payments.length} Receipt(s) • Received ${formatInrPaise(Number(invoice.actual_cash_received_paise || 0))} • Due ${formatInrPaise(remaining)}`;
    doc
      .font('Helvetica-Bold')
      .fontSize(7.4)
      .fillColor(
        remaining <= 0 ? (palette.inkSaver ? palette.inkPrimary : palette.success) : palette.warning
      )
      .text(statusLabel, left + pageWidth * 0.4, boxY + 5.5, {
        width: pageWidth * 0.6 - 10,
        align: 'right',
      });

    const colY = boxY + headerH + 4;
    const xDate = left + 10;
    const xMethod = xDate + dateW + 6;
    const xDetails = xMethod + methodW + 6;
    const xAmount = xDetails + detailsW + 6;
    doc.font('Helvetica-Bold').fontSize(6.9).fillColor(palette.inkSubtle);
    doc.text('DATE', xDate, colY, { width: dateW });
    doc.text('METHOD', xMethod, colY, { width: methodW });
    doc.text('REFERENCE / NOTES', xDetails, colY, { width: detailsW });
    doc.text('AMOUNT', xAmount, colY, { width: amountW, align: 'right' });
    doc
      .moveTo(left + 8, boxY + headerH + colHeadH)
      .lineTo(left + pageWidth - 8, boxY + headerH + colHeadH)
      .strokeColor(palette.ruleSubtle)
      .lineWidth(0.5)
      .stroke();
    return boxY + headerH + colHeadH + 3;
  };

  let segStartY = cursorY;
  let py = drawBoxHeader(segStartY, false);

  const closeBoxSegment = (topY: number, bottomY: number) => {
    doc
      .moveTo(left, topY)
      .lineTo(left, bottomY)
      .moveTo(left + pageWidth, topY)
      .lineTo(left + pageWidth, bottomY)
      .moveTo(left, bottomY)
      .lineTo(left + pageWidth, bottomY)
      .strokeColor(palette.border)
      .lineWidth(0.75)
      .stroke();
  };

  for (let i = 0; i < measuredRows.length; i++) {
    const row = measuredRows[i];
    if (py + row.rowH + 6 > 775) {
      closeBoxSegment(segStartY, py + 2);
      doc.addPage();
      drawPageChrome();
      segStartY = 24;
      py = drawBoxHeader(segStartY, true);
    }

    const xDate = left + 10;
    const xMethod = xDate + dateW + 6;
    const xDetails = xMethod + methodW + 6;
    const xAmount = xDetails + detailsW + 6;

    doc.font('Helvetica').fontSize(7.6).fillColor(palette.inkPrimary);
    doc.text(row.dateText, xDate, py + 2, { width: dateW });
    doc.font('Helvetica-Bold').fontSize(7.4).fillColor(palette.inkSecondary);
    doc.text(row.methodText, xMethod, py + 2, { width: methodW });
    doc.font('Helvetica').fontSize(7.5).fillColor(palette.inkMuted);
    doc.text(row.detailsText, xDetails, py + 2, { width: detailsW });
    doc
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .fillColor(palette.inkSaver ? palette.inkPrimary : palette.success)
      .text(row.amountText, xAmount, py + 2, { width: amountW, align: 'right' });

    py += row.rowH;
    if (i < measuredRows.length - 1) {
      doc
        .moveTo(left + 10, py - 1)
        .lineTo(left + pageWidth - 10, py - 1)
        .strokeColor(palette.ruleSubtle)
        .lineWidth(0.5)
        .stroke();
    }
  }

  const endY = py + 4;
  closeBoxSegment(segStartY, endY);
  return endY;
}

export function renderPdfTermsAndFooter(params: RenderPdfFooterParams): void {
  const {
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
    showStamp = true,
    templateFooterNotes,
    invoice,
    payments = [],
  } = params;

  const afterPaymentsY =
    payments.length > 0
      ? renderPdfPaymentReceipts({
          doc,
          palette,
          drawPageChrome,
          left,
          pageWidth,
          startY: row1Y + row1H + 10,
          invoice,
          payments,
        })
      : row1Y + row1H;

  const rawTerms = [templateFooterNotes?.trim(), invoice.notes?.trim()].filter(Boolean).join('\n');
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
    measuredTermsH = 18;
    for (const b of bulletLines) {
      measuredTermsH += doc.heightOfString(b, { width: bulletTextW, lineGap: 1.5 }) + 3.5;
    }
    measuredTermsH += 4;
  }

  const sigMinH = showSignature ? 122 : 0;
  const row2H = Math.max(sigMinH, measuredTermsH);
  let row2Y = afterPaymentsY + 12;

  if ((hasTerms || showSignature) && row2Y + row2H + 16 > 780) {
    doc.addPage();
    drawPageChrome();
    row2Y = 24;
  }

  if (hasTerms) {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.4)
      .fillColor(palette.inkSecondary)
      .text('PAYMENT TERMS & CONDITIONS', left, row2Y + 2, { width: termsColW });
    doc
      .moveTo(left, row2Y + 13)
      .lineTo(left + termsColW - 4, row2Y + 13)
      .strokeColor(palette.ruleSubtle)
      .lineWidth(0.5)
      .stroke();

    let ty = row2Y + 18;
    for (const bullet of bulletLines) {
      doc
        .font('Helvetica-Bold')
        .fontSize(6.8)
        .fillColor(palette.inkSubtle)
        .text('•', left + 1, ty, { width: 8 });
      doc
        .font('Helvetica')
        .fontSize(6.8)
        .fillColor(palette.inkMuted)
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
      doc
        .roundedRect(rightPaneX, sigY, rightPaneW, sigH, 4)
        .fillAndStroke('#ffffff', palette.border);
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor(palette.inkSecondary)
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
        const alignRightAboveSig = !showStamp && invoice.digitally_signed !== 1;
        doc.image(
          imgBuf,
          alignRightAboveSig ? rightPaneX + rightPaneW - 118 : rightPaneX + 10,
          sigY + 22,
          {
            fit: [108, Math.max(54, sigH - 60)],
            align: alignRightAboveSig ? 'right' : undefined,
            valign: 'center',
          }
        );
      } catch {
        // Ignore malformed uploaded signature image cleanly
      }
    }

    if (invoice.digitally_signed === 1) {
      const sealW = 136;
      const sealX = rightPaneX + rightPaneW - sealW - 10;
      const sealY = sigY + 24;
      const sealFill = palette.inkSaver ? '#ffffff' : palette.successSoft;
      const sealBorder = palette.inkSaver ? palette.border : palette.successBorder;
      const sealTitleColor = palette.inkSaver ? palette.inkPrimary : palette.success;
      const sealBodyColor = palette.inkSaver ? palette.inkMuted : palette.inkSecondary;
      doc.roundedRect(sealX, sealY, sealW, 51, 3).fillAndStroke(sealFill, sealBorder);
      doc
        .font('Helvetica-Bold')
        .fontSize(6.2)
        .fillColor(sealTitleColor)
        .text('SELF-SIGNED INTEGRITY SEAL', sealX + 6, sealY + 5, { width: sealW - 12 });
      const userTag = invoice.signed_by_user ? ` (@${String(invoice.signed_by_user)})` : '';
      doc
        .font('Helvetica')
        .fontSize(5.9)
        .fillColor(sealBodyColor)
        .text(`Entity: ${invoice.signed_by || bizDisplay}${userTag}`, sealX + 6, sealY + 14.5, {
          width: sealW - 12,
          height: 7,
          lineBreak: false,
          ellipsis: true,
        })
        .text(
          `At: ${String(invoice.signed_at || '')
            .slice(0, 19)
            .replace('T', ' ')}Z`,
          sealX + 6,
          sealY + 23.5,
          { width: sealW - 12 }
        )
        .text(
          `Key: ${String(invoice.signer_fingerprint || '').slice(0, 16)}`,
          sealX + 6,
          sealY + 32.5,
          { width: sealW - 12 }
        )
        .text(
          `Ed25519 · ${String(invoice.signature_digest || '').slice(0, 12)}`,
          sealX + 6,
          sealY + 41.5,
          { width: sealW - 12 }
        );
    }

    const lineY = sigY + sigH - 30;
    doc
      .moveTo(rightPaneX + 114, lineY)
      .lineTo(rightPaneX + rightPaneW - 10, lineY)
      .strokeColor(palette.ruleDefault)
      .lineWidth(0.75)
      .stroke();

    if (showStamp) {
      doc
        .font('Helvetica')
        .fontSize(6.4)
        .fillColor(palette.inkSubtle)
        .text('Company Stamp / Seal', rightPaneX + 10, sigY + sigH - 16, {
          width: 96,
          align: 'left',
        });
    }

    const customSig = invoice.biz_signatory_name ? String(invoice.biz_signatory_name).trim() : '';
    doc
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .fillColor(palette.inkPrimary)
      .text(customSig || 'Authorised Signatory', rightPaneX + 108, lineY + 4, {
        width: rightPaneW - 118,
        align: 'right',
      });
    if (invoice.digitally_signed === 1) {
      doc
        .font('Helvetica')
        .fontSize(6)
        .fillColor(palette.inkSaver ? palette.inkMuted : palette.success)
        .text('Self-signed Ed25519 integrity seal', rightPaneX + 108, lineY + 15, {
          width: rightPaneW - 118,
          align: 'right',
        });
    } else if (customSig) {
      doc
        .font('Helvetica')
        .fontSize(7.2)
        .fillColor(palette.inkSubtle)
        .text('Authorised Signatory', rightPaneX + 108, lineY + 15, {
          width: rightPaneW - 118,
          align: 'right',
        });
    }
  }

  const blockBottomY = hasTerms || showSignature ? row2Y + row2H : row1Y + row1H;
  const discY = Math.max(blockBottomY + 10, 782);
  doc
    .moveTo(left, discY - 5)
    .lineTo(rightEdge, discY - 5)
    .strokeColor(palette.ruleSubtle)
    .lineWidth(0.5)
    .stroke();
  doc
    .font('Helvetica-Oblique')
    .fontSize(6.8)
    .fillColor(palette.inkSubtle)
    .text(
      invoice.digitally_signed === 1
        ? 'This is a computer-generated invoice with a self-signed Ed25519 integrity seal.'
        : 'This is a computer-generated invoice.',
      left,
      discY,
      { width: pageWidth, align: 'center' }
    );
}
