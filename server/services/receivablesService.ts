import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ClientStatementDTO,
  ClientStatementEntryDTO,
  FollowUpStatus,
  ReceivableAgingBucket,
  ReceivableClientSummaryDTO,
  ReceivableInvoiceDTO,
  ReceivablesSummaryDTO,
} from '../../shared/types.js';
import { logAudit } from '../db/database.js';
import { formatInrPaise, paiseToDecimalString } from '../engine/money.js';
import { badRequest, notFound } from '../utils/errors.js';
import {
  drawBrandTopChrome,
  drawKpiCard,
  drawPageFooters,
  getBrandPdfPalette,
} from './invoicePdfStyles.js';

export interface ReceivablesFilter {
  clientId?: number;
  status?: 'ALL' | 'OVERDUE' | 'DUE_SOON' | 'CURRENT';
  fromDate?: string;
  toDate?: string;
  asOfDate?: string;
  dueSoonDays?: number;
}

export interface UpdateFollowUpInput {
  followUpStatus: FollowUpStatus;
  followUpNotes?: string | null;
  nextFollowUpDate?: string | null;
}

function assertBusinessExists(db: DatabaseSync, businessId: number): { id: number; name: string } {
  const row = db
    .prepare(
      'SELECT id, COALESCE(legal_name, name) AS name FROM businesses WHERE id = ? AND deleted_at IS NULL'
    )
    .get(businessId) as { id: number; name: string } | undefined;
  if (!row) throw notFound('Business not found');
  return row;
}

function diffDays(fromYmd: string, toYmd: string): number {
  const a = new Date(`${fromYmd}T00:00:00Z`).getTime();
  const b = new Date(`${toYmd}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

function classifyAging(
  dueDate: string | null,
  asOfDate: string,
  dueSoonDays: number
): { daysOverdue: number; bucket: ReceivableAgingBucket } {
  if (!dueDate) {
    return { daysOverdue: 0, bucket: 'CURRENT' };
  }
  const days = diffDays(dueDate, asOfDate);
  if (days > 90) return { daysOverdue: days, bucket: '90_PLUS' };
  if (days > 60) return { daysOverdue: days, bucket: '61_90' };
  if (days > 30) return { daysOverdue: days, bucket: '31_60' };
  if (days > 0) return { daysOverdue: days, bucket: '1_30' };
  const daysUntilDue = -days;
  if (daysUntilDue >= 0 && daysUntilDue <= dueSoonDays) {
    return { daysOverdue: 0, bucket: 'DUE_SOON' };
  }
  return { daysOverdue: 0, bucket: 'CURRENT' };
}

export function getReceivablesSummary(
  db: DatabaseSync,
  businessId: number,
  filter: ReceivablesFilter = {}
): ReceivablesSummaryDTO {
  assertBusinessExists(db, businessId);
  const asOfDate = filter.asOfDate || new Date().toISOString().slice(0, 10);
  const dueSoonDays = filter.dueSoonDays ?? 7;

  const clauses: string[] = [
    'i.business_id = ?',
    "i.status IN ('ISSUED', 'PARTIALLY_PAID')",
    'i.remaining_balance_paise > 0',
    "COALESCE(i.document_type, 'INVOICE') != 'CREDIT_NOTE'",
  ];
  const params: Array<string | number> = [businessId];

  if (filter.clientId) {
    clauses.push('i.client_id = ?');
    params.push(filter.clientId);
  }
  if (filter.fromDate) {
    clauses.push('i.invoice_date >= ?');
    params.push(filter.fromDate);
  }
  if (filter.toDate) {
    clauses.push('i.invoice_date <= ?');
    params.push(filter.toDate);
  }

  const rows = db
    .prepare(
      `SELECT i.id, i.invoice_number, i.invoice_date, i.due_date, i.client_id,
              c.name AS client_name, i.status, i.net_payable_paise,
              i.actual_cash_received_paise, i.remaining_balance_paise,
              i.tds_credit_receivable_paise,
              COALESCE(i.follow_up_status, 'NONE') AS follow_up_status,
              i.follow_up_notes, i.next_follow_up_date, i.follow_up_updated_at
       FROM invoices i
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY COALESCE(i.due_date, i.invoice_date) ASC, i.id ASC`
    )
    .all(...params) as Array<Record<string, any>>;

  const allInvoices: ReceivableInvoiceDTO[] = rows.map((r) => {
    const { daysOverdue, bucket } = classifyAging(r.due_date ?? null, asOfDate, dueSoonDays);
    return {
      id: Number(r.id),
      invoice_number: String(r.invoice_number),
      invoice_date: String(r.invoice_date),
      due_date: r.due_date ? String(r.due_date) : null,
      client_id: Number(r.client_id),
      client_name: String(r.client_name),
      status: r.status,
      net_payable_paise: Number(r.net_payable_paise || 0),
      actual_cash_received_paise: Number(r.actual_cash_received_paise || 0),
      remaining_balance_paise: Number(r.remaining_balance_paise || 0),
      tds_credit_receivable_paise: Number(r.tds_credit_receivable_paise || 0),
      days_overdue: daysOverdue,
      aging_bucket: bucket,
      follow_up_status: (r.follow_up_status || 'NONE') as FollowUpStatus,
      follow_up_notes: r.follow_up_notes ? String(r.follow_up_notes) : null,
      next_follow_up_date: r.next_follow_up_date ? String(r.next_follow_up_date) : null,
      follow_up_updated_at: r.follow_up_updated_at ? String(r.follow_up_updated_at) : null,
    };
  });

  const filteredInvoices = allInvoices.filter((inv) => {
    if (!filter.status || filter.status === 'ALL') return true;
    if (filter.status === 'OVERDUE') return inv.days_overdue > 0;
    if (filter.status === 'DUE_SOON') return inv.aging_bucket === 'DUE_SOON';
    if (filter.status === 'CURRENT') return inv.aging_bucket === 'CURRENT';
    return true;
  });

  // Unapplied credit per client
  const unappliedParams: Array<string | number> = [businessId];
  let unappliedClientClause = '';
  if (filter.clientId) {
    unappliedClientClause = ' AND p.client_id = ?';
    unappliedParams.push(filter.clientId);
  }

  const unappliedRows = db
    .prepare(
      `SELECT p.client_id, c.name AS client_name,
              COALESCE(SUM(p.unapplied_paise), 0) AS unapplied_paise,
              MAX(p.payment_date) AS last_payment_date
       FROM payments p
       JOIN clients c ON c.id = p.client_id AND c.business_id = p.business_id
       WHERE p.business_id = ? AND p.is_reversed = 0${unappliedClientClause}
       GROUP BY p.client_id, c.name`
    )
    .all(...unappliedParams) as Array<{
    client_id: number;
    client_name: string;
    unapplied_paise: number;
    last_payment_date: string | null;
  }>;

  const clientMap = new Map<number, ReceivableClientSummaryDTO>();

  for (const u of unappliedRows) {
    if (Number(u.unapplied_paise) > 0) {
      clientMap.set(u.client_id, {
        client_id: u.client_id,
        client_name: u.client_name,
        open_invoice_count: 0,
        overdue_count: 0,
        total_outstanding_paise: 0,
        overdue_paise: 0,
        due_soon_paise: 0,
        unapplied_credit_paise: Number(u.unapplied_paise),
        net_receivable_paise: -Number(u.unapplied_paise),
        last_payment_date: u.last_payment_date,
      });
    }
  }

  const lastPayMap = new Map<number, string | null>(
    unappliedRows.map((u) => [u.client_id, u.last_payment_date])
  );

  let totalOutstandingPaise = 0;
  let overduePaise = 0;
  let dueSoonPaise = 0;
  let overdueInvoiceCount = 0;
  let dueSoonInvoiceCount = 0;

  for (const inv of filteredInvoices) {
    totalOutstandingPaise += inv.remaining_balance_paise;
    if (inv.days_overdue > 0) {
      overduePaise += inv.remaining_balance_paise;
      overdueInvoiceCount += 1;
    } else if (inv.aging_bucket === 'DUE_SOON') {
      dueSoonPaise += inv.remaining_balance_paise;
      dueSoonInvoiceCount += 1;
    }

    const existing = clientMap.get(inv.client_id) ?? {
      client_id: inv.client_id,
      client_name: inv.client_name,
      open_invoice_count: 0,
      overdue_count: 0,
      total_outstanding_paise: 0,
      overdue_paise: 0,
      due_soon_paise: 0,
      unapplied_credit_paise: 0,
      net_receivable_paise: 0,
      last_payment_date: lastPayMap.get(inv.client_id) ?? null,
    };

    existing.open_invoice_count += 1;
    existing.total_outstanding_paise += inv.remaining_balance_paise;
    if (inv.days_overdue > 0) {
      existing.overdue_count += 1;
      existing.overdue_paise += inv.remaining_balance_paise;
    } else if (inv.aging_bucket === 'DUE_SOON') {
      existing.due_soon_paise += inv.remaining_balance_paise;
    }
    existing.net_receivable_paise =
      existing.total_outstanding_paise - existing.unapplied_credit_paise;
    clientMap.set(inv.client_id, existing);
  }

  const unappliedCreditPaise = unappliedRows.reduce(
    (sum, u) => sum + Number(u.unapplied_paise || 0),
    0
  );

  const clients = Array.from(clientMap.values()).sort(
    (a, b) => b.total_outstanding_paise - a.total_outstanding_paise
  );

  return {
    asOfDate,
    totalOutstandingPaise,
    overduePaise,
    dueSoonPaise,
    unappliedCreditPaise,
    openInvoiceCount: filteredInvoices.length,
    overdueInvoiceCount,
    dueSoonInvoiceCount,
    invoices: filteredInvoices,
    clients,
  };
}

export function updateInvoiceFollowUp(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  data: UpdateFollowUpInput,
  actorUsername: string
): ReceivableInvoiceDTO {
  assertBusinessExists(db, businessId);
  const inv = db
    .prepare(
      'SELECT id, status, follow_up_status, follow_up_notes, next_follow_up_date FROM invoices WHERE id = ? AND business_id = ?'
    )
    .get(invoiceId, businessId) as Record<string, any> | undefined;
  if (!inv) throw notFound('Invoice not found');
  if (inv.status === 'DRAFT' || inv.status === 'CANCELLED') {
    throw badRequest(`Cannot set follow-up status on a ${inv.status} invoice.`);
  }

  const notes =
    typeof data.followUpNotes === 'string' && data.followUpNotes.trim().length > 0
      ? data.followUpNotes.trim()
      : null;
  const nextDate =
    typeof data.nextFollowUpDate === 'string' && data.nextFollowUpDate.trim().length > 0
      ? data.nextFollowUpDate.trim()
      : null;

  db.prepare(
    `UPDATE invoices
     SET follow_up_status = ?, follow_up_notes = ?, next_follow_up_date = ?,
         follow_up_updated_at = datetime('now'), follow_up_updated_by = ?,
         updated_at = datetime('now')
     WHERE id = ? AND business_id = ?`
  ).run(data.followUpStatus, notes, nextDate, actorUsername, invoiceId, businessId);

  logAudit(db, {
    businessId,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'UPDATE_FOLLOW_UP',
    changedBy: actorUsername,
    oldValues: {
      followUpStatus: inv.follow_up_status,
      followUpNotes: inv.follow_up_notes,
      nextFollowUpDate: inv.next_follow_up_date,
    },
    newValues: {
      followUpStatus: data.followUpStatus,
      followUpNotes: notes,
      nextFollowUpDate: nextDate,
    },
  });

  const summary = getReceivablesSummary(db, businessId);
  const updated = summary.invoices.find((i) => i.id === invoiceId);
  if (updated) return updated;

  const row = db
    .prepare(
      `SELECT i.*, c.name AS client_name
       FROM invoices i JOIN clients c ON c.id = i.client_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as Record<string, any>;

  return {
    id: Number(row.id),
    invoice_number: String(row.invoice_number),
    invoice_date: String(row.invoice_date),
    due_date: row.due_date ? String(row.due_date) : null,
    client_id: Number(row.client_id),
    client_name: String(row.client_name),
    status: row.status,
    net_payable_paise: Number(row.net_payable_paise || 0),
    actual_cash_received_paise: Number(row.actual_cash_received_paise || 0),
    remaining_balance_paise: Number(row.remaining_balance_paise || 0),
    tds_credit_receivable_paise: Number(row.tds_credit_receivable_paise || 0),
    days_overdue: 0,
    aging_bucket: 'CURRENT',
    follow_up_status: (row.follow_up_status || 'NONE') as FollowUpStatus,
    follow_up_notes: row.follow_up_notes ? String(row.follow_up_notes) : null,
    next_follow_up_date: row.next_follow_up_date ? String(row.next_follow_up_date) : null,
    follow_up_updated_at: row.follow_up_updated_at ? String(row.follow_up_updated_at) : null,
  };
}

export function getClientStatement(
  db: DatabaseSync,
  businessId: number,
  clientId: number,
  filter: { fromDate?: string; toDate?: string } = {}
): ClientStatementDTO {
  const biz = assertBusinessExists(db, businessId);
  const client = db
    .prepare(
      'SELECT id, name, gstin, billing_address FROM clients WHERE id = ? AND business_id = ?'
    )
    .get(clientId, businessId) as
    { id: number; name: string; gstin: string | null; billing_address: string } | undefined;
  if (!client) throw notFound('Client not found');

  const invRows = db
    .prepare(
      `SELECT id, invoice_number, invoice_date, COALESCE(document_type, 'INVOICE') AS document_type,
              net_payable_paise
       FROM invoices
       WHERE business_id = ? AND client_id = ? AND status IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
       ORDER BY invoice_date ASC, id ASC`
    )
    .all(businessId, clientId) as Array<{
    id: number;
    invoice_number: string;
    invoice_date: string;
    document_type: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
    net_payable_paise: number;
  }>;

  const payRows = db
    .prepare(
      `SELECT id, payment_date, amount_paise, unapplied_paise, payment_mode, reference_number,
              is_reversed, reversed_at
       FROM payments
       WHERE business_id = ? AND client_id = ?
       ORDER BY payment_date ASC, id ASC`
    )
    .all(businessId, clientId) as Array<{
    id: number;
    payment_date: string;
    amount_paise: number;
    unapplied_paise: number;
    payment_mode: string;
    reference_number: string | null;
    is_reversed: number;
    reversed_at: string | null;
  }>;

  type RawEvent = Omit<ClientStatementEntryDTO, 'balancePaise'> & { sortOrder: number };
  const events: RawEvent[] = [];

  for (const inv of invRows) {
    const isCredit = inv.document_type === 'CREDIT_NOTE';
    events.push({
      date: inv.invoice_date,
      type: inv.document_type,
      reference: inv.invoice_number,
      description: isCredit
        ? `Credit Note ${inv.invoice_number}`
        : inv.document_type === 'DEBIT_NOTE'
          ? `Debit Note ${inv.invoice_number}`
          : `Tax Invoice ${inv.invoice_number}`,
      debitPaise: isCredit ? 0 : Number(inv.net_payable_paise || 0),
      creditPaise: isCredit ? Number(inv.net_payable_paise || 0) : 0,
      invoiceId: inv.id,
      sortOrder: 1,
    });
  }

  for (const pay of payRows) {
    const ref = pay.reference_number ? ` (${pay.reference_number})` : '';
    events.push({
      date: pay.payment_date,
      type: 'PAYMENT',
      reference: `RCPT-${String(pay.id).padStart(5, '0')}`,
      description: `Payment via ${pay.payment_mode}${ref}`,
      debitPaise: 0,
      creditPaise: Number(pay.amount_paise || 0),
      paymentId: pay.id,
      sortOrder: 2,
    });
    if (pay.is_reversed === 1) {
      const revDate = pay.reversed_at ? pay.reversed_at.slice(0, 10) : pay.payment_date;
      events.push({
        date: revDate,
        type: 'REVERSAL',
        reference: `REV-${String(pay.id).padStart(5, '0')}`,
        description: `Reversal of RCPT-${String(pay.id).padStart(5, '0')}`,
        debitPaise: Number(pay.amount_paise || 0),
        creditPaise: 0,
        paymentId: pay.id,
        sortOrder: 3,
      });
    }
  }

  events.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.sortOrder - b.sortOrder;
  });

  let openingBalancePaise = 0;
  let runningBalance = 0;
  let totalInvoicedPaise = 0;
  let totalPaymentsPaise = 0;
  const entries: ClientStatementEntryDTO[] = [];

  for (const ev of events) {
    if (filter.toDate && ev.date > filter.toDate) continue;
    if (filter.fromDate && ev.date < filter.fromDate) {
      openingBalancePaise += ev.debitPaise - ev.creditPaise;
      runningBalance = openingBalancePaise;
      continue;
    }
    runningBalance += ev.debitPaise - ev.creditPaise;
    totalInvoicedPaise += ev.debitPaise;
    totalPaymentsPaise += ev.creditPaise;
    entries.push({
      date: ev.date,
      type: ev.type,
      reference: ev.reference,
      description: ev.description,
      debitPaise: ev.debitPaise,
      creditPaise: ev.creditPaise,
      balancePaise: runningBalance,
      invoiceId: ev.invoiceId,
      paymentId: ev.paymentId,
    });
  }

  const totalUnappliedPaise = payRows
    .filter((p) => p.is_reversed === 0)
    .reduce((sum, p) => sum + Number(p.unapplied_paise || 0), 0);

  return {
    businessName: biz.name,
    clientId: client.id,
    clientName: client.name,
    clientGstin: client.gstin,
    clientAddress: client.billing_address,
    fromDate: filter.fromDate ?? null,
    toDate: filter.toDate ?? null,
    openingBalancePaise,
    totalInvoicedPaise,
    totalPaymentsPaise,
    totalUnappliedPaise,
    closingBalancePaise: runningBalance,
    entries,
  };
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function receivablesToCsv(summary: ReceivablesSummaryDTO): string {
  const headers = [
    'Invoice #',
    'Invoice Date',
    'Due Date',
    'Client',
    'Status',
    'Net Payable (INR)',
    'Received (INR)',
    'Outstanding (INR)',
    'Days Overdue',
    'Aging Bucket',
    'Follow-up Status',
    'Next Follow-up',
    'Follow-up Notes',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const inv of summary.invoices) {
    lines.push(
      [
        inv.invoice_number,
        inv.invoice_date,
        inv.due_date || '',
        inv.client_name,
        inv.status,
        paiseToDecimalString(inv.net_payable_paise),
        paiseToDecimalString(inv.actual_cash_received_paise),
        paiseToDecimalString(inv.remaining_balance_paise),
        inv.days_overdue,
        inv.aging_bucket,
        inv.follow_up_status,
        inv.next_follow_up_date || '',
        inv.follow_up_notes || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function clientStatementToCsv(statement: ClientStatementDTO): string {
  const headers = [
    'Date',
    'Type',
    'Reference',
    'Description',
    'Debit (INR)',
    'Credit (INR)',
    'Balance (INR)',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const e of statement.entries) {
    lines.push(
      [
        e.date,
        e.type,
        e.reference,
        e.description,
        paiseToDecimalString(e.debitPaise),
        paiseToDecimalString(e.creditPaise),
        paiseToDecimalString(e.balancePaise),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function receivablesToPdfBuffer(summary: ReceivablesSummaryDTO): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const marginX = 36;
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: marginX,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const palette = getBrandPdfPalette();
    const pageWidth = doc.page.width - marginX * 2;
    const drawBrandStrip = () => {
      drawBrandTopChrome(doc, palette, marginX, marginX + pageWidth);
    };
    drawBrandStrip();

    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor(palette.primary)
      .text('PAYMENTS & RECEIVABLES', marginX, 22);
    doc
      .font('Helvetica-Bold')
      .fontSize(15.5)
      .fillColor(palette.inkPrimary)
      .text('Receivables Aging Report', marginX, 33);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(palette.inkMuted)
      .text(`As of ${summary.asOfDate}`, marginX, 37, { width: pageWidth, align: 'right' });

    const kpiY = 58;
    const kpiGap = 10;
    const kpiW = (pageWidth - kpiGap * 3) / 4;
    const kpiH = 48;
    drawKpiCard(doc, {
      x: marginX,
      y: kpiY,
      w: kpiW,
      h: kpiH,
      label: 'Total Outstanding',
      value: formatInrPaise(summary.totalOutstandingPaise),
      sub: `${summary.openInvoiceCount} open invoice(s)`,
      palette,
      tone: 'primary',
    });
    drawKpiCard(doc, {
      x: marginX + (kpiW + kpiGap),
      y: kpiY,
      w: kpiW,
      h: kpiH,
      label: 'Overdue',
      value: formatInrPaise(summary.overduePaise),
      sub: `${summary.overdueInvoiceCount} overdue invoice(s)`,
      palette,
      tone: summary.overduePaise > 0 ? 'danger' : 'neutral',
    });
    drawKpiCard(doc, {
      x: marginX + (kpiW + kpiGap) * 2,
      y: kpiY,
      w: kpiW,
      h: kpiH,
      label: 'Due Within 7 Days',
      value: formatInrPaise(summary.dueSoonPaise),
      sub: `${summary.dueSoonInvoiceCount} invoice(s) due soon`,
      palette,
      tone: summary.dueSoonPaise > 0 ? 'warning' : 'neutral',
    });
    drawKpiCard(doc, {
      x: marginX + (kpiW + kpiGap) * 3,
      y: kpiY,
      w: kpiW,
      h: kpiH,
      label: 'Unapplied Credits',
      value: formatInrPaise(summary.unappliedCreditPaise),
      sub: 'Available for invoice allocation',
      palette,
      tone: summary.unappliedCreditPaise > 0 ? 'success' : 'neutral',
    });

    const cols: Array<{ label: string; width: number; align: 'left' | 'right' }> = [
      { label: 'Invoice #', width: 112, align: 'left' },
      { label: 'Client', width: pageWidth - 542, align: 'left' },
      { label: 'Due Date', width: 82, align: 'left' },
      { label: 'Overdue', width: 70, align: 'right' },
      { label: 'Net Payable', width: 96, align: 'right' },
      { label: 'Outstanding', width: 102, align: 'right' },
      { label: 'Follow-up', width: 80, align: 'left' },
    ];

    let y = kpiY + kpiH + 14;
    const drawHeader = () => {
      let x = marginX;
      doc.rect(marginX, y, pageWidth, 22).fillAndStroke(palette.tableHeaderBg, palette.softBorder);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(palette.tableHeaderText);
      for (const c of cols) {
        doc.text(c.label.toUpperCase(), x + 5, y + 7, { width: c.width - 10, align: c.align });
        x += c.width;
      }
      y += 23;
    };
    drawHeader();

    let rowIdx = 0;
    for (const inv of summary.invoices) {
      doc.font('Helvetica').fontSize(8);
      const clientH = doc.heightOfString(inv.client_name, { width: cols[1].width - 10 });
      const rowH = Math.max(19, clientH + 7);
      if (y + rowH > doc.page.height - 46) {
        doc.addPage();
        drawBrandStrip();
        y = 26;
        drawHeader();
      }
      if (rowIdx % 2 === 1) {
        doc.rect(marginX, y, pageWidth, rowH).fill(palette.zebraBg);
      }
      let x = marginX;
      const vals = [
        inv.invoice_number,
        inv.client_name,
        inv.due_date || '-',
        inv.days_overdue > 0 ? `${inv.days_overdue}d` : '-',
        formatInrPaise(inv.net_payable_paise),
        formatInrPaise(inv.remaining_balance_paise),
        inv.follow_up_status.replace(/_/g, ' '),
      ];
      vals.forEach((v, idx) => {
        const isOverdueCell = idx === 3 && inv.days_overdue > 0;
        const isOutCell = idx === 5;
        doc
          .font(idx === 0 || isOutCell || isOverdueCell ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8)
          .fillColor(
            isOverdueCell ? palette.danger : isOutCell ? palette.inkPrimary : palette.inkSecondary
          )
          .text(v, x + 5, y + 5, { width: cols[idx].width - 10, align: cols[idx].align });
        x += cols[idx].width;
      });
      y += rowH;
      doc
        .moveTo(marginX, y)
        .lineTo(marginX + pageWidth, y)
        .strokeColor(palette.ruleSubtle)
        .lineWidth(0.5)
        .stroke();
      rowIdx += 1;
    }

    if (summary.invoices.length === 0) {
      doc
        .roundedRect(marginX, y + 8, pageWidth, 34, 4)
        .fillAndStroke(palette.softFill, palette.ruleDefault);
      doc
        .font('Helvetica-Oblique')
        .fontSize(8.5)
        .fillColor(palette.inkSubtle)
        .text('No open receivables matching the current filter criteria.', marginX, y + 20, {
          width: pageWidth,
          align: 'center',
        });
    }

    drawPageFooters(
      doc,
      palette,
      marginX,
      `Generated by Lekhyra — Receivables Aging Report (${summary.asOfDate}).`
    );

    doc.end();
  });
}

export function clientStatementToPdfBuffer(statement: ClientStatementDTO): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const marginX = 36;
    const doc = new PDFDocument({ size: 'A4', margin: marginX, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const palette = getBrandPdfPalette();
    const pageWidth = doc.page.width - marginX * 2;
    const drawBrandStrip = () => {
      drawBrandTopChrome(doc, palette, marginX, marginX + pageWidth);
    };
    drawBrandStrip();

    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor(palette.primary)
      .text('CLIENT LEDGER & RECONCILIATION', marginX, 22);
    doc
      .font('Helvetica-Bold')
      .fontSize(15.5)
      .fillColor(palette.inkPrimary)
      .text('CLIENT ACCOUNT STATEMENT', marginX, 33);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(palette.inkMuted)
      .text(
        `Period: ${statement.fromDate || 'Beginning'} to ${statement.toDate || 'Present'}`,
        marginX,
        37,
        { width: pageWidth, align: 'right' }
      );

    const cardY = 58;
    const cardW = (pageWidth - 12) / 2;
    doc
      .roundedRect(marginX, cardY, cardW, 56, 4)
      .fillAndStroke(palette.softFill, palette.ruleDefault);
    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor(palette.inkSubtle)
      .text('ISSUED BY', marginX + 10, cardY + 8);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(palette.inkPrimary)
      .text(statement.businessName, marginX + 10, cardY + 21, { width: cardW - 20 });

    const rightCardX = marginX + cardW + 12;
    doc
      .roundedRect(rightCardX, cardY, cardW, 56, 4)
      .fillAndStroke(palette.softFill, palette.ruleDefault);
    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor(palette.inkSubtle)
      .text('ACCOUNT HOLDER', rightCardX + 10, cardY + 8);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(palette.inkPrimary)
      .text(statement.clientName, rightCardX + 10, cardY + 20, { width: cardW - 20 });
    if (statement.clientGstin) {
      doc
        .font('Helvetica')
        .fontSize(7.8)
        .fillColor(palette.inkMuted)
        .text(`GSTIN: ${statement.clientGstin}`, rightCardX + 10, cardY + 35, {
          width: cardW - 20,
        });
    }

    const kpiY = cardY + 66;
    const kpiGap = 10;
    const kpiW = (pageWidth - kpiGap * 2) / 3;
    const kpiH = 44;
    drawKpiCard(doc, {
      x: marginX,
      y: kpiY,
      w: kpiW,
      h: kpiH,
      label: 'Opening Balance',
      value: formatInrPaise(statement.openingBalancePaise),
      palette,
      tone: 'neutral',
    });
    drawKpiCard(doc, {
      x: marginX + kpiW + kpiGap,
      y: kpiY,
      w: kpiW,
      h: kpiH,
      label: 'Unapplied Credit',
      value: formatInrPaise(statement.totalUnappliedPaise),
      palette,
      tone: statement.totalUnappliedPaise > 0 ? 'success' : 'neutral',
    });
    drawKpiCard(doc, {
      x: marginX + (kpiW + kpiGap) * 2,
      y: kpiY,
      w: kpiW,
      h: kpiH,
      label: 'Closing Balance Due',
      value: formatInrPaise(statement.closingBalancePaise),
      palette,
      tone: 'primary',
    });

    const cols: Array<{ label: string; width: number; align: 'left' | 'right' }> = [
      { label: 'Date', width: 66, align: 'left' },
      { label: 'Reference', width: 92, align: 'left' },
      { label: 'Description', width: pageWidth - 368, align: 'left' },
      { label: 'Debit', width: 68, align: 'right' },
      { label: 'Credit', width: 68, align: 'right' },
      { label: 'Balance', width: 74, align: 'right' },
    ];

    let y = kpiY + kpiH + 14;
    const drawHeader = () => {
      let x = marginX;
      doc.rect(marginX, y, pageWidth, 21).fillAndStroke(palette.tableHeaderBg, palette.softBorder);
      doc.font('Helvetica-Bold').fontSize(7.4).fillColor(palette.tableHeaderText);
      for (const c of cols) {
        doc.text(c.label.toUpperCase(), x + 4, y + 6.5, { width: c.width - 8, align: c.align });
        x += c.width;
      }
      y += 22;
    };
    drawHeader();

    let rowIdx = 0;
    for (const e of statement.entries) {
      doc.font('Helvetica').fontSize(7.7);
      const descH = doc.heightOfString(e.description, { width: cols[2].width - 8 });
      const rowH = Math.max(19, descH + 7);
      if (y + rowH > doc.page.height - 46) {
        doc.addPage();
        drawBrandStrip();
        y = 26;
        drawHeader();
      }
      if (rowIdx % 2 === 1) {
        doc.rect(marginX, y, pageWidth, rowH).fill(palette.zebraBg);
      }
      let x = marginX;
      const vals = [
        e.date,
        e.reference,
        e.description,
        e.debitPaise > 0 ? formatInrPaise(e.debitPaise) : '-',
        e.creditPaise > 0 ? formatInrPaise(e.creditPaise) : '-',
        formatInrPaise(e.balancePaise),
      ];
      vals.forEach((v, idx) => {
        const isBal = idx === 5;
        doc
          .font(isBal ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(7.7)
          .fillColor(isBal ? palette.inkPrimary : palette.inkSecondary)
          .text(v, x + 4, y + 4.5, { width: cols[idx].width - 8, align: cols[idx].align });
        x += cols[idx].width;
      });
      y += rowH;
      doc
        .moveTo(marginX, y)
        .lineTo(marginX + pageWidth, y)
        .strokeColor(palette.ruleSubtle)
        .lineWidth(0.5)
        .stroke();
      rowIdx += 1;
    }

    drawPageFooters(
      doc,
      palette,
      marginX,
      `Generated by Lekhyra — Client Account Statement for ${statement.clientName}.`
    );

    doc.end();
  });
}
