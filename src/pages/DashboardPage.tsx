import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bank,
  ChartBar,
  CheckCircle,
  Clock,
  CurrencyInr,
  FilePlus,
  FileText,
  FolderOpen,
  Receipt,
  ShieldWarning,
  Users,
  WarningCircle,
} from '@phosphor-icons/react';
import type { Business, DashboardStatsDTO, GstConfiguration, UserRole } from '../../shared/types';
import { apiRequest } from '../api';
import { formatInr } from '../utils/format';
import { Alert } from '../components/ui/alert';
import { AnimatedNumber } from '../components/ui/animated-number';
import { Badge, type BadgeVariant } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { DatePicker } from '../components/ui/date-picker';
import { EmptyState } from '../components/ui/empty-state';
import { FilterBar } from '../components/ui/filter-bar';
import { Label, Select } from '../components/ui/input';
import { PageContainer, PageHeader } from '../components/ui/layout';
import { CardSkeleton } from '../components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';

type PeriodPreset =
  'THIS_FY' | 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_QUARTER' | 'ALL_TIME' | 'CUSTOM';

interface Props {
  business: Business;
  gstConfig?: GstConfiguration | null;
  onNavigate: (tab: string) => void;
  onNavigatePath?: (path: string) => void;
  onOpenInvoice: (invoiceId: number) => void;
  backupConfigured?: boolean;
  userRole?: UserRole;
}

interface AttentionItem {
  id: string;
  title: string;
  description: string;
  badge: string;
  badgeVariant: BadgeVariant;
  actionLabel: string;
  targetPath: string;
  fallbackTab: string;
  icon: React.ReactNode;
}

function toIsoDate(year: number, monthIndex0: number, day: number): string {
  const m = String(monthIndex0 + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function lastDayOfMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

function getPresetRange(
  preset: Exclude<PeriodPreset, 'CUSTOM'>,
  today = new Date()
): {
  from: string;
  to: string;
} {
  const year = today.getFullYear();
  const month = today.getMonth();

  if (preset === 'ALL_TIME') {
    return { from: '', to: '' };
  }

  if (preset === 'THIS_MONTH') {
    return {
      from: toIsoDate(year, month, 1),
      to: toIsoDate(year, month, lastDayOfMonth(year, month)),
    };
  }

  if (preset === 'LAST_MONTH') {
    const prevDate = new Date(year, month - 1, 1);
    const py = prevDate.getFullYear();
    const pm = prevDate.getMonth();
    return {
      from: toIsoDate(py, pm, 1),
      to: toIsoDate(py, pm, lastDayOfMonth(py, pm)),
    };
  }

  if (preset === 'THIS_QUARTER') {
    const qStartMonth = Math.floor(month / 3) * 3;
    const qEndMonth = qStartMonth + 2;
    return {
      from: toIsoDate(year, qStartMonth, 1),
      to: toIsoDate(year, qEndMonth, lastDayOfMonth(year, qEndMonth)),
    };
  }

  // Indian Financial Year: 1 April to 31 March
  const fyStartYear = month >= 3 ? year : year - 1;
  return {
    from: toIsoDate(fyStartYear, 3, 1),
    to: toIsoDate(fyStartYear + 1, 2, 31),
  };
}

function buildInvoicesPath(status: string, from?: string, to?: string): string {
  const params = new URLSearchParams();
  if (status && status !== 'ALL') {
    params.set('status', status);
  }
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const qs = params.toString();
  return qs ? `/invoices?${qs}` : '/invoices';
}

const statusBadgeVariant = (status: string): BadgeVariant => {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'CANCELLED') return 'danger';
  if (status === 'ISSUED') return 'info';
  return 'neutral';
};

const statusLabel = (status: string): string => {
  if (status === 'PARTIALLY_PAID') return 'Part Paid';
  if (status === 'ISSUED') return 'Issued';
  if (status === 'PAID') return 'Paid';
  if (status === 'DRAFT') return 'Draft';
  if (status === 'CANCELLED') return 'Cancelled';
  return status;
};

export const DashboardPage: React.FC<Props> = ({
  business,
  onNavigate,
  onNavigatePath,
  onOpenInvoice,
  backupConfigured,
  userRole = 'admin',
}) => {
  const initialRange = useMemo(() => getPresetRange('THIS_FY'), []);
  const [preset, setPreset] = useState<PeriodPreset>('THIS_FY');
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [stats, setStats] = useState<DashboardStatsDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [trendView, setTrendView] = useState<'chart' | 'table'>('chart');

  const navigateTo = useCallback(
    (path: string, fallbackTab: string) => {
      if (onNavigatePath) {
        onNavigatePath(path);
      } else {
        onNavigate(fallbackTab);
      }
    },
    [onNavigate, onNavigatePath]
  );

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const qs = params.toString();
      const endpoint = qs
        ? `/businesses/${business.id}/dashboard?${qs}`
        : `/businesses/${business.id}/dashboard`;
      const data = await apiRequest<{ stats: DashboardStatsDTO }>(endpoint);
      setStats(data.stats);
    } catch (err: any) {
      setError(err?.message || 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [business.id, fromDate, toDate]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const handlePresetChange = (nextPreset: PeriodPreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'CUSTOM') return;
    const range = getPresetRange(nextPreset);
    setFromDate(range.from);
    setToDate(range.to);
  };

  const handleFromChange = (nextFrom: string) => {
    setPreset('CUSTOM');
    setFromDate(nextFrom);
  };

  const handleToChange = (nextTo: string) => {
    setPreset('CUSTOM');
    setToDate(nextTo);
  };

  const canWrite = userRole !== 'viewer';
  const todayIso = new Date().toISOString().slice(0, 10);

  const attentionItems = useMemo<AttentionItem[]>(() => {
    if (!stats) return [];
    const items: AttentionItem[] = [];

    if (stats.overdueCount > 0) {
      items.push({
        id: 'overdue',
        title: 'Overdue Invoices',
        description: `${stats.overdueCount} invoice(s) past due totaling ${formatInr(stats.overdueAmountPaise)}.`,
        badge: `${stats.overdueCount} overdue`,
        badgeVariant: 'danger',
        actionLabel: 'Review Overdue',
        targetPath: '/invoices?status=OPEN',
        fallbackTab: 'invoices',
        icon: <WarningCircle className="h-4 w-4 text-[var(--status-danger)]" aria-hidden="true" />,
      });
    }

    if (stats.draftCount > 0) {
      items.push({
        id: 'drafts',
        title: 'Drafts Awaiting Issue',
        description: `${stats.draftCount} draft invoice(s) worth ${formatInr(stats.draftAmountPaise)} are not issued yet.`,
        badge: `${stats.draftCount} draft`,
        badgeVariant: 'info',
        actionLabel: 'Open Drafts',
        targetPath: '/invoices?status=DRAFT',
        fallbackTab: 'invoices',
        icon: <Clock className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />,
      });
    }

    if (stats.tdsPendingReconciliationCount > 0) {
      items.push({
        id: 'tds-pending',
        title: 'Unreconciled TDS Credits',
        description: `${stats.tdsPendingReconciliationCount} entry(ies) (${formatInr(stats.tdsPendingAmountPaise)}) waiting for Form 16A reconciliation.`,
        badge: 'Action needed',
        badgeVariant: 'amber',
        actionLabel: 'Reconcile TDS',
        targetPath: '/tax/tds',
        fallbackTab: 'tds',
        icon: <ShieldWarning className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />,
      });
    }

    if (stats.bankAccountCount === 0) {
      items.push({
        id: 'missing-bank',
        title: 'Missing Settlement Bank Account',
        description: 'Link an active bank account so payment instructions appear on invoices.',
        badge: 'Setup',
        badgeVariant: 'amber',
        actionLabel: 'Add Bank Account',
        targetPath: '/banking',
        fallbackTab: 'banking',
        icon: <Bank className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />,
      });
    }

    if (stats.clientCount === 0) {
      items.push({
        id: 'missing-client',
        title: 'No Active Clients',
        description: 'Add your first client to start raising GST invoices or quotes.',
        badge: 'Setup',
        badgeVariant: 'info',
        actionLabel: 'Add Client',
        targetPath: '/catalog',
        fallbackTab: 'setup',
        icon: <Users className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />,
      });
    }

    if (userRole === 'admin' && backupConfigured === false) {
      items.push({
        id: 'backup-folder',
        title: 'Backup Folder Not Configured',
        description: 'Select a local backup destination to protect your workspace ledger.',
        badge: 'Backup',
        badgeVariant: 'amber',
        actionLabel: 'Configure Backup',
        targetPath: '/backup',
        fallbackTab: 'backup',
        icon: <FolderOpen className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />,
      });
    }

    return items;
  }, [backupConfigured, stats, userRole]);

  const isEmptyLedger =
    stats !== null &&
    stats.invoiceCount === 0 &&
    stats.draftCount === 0 &&
    stats.openInvoiceCount === 0 &&
    stats.cashReceivedPaise === 0 &&
    stats.recentInvoices.length === 0;

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Overview"
        title={business.name}
        description="Track receivables, billing volume, cash collections, and items needing follow-up."
        actions={
          <>
            {canWrite && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigateTo('/invoices/new', 'invoices')}
              >
                <FilePlus className="h-4 w-4" aria-hidden="true" />
                <span>Create Invoice</span>
              </Button>
            )}
            {canWrite && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigateTo('/invoices?status=OPEN', 'invoices')}
              >
                <CurrencyInr className="h-4 w-4" aria-hidden="true" />
                <span>Record Payment</span>
              </Button>
            )}
            {canWrite && (
              <Button variant="outline" size="sm" onClick={() => navigateTo('/catalog', 'setup')}>
                <Users className="h-4 w-4" aria-hidden="true" />
                <span>Add Client</span>
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => navigateTo('/reports', 'reports')}>
              <ChartBar className="h-4 w-4" aria-hidden="true" />
              <span>View Reports</span>
            </Button>
          </>
        }
      />

      <FilterBar label="Dashboard period filter">
        <div className="min-w-[165px]">
          <Label htmlFor="dashboard-period-preset" className="mb-1 block text-xs">
            Period
          </Label>
          <Select
            id="dashboard-period-preset"
            aria-label="Dashboard period preset"
            value={preset}
            onChange={(e) => handlePresetChange(e.target.value as PeriodPreset)}
            className="h-8 text-xs"
          >
            <option value="THIS_FY">This FY (Apr – Mar)</option>
            <option value="THIS_MONTH">This Month</option>
            <option value="LAST_MONTH">Last Month</option>
            <option value="THIS_QUARTER">This Quarter</option>
            <option value="ALL_TIME">All Time</option>
            <option value="CUSTOM">Custom Range</option>
          </Select>
        </div>

        <div className="w-40">
          <Label htmlFor="dashboard-from-date" className="mb-1 block text-xs">
            From
          </Label>
          <DatePicker
            id="dashboard-from-date"
            aria-label="Dashboard period from"
            value={fromDate}
            onChange={handleFromChange}
            max={toDate || undefined}
            placeholder="Start date"
          />
        </div>

        <div className="w-40">
          <Label htmlFor="dashboard-to-date" className="mb-1 block text-xs">
            To
          </Label>
          <DatePicker
            id="dashboard-to-date"
            aria-label="Dashboard period to"
            value={toDate}
            onChange={handleToChange}
            min={fromDate || undefined}
            placeholder="End date"
          />
        </div>

        {(fromDate || toDate) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => handlePresetChange('ALL_TIME')}
          >
            All Time
          </Button>
        )}
      </FilterBar>

      {error && (
        <Alert variant="danger" title="Failed to load overview" onRetry={() => void loadStats()}>
          {error}
        </Alert>
      )}

      {loading && !stats && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <CardSkeleton rows={2} />
          <CardSkeleton rows={2} />
          <CardSkeleton rows={2} />
        </div>
      )}

      {stats && isEmptyLedger && !fromDate && !toDate ? (
        <Card>
          <CardHeader>
            <CardTitle>Welcome to {business.name}</CardTitle>
            <CardDescription>
              Your workspace is ready. Complete these quick steps to issue your first invoice and
              track receivables.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <li className="rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)]/50 p-3 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--status-success)]">
                  <CheckCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>1. Business Profile</span>
                </div>
                <p className="text-[var(--text-secondary)]">{business.name} is configured.</p>
              </li>
              <li className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 p-3 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  {stats.clientCount > 0 ? (
                    <CheckCircle
                      className="h-4 w-4 shrink-0 text-[var(--status-success)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Users
                      className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                  )}
                  <span>2. First Client (Optional)</span>
                </div>
                <p className="text-[var(--text-secondary)]">
                  {stats.clientCount > 0
                    ? `${stats.clientCount} client(s) added.`
                    : 'Save client GSTIN & billing defaults.'}
                </p>
              </li>
              <li className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 p-3 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  {stats.serviceCount > 0 ? (
                    <CheckCircle
                      className="h-4 w-4 shrink-0 text-[var(--status-success)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileText
                      className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                  )}
                  <span>3. First Service (Optional)</span>
                </div>
                <p className="text-[var(--text-secondary)]">
                  {stats.serviceCount > 0
                    ? `${stats.serviceCount} service(s) ready.`
                    : 'Or enter one-off line items directly.'}
                </p>
              </li>
              <li className="rounded-xl border border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)]/50 p-3 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--accent-primary)]">
                  <FilePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>4. First Invoice</span>
                </div>
                <p className="text-[var(--text-secondary)]">
                  Draft, review summary, and issue when ready.
                </p>
              </li>
            </ul>
            <div className="flex flex-wrap gap-2">
              {canWrite && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => navigateTo('/invoices/new', 'invoices')}
                >
                  Create First Invoice
                </Button>
              )}
              {canWrite && (
                <Button variant="outline" size="sm" onClick={() => navigateTo('/catalog', 'setup')}>
                  Add Client
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {stats && !(isEmptyLedger && !fromDate && !toDate) && (
        <>
          <section
            aria-labelledby="dashboard-kpis-heading"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"
          >
            <h2 id="dashboard-kpis-heading" className="sr-only">
              Financial KPIs
            </h2>
            <button
              type="button"
              onClick={() => navigateTo('/invoices?status=OPEN', 'invoices')}
              className="group flex flex-col justify-between rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-primary)] p-4 text-left text-[var(--accent-primary-foreground)] shadow-sm transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary-foreground)]/85">
                  Outstanding Receivables
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary-foreground)] transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-2">
                <p className="text-2xl font-bold tabular-nums text-[var(--accent-primary-foreground)]">
                  <AnimatedNumber value={stats.remainingBalancePaise} format={formatInr} />
                </p>
                <p className="mt-1 text-xs text-[var(--accent-primary-foreground)]/85 tabular-nums">
                  {stats.openInvoiceCount} open invoice(s)
                  {stats.overdueCount > 0
                    ? ` · ${stats.overdueCount} overdue (${formatInr(stats.overdueAmountPaise)})`
                    : ' · Current'}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigateTo(buildInvoicesPath('ALL', fromDate, toDate), 'invoices')}
              className="group flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-primary-border)] hover:bg-[var(--bg-surface-muted)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Total Invoiced
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-2">
                <p className="text-xl font-bold tabular-nums text-[var(--text-primary)]">
                  <AnimatedNumber value={stats.grossInvoicedPaise} format={formatInr} />
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                  {stats.invoiceCount} issued document(s) in period
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigateTo(buildInvoicesPath('PAID', fromDate, toDate), 'invoices')}
              className="group flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-primary-border)] hover:bg-[var(--bg-surface-muted)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Cash Received
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-2">
                <p className="text-xl font-bold tabular-nums text-[var(--status-success)]">
                  <AnimatedNumber value={stats.cashReceivedPaise} format={formatInr} />
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Payments dated inside selected range
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('/invoices?status=DRAFT', 'invoices')}
              className="group flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-primary-border)] hover:bg-[var(--bg-surface-muted)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Draft Invoices
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-2">
                <p className="text-xl font-bold tabular-nums text-[var(--text-primary)]">
                  <AnimatedNumber value={stats.draftCount} format={(n) => String(n)} />
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                  <AnimatedNumber value={stats.draftAmountPaise} format={formatInr} /> awaiting
                  final issue
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('/tax/tds', 'tds')}
              className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                stats.tdsPendingAmountPaise > 0
                  ? 'border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] hover:brightness-95'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary-border)] hover:bg-[var(--bg-surface-muted)]/50'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  TDS Pending
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
              </div>
              <div className="mt-2">
                <p
                  className={`text-xl font-bold tabular-nums ${
                    stats.tdsPendingAmountPaise > 0
                      ? 'text-[var(--brand-accent-strong)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  <AnimatedNumber value={stats.tdsPendingAmountPaise} format={formatInr} />
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {stats.tdsPendingReconciliationCount} entry(ies) — Client-deducted TDS awaiting
                  Form 16A match
                </p>
              </div>
            </button>
          </section>

          <section
            aria-labelledby="dashboard-activity-heading"
            className="grid grid-cols-1 gap-4 lg:grid-cols-12"
          >
            <h2 id="dashboard-activity-heading" className="sr-only">
              Follow-ups and Recent Activity
            </h2>
            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle>Needs Attention</CardTitle>
                <CardDescription>
                  Actionable follow-ups derived from live ledger status and workspace setup.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {attentionItems.length === 0 ? (
                  <div className="flex items-start gap-3 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-3.5 text-[var(--status-success)]">
                    <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="text-xs font-semibold">All caught up</p>
                      <p className="mt-0.5 text-xs opacity-90">
                        No overdue invoices, pending drafts, unreconciled TDS credits, or missing
                        setup items.
                      </p>
                    </div>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {attentionItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.icon}
                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                              {item.title}
                            </span>
                            <Badge variant={item.badgeVariant}>{item.badge}</Badge>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)]">{item.description}</p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="shrink-0"
                          onClick={() => navigateTo(item.targetPath, item.fallbackTab)}
                        >
                          {item.actionLabel}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-7">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Recent Invoices</CardTitle>
                  <CardDescription>
                    Latest invoices in the selected period. Click an invoice number to open details.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => navigateTo(buildInvoicesPath('ALL', fromDate, toDate), 'invoices')}
                >
                  View All
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                {stats.recentInvoices.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="h-5 w-5" weight="duotone" aria-hidden="true" />}
                    title="No invoices in this period"
                    description="Try selecting All Time or another date range, or create a new invoice."
                    action={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handlePresetChange('ALL_TIME')}
                      >
                        Switch to All Time
                      </Button>
                    }
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice #</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead>Due</TableHead>
                        <TableHead align="right">Net Payable</TableHead>
                        <TableHead align="right">Balance</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stats.recentInvoices.map((inv) => {
                        const isOverdue =
                          Boolean(inv.due_date) &&
                          inv.due_date! < todayIso &&
                          (inv.status === 'ISSUED' || inv.status === 'PARTIALLY_PAID');
                        return (
                          <TableRow key={inv.id}>
                            <TableCell>
                              <button
                                type="button"
                                onClick={() => onOpenInvoice(inv.id)}
                                className="font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                              >
                                {inv.invoice_number}
                              </button>
                            </TableCell>
                            <TableCell className="text-[var(--text-primary)]">
                              {inv.client_name}
                            </TableCell>
                            <TableCell className="tabular-nums text-[var(--text-secondary)]">
                              {inv.due_date || inv.invoice_date}
                              {isOverdue && (
                                <span className="ml-1.5 text-[10px] font-semibold uppercase text-[var(--status-danger)]">
                                  Overdue
                                </span>
                              )}
                            </TableCell>
                            <TableCell align="right" className="tabular-nums font-medium">
                              {formatInr(inv.net_payable_paise)}
                            </TableCell>
                            <TableCell align="right" className="tabular-nums">
                              {formatInr(inv.remaining_balance_paise)}
                            </TableCell>
                            <TableCell>
                              <Badge variant={statusBadgeVariant(inv.status)}>
                                {statusLabel(inv.status)}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </section>

          <section
            aria-labelledby="dashboard-trends-heading"
            className="grid grid-cols-1 gap-4 lg:grid-cols-12"
          >
            <h2 id="dashboard-trends-heading" className="sr-only">
              Six-Month Collections Trend and Recent Payments
            </h2>
            <Card className="lg:col-span-6">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>6-Month Collections Trend</CardTitle>
                  <CardDescription>
                    Non-reversed cash payments received per month (excludes forecasts).
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={trendView === 'chart' ? 'primary' : 'ghost'}
                    onClick={() => setTrendView('chart')}
                  >
                    Chart
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={trendView === 'table' ? 'primary' : 'ghost'}
                    onClick={() => setTrendView('table')}
                  >
                    Table
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {(() => {
                  const trend = stats.collectionsTrend ?? [];
                  const maxPaise = Math.max(1, ...trend.map((t) => t.collectedPaise));
                  const hasAny = trend.some((t) => t.collectedPaise > 0);
                  if (!hasAny) {
                    return (
                      <EmptyState
                        icon={<ChartBar className="h-5 w-5" weight="duotone" aria-hidden="true" />}
                        title="No collections in the last 6 months"
                        description="Recorded payments will appear here as monthly bars."
                      />
                    );
                  }
                  if (trendView === 'table') {
                    return (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Month</TableHead>
                            <TableHead align="right">Payments</TableHead>
                            <TableHead align="right">Collected</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {trend.map((m) => (
                            <TableRow key={m.month}>
                              <TableCell className="font-medium">{m.label}</TableCell>
                              <TableCell align="right" className="tabular-nums">
                                {m.paymentCount}
                              </TableCell>
                              <TableCell align="right" className="tabular-nums font-semibold">
                                {formatInr(m.collectedPaise)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    );
                  }
                  return (
                    <div
                      role="img"
                      aria-label={`Six-month collections trend: ${trend
                        .map((m) => `${m.label} ${formatInr(m.collectedPaise)}`)
                        .join(', ')}`}
                      className="grid grid-cols-6 gap-2.5 items-end pt-4"
                    >
                      {trend.map((m) => {
                        const pct = Math.max(
                          m.collectedPaise > 0 ? 10 : 3,
                          Math.round((m.collectedPaise / maxPaise) * 100)
                        );
                        return (
                          <div key={m.month} className="flex flex-col items-center gap-1.5">
                            <span className="text-[10px] font-medium tabular-nums text-[var(--text-secondary)] truncate max-w-full">
                              {m.collectedPaise > 0 ? formatInr(m.collectedPaise) : '₹0'}
                            </span>
                            <div className="h-28 w-full flex items-end rounded-lg bg-[var(--bg-surface-muted)]/50 p-1">
                              <div
                                className="w-full rounded-md bg-[var(--accent-primary)] transition-all duration-300 motion-reduce:transition-none"
                                style={{ height: `${pct}%` }}
                                title={`${m.label}: ${formatInr(m.collectedPaise)} (${m.paymentCount} payment(s))`}
                              />
                            </div>
                            <span className="text-[11px] font-medium text-[var(--text-muted)]">
                              {m.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </CardContent>
            </Card>

            <Card className="lg:col-span-6">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Recent Payments</CardTitle>
                  <CardDescription>
                    Latest non-reversed collections in the selected period.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => navigateTo('/receivables', 'receivables')}
                >
                  View All
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                {!stats.recentPayments || stats.recentPayments.length === 0 ? (
                  <EmptyState
                    icon={<Receipt className="h-5 w-5" weight="duotone" aria-hidden="true" />}
                    title="No payments in this period"
                    description="Record a payment from Receivables or an open invoice."
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead>Mode</TableHead>
                        <TableHead align="right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stats.recentPayments.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="tabular-nums text-[var(--text-secondary)]">
                            {p.payment_date}
                          </TableCell>
                          <TableCell className="font-medium text-[var(--text-primary)]">
                            {p.client_name}
                          </TableCell>
                          <TableCell>
                            <Badge variant="neutral">{p.payment_mode}</Badge>
                          </TableCell>
                          <TableCell
                            align="right"
                            className="tabular-nums font-semibold text-[var(--status-success)]"
                          >
                            {formatInr(p.amount_paise)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </section>
        </>
      )}
    </PageContainer>
  );
};
