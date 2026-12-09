import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowsClockwise,
  Bank,
  Buildings,
  Clock,
  CurrencyInr,
  FileText,
  Percent,
  PlusCircle,
  Receipt,
  Users,
  Warning,
} from '@phosphor-icons/react';
import type { Business, DashboardStatsDTO, GstConfiguration } from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from '../lib/toast';
import { formatInr } from '../utils/format';
import { Alert } from '../components/ui/alert';
import { Badge, type BadgeVariant } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState } from '../components/ui/empty-state';
import {
  SortableTableHead,
  sortTableRows,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';

interface Props {
  business: Business;
  gstConfig: GstConfiguration | null;
  onNavigate: (tab: string) => void;
  onOpenInvoice: (invoiceId: number) => void;
}

const statusBadgeVariant = (status: string): BadgeVariant => {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'CANCELLED') return 'danger';
  return 'info';
};

export const DashboardPage: React.FC<Props> = ({
  business,
  gstConfig,
  onNavigate,
  onOpenInvoice,
}) => {
  const { notify } = useToast();
  const [stats, setStats] = useState<DashboardStatsDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [recentSortBy, setRecentSortBy] = useState<
    'invoice_number' | 'invoice_date' | 'gross_invoice_amount_paise' | 'remaining_balance_paise'
  >('invoice_date');
  const [recentSortDir, setRecentSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleRecentSort = (
    key:
      'invoice_number' | 'invoice_date' | 'gross_invoice_amount_paise' | 'remaining_balance_paise'
  ) => {
    if (recentSortBy === key) {
      setRecentSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setRecentSortBy(key);
      setRecentSortDir('desc');
    }
  };

  const sortedRecentInvoices = useMemo(
    () =>
      sortTableRows(
        stats?.recentInvoices ?? [],
        recentSortBy,
        recentSortDir,
        (inv, key) => inv[key]
      ),
    [stats?.recentInvoices, recentSortBy, recentSortDir]
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiRequest<{ stats: DashboardStatsDTO }>(
        `/businesses/${business.id}/dashboard`
      );
      setStats(res.stats);
    } catch (err: any) {
      const msg = err?.message || 'Unable to load dashboard metrics';
      setLoadError(msg);
      notify({ type: 'error', title: 'Dashboard Load Failed', description: msg });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [business.id]);

  // Derived offline analytics metrics
  const cashReceived = stats?.cashReceivedPaise ?? 0;
  const remainingDue = stats?.remainingBalancePaise ?? 0;
  const tdsCredit = stats?.tdsCreditReceivablePaise ?? 0;
  const grossInvoiced = stats?.grossInvoicedPaise ?? 0;
  const gstCollected = stats?.gstCollectedPaise ?? 0;

  const netReceivableTotal = Math.max(0, cashReceived + remainingDue);
  const collectionPct =
    netReceivableTotal > 0 ? Math.round((cashReceived / netReceivableTotal) * 100) : 0;

  const cashSharePct = grossInvoiced > 0 ? Math.min(100, (cashReceived / grossInvoiced) * 100) : 0;
  const dueSharePct =
    grossInvoiced > 0 ? Math.min(100 - cashSharePct, (remainingDue / grossInvoiced) * 100) : 0;
  const tdsSharePct = grossInvoiced > 0 ? Math.max(0, 100 - cashSharePct - dueSharePct) : 0;

  const totalInvoices = stats?.invoiceCount ?? 0;
  const pendingForm16A = stats?.tdsPendingReconciliationCount ?? 0;
  const reconciledRatio =
    totalInvoices > 0
      ? Math.max(
          0,
          Math.min(100, Math.round(((totalInvoices - pendingForm16A) / totalInvoices) * 100))
        )
      : 100;
  const ringRadius = 36;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (reconciledRatio / 100) * ringCircumference;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              {business.name} — Overview
            </h1>
            <Badge variant={gstConfig?.gst_enabled === 1 ? 'info' : 'neutral'}>
              {gstConfig?.gst_enabled === 1 && gstConfig.gstin
                ? `GSTIN ${gstConfig.gstin}`
                : gstConfig?.registration_type || 'GST Disabled'}
            </Badge>
            <Badge variant={business.pan ? 'neutral' : 'amber'}>
              PAN: {business.pan || 'Not Set'}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {business.legal_name} &bull; State {business.state_code} ({business.state_name}) &bull;
            All values calculated offline in exact integer paise
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <ArrowsClockwise
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </Button>
          <Button size="sm" variant="primary" onClick={() => onNavigate('invoices')}>
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Create / Manage Invoices</span>
          </Button>
        </div>
      </div>

      {loadError && (
        <Alert
          variant="danger"
          title="Dashboard Failed to Load"
          onRetry={() => void load()}
          retrying={loading}
        >
          {loadError}
        </Alert>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <div className="stat-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="stat-label">Clients</div>
            <div className="stat-value text-[var(--text-primary)] tabular-nums">
              {stats?.clientCount ?? 0}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">
              {stats?.bankAccountCount ?? 0} bank account(s)
            </div>
          </div>
          <div className="h-11 w-11 rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <Users className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="stat-label">Gross Invoiced</div>
            <div className="stat-value text-[var(--text-primary)] tabular-nums">
              {formatInr(grossInvoiced)}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">
              {totalInvoices} invoice(s)
            </div>
          </div>
          <div className="h-11 w-11 rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <FileText className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="stat-label">GST Collected</div>
            <div className="stat-value text-[var(--text-primary)] tabular-nums">
              {formatInr(gstCollected)}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">CGST + SGST + IGST</div>
          </div>
          <div className="h-11 w-11 rounded-xl bg-[var(--status-info-bg)] text-[var(--status-info)] flex items-center justify-center shrink-0">
            <Percent className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="stat-label">TDS Credit Receivable</div>
            <div className="stat-value text-[var(--status-warning)] tabular-nums">
              {formatInr(tdsCredit)}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1">
              {pendingForm16A} pending Form 16A
            </div>
          </div>
          <div className="h-11 w-11 rounded-xl bg-[var(--status-warning-bg)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
            <Receipt className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="stat-label">Cash Received / Due</div>
            <div className="stat-value text-[var(--status-success)] tabular-nums">
              {formatInr(cashReceived)}
            </div>
            <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
              Due: {formatInr(remainingDue)}
            </div>
          </div>
          <div className="h-11 w-11 rounded-xl bg-[var(--status-success-bg)] text-[var(--status-success)] flex items-center justify-center shrink-0">
            <CurrencyInr className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Offline Executive Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
            <div>
              <CardTitle>Receivables &amp; Tax Realization</CardTitle>
              <CardDescription>
                Proportional breakdown of Gross Billed into Cash Received, Balance Due, and TDS
                Receivable
              </CardDescription>
            </div>
            <Badge variant={collectionPct >= 80 ? 'success' : 'amber'}>
              {collectionPct}% Net Collected
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* SVG Segmented Horizontal Bar */}
            <div className="space-y-2">
              <svg
                role="img"
                aria-label="Gross billed composition bar"
                viewBox="0 0 600 22"
                className="w-full h-5 rounded-full overflow-hidden bg-[var(--bg-surface-muted)]"
                preserveAspectRatio="none"
              >
                {grossInvoiced > 0 ? (
                  <>
                    <rect
                      x="0"
                      y="0"
                      width={cashSharePct * 6}
                      height="22"
                      fill="var(--status-success)"
                    />
                    <rect
                      x={cashSharePct * 6}
                      y="0"
                      width={dueSharePct * 6}
                      height="22"
                      fill="var(--accent-primary)"
                    />
                    <rect
                      x={(cashSharePct + dueSharePct) * 6}
                      y="0"
                      width={tdsSharePct * 6}
                      height="22"
                      fill="var(--status-warning)"
                    />
                  </>
                ) : (
                  <rect x="0" y="0" width="600" height="22" fill="var(--border-default)" />
                )}
              </svg>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-success)]" />
                  Cash Realized
                </div>
                <div className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {formatInr(cashReceived)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--accent-primary)]" />
                  Receivable Due
                </div>
                <div className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {formatInr(remainingDue)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-warning)]" />
                  TDS Deducted
                </div>
                <div className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {formatInr(tdsCredit)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--status-info)]" />
                  GST Tax Component
                </div>
                <div className="mt-1 text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  {formatInr(gstCollected)}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle>TDS Compliance Health</CardTitle>
            <CardDescription>Form 16A certificate matching ratio</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-4 pt-2">
            <div className="relative h-24 w-24 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 90 90" className="h-24 w-24 -rotate-90" aria-hidden="true">
                <circle
                  cx="45"
                  cy="45"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--border-default)"
                  strokeWidth="8"
                />
                <circle
                  cx="45"
                  cy="45"
                  r={ringRadius}
                  fill="none"
                  stroke={pendingForm16A > 0 ? 'var(--status-warning)' : 'var(--status-success)'}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="absolute text-base font-bold text-[var(--text-primary)] tabular-nums">
                {reconciledRatio}%
              </span>
            </div>
            <div className="min-w-0 space-y-2">
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {pendingForm16A > 0
                  ? `${pendingForm16A} TDS deduction(s) still awaiting Form 16A verification.`
                  : 'All recorded TDS entries are reconciled.'}
              </p>
              <Button size="sm" variant="outline" onClick={() => onNavigate('tds')}>
                <span>Open TDS Ledger</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Action Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-4 flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-[var(--status-warning-bg)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
            <Warning className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              TDS Form 16A Reconciliation
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {pendingForm16A
                ? `${pendingForm16A} invoice TDS credit(s) awaiting Form 16A matching.`
                : 'All recorded TDS deductions are reconciled.'}
            </p>
            <button
              type="button"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              onClick={() => onNavigate('tds')}
            >
              <span>Open TDS Ledger</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </Card>

        <Card className="p-4 flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <Bank className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Bank Accounts &amp; UPI
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {stats?.bankAccountCount
                ? `${stats.bankAccountCount} active encrypted bank account(s) configured for PDFs.`
                : 'No bank accounts added yet for this business.'}
            </p>
            <button
              type="button"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              onClick={() => onNavigate('banking')}
            >
              <span>Manage Bank Accounts</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </Card>

        <Card className="p-4 flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
            <Clock className="h-5 w-5" weight="duotone" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Invoice Numbering
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Format:{' '}
              <code className="font-mono text-[var(--text-primary)]">
                {business.invoice_prefix}-FY-
                {String(business.next_invoice_seq).padStart(business.seq_padding, '0')}
              </code>
            </p>
            <button
              type="button"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              onClick={() => onNavigate('businesses')}
            >
              <span>Configure Business Settings</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </Card>
      </div>

      {/* Recent Invoices Table */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
          <div>
            <CardTitle>Recent Invoices</CardTitle>
            <CardDescription>
              Click any invoice row to inspect tax breakdown, payments, or download PDF
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={() => onNavigate('invoices')}>
            View All Invoices
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          {!stats || stats.recentInvoices.length === 0 ? (
            <EmptyState
              icon={<Buildings className="h-6 w-6" weight="duotone" aria-hidden="true" />}
              title={`No invoices issued for ${business.name} yet`}
              description="Head to Invoices to generate your first GST & TDS compliant tax invoice."
              action={
                <Button size="sm" variant="primary" onClick={() => onNavigate('invoices')}>
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Create First Invoice</span>
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <tr>
                  <SortableTableHead
                    label="Invoice #"
                    active={recentSortBy === 'invoice_number'}
                    direction={recentSortDir}
                    onClick={() => toggleRecentSort('invoice_number')}
                  />
                  <SortableTableHead
                    label="Date"
                    active={recentSortBy === 'invoice_date'}
                    direction={recentSortDir}
                    onClick={() => toggleRecentSort('invoice_date')}
                  />
                  <TableHead>Client</TableHead>
                  <SortableTableHead
                    label="Gross"
                    align="right"
                    active={recentSortBy === 'gross_invoice_amount_paise'}
                    direction={recentSortDir}
                    onClick={() => toggleRecentSort('gross_invoice_amount_paise')}
                  />
                  <TableHead className="text-right">TDS</TableHead>
                  <TableHead className="text-right">Net Payable</TableHead>
                  <SortableTableHead
                    label="Balance"
                    align="right"
                    active={recentSortBy === 'remaining_balance_paise'}
                    direction={recentSortDir}
                    onClick={() => toggleRecentSort('remaining_balance_paise')}
                  />
                  <TableHead>Status</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {sortedRecentInvoices.map((inv) => (
                  <TableRow
                    key={inv.id}
                    tabIndex={0}
                    role="button"
                    onClick={() => onOpenInvoice(inv.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenInvoice(inv.id);
                      }
                    }}
                    className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent-primary)]"
                  >
                    <TableCell className="font-semibold text-[var(--accent-primary)]">
                      {inv.invoice_number}
                    </TableCell>
                    <TableCell className="tabular-nums text-[var(--text-secondary)]">
                      {inv.invoice_date}
                    </TableCell>
                    <TableCell>{inv.client_name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(inv.gross_invoice_amount_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-[var(--status-warning)]">
                      {formatInr(inv.tds_deduction_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {formatInr(inv.net_payable_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(inv.remaining_balance_paise)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(inv.status)}>{inv.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
