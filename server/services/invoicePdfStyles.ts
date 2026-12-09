import QRCode from 'qrcode';
import type { InvoiceTemplateLayoutStyle } from '../../shared/types.js';

export interface StylePalette {
  style: InvoiceTemplateLayoutStyle;
  primary: string;
  secondary: string;
  accent: string;
  topStripPrimary: string;
  topStripSecondary: string;
  softFill: string;
  softBorder: string;
  headerBg: string;
  headerText: string;
  headerBorder: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  zebraBg: string;
  border: string;
  ruleDefault: string;
  ruleSubtle: string;
  cardHeaderFill: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  inkSubtle: string;
  success: string;
  successSoft: string;
  successBorder: string;
  warning: string;
  danger: string;
  verticalGrid: boolean;
  fullFrame: boolean;
  minimalOpen: boolean;
  inkSaver: boolean;
}

export function getPalette(style: InvoiceTemplateLayoutStyle): StylePalette {
  if (style === 'PRINTER_FRIENDLY') {
    return {
      style,
      primary: '#111827',
      secondary: '#4b5563',
      accent: '#4b5563',
      topStripPrimary: '#d1d5db',
      topStripSecondary: '#ffffff',
      softFill: '#ffffff',
      softBorder: '#9ca3af',
      headerBg: '#ffffff',
      headerText: '#111827',
      headerBorder: '#4b5563',
      tableHeaderBg: '#ffffff',
      tableHeaderText: '#111827',
      zebraBg: '#ffffff',
      border: '#6b7280',
      ruleDefault: '#9ca3af',
      ruleSubtle: '#d1d5db',
      cardHeaderFill: '#ffffff',
      inkPrimary: '#111827',
      inkSecondary: '#1f2937',
      inkMuted: '#374151',
      inkSubtle: '#4b5563',
      success: '#111827',
      successSoft: '#ffffff',
      successBorder: '#4b5563',
      warning: '#1f2937',
      danger: '#111827',
      verticalGrid: false,
      fullFrame: false,
      minimalOpen: true,
      inkSaver: true,
    };
  }
  if (style === 'CLASSIC_LEDGER') {
    // Sand 60-30-10 alignment: Warm Ivory / Earth Brown / Soft Amber
    return {
      style,
      primary: '#51432e',
      secondary: '#927044',
      accent: '#d5ad68',
      topStripPrimary: '#51432e',
      topStripSecondary: '#d5ad68',
      softFill: '#faf7f0',
      softBorder: '#d7cbb8',
      headerBg: '#f3ede1',
      headerText: '#3b3020',
      headerBorder: '#9c8b72',
      tableHeaderBg: '#f3ede1',
      tableHeaderText: '#3b3020',
      zebraBg: '#ffffff',
      border: '#7d6e58',
      ruleDefault: '#cfc3ae',
      ruleSubtle: '#eae2d3',
      cardHeaderFill: '#faf7f0',
      inkPrimary: '#241d14',
      inkSecondary: '#443828',
      inkMuted: '#5f513e',
      inkSubtle: '#746652',
      success: '#1e6b47',
      successSoft: '#e7f5ec',
      successBorder: '#b6dec7',
      warning: '#8a5616',
      danger: '#b4232c',
      verticalGrid: true,
      fullFrame: true,
      minimalOpen: false,
      inkSaver: false,
    };
  }
  if (style === 'MINIMAL_SLATE') {
    // Ocean 60-30-10 alignment: Gypsum White / Prussian Blue / Sky Accent
    return {
      style,
      primary: '#416b8a',
      secondary: '#213a5c',
      accent: '#8ebdd5',
      topStripPrimary: '#213a5c',
      topStripSecondary: '#8ebdd5',
      softFill: '#f5f7f8',
      softBorder: '#c5d6e2',
      headerBg: '#ebf2f7',
      headerText: '#213a5c',
      headerBorder: '#b0c8d8',
      tableHeaderBg: '#f5f7f8',
      tableHeaderText: '#213a5c',
      zebraBg: '#fafbfc',
      border: '#cbd5e1',
      ruleDefault: '#d5dde4',
      ruleSubtle: '#e8edf2',
      cardHeaderFill: '#f5f7f8',
      inkPrimary: '#132236',
      inkSecondary: '#2d4059',
      inkMuted: '#475c75',
      inkSubtle: '#61748a',
      success: '#1e6b47',
      successSoft: '#e7f5ec',
      successBorder: '#b6dec7',
      warning: '#8a5616',
      danger: '#b4232c',
      verticalGrid: false,
      fullFrame: false,
      minimalOpen: true,
      inkSaver: false,
    };
  }
  // EXECUTIVE_BAND (Lekhyra Default Branded: Forest 60-30-10 — Oat Milk / Deep Forest / Forest Green & Tomato Accent)
  return {
    style: 'EXECUTIVE_BAND',
    primary: '#367456',
    secondary: '#173b2f',
    accent: '#e85a45',
    topStripPrimary: '#173b2f',
    topStripSecondary: '#e85a45',
    softFill: '#f6f5ef',
    softBorder: '#b6d1c3',
    headerBg: '#e6f0eb',
    headerText: '#173b2f',
    headerBorder: '#b6d1c3',
    tableHeaderBg: '#e6f0eb',
    tableHeaderText: '#173b2f',
    zebraBg: '#f6f5ef',
    border: '#c2beae',
    ruleDefault: '#dcd9cd',
    ruleSubtle: '#eceae0',
    cardHeaderFill: '#f6f5ef',
    inkPrimary: '#1f3028',
    inkSecondary: '#395044',
    inkMuted: '#566b60',
    inkSubtle: '#6b7e73',
    success: '#1e6b47',
    successSoft: '#e7f5ec',
    successBorder: '#b6dec7',
    warning: '#8a5616',
    danger: '#b4232c',
    verticalGrid: false,
    fullFrame: false,
    minimalOpen: false,
    inkSaver: false,
  };
}

export function getBrandPdfPalette(): StylePalette {
  return getPalette('EXECUTIVE_BAND');
}

export type PdfTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

export function getInitials(name: string): string {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'LK';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

export function drawBrandTopChrome(
  doc: PDFKit.PDFDocument,
  palette: StylePalette,
  left = 36,
  rightEdge = doc.page.width - 36
): void {
  if (palette.inkSaver) {
    doc
      .moveTo(left, 14)
      .lineTo(rightEdge, 14)
      .strokeColor(palette.ruleSubtle)
      .lineWidth(0.75)
      .stroke();
    return;
  }
  doc.rect(0, 0, doc.page.width, 3.5).fill(palette.topStripPrimary);
  if (palette.topStripSecondary !== '#ffffff') {
    doc.rect(0, 3.5, doc.page.width, 1.3).fill(palette.topStripSecondary);
  }
}

export function drawBusinessMonogram(
  doc: PDFKit.PDFDocument,
  name: string,
  x: number,
  y: number,
  size: number,
  palette: StylePalette
): void {
  if (palette.inkSaver) {
    doc.roundedRect(x, y, size, size, 5).fillAndStroke('#ffffff', palette.border);
    doc
      .font('Helvetica-Bold')
      .fontSize(Math.round(size * 0.42))
      .fillColor(palette.inkPrimary)
      .text(getInitials(name), x, y + size * 0.28, { width: size, align: 'center' });
    return;
  }
  doc.roundedRect(x, y, size, size, 5).fill(palette.secondary);
  doc.rect(x + size - 5, y, 5, 5).fill(palette.accent);
  doc
    .font('Helvetica-Bold')
    .fontSize(Math.round(size * 0.4))
    .fillColor('#ffffff')
    .text(getInitials(name), x, y + size * 0.29, { width: size, align: 'center' });
}

export function drawStatusPill(
  doc: PDFKit.PDFDocument,
  label: string,
  rightX: number,
  y: number,
  palette: StylePalette,
  tone: PdfTone = 'primary'
): void {
  const cleanLabel = label.toUpperCase();
  doc.font('Helvetica-Bold').fontSize(6.8);
  const textW = doc.widthOfString(cleanLabel);
  const pillW = Math.max(46, textW + 14);
  const pillH = 14;
  const x = rightX - pillW;

  let fill = palette.headerBg;
  let border = palette.softBorder;
  let textColor = palette.headerText;

  if (palette.inkSaver) {
    fill = '#ffffff';
    border = palette.border;
    textColor = palette.inkPrimary;
  } else if (tone === 'success') {
    fill = palette.successSoft;
    border = palette.successBorder;
    textColor = palette.success;
  } else if (tone === 'warning') {
    fill = '#fef5e4';
    border = '#efd6a7';
    textColor = palette.warning;
  } else if (tone === 'danger') {
    fill = '#feecee';
    border = '#f5c0c6';
    textColor = palette.danger;
  } else if (tone === 'neutral') {
    fill = palette.softFill;
    border = palette.ruleDefault;
    textColor = palette.inkSecondary;
  }

  doc.roundedRect(x, y, pillW, pillH, 7).fillAndStroke(fill, border);
  doc
    .font('Helvetica-Bold')
    .fontSize(6.8)
    .fillColor(textColor)
    .text(cleanLabel, x, y + 3.8, { width: pillW, align: 'center', lineBreak: false });
}

export function drawKpiCard(
  doc: PDFKit.PDFDocument,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    label: string;
    value: string;
    sub?: string;
    palette: StylePalette;
    tone?: PdfTone;
  }
): void {
  const { x, y, w, h, label, value, sub, palette, tone = 'primary' } = opts;
  const stripeColor = palette.inkSaver
    ? palette.border
    : tone === 'danger'
      ? palette.danger
      : tone === 'warning'
        ? palette.warning
        : tone === 'success'
          ? palette.success
          : tone === 'neutral'
            ? palette.ruleDefault
            : palette.primary;
  const valueColor =
    !palette.inkSaver && tone === 'danger'
      ? palette.danger
      : !palette.inkSaver && tone === 'success'
        ? palette.success
        : palette.inkPrimary;

  doc
    .roundedRect(x, y, w, h, 4)
    .fillAndStroke(palette.inkSaver ? '#ffffff' : palette.softFill, palette.ruleDefault);
  doc.rect(x, y + 3, 3, h - 6).fill(stripeColor);

  doc
    .font('Helvetica-Bold')
    .fontSize(6.8)
    .fillColor(palette.inkSubtle)
    .text(label.toUpperCase(), x + 10, y + 8, { width: w - 16, ellipsis: true });
  doc
    .font('Helvetica-Bold')
    .fontSize(11.5)
    .fillColor(valueColor)
    .text(value, x + 10, y + 20, { width: w - 16, ellipsis: true });
  if (sub) {
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor(palette.inkMuted)
      .text(sub, x + 10, y + 35, { width: w - 16, ellipsis: true });
  }
}

export function drawPageFooters(
  doc: PDFKit.PDFDocument,
  palette: StylePalette,
  marginX: number,
  leftText: string
): void {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const pageW = doc.page.width - marginX * 2;
    const footerY = doc.page.height - 28;
    doc
      .moveTo(marginX, footerY - 5)
      .lineTo(marginX + pageW, footerY - 5)
      .strokeColor(palette.ruleSubtle)
      .lineWidth(0.5)
      .stroke();
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor(palette.inkSubtle)
      .text(leftText, marginX, footerY, { width: pageW * 0.78, ellipsis: true, lineBreak: false });
    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor(palette.inkMuted)
      .text(`Page ${i - range.start + 1} of ${range.count}`, marginX + pageW * 0.78, footerY, {
        width: pageW * 0.22,
        align: 'right',
        lineBreak: false,
      });
  }
}

export function drawVectorQr(
  doc: PDFKit.PDFDocument,
  payload: string,
  x: number,
  y: number,
  size: number,
  color = '#1f3028'
): void {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;
  const modSize = size / count;
  doc.save();
  doc.rect(x - 3, y - 3, size + 6, size + 6).fill('#ffffff');
  doc.fillColor(color);
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.modules.get(r, c)) {
        doc.rect(x + c * modSize, y + r * modSize, modSize + 0.08, modSize + 0.08).fill();
      }
    }
  }
  doc.restore();
}
