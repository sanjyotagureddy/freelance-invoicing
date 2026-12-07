import React, { useEffect, useState } from 'react';
import { ChartBar, FileCsv, FilePdf } from '@phosphor-icons/react';
import type { Client } from '../../shared/types';
import { apiRequest, downloadAuthenticatedFile } from '../api';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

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
  { id: 'gstr1-summary', label: 'GSTR-1 Table-Wise Summary' },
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
    <div className="space-y-5">
      {error && (
        <Alert variant="danger" title="Report Load Issue" onRetry={() => void loadReport()}>
          {error}
        </Alert>
      )}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ChartBar
                className="h-4 w-4 text-[var(--accent-primary)]"
                weight="duotone"
                aria-hidden="true"
              />
              <span>Tax, TDS &amp; Banking Reports</span>
            </CardTitle>
            <CardDescription>
              Filter by Financial Year, Date Range, or Client and export offline
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => void handleExport('csv')}>
              <FileCsv className="h-4 w-4 text-emerald-600" weight="duotone" aria-hidden="true" />
              <span>Export CSV</span>
            </Button>
            <Button size="sm" variant="primary" onClick={() => void handleExport('pdf')}>
              <FilePdf className="h-4 w-4" aria-hidden="true" />
              <span>Export PDF</span>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <Label htmlFor="rep-type">Report Type</Label>
              <Select
                id="rep-type"
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
              >
                {REPORTS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="rep-fy">Financial Year</Label>
              <Input
                id="rep-fy"
                placeholder="e.g. 2026-27"
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="rep-from">From / To Date</Label>
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  id="rep-from"
                  type="date"
                  aria-label="From Date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
                <Input
                  type="date"
                  aria-label="To Date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="rep-client">Client Filter</Label>
              <Select
                id="rep-client"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              >
                <option value="">All Clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {report && (
            <>
              {report.rows.length === 0 ? (
                <EmptyState
                  icon={<ChartBar className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No records found for selected filters"
                  description="Adjust the Financial Year, date range, or client filter above."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <tr>
                      {report.columns.map((c) => (
                        <TableHead
                          key={c.key}
                          className={c.align === 'right' ? 'text-right' : undefined}
                        >
                          {c.label}
                        </TableHead>
                      ))}
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {report.rows.map((row, idx) => (
                      <TableRow key={idx}>
                        {report.columns.map((c) => (
                          <TableCell
                            key={c.key}
                            className={c.align === 'right' ? 'text-right tabular-nums' : undefined}
                          >
                            {row[c.key]}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}

              {Object.keys(report.totals).length > 0 && (
                <div className="summary-box">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                    <strong className="text-[var(--text-primary)] uppercase tracking-wider">
                      Report Totals:
                    </strong>
                    {Object.entries(report.totals).map(([k, v]) => (
                      <span key={k} className="text-[var(--text-secondary)] tabular-nums">
                        <span className="capitalize">{k.replace(/_/g, ' ')}:</span>{' '}
                        <strong className="text-[var(--text-primary)]">{v}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Audit History</CardTitle>
          <CardDescription>
            Overrides, tax configuration edits &amp; audited bank reveal events
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Timestamp</TableHead>
                <TableHead>Entity</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Reason</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {auditLogs.slice(0, 20).map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="text-xs tabular-nums text-[var(--text-secondary)]">
                    {log.created_at}
                  </TableCell>
                  <TableCell className="text-xs">
                    {log.entity_type} #{log.entity_id}
                  </TableCell>
                  <TableCell>
                    <Badge variant="info">{log.action}</Badge>
                  </TableCell>
                  <TableCell className="text-xs font-semibold">{log.changed_by}</TableCell>
                  <TableCell className="text-xs text-[var(--text-secondary)]">
                    {log.reason || '-'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
};
