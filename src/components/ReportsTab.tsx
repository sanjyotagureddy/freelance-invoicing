import React, { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import type { Client } from '../../shared/types';
import { apiRequest, downloadAuthenticatedFile } from '../api';

interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

interface ReportResult {
  reportType: string;
  title: string;
  businessName: string;
  generatedAt: string;
  columns: ReportColumn[];
  rows: Record<string, string | number>[];
  totals: Record<string, string | number>;
  disclaimer: string;
}

interface AuditLog {
  id: number;
  entity_type: string;
  entity_id: number;
  action: string;
  changed_by: string;
  reason: string | null;
  created_at: string;
}

const REPORTS = [
  { id: 'gst-collected', label: 'GST Collected Report' },
  { id: 'gst-rate-wise', label: 'GST Rate-Wise Report' },
  { id: 'tds-receivable', label: 'TDS Receivable Report' },
  { id: 'tds-reconciliation', label: 'TDS Reconciliation Report' },
  { id: 'client-tds', label: 'Client-Wise TDS Report' },
  { id: 'bank-payments', label: 'Bank Account-Wise Payment Report' },
  { id: 'fy-tax-summary', label: 'Financial-Year Tax Summary' },
] as const;

interface Props {
  businessId: number;
  clients: Client[];
}

export const ReportsTab: React.FC<Props> = ({ businessId, clients }) => {
  const [reportType, setReportType] = useState<string>('gst-collected');
  const [financialYear, setFinancialYear] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [clientId, setClientId] = useState('');
  const [report, setReport] = useState<ReportResult | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [error, setError] = useState<string | null>(null);

  const buildQuery = (extra?: Record<string, string>) => {
    const params = new URLSearchParams();
    if (financialYear) params.set('financialYear', financialYear);
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);
    if (clientId) params.set('clientId', clientId);
    if (extra) {
      for (const [k, v] of Object.entries(extra)) params.set(k, v);
    }
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  };

  const loadReport = async () => {
    setError(null);
    const [rRes, aRes] = await Promise.allSettled([
      apiRequest<{ report: ReportResult }>(
        `/businesses/${businessId}/reports/${reportType}${buildQuery()}`
      ),
      apiRequest<{ logs: AuditLog[] }>(`/businesses/${businessId}/audit-logs`),
    ]);
    const failures: string[] = [];
    if (rRes.status === 'fulfilled') {
      setReport(rRes.value.report);
    } else {
      failures.push(`Report (${rRes.reason?.message || 'failed'})`);
    }
    if (aRes.status === 'fulfilled') {
      setAuditLogs(aRes.value.logs);
    } else {
      failures.push(`Audit Logs (${aRes.reason?.message || 'failed'})`);
    }
    if (failures.length > 0) {
      setError(`Some data failed to load: ${failures.join('; ')}`);
    }
  };

  useEffect(() => {
    void loadReport();
  }, [businessId, reportType, financialYear, fromDate, toDate, clientId]);

  const handleExport = async (fmt: 'csv' | 'pdf') => {
    setError(null);
    try {
      await downloadAuthenticatedFile(
        `/businesses/${businessId}/reports/${reportType}${buildQuery({ format: fmt })}`,
        `${reportType}.${fmt}`
      );
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div>
      {error && (
        <div className="alert alert-error flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={() => void loadReport()}>
            Retry
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Tax, TDS &amp; Banking Reports</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={() => void handleExport('csv')}>
              <Download size={14} /> Export CSV
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => void handleExport('pdf')}
            >
              <FileText size={14} /> Export PDF
            </button>
          </div>
        </div>

        <div className="grid-4" style={{ marginBottom: 14 }}>
          <div className="field">
            <label>Report Type</label>
            <select value={reportType} onChange={(e) => setReportType(e.target.value)}>
              {REPORTS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Financial Year</label>
            <input
              placeholder="e.g. 2026-27"
              value={financialYear}
              onChange={(e) => setFinancialYear(e.target.value)}
            />
          </div>
          <div className="field">
            <label>From / To Date</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label>Client Filter</label>
            <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {report && (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {report.columns.map((c) => (
                      <th key={c.key} className={c.align === 'right' ? 'num' : undefined}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={report.columns.length}
                        style={{ textAlign: 'center', color: 'var(--muted)', padding: 20 }}
                      >
                        No records found for selected filters.
                      </td>
                    </tr>
                  ) : (
                    report.rows.map((row, idx) => (
                      <tr key={idx}>
                        {report.columns.map((c) => (
                          <td key={c.key} className={c.align === 'right' ? 'num' : undefined}>
                            {row[c.key]}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {Object.keys(report.totals).length > 0 && (
              <div className="summary-box" style={{ marginTop: 14 }}>
                <strong style={{ fontSize: '0.84rem' }}>Report Totals: </strong>
                <span style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                  {Object.entries(report.totals)
                    .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
                    .join('  •  ')}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Recent Audit History (Overrides, Config &amp; Reveal Logs)</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Entity</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.slice(0, 20).map((log) => (
                <tr key={log.id}>
                  <td>{log.created_at}</td>
                  <td>
                    {log.entity_type} #{log.entity_id}
                  </td>
                  <td>
                    <span className="badge badge-blue">{log.action}</span>
                  </td>
                  <td>{log.changed_by}</td>
                  <td>{log.reason || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
