import QRCode from 'qrcode';
import type { InvoiceTemplateLayoutStyle } from '../../shared/types.js';

export interface StylePalette {
  style: InvoiceTemplateLayoutStyle;
  primary: string;
  secondary: string;
  softFill: string;
  softBorder: string;
  headerBg: string;
  headerText: string;
  headerBorder: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  zebraBg: string;
  border: string;
  cardHeaderFill: string;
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
      softFill: '#ffffff',
      softBorder: '#9ca3af',
      headerBg: '#ffffff',
      headerText: '#111827',
      headerBorder: '#4b5563',
      tableHeaderBg: '#ffffff',
      tableHeaderText: '#111827',
      zebraBg: '#ffffff',
      border: '#6b7280',
      cardHeaderFill: '#ffffff',
      verticalGrid: false,
      fullFrame: false,
      minimalOpen: true,
      inkSaver: true,
    };
  }
  if (style === 'CLASSIC_LEDGER') {
    return {
      style,
      primary: '#1e293b',
      secondary: '#475569',
      softFill: '#f8fafc',
      softBorder: '#cbd5e1',
      headerBg: '#f8fafc',
      headerText: '#0f172a',
      headerBorder: '#64748b',
      tableHeaderBg: '#f1f5f9',
      tableHeaderText: '#0f172a',
      zebraBg: '#ffffff',
      border: '#64748b',
      cardHeaderFill: '#f1f5f9',
      verticalGrid: true,
      fullFrame: true,
      minimalOpen: false,
      inkSaver: false,
    };
  }
  if (style === 'MINIMAL_SLATE') {
    return {
      style,
      primary: '#0f766e',
      secondary: '#14b8a6',
      softFill: '#f0fdfa',
      softBorder: '#99f6e4',
      headerBg: '#f0fdfa',
      headerText: '#0f766e',
      headerBorder: '#99f6e4',
      tableHeaderBg: '#f8fafc',
      tableHeaderText: '#0f172a',
      zebraBg: '#fafafa',
      border: '#cbd5e1',
      cardHeaderFill: '#f8fafc',
      verticalGrid: false,
      fullFrame: false,
      minimalOpen: true,
      inkSaver: false,
    };
  }
  // EXECUTIVE_BAND (Light Paper Edition — zero dark filled banners)
  return {
    style: 'EXECUTIVE_BAND',
    primary: '#1d4ed8',
    secondary: '#60a5fa',
    softFill: '#eff6ff',
    softBorder: '#bfdbfe',
    headerBg: '#eff6ff',
    headerText: '#1e40af',
    headerBorder: '#93c5fd',
    tableHeaderBg: '#eff6ff',
    tableHeaderText: '#1e3a8a',
    zebraBg: '#f8fafc',
    border: '#cbd5e1',
    cardHeaderFill: '#f8fafc',
    verticalGrid: false,
    fullFrame: false,
    minimalOpen: false,
    inkSaver: false,
  };
}

export function drawVectorQr(
  doc: PDFKit.PDFDocument,
  payload: string,
  x: number,
  y: number,
  size: number,
  color = '#0f172a'
): void {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;
  const modSize = size / count;

  doc.save();
  doc.rect(x - 3, y - 3, size + 6, size + 6).fill('#ffffff');
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.modules.get(row, col)) {
        doc.rect(x + col * modSize, y + row * modSize, modSize + 0.05, modSize + 0.05).fill(color);
      }
    }
  }
  doc.restore();
}
