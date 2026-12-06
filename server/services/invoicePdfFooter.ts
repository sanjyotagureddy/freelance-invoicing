import type PDFKit from 'pdfkit';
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
  templateFooterNotes?: string | null;
  invoice: Record<string, any>;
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
    templateFooterNotes,
    invoice,
  } = params;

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
          `At: ${String(invoice.signed_at || '')
            .slice(0, 19)
            .replace('T', ' ')}Z`,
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

  const blockBottomY = hasTerms || showSignature ? row2Y + row2H : row1Y + row1H;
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
}
