import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import { STATUTORY_DISCLAIMER } from '../../shared/types.js';
import { bpsToPercentString, formatInrPaise, paiseToDecimalString } from '../engine/money.js';
import { notFound } from '../utils/errors.js';

export type ReportType =
  | 'gst-collected'
  | 'gst-rate-wise'
  | 'gstr1-summary'
  | 'tds-receivable'
  | 'tds-reconciliation'
  | 'client-tds'
  | 'bank-payments'
  | 'fy-tax-summary';

export interface ReportFilter {
  businessId: number;
  financialYear?: string;
  fromDate?: string;
  toDate?: string;
  clientId?: number;
}

export interface ReportTableResult {
  reportType: ReportType;
  title: string;
  businessName: string;
  generatedAt: string;
  filters: Record<string, string | number | undefined>;
  columns: { key: string; label: string; align?: 'left' | 'right' }[];
  rows: Record<string, string | number>[];
  totals: Record<string, string | number>;
  disclaimer: string;
}

function buildDateAndFyClause(
  alias: string,
  dateCol: string,
  fyCol: string | null,
  filter: ReportFilter,
  params: (string | number)[]
): string {
  const clauses: string[] = [];
  if (filter.financialYear && fyCol) {
    clauses.push(`${alias}.${fyCol} = ?`);
    params.push(filter.financialYear);
  }
  if (filter.fromDate) {
    clauses.push(`${alias}.${dateCol} >= ?`);
    params.push(filter.fromDate);
  }
  if (filter.toDate) {
    clauses.push(`${alias}.${dateCol} <= ?`);
    params.push(filter.toDate);
  }
  if (filter.clientId) {
    clauses.push(`${alias}.client_id = ?`);
    params.push(filter.clientId);
  }
  return clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
}

export function generateReportData(
  db: DatabaseSync,
  reportType: ReportType,
  filter: ReportFilter
): ReportTableResult {
  const biz = db
    .prepare('SELECT id, name, legal_name FROM businesses WHERE id = ?')
    .get(filter.businessId) as { id: number; name: string; legal_name: string } | undefined;
  if (!biz) {
    throw notFound(`Business ${filter.businessId} not found`);
  }

  const generatedAt = new Date().toISOString();
  const baseMeta = {
    reportType,
    businessName: biz.legal_name || biz.name,
    generatedAt,
    filters: {
      financialYear: filter.financialYear,
      fromDate: filter.fromDate,
      toDate: filter.toDate,
      clientId: filter.clientId,
    },
    disclaimer: STATUTORY_DISCLAIMER,
  };

  if (reportType === 'gst-collected') {
    const params: (string | number)[] = [filter.businessId];
    const extra = buildDateAndFyClause('i', 'invoice_date', 'financial_year', filter, params);
    const rows = db
      .prepare(
        `SELECT i.invoice_number, i.invoice_date, i.financial_year, i.document_type,
                c.name AS client_name, c.gstin AS client_gstin,
                itd.place_of_supply_state_name, itd.supply_type, itd.reverse_charge,
                itd.taxable_amount_paise, itd.cgst_paise, itd.sgst_paise, itd.igst_paise,
                itd.total_gst_paise, itd.gross_invoice_amount_paise
         FROM invoices i
         JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
         JOIN invoice_tax_details itd ON itd.invoice_id = i.id AND itd.business_id = i.business_id
         WHERE i.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') ${extra}
         ORDER BY i.invoice_date ASC, i.id ASC`
      )
      .all(...params) as Record<string, any>[];

    let sumTaxable = 0;
    let sumCgst = 0;
    let sumSgst = 0;
    let sumIgst = 0;
    let sumGst = 0;
    let sumGross = 0;

    const formattedRows = rows.map((r) => {
      const sign = r.document_type === 'CREDIT_NOTE' ? -1 : 1;
      sumTaxable += sign * r.taxable_amount_paise;
      sumCgst += sign * r.cgst_paise;
      sumSgst += sign * r.sgst_paise;
      sumIgst += sign * r.igst_paise;
      sumGst += sign * r.total_gst_paise;
      sumGross += sign * r.gross_invoice_amount_paise;
      return {
        invoice_number: r.invoice_number,
        doc_type: r.document_type || 'INVOICE',
        invoice_date: r.invoice_date,
        client_name: r.client_name,
        client_gstin: r.client_gstin || 'Unregistered',
        place_of_supply: r.place_of_supply_state_name,
        supply_type: r.supply_type,
        reverse_charge: r.reverse_charge === 1 ? 'Yes' : 'No',
        taxable_amount: paiseToDecimalString(sign * r.taxable_amount_paise),
        cgst: paiseToDecimalString(sign * r.cgst_paise),
        sgst: paiseToDecimalString(sign * r.sgst_paise),
        igst: paiseToDecimalString(sign * r.igst_paise),
        total_gst: paiseToDecimalString(sign * r.total_gst_paise),
        gross_amount: paiseToDecimalString(sign * r.gross_invoice_amount_paise),
      };
    });

    return {
      ...baseMeta,
      title: 'GST Collected Report',
      columns: [
        { key: 'invoice_number', label: 'Document #' },
        { key: 'doc_type', label: 'Type' },
        { key: 'invoice_date', label: 'Date' },
        { key: 'client_name', label: 'Client' },
        { key: 'client_gstin', label: 'Client GSTIN' },
        { key: 'place_of_supply', label: 'Place of Supply' },
        { key: 'supply_type', label: 'Supply Type' },
        { key: 'reverse_charge', label: 'RCM' },
        { key: 'taxable_amount', label: 'Taxable (INR)', align: 'right' },
        { key: 'cgst', label: 'CGST (INR)', align: 'right' },
        { key: 'sgst', label: 'SGST (INR)', align: 'right' },
        { key: 'igst', label: 'IGST (INR)', align: 'right' },
        { key: 'total_gst', label: 'Total GST (INR)', align: 'right' },
        { key: 'gross_amount', label: 'Gross (INR)', align: 'right' },
      ],
      rows: formattedRows,
      totals: {
        invoice_count: rows.length,
        taxable_amount: paiseToDecimalString(sumTaxable),
        cgst: paiseToDecimalString(sumCgst),
        sgst: paiseToDecimalString(sumSgst),
        igst: paiseToDecimalString(sumIgst),
        total_gst: paiseToDecimalString(sumGst),
        gross_amount: paiseToDecimalString(sumGross),
      },
    };
  }

  if (reportType === 'gstr1-summary') {
    const params: (string | number)[] = [filter.businessId];
    const extra = buildDateAndFyClause('i', 'invoice_date', 'financial_year', filter, params);
    const rows = db
      .prepare(
        `SELECT i.document_type, i.gross_invoice_amount_paise,
                c.gstin AS client_gstin, c.gst_treatment,
                itd.supply_type, itd.taxable_amount_paise,
                itd.cgst_paise, itd.sgst_paise, itd.igst_paise, itd.total_gst_paise
         FROM invoices i
         JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
         JOIN invoice_tax_details itd ON itd.invoice_id = i.id AND itd.business_id = i.business_id
         WHERE i.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') ${extra}`
      )
      .all(...params) as Record<string, any>[];

    type GstrBucket = {
      table: string;
      description: string;
      count: number;
      taxable: number;
      cgst: number;
      sgst: number;
      igst: number;
      totalGst: number;
      gross: number;
    };
    const buckets = new Map<string, GstrBucket>();
    const addToBucket = (
      key: string,
      table: string,
      description: string,
      sign: number,
      r: Record<string, any>
    ) => {
      const b = buckets.get(key) || {
        table,
        description,
        count: 0,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalGst: 0,
        gross: 0,
      };
      b.count += 1;
      b.taxable += sign * r.taxable_amount_paise;
      b.cgst += sign * r.cgst_paise;
      b.sgst += sign * r.sgst_paise;
      b.igst += sign * r.igst_paise;
      b.totalGst += sign * r.total_gst_paise;
      b.gross += sign * r.gross_invoice_amount_paise;
      buckets.set(key, b);
    };

    for (const r of rows) {
      const sign = r.document_type === 'CREDIT_NOTE' ? -1 : 1;
      if (r.document_type === 'CREDIT_NOTE' || r.document_type === 'DEBIT_NOTE') {
        const reg = Boolean(r.client_gstin);
        addToBucket(
          reg ? '9B-REG' : '9B-UNREG',
          reg ? 'Table 9B (CDNR)' : 'Table 9B (CDNUR)',
          reg ? 'Credit / Debit Notes (Registered)' : 'Credit / Debit Notes (Unregistered)',
          sign,
          r
        );
      } else if (r.supply_type === 'ZERO_RATED') {
        addToBucket('6A', 'Table 6A / 6B', 'Exports & SEZ Supplies (Zero-Rated)', 1, r);
      } else if (r.supply_type === 'EXEMPT' || r.supply_type === 'NON_GST') {
        addToBucket('8', 'Table 8', 'Exempt, Nil-Rated & Non-GST Supplies', 1, r);
      } else if (r.client_gstin) {
        addToBucket('4A', 'Table 4A (B2B)', 'Taxable Supplies to Registered Taxpayers', 1, r);
      } else {
        addToBucket('7', 'Table 7 (B2CS)', 'Taxable Supplies to Unregistered / B2C', 1, r);
      }
    }

    const bucketList = Array.from(buckets.values());
    let sumTaxable = 0;
    let sumCgst = 0;
    let sumSgst = 0;
    let sumIgst = 0;
    let sumGst = 0;
    let sumGross = 0;
    const formattedRows = bucketList.map((b) => {
      sumTaxable += b.taxable;
      sumCgst += b.cgst;
      sumSgst += b.sgst;
      sumIgst += b.igst;
      sumGst += b.totalGst;
      sumGross += b.gross;
      return {
        gstr1_table: b.table,
        category: b.description,
        doc_count: b.count,
        taxable_amount: paiseToDecimalString(b.taxable),
        cgst: paiseToDecimalString(b.cgst),
        sgst: paiseToDecimalString(b.sgst),
        igst: paiseToDecimalString(b.igst),
        total_gst: paiseToDecimalString(b.totalGst),
        gross_amount: paiseToDecimalString(b.gross),
      };
    });

    return {
      ...baseMeta,
      title: 'GSTR-1 Table-Wise Summary',
      columns: [
        { key: 'gstr1_table', label: 'GSTR-1 Table' },
        { key: 'category', label: 'Supply Category' },
        { key: 'doc_count', label: 'Docs', align: 'right' },
        { key: 'taxable_amount', label: 'Taxable (INR)', align: 'right' },
        { key: 'cgst', label: 'CGST (INR)', align: 'right' },
        { key: 'sgst', label: 'SGST (INR)', align: 'right' },
        { key: 'igst', label: 'IGST (INR)', align: 'right' },
        { key: 'total_gst', label: 'Total GST (INR)', align: 'right' },
        { key: 'gross_amount', label: 'Total Value (INR)', align: 'right' },
      ],
      rows: formattedRows,
      totals: {
        doc_count: rows.length,
        taxable_amount: paiseToDecimalString(sumTaxable),
        cgst: paiseToDecimalString(sumCgst),
        sgst: paiseToDecimalString(sumSgst),
        igst: paiseToDecimalString(sumIgst),
        total_gst: paiseToDecimalString(sumGst),
        gross_amount: paiseToDecimalString(sumGross),
      },
    };
  }

  if (reportType === 'gst-rate-wise') {
    const params: (string | number)[] = [filter.businessId];
    const extra = buildDateAndFyClause('i', 'invoice_date', 'financial_year', filter, params);
    const items = db
      .prepare(
        `SELECT ii.gst_rate_bps, ii.gst_taxability, ii.sac_code,
                COUNT(DISTINCT ii.invoice_id) AS invoice_count,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -ii.quantity_milli ELSE ii.quantity_milli END) AS net_qty_milli,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -ii.taxable_value_paise ELSE ii.taxable_value_paise END) AS taxable_paise,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -ii.cgst_paise ELSE ii.cgst_paise END) AS cgst_paise,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -ii.sgst_paise ELSE ii.sgst_paise END) AS sgst_paise,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -ii.igst_paise ELSE ii.igst_paise END) AS igst_paise,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -ii.total_gst_paise ELSE ii.total_gst_paise END) AS total_gst_paise,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -ii.line_total_paise ELSE ii.line_total_paise END) AS total_paise
         FROM invoice_items ii
         JOIN invoices i ON i.id = ii.invoice_id AND i.business_id = ii.business_id
         WHERE ii.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') ${extra}
         GROUP BY ii.gst_rate_bps, ii.gst_taxability, COALESCE(ii.sac_code, '')
         ORDER BY ii.gst_rate_bps DESC`
      )
      .all(...params) as Record<string, any>[];

    let sumTaxable = 0;
    let sumCgst = 0;
    let sumSgst = 0;
    let sumIgst = 0;
    let sumGst = 0;
    let sumTotal = 0;

    const formattedRows = items.map((r) => {
      sumTaxable += r.taxable_paise;
      sumCgst += r.cgst_paise;
      sumSgst += r.sgst_paise;
      sumIgst += r.igst_paise;
      sumGst += r.total_gst_paise;
      sumTotal += r.total_paise;
      return {
        gst_rate: bpsToPercentString(r.gst_rate_bps),
        taxability: r.gst_taxability,
        sac_code: r.sac_code || '-',
        invoice_count: r.invoice_count,
        taxable_amount: paiseToDecimalString(r.taxable_paise),
        cgst: paiseToDecimalString(r.cgst_paise),
        sgst: paiseToDecimalString(r.sgst_paise),
        igst: paiseToDecimalString(r.igst_paise),
        total_gst: paiseToDecimalString(r.total_gst_paise),
        total_value: paiseToDecimalString(r.total_paise),
      };
    });

    return {
      ...baseMeta,
      title: 'GST Rate-Wise Report',
      columns: [
        { key: 'gst_rate', label: 'GST Rate' },
        { key: 'taxability', label: 'Taxability' },
        { key: 'sac_code', label: 'SAC Code' },
        { key: 'invoice_count', label: 'Invoices', align: 'right' },
        { key: 'taxable_amount', label: 'Taxable (INR)', align: 'right' },
        { key: 'cgst', label: 'CGST (INR)', align: 'right' },
        { key: 'sgst', label: 'SGST (INR)', align: 'right' },
        { key: 'igst', label: 'IGST (INR)', align: 'right' },
        { key: 'total_gst', label: 'Total GST (INR)', align: 'right' },
        { key: 'total_value', label: 'Total (INR)', align: 'right' },
      ],
      rows: formattedRows,
      totals: {
        taxable_amount: paiseToDecimalString(sumTaxable),
        cgst: paiseToDecimalString(sumCgst),
        sgst: paiseToDecimalString(sumSgst),
        igst: paiseToDecimalString(sumIgst),
        total_gst: paiseToDecimalString(sumGst),
        total_value: paiseToDecimalString(sumTotal),
      },
    };
  }

  if (reportType === 'tds-receivable') {
    const params: (string | number)[] = [filter.businessId];
    const extra = buildDateAndFyClause('t', 'deduction_date', 'financial_year', filter, params);
    const rows = db
      .prepare(
        `SELECT t.*, c.name AS client_name, i.invoice_number, i.document_type
         FROM tds_transactions t
         JOIN clients c ON c.id = t.client_id AND c.business_id = t.business_id
         JOIN invoices i ON i.id = t.invoice_id AND i.business_id = t.business_id
         WHERE t.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') ${extra}
         ORDER BY t.deduction_date ASC, t.id ASC`
      )
      .all(...params) as Record<string, any>[];

    let sumBase = 0;
    let sumTds = 0;
    const formattedRows = rows.map((r) => {
      const sign = r.document_type === 'CREDIT_NOTE' ? -1 : 1;
      sumBase += sign * r.deduction_base_paise;
      sumTds += sign * r.deducted_amount_paise;
      return {
        invoice_number: r.invoice_number,
        deduction_date: r.deduction_date,
        financial_year: r.financial_year,
        client_name: r.client_name,
        client_pan: r.client_pan || '-',
        tds_section: r.tds_section,
        tds_rate: bpsToPercentString(r.tds_rate_bps),
        deduction_base: paiseToDecimalString(sign * r.deduction_base_paise),
        tds_receivable: paiseToDecimalString(sign * r.deducted_amount_paise),
        reconciliation_status: r.reconciliation_status,
      };
    });

    return {
      ...baseMeta,
      title: 'TDS Receivable Report (Tax Credit Receivable)',
      columns: [
        { key: 'invoice_number', label: 'Invoice #' },
        { key: 'deduction_date', label: 'Date' },
        { key: 'financial_year', label: 'FY' },
        { key: 'client_name', label: 'Client' },
        { key: 'client_pan', label: 'Client PAN' },
        { key: 'tds_section', label: 'Section' },
        { key: 'tds_rate', label: 'Rate' },
        { key: 'deduction_base', label: 'Base (INR)', align: 'right' },
        { key: 'tds_receivable', label: 'TDS Credit (INR)', align: 'right' },
        { key: 'reconciliation_status', label: 'Status' },
      ],
      rows: formattedRows,
      totals: {
        entries: rows.length,
        deduction_base: paiseToDecimalString(sumBase),
        tds_receivable: paiseToDecimalString(sumTds),
      },
    };
  }

  if (reportType === 'tds-reconciliation') {
    const params: (string | number)[] = [filter.businessId];
    const extra = buildDateAndFyClause('t', 'deduction_date', 'financial_year', filter, params);
    const rows = db
      .prepare(
        `SELECT t.*, c.name AS client_name, i.invoice_number, i.document_type,
                cert.certificate_number AS linked_cert_number,
                cert.verification_status AS cert_verification_status
         FROM tds_transactions t
         JOIN clients c ON c.id = t.client_id AND c.business_id = t.business_id
         JOIN invoices i ON i.id = t.invoice_id AND i.business_id = t.business_id
         LEFT JOIN tds_certificates cert ON cert.id = t.certificate_id AND cert.business_id = t.business_id
         WHERE t.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') ${extra}
         ORDER BY t.reconciliation_status ASC, t.deduction_date ASC`
      )
      .all(...params) as Record<string, any>[];

    let totalDeducted = 0;
    let totalReconciled = 0;
    let totalPending = 0;

    const formattedRows = rows.map((r) => {
      const sign = r.document_type === 'CREDIT_NOTE' ? -1 : 1;
      const signedTds = sign * r.deducted_amount_paise;
      totalDeducted += signedTds;
      if (r.reconciliation_status === 'RECONCILED') {
        totalReconciled += signedTds;
      } else {
        totalPending += signedTds;
      }
      return {
        invoice_number: r.invoice_number,
        client_name: r.client_name,
        client_pan: r.client_pan || '-',
        tds_section: r.tds_section,
        financial_year: r.financial_year,
        deducted_amount: paiseToDecimalString(signedTds),
        form_16a_received: r.form_16a_received === 1 ? 'Yes' : 'No',
        certificate_reference: r.linked_cert_number || r.certificate_reference || '-',
        reconciliation_status: r.reconciliation_status,
      };
    });

    return {
      ...baseMeta,
      title: 'TDS Form 16A Reconciliation Report',
      columns: [
        { key: 'invoice_number', label: 'Invoice #' },
        { key: 'client_name', label: 'Client' },
        { key: 'client_pan', label: 'PAN' },
        { key: 'tds_section', label: 'Section' },
        { key: 'financial_year', label: 'FY' },
        { key: 'deducted_amount', label: 'TDS Amount (INR)', align: 'right' },
        { key: 'form_16a_received', label: 'Form 16A' },
        { key: 'certificate_reference', label: 'Certificate Ref' },
        { key: 'reconciliation_status', label: 'Status' },
      ],
      rows: formattedRows,
      totals: {
        total_deducted: paiseToDecimalString(totalDeducted),
        reconciled_amount: paiseToDecimalString(totalReconciled),
        pending_amount: paiseToDecimalString(totalPending),
      },
    };
  }

  if (reportType === 'client-tds') {
    const params: (string | number)[] = [filter.businessId];
    const extra = buildDateAndFyClause('t', 'deduction_date', 'financial_year', filter, params);
    const rows = db
      .prepare(
        `SELECT c.id AS client_id, c.name AS client_name, c.pan AS client_pan,
                COUNT(t.id) AS tx_count,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -t.deduction_base_paise ELSE t.deduction_base_paise END) AS total_base_paise,
                SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -t.deducted_amount_paise ELSE t.deducted_amount_paise END) AS total_tds_paise,
                SUM(CASE WHEN t.reconciliation_status = 'RECONCILED' THEN (CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -t.deducted_amount_paise ELSE t.deducted_amount_paise END) ELSE 0 END) AS reconciled_paise,
                SUM(CASE WHEN t.reconciliation_status != 'RECONCILED' THEN (CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -t.deducted_amount_paise ELSE t.deducted_amount_paise END) ELSE 0 END) AS pending_paise
         FROM tds_transactions t
         JOIN clients c ON c.id = t.client_id AND c.business_id = t.business_id
         JOIN invoices i ON i.id = t.invoice_id AND i.business_id = t.business_id
         WHERE t.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') ${extra}
         GROUP BY c.id, c.name, c.pan
         ORDER BY total_tds_paise DESC`
      )
      .all(...params) as Record<string, any>[];

    let sumBase = 0;
    let sumTds = 0;
    let sumRec = 0;
    let sumPen = 0;
    const formattedRows = rows.map((r) => {
      sumBase += r.total_base_paise;
      sumTds += r.total_tds_paise;
      sumRec += r.reconciled_paise;
      sumPen += r.pending_paise;
      return {
        client_name: r.client_name,
        client_pan: r.client_pan || '-',
        invoice_count: r.tx_count,
        deduction_base: paiseToDecimalString(r.total_base_paise),
        total_tds: paiseToDecimalString(r.total_tds_paise),
        reconciled_tds: paiseToDecimalString(r.reconciled_paise),
        pending_tds: paiseToDecimalString(r.pending_paise),
      };
    });

    return {
      ...baseMeta,
      title: 'Client-Wise TDS Report',
      columns: [
        { key: 'client_name', label: 'Client' },
        { key: 'client_pan', label: 'Client PAN' },
        { key: 'invoice_count', label: 'Entries', align: 'right' },
        { key: 'deduction_base', label: 'Total Base (INR)', align: 'right' },
        { key: 'total_tds', label: 'Total TDS (INR)', align: 'right' },
        { key: 'reconciled_tds', label: 'Reconciled (INR)', align: 'right' },
        { key: 'pending_tds', label: 'Pending (INR)', align: 'right' },
      ],
      rows: formattedRows,
      totals: {
        deduction_base: paiseToDecimalString(sumBase),
        total_tds: paiseToDecimalString(sumTds),
        reconciled_tds: paiseToDecimalString(sumRec),
        pending_tds: paiseToDecimalString(sumPen),
      },
    };
  }

  if (reportType === 'bank-payments') {
    const params: (string | number)[] = [filter.businessId];
    const extra = buildDateAndFyClause('p', 'payment_date', null, filter, params);
    const rows = db
      .prepare(
        `SELECT ba.id AS bank_id, ba.bank_name, ba.account_holder, ba.account_number_last4, ba.ifsc,
                COUNT(p.id) AS payment_count,
                SUM(p.amount_paise) AS total_received_paise,
                MIN(p.payment_date) AS first_payment,
                MAX(p.payment_date) AS last_payment
         FROM payments p
         LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id AND ba.business_id = p.business_id
         WHERE p.business_id = ? AND COALESCE(p.is_reversed, 0) = 0 ${extra}
         GROUP BY ba.id, ba.bank_name, ba.account_holder, ba.account_number_last4, ba.ifsc
         ORDER BY total_received_paise DESC`
      )
      .all(...params) as Record<string, any>[];

    let sumCount = 0;
    let sumReceived = 0;
    const formattedRows = rows.map((r) => {
      sumCount += r.payment_count;
      sumReceived += r.total_received_paise;
      return {
        bank_name: r.bank_name || 'Unassigned / Cash',
        account_holder: r.account_holder || '-',
        masked_account: r.account_number_last4 ? `XXXX${r.account_number_last4}` : '-',
        ifsc: r.ifsc || '-',
        payment_count: r.payment_count,
        first_payment: r.first_payment || '-',
        last_payment: r.last_payment || '-',
        total_received: paiseToDecimalString(r.total_received_paise),
      };
    });

    return {
      ...baseMeta,
      title: 'Bank Account-Wise Payment Report',
      columns: [
        { key: 'bank_name', label: 'Bank Name' },
        { key: 'account_holder', label: 'Account Holder' },
        { key: 'masked_account', label: 'Account #' },
        { key: 'ifsc', label: 'IFSC' },
        { key: 'payment_count', label: 'Payments', align: 'right' },
        { key: 'first_payment', label: 'First Payment' },
        { key: 'last_payment', label: 'Last Payment' },
        { key: 'total_received', label: 'Cash Received (INR)', align: 'right' },
      ],
      rows: formattedRows,
      totals: {
        payment_count: sumCount,
        total_received: paiseToDecimalString(sumReceived),
      },
    };
  }

  // fy-tax-summary
  const params: (string | number)[] = [filter.businessId];
  const extra = buildDateAndFyClause('i', 'invoice_date', 'financial_year', filter, params);
  const fyRows = db
    .prepare(
      `SELECT i.financial_year,
              COUNT(i.id) AS invoice_count,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.service_value_paise ELSE i.service_value_paise END) AS service_value_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.discount_paise ELSE i.discount_paise END) AS discount_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.taxable_value_paise ELSE i.taxable_value_paise END) AS taxable_value_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -itd.cgst_paise ELSE itd.cgst_paise END) AS cgst_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -itd.sgst_paise ELSE itd.sgst_paise END) AS sgst_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -itd.igst_paise ELSE itd.igst_paise END) AS igst_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.gst_amount_paise ELSE i.gst_amount_paise END) AS gst_amount_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.rounding_adjustment_paise ELSE i.rounding_adjustment_paise END) AS rounding_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.gross_invoice_amount_paise ELSE i.gross_invoice_amount_paise END) AS gross_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.tds_deduction_paise ELSE i.tds_deduction_paise END) AS tds_paise,
              SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -i.net_payable_paise ELSE i.net_payable_paise END) AS net_payable_paise,
              SUM(i.actual_cash_received_paise) AS cash_received_paise,
              SUM(i.remaining_balance_paise) AS remaining_paise
       FROM invoices i
       LEFT JOIN invoice_tax_details itd ON itd.invoice_id = i.id AND itd.business_id = i.business_id
       WHERE i.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') ${extra}
       GROUP BY i.financial_year
       ORDER BY i.financial_year DESC`
    )
    .all(...params) as Record<string, any>[];

  const formattedFyRows = fyRows.map((r) => ({
    financial_year: r.financial_year,
    invoice_count: r.invoice_count,
    taxable_value: paiseToDecimalString(r.taxable_value_paise || 0),
    cgst: paiseToDecimalString(r.cgst_paise || 0),
    sgst: paiseToDecimalString(r.sgst_paise || 0),
    igst: paiseToDecimalString(r.igst_paise || 0),
    total_gst: paiseToDecimalString(r.gst_amount_paise || 0),
    gross_invoiced: paiseToDecimalString(r.gross_paise || 0),
    tds_credit_receivable: paiseToDecimalString(r.tds_paise || 0),
    net_payable: paiseToDecimalString(r.net_payable_paise || 0),
    cash_received: paiseToDecimalString(r.cash_received_paise || 0),
    remaining_balance: paiseToDecimalString(r.remaining_paise || 0),
  }));

  const totalsSum = fyRows.reduce(
    (acc, r) => ({
      taxable: acc.taxable + (r.taxable_value_paise || 0),
      gst: acc.gst + (r.gst_amount_paise || 0),
      gross: acc.gross + (r.gross_paise || 0),
      tds: acc.tds + (r.tds_paise || 0),
      net: acc.net + (r.net_payable_paise || 0),
      cash: acc.cash + (r.cash_received_paise || 0),
      rem: acc.rem + (r.remaining_paise || 0),
    }),
    { taxable: 0, gst: 0, gross: 0, tds: 0, net: 0, cash: 0, rem: 0 }
  );

  return {
    ...baseMeta,
    title: 'Financial-Year Tax Summary',
    columns: [
      { key: 'financial_year', label: 'Financial Year' },
      { key: 'invoice_count', label: 'Invoices', align: 'right' },
      { key: 'taxable_value', label: 'Taxable (INR)', align: 'right' },
      { key: 'cgst', label: 'CGST (INR)', align: 'right' },
      { key: 'sgst', label: 'SGST (INR)', align: 'right' },
      { key: 'igst', label: 'IGST (INR)', align: 'right' },
      { key: 'total_gst', label: 'Total GST (INR)', align: 'right' },
      { key: 'gross_invoiced', label: 'Gross (INR)', align: 'right' },
      { key: 'tds_credit_receivable', label: 'TDS Credit (INR)', align: 'right' },
      { key: 'net_payable', label: 'Net Payable (INR)', align: 'right' },
      { key: 'cash_received', label: 'Cash Received (INR)', align: 'right' },
      { key: 'remaining_balance', label: 'Balance (INR)', align: 'right' },
    ],
    rows: formattedFyRows,
    totals: {
      taxable_value: paiseToDecimalString(totalsSum.taxable),
      total_gst: paiseToDecimalString(totalsSum.gst),
      gross_invoiced: paiseToDecimalString(totalsSum.gross),
      tds_credit_receivable: paiseToDecimalString(totalsSum.tds),
      net_payable: paiseToDecimalString(totalsSum.net),
      cash_received: paiseToDecimalString(totalsSum.cash),
      remaining_balance: paiseToDecimalString(totalsSum.rem),
    },
  };
}

function escapeCsvCell(val: string | number | undefined): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function reportToCsv(report: ReportTableResult): string {
  const lines: string[] = [];
  lines.push(escapeCsvCell(`${report.title} - ${report.businessName}`));
  lines.push(escapeCsvCell(`Generated At: ${report.generatedAt}`));
  lines.push(report.columns.map((c) => escapeCsvCell(c.label)).join(','));
  for (const row of report.rows) {
    lines.push(report.columns.map((c) => escapeCsvCell(row[c.key])).join(','));
  }
  if (Object.keys(report.totals).length > 0) {
    lines.push('');
    lines.push('Totals');
    for (const [k, v] of Object.entries(report.totals)) {
      lines.push(`${escapeCsvCell(k)},${escapeCsvCell(v)}`);
    }
  }
  lines.push('');
  lines.push(escapeCsvCell(report.disclaimer));
  return lines.join('\r\n');
}

export function reportToPdfBuffer(report: ReportTableResult): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - 64;
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#0f172a').text(report.title, 32, 32);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#475569')
      .text(
        `Business: ${report.businessName} | Generated: ${report.generatedAt.slice(0, 10)}${report.filters.financialYear ? ` | FY: ${report.filters.financialYear}` : ''}`,
        32,
        52
      );

    let y = 76;
    const colWidth = pageWidth / Math.max(report.columns.length, 1);

    const drawHeader = () => {
      doc.rect(32, y, pageWidth, 20).fill('#f1f5f9');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#1e293b');
      report.columns.forEach((c, idx) => {
        doc.text(c.label, 32 + idx * colWidth + 2, y + 6, {
          width: colWidth - 4,
          align: c.align || 'left',
          ellipsis: true,
        });
      });
      y += 23;
    };

    drawHeader();
    doc.font('Helvetica').fontSize(7.5).fillColor('#0f172a');

    for (const row of report.rows) {
      if (y > doc.page.height - 80) {
        doc.addPage();
        y = 32;
        drawHeader();
        doc.font('Helvetica').fontSize(7.5).fillColor('#0f172a');
      }
      report.columns.forEach((c, idx) => {
        doc.text(String(row[c.key] ?? ''), 32 + idx * colWidth + 2, y, {
          width: colWidth - 4,
          align: c.align || 'left',
          ellipsis: true,
        });
      });
      y += 16;
      doc
        .moveTo(32, y - 3)
        .lineTo(32 + pageWidth, y - 3)
        .strokeColor('#e2e8f0')
        .stroke();
    }

    if (report.rows.length === 0) {
      doc
        .font('Helvetica-Oblique')
        .fontSize(9)
        .fillColor('#64748b')
        .text('No matching records for the selected filters.', 32, y + 6);
      y += 24;
    }

    // Totals summary box
    y += 10;
    if (y > doc.page.height - 90) {
      doc.addPage();
      y = 32;
    }
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a').text('Summary Totals:', 32, y);
    y += 13;
    doc.font('Helvetica').fontSize(8).fillColor('#334155');
    const summaryText = Object.entries(report.totals)
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
      .join('   |   ');
    doc.text(summaryText, 32, y, { width: pageWidth });

    doc
      .font('Helvetica-Oblique')
      .fontSize(7)
      .fillColor('#64748b')
      .text(
        'Generated by Lekhyra — Internal reconciliation and ledger summary.',
        32,
        doc.page.height - 40,
        { width: pageWidth }
      );

    doc.end();
  });
}

// Keep unused import check clean
export { formatInrPaise };
