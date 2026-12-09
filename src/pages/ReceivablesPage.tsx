import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowsClockwise,
  CalendarBlank,
  CheckCircle,
  CurrencyInr,
  DownloadSimple,
  FilePdf,
  FileText,
  HandCoins,
  PlusCircle,
  Receipt,
  Warning,
} from '@phosphor-icons/react';
import type {
  BankAccountPublic,
  Business,
  Client,
  ClientStatementDTO,
  FollowUpStatus,
  PaymentDTO,
  PaymentMode,
  ReceivableInvoiceDTO,
  ReceivablesSummaryDTO,
} from '../../shared/types';
import { apiRequest, downloadAuthenticatedFile, openAuthenticatedPdf } from '../api';
import { useToast } from '../lib/toast';
import { formatInr } from '../utils/format';
import { Alert } from '../components/ui/alert';
import { AnimatedNumber } from '../components/ui/animated-number';
import { Badge, type BadgeVariant } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { DatePicker } from '../components/ui/date-picker';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../components/ui/dialog';
import { EmptyState } from '../components/ui/empty-state';
import { FilterBar } from '../components/ui/filter-bar';
import { Input, Label, Select, Textarea } from '../components/ui/input';
import { PageContainer, PageHeader } from '../components/ui/layout';
import { StatCard } from '../components/ui/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { TabsList, TabsPanel } from '../components/ui/tabs';

interface Props {
  business: Business;
  clients: Client[];
  bankAccounts: BankAccountPublic[];
  canWrite: boolean;
  onOpenInvoice: (invoiceId: number) => void;
  openPaymentTrigger?: number;
}

const PAYMENT_MODES: PaymentMode[] = [
  'NEFT',
  'RTGS',
  'IMPS',
  'UPI',
  'CHEQUE',
  'WIRE',
  'CASH',
  'OTHER',
];

const FOLLOW_UP_STATUSES: Array<{ value: FollowUpStatus; label: string }> = [
  { value: 'NONE', label: 'None' },
  { value: 'REMINDED', label: 'Reminded' },
  { value: 'PROMISED', label: 'Promised to Pay' },
  { value: 'DISPUTED', label: 'Disputed' },
  { value: 'ESCALATED', label: 'Escalated' },
];

const followUpBadgeVariant = (status: FollowUpStatus): BadgeVariant => {
  if (status === 'PROMISED') return 'info';
  if (status === 'REMINDED') return 'amber';
  if (status === 'DISPUTED' || status === 'ESCALATED') return 'danger';
  return 'neutral';
};

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function rupeesInputToPaise(val: string): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

export const ReceivablesPage: React.FC<Props> = ({
  business,
  clients,
  bankAccounts,
  canWrite,
  onOpenInvoice,
  openPaymentTrigger,
}) => {
  const { notify } = useToast();

  const [activeSubTab, setActiveSubTab] = useState<'invoices' | 'clients' | 'payments'>('invoices');
  const [summary, setSummary] = useState<ReceivablesSummaryDTO | null>(null);
  const [eligibleOpenInvoices, setEligibleOpenInvoices] = useState<ReceivableInvoiceDTO[]>([]);
  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [filterClientId, setFilterClientId] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'OVERDUE' | 'DUE_SOON' | 'CURRENT'>(
    'ALL'
  );
  const [filterFromDate, setFilterFromDate] = useState<string>('');
  const [filterToDate, setFilterToDate] = useState<string>('');
  const [includeReversed, setIncludeReversed] = useState<boolean>(false);

  // Record Payment Dialog
  const [payOpen, setPayOpen] = useState(false);
  const [payClientId, setPayClientId] = useState<string>('');
  const [payDate, setPayDate] = useState<string>(todayYmd());
  const [payAmountRs, setPayAmountRs] = useState<string>('');
  const [payMode, setPayMode] = useState<PaymentMode>('NEFT');
  const [payBankId, setPayBankId] = useState<string>('');
  const [payRef, setPayRef] = useState<string>('');
  const [payNotes, setPayNotes] = useState<string>('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState<string>('');
  const [allocInputs, setAllocInputs] = useState<Record<number, string>>({});
  const [paySubmitting, setPaySubmitting] = useState(false);

  // Apply Unapplied Credit Dialog
  const [allocModalPayment, setAllocModalPayment] = useState<PaymentDTO | null>(null);
  const [unappliedAllocInputs, setUnappliedAllocInputs] = useState<Record<number, string>>({});
  const [allocSubmitting, setAllocSubmitting] = useState(false);

  // Follow-up Dialog
  const [followUpInvoice, setFollowUpInvoice] = useState<ReceivableInvoiceDTO | null>(null);
  const [followUpStatus, setFollowUpStatus] = useState<FollowUpStatus>('NONE');
  const [followUpNextDate, setFollowUpNextDate] = useState<string>('');
  const [followUpNotes, setFollowUpNotes] = useState<string>('');
  const [followUpSaving, setFollowUpSaving] = useState(false);

  // Client Statement Dialog
  const [statementClientId, setStatementClientId] = useState<number | null>(null);
  const [statement, setStatement] = useState<ClientStatementDTO | null>(null);
  const [statementFrom, setStatementFrom] = useState<string>('');
  const [statementTo, setStatementTo] = useState<string>('');
  const [statementLoading, setStatementLoading] = useState(false);

  // Reverse Payment Dialog
  const [reverseTarget, setReverseTarget] = useState<PaymentDTO | null>(null);
  const [reverseReason, setReverseReason] = useState<string>('');
  const [reversing, setReversing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const recParams = new URLSearchParams();
      if (filterClientId) recParams.set('clientId', filterClientId);
      if (filterStatus !== 'ALL') recParams.set('status', filterStatus);
      if (filterFromDate) recParams.set('fromDate', filterFromDate);
      if (filterToDate) recParams.set('toDate', filterToDate);

      const payParams = new URLSearchParams();
      if (filterClientId) payParams.set('clientId', filterClientId);
      if (includeReversed) payParams.set('includeReversed', 'true');
      if (filterFromDate) payParams.set('fromDate', filterFromDate);
      if (filterToDate) payParams.set('toDate', filterToDate);

      const hasFilters = Boolean(
        filterClientId || filterStatus !== 'ALL' || filterFromDate || filterToDate
      );
      const [recRes, payRes, openRes] = await Promise.all([
        apiRequest<{ receivables: ReceivablesSummaryDTO }>(
          `/businesses/${business.id}/receivables?${recParams.toString()}`
        ),
        apiRequest<{ payments: PaymentDTO[] }>(
          `/businesses/${business.id}/payments?${payParams.toString()}`
        ),
        hasFilters
          ? apiRequest<{ receivables: ReceivablesSummaryDTO }>(
              `/businesses/${business.id}/receivables`
            )
          : Promise.resolve(null),
      ]);
      setSummary(recRes.receivables);
      setEligibleOpenInvoices(openRes ? openRes.receivables.invoices : recRes.receivables.invoices);
      setPayments(payRes.payments);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load receivables');
    } finally {
      setLoading(false);
    }
  }, [business.id, filterClientId, filterStatus, filterFromDate, filterToDate, includeReversed]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (openPaymentTrigger && openPaymentTrigger > 0 && canWrite) {
      setPayOpen(true);
    }
  }, [openPaymentTrigger, canWrite]);

  // All eligible open invoices for the business (independent of active receivables filters)
  const clientOpenInvoices = useMemo(() => {
    const cid = Number(payClientId);
    if (!cid) return [];
    return eligibleOpenInvoices.filter((inv) => inv.client_id === cid);
  }, [payClientId, eligibleOpenInvoices]);

  const unappliedTargetInvoices = useMemo(() => {
    if (!allocModalPayment) return [];
    return eligibleOpenInvoices.filter((inv) => inv.client_id === allocModalPayment.client_id);
  }, [allocModalPayment, eligibleOpenInvoices]);

  const openRecordPayment = (opts?: { clientId?: number; invoice?: ReceivableInvoiceDTO }) => {
    const defaultClientId = opts?.invoice?.client_id ?? opts?.clientId ?? clients[0]?.id ?? '';
    const defaultBank = bankAccounts.find((b) => b.is_default === 1) ?? bankAccounts[0];
    setPayClientId(defaultClientId ? String(defaultClientId) : '');
    setPayDate(todayYmd());
    setPayMode('NEFT');
    setPayBankId(defaultBank ? String(defaultBank.id) : '');
    setPayRef('');
    setPayNotes('');
    setPayIdempotencyKey(`pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

    if (opts?.invoice) {
      const rs = (opts.invoice.remaining_balance_paise / 100).toFixed(2);
      setPayAmountRs(rs);
      setAllocInputs({ [opts.invoice.id]: rs });
    } else {
      setPayAmountRs('');
      setAllocInputs({});
    }
    setPayOpen(true);
  };

  const autoAllocateOldest = () => {
    let remainingPaise = rupeesInputToPaise(payAmountRs);
    if (remainingPaise <= 0) return;
    const nextAlloc: Record<number, string> = {};
    for (const inv of clientOpenInvoices) {
      if (remainingPaise <= 0) break;
      const take = Math.min(remainingPaise, inv.remaining_balance_paise);
      if (take > 0) {
        nextAlloc[inv.id] = (take / 100).toFixed(2);
        remainingPaise -= take;
      }
    }
    setAllocInputs(nextAlloc);
  };

  const payAmountPaise = rupeesInputToPaise(payAmountRs);
  const totalAllocatedPaise = useMemo(
    () => Object.values(allocInputs).reduce((sum, val) => sum + rupeesInputToPaise(val), 0),
    [allocInputs]
  );
  const unappliedPreviewPaise = Math.max(0, payAmountPaise - totalAllocatedPaise);
  const overAllocated = totalAllocatedPaise > payAmountPaise;

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payClientId || payAmountPaise <= 0 || overAllocated) return;

    const allocations = Object.entries(allocInputs)
      .map(([invId, val]) => ({
        invoiceId: Number(invId),
        amountPaise: rupeesInputToPaise(val),
      }))
      .filter((a) => a.amountPaise > 0);

    setPaySubmitting(true);
    try {
      await apiRequest(`/businesses/${business.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          clientId: Number(payClientId),
          bankAccountId: payBankId ? Number(payBankId) : null,
          paymentDate: payDate,
          amountPaise: payAmountPaise,
          paymentMode: payMode,
          referenceNumber: payRef.trim() || null,
          notes: payNotes.trim() || null,
          idempotencyKey: payIdempotencyKey || null,
          allocations,
        }),
      });
      notify({
        type: 'success',
        title: 'Payment Recorded',
        description: `${formatInr(payAmountPaise)} recorded${
          unappliedPreviewPaise > 0 ? ` (${formatInr(unappliedPreviewPaise)} unapplied credit)` : ''
        }.`,
      });
      setPayOpen(false);
      await loadData();
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Payment Failed',
        description: err instanceof Error ? err.message : 'Unable to record payment',
      });
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleSubmitApplyCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocModalPayment) return;
    const allocations = Object.entries(unappliedAllocInputs)
      .map(([invId, val]) => ({
        invoiceId: Number(invId),
        amountPaise: rupeesInputToPaise(val),
      }))
      .filter((a) => a.amountPaise > 0);
    if (allocations.length === 0) return;

    setAllocSubmitting(true);
    try {
      await apiRequest(`/businesses/${business.id}/payments/${allocModalPayment.id}/allocate`, {
        method: 'POST',
        body: JSON.stringify({ allocations }),
      });
      notify({
        type: 'success',
        title: 'Credit Allocated',
        description: 'Unapplied payment balance has been allocated to selected invoices.',
      });
      setAllocModalPayment(null);
      await loadData();
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Allocation Failed',
        description: err instanceof Error ? err.message : 'Unable to allocate credit',
      });
    } finally {
      setAllocSubmitting(false);
    }
  };

  const openFollowUpModal = (inv: ReceivableInvoiceDTO) => {
    setFollowUpInvoice(inv);
    setFollowUpStatus(inv.follow_up_status || 'NONE');
    setFollowUpNextDate(inv.next_follow_up_date || '');
    setFollowUpNotes(inv.follow_up_notes || '');
  };

  const handleSaveFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpInvoice) return;
    setFollowUpSaving(true);
    try {
      await apiRequest(`/businesses/${business.id}/invoices/${followUpInvoice.id}/follow-up`, {
        method: 'PUT',
        body: JSON.stringify({
          followUpStatus,
          followUpNotes: followUpNotes.trim() || null,
          nextFollowUpDate: followUpNextDate || null,
        }),
      });
      notify({
        type: 'success',
        title: 'Follow-up Updated',
        description: `Saved follow-up status for ${followUpInvoice.invoice_number}.`,
      });
      setFollowUpInvoice(null);
      await loadData();
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Update Failed',
        description: err instanceof Error ? err.message : 'Unable to update follow-up',
      });
    } finally {
      setFollowUpSaving(false);
    }
  };

  const loadStatement = useCallback(
    async (cid: number, from?: string, to?: string) => {
      setStatementLoading(true);
      try {
        const qs = new URLSearchParams();
        if (from) qs.set('fromDate', from);
        if (to) qs.set('toDate', to);
        const res = await apiRequest<{ statement: ClientStatementDTO }>(
          `/businesses/${business.id}/clients/${cid}/statement?${qs.toString()}`
        );
        setStatement(res.statement);
      } catch (err: unknown) {
        notify({
          type: 'error',
          title: 'Statement Error',
          description: err instanceof Error ? err.message : 'Failed to load client statement',
        });
      } finally {
        setStatementLoading(false);
      }
    },
    [business.id, notify]
  );

  const openClientStatement = (cid: number) => {
    setStatementClientId(cid);
    setStatementFrom('');
    setStatementTo('');
    void loadStatement(cid);
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setReversing(true);
    try {
      await apiRequest(`/businesses/${business.id}/payments/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason.trim() }),
      });
      notify({
        type: 'success',
        title: 'Payment Reversed',
        description: `Reversed ${formatInr(reverseTarget.amount_paise)} and restored invoice balances.`,
      });
      setReverseTarget(null);
      setReverseReason('');
      await loadData();
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Reversal Failed',
        description: err instanceof Error ? err.message : 'Unable to reverse payment',
      });
    } finally {
      setReversing(false);
    }
  };

  const exportReceivables = async (fmt: 'csv' | 'pdf') => {
    const qs = new URLSearchParams({ format: fmt });
    if (filterClientId) qs.set('clientId', filterClientId);
    if (filterStatus !== 'ALL') qs.set('status', filterStatus);
    if (filterFromDate) qs.set('fromDate', filterFromDate);
    if (filterToDate) qs.set('toDate', filterToDate);
    const path = `/businesses/${business.id}/receivables?${qs.toString()}`;
    if (fmt === 'pdf') {
      await openAuthenticatedPdf(path);
    } else {
      await downloadAuthenticatedFile(path, 'receivables.csv');
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Payments & Receivables"
        description="Track outstanding invoices, overdue aging, client statements, and multi-invoice payment allocations."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void exportReceivables('csv')}>
              <DownloadSimple className="w-4 h-4" />
              <span>Export CSV</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => void exportReceivables('pdf')}>
              <FilePdf className="w-4 h-4" />
              <span>Export PDF</span>
            </Button>
            {canWrite && (
              <Button variant="primary" size="sm" onClick={() => openRecordPayment()}>
                <PlusCircle className="w-4 h-4" />
                <span>Record Payment</span>
              </Button>
            )}
          </div>
        }
      />

      {loadError && (
        <Alert variant="danger" title="Failed to load receivables">
          {loadError}
        </Alert>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Outstanding"
          value={<AnimatedNumber value={summary?.totalOutstandingPaise ?? 0} format={formatInr} />}
          detail={`${summary?.openInvoiceCount ?? 0} open invoice(s)`}
          icon={<CurrencyInr className="h-5 w-5" weight="duotone" aria-hidden="true" />}
        />
        <StatCard
          label="Overdue"
          value={<AnimatedNumber value={summary?.overduePaise ?? 0} format={formatInr} />}
          detail={`${summary?.overdueInvoiceCount ?? 0} overdue invoice(s)`}
          icon={<Warning className="h-5 w-5" weight="duotone" aria-hidden="true" />}
          tone={summary && summary.overduePaise > 0 ? 'danger' : 'neutral'}
        />
        <StatCard
          label="Due Within 7 Days"
          value={<AnimatedNumber value={summary?.dueSoonPaise ?? 0} format={formatInr} />}
          detail={`${summary?.dueSoonInvoiceCount ?? 0} due soon`}
          icon={<CalendarBlank className="h-5 w-5" weight="duotone" aria-hidden="true" />}
          tone={summary && summary.dueSoonPaise > 0 ? 'warning' : 'neutral'}
        />
        <StatCard
          label="Unapplied Credits"
          value={<AnimatedNumber value={summary?.unappliedCreditPaise ?? 0} format={formatInr} />}
          detail="Available to allocate"
          icon={<HandCoins className="h-5 w-5" weight="duotone" aria-hidden="true" />}
          tone={summary && summary.unappliedCreditPaise > 0 ? 'success' : 'neutral'}
        />
      </div>

      {/* Filters */}
      <FilterBar>
        <div className="flex flex-wrap items-end gap-3 w-full">
          <div className="min-w-[180px] flex-1">
            <Label htmlFor="rec-filter-client">Client</Label>
            <Select
              id="rec-filter-client"
              value={filterClientId}
              onChange={(e) => setFilterClientId(e.target.value)}
            >
              <option value="">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-[150px]">
            <Label htmlFor="rec-filter-status">Receivable Status</Label>
            <Select
              id="rec-filter-status"
              value={filterStatus}
              onChange={(e) =>
                setFilterStatus(e.target.value as 'ALL' | 'OVERDUE' | 'DUE_SOON' | 'CURRENT')
              }
            >
              <option value="ALL">All Open</option>
              <option value="OVERDUE">Overdue Only</option>
              <option value="DUE_SOON">Due Soon (7d)</option>
              <option value="CURRENT">Current</option>
            </Select>
          </div>
          <div className="min-w-[140px]">
            <Label htmlFor="rec-filter-from">From Date</Label>
            <DatePicker id="rec-filter-from" value={filterFromDate} onChange={setFilterFromDate} />
          </div>
          <div className="min-w-[140px]">
            <Label htmlFor="rec-filter-to">To Date</Label>
            <DatePicker id="rec-filter-to" value={filterToDate} onChange={setFilterToDate} />
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFilterClientId('');
                setFilterStatus('ALL');
                setFilterFromDate('');
                setFilterToDate('');
              }}
            >
              Clear
            </Button>
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
              <ArrowsClockwise className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>
      </FilterBar>

      {/* Main Content Tabs */}
      <h2 className="sr-only">Receivables Details</h2>
      <TabsList
        value={activeSubTab}
        onChange={setActiveSubTab}
        baseId="receivables"
        ariaLabel="Receivables sections"
        items={[
          {
            id: 'invoices',
            label: 'Outstanding Invoices',
            badge: summary?.invoices.length ?? 0,
          },
          {
            id: 'clients',
            label: 'By Client',
            badge: summary?.clients.length ?? 0,
          },
          {
            id: 'payments',
            label: 'Payment History',
            badge: payments.length,
          },
        ]}
      />

      {activeSubTab === 'invoices' && (
        <TabsPanel baseId="receivables" id="invoices">
          <Card>
            <CardHeader>
              <CardTitle>Invoice-wise Receivables</CardTitle>
              <CardDescription>
                Open issued and partially paid invoices with aging and collection follow-up status.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!summary || summary.invoices.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No matching outstanding invoices"
                  description="All invoices matching the current filters are settled or no open receivables exist."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice #</TableHead>
                      <TableHead>Client</TableHead>
                      <TableHead>Due Date</TableHead>
                      <TableHead>Aging</TableHead>
                      <TableHead className="text-right">Net Payable</TableHead>
                      <TableHead className="text-right">Outstanding</TableHead>
                      <TableHead>Follow-up</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.invoices.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => onOpenInvoice(inv.id)}
                            className="font-semibold text-[var(--accent-primary)] hover:underline"
                          >
                            {inv.invoice_number}
                          </button>
                          <div className="text-xs text-[var(--text-muted)]">{inv.invoice_date}</div>
                        </TableCell>
                        <TableCell>{inv.client_name}</TableCell>
                        <TableCell className="tabular-nums">{inv.due_date || '—'}</TableCell>
                        <TableCell>
                          {inv.days_overdue > 0 ? (
                            <Badge variant="danger">{inv.days_overdue}d overdue</Badge>
                          ) : inv.aging_bucket === 'DUE_SOON' ? (
                            <Badge variant="amber">Due soon</Badge>
                          ) : (
                            <Badge variant="neutral">Current</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatInr(inv.net_payable_paise)}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatInr(inv.remaining_balance_paise)}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant={followUpBadgeVariant(inv.follow_up_status)}>
                              {inv.follow_up_status === 'NONE'
                                ? 'No follow-up'
                                : inv.follow_up_status}
                            </Badge>
                            {inv.next_follow_up_date && (
                              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                                Next: {inv.next_follow_up_date}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {canWrite && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)] hover:brightness-95"
                                  onClick={() => openRecordPayment({ invoice: inv })}
                                >
                                  Pay
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openFollowUpModal(inv)}
                                >
                                  Follow-up
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsPanel>
      )}

      {activeSubTab === 'clients' && (
        <TabsPanel baseId="receivables" id="clients">
          <Card>
            <CardHeader>
              <CardTitle>Client-wise Receivables &amp; Statements</CardTitle>
              <CardDescription>
                Net receivable balances after accounting for unapplied advance credits.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!summary || summary.clients.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No open client balances"
                  description="No clients currently have outstanding receivables or unapplied credits."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Client</TableHead>
                      <TableHead className="text-right">Open</TableHead>
                      <TableHead className="text-right">Overdue</TableHead>
                      <TableHead className="text-right">Total Outstanding</TableHead>
                      <TableHead className="text-right">Unapplied Credit</TableHead>
                      <TableHead className="text-right">Net Receivable</TableHead>
                      <TableHead>Last Payment</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.clients.map((c) => (
                      <TableRow key={c.client_id}>
                        <TableCell className="font-medium">{c.client_name}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {c.open_invoice_count}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {c.overdue_count > 0 ? (
                            <Badge variant="danger">{c.overdue_count}</Badge>
                          ) : (
                            '0'
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatInr(c.total_outstanding_paise)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-[var(--status-success)]">
                          {c.unapplied_credit_paise > 0 ? formatInr(c.unapplied_credit_paise) : '—'}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatInr(c.net_receivable_paise)}
                        </TableCell>
                        <TableCell className="tabular-nums text-xs text-[var(--text-muted)]">
                          {c.last_payment_date || '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openClientStatement(c.client_id)}
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Statement</span>
                            </Button>
                            {canWrite && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => openRecordPayment({ clientId: c.client_id })}
                              >
                                Record Payment
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsPanel>
      )}

      {activeSubTab === 'payments' && (
        <TabsPanel baseId="receivables" id="payments">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle>Payment History</CardTitle>
                <CardDescription>
                  Recorded payments, multi-invoice allocations, unapplied credits, and reversals.
                </CardDescription>
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeReversed}
                  onChange={(e) => setIncludeReversed(e.target.checked)}
                />
                <span>Show reversed</span>
              </label>
            </CardHeader>
            <CardContent>
              {payments.length === 0 ? (
                <EmptyState
                  icon={<Receipt className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No payments recorded"
                  description="Record a payment from this page or from any issued invoice."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Receipt #</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Client</TableHead>
                      <TableHead>Mode / Ref</TableHead>
                      <TableHead>Allocated Invoices</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Unapplied</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">
                          RCPT-{String(p.id).padStart(5, '0')}
                        </TableCell>
                        <TableCell className="tabular-nums">{p.payment_date}</TableCell>
                        <TableCell>{p.client_name}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="neutral">{p.payment_mode}</Badge>
                            {p.reference_number && (
                              <span className="text-xs text-[var(--text-muted)]">
                                {p.reference_number}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {p.allocations && p.allocations.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {p.allocations.map((a) => (
                                <button
                                  key={a.id}
                                  type="button"
                                  onClick={() => onOpenInvoice(a.invoice_id)}
                                  className="text-xs px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] hover:underline"
                                >
                                  {a.invoice_number} ({formatInr(a.allocated_paise)})
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">Unallocated</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatInr(p.amount_paise)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {p.unapplied_paise > 0 && p.is_reversed === 0
                            ? formatInr(p.unapplied_paise)
                            : '—'}
                        </TableCell>
                        <TableCell>
                          {p.is_reversed === 1 ? (
                            <Badge variant="danger">Reversed</Badge>
                          ) : (
                            <Badge variant="success">Confirmed</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {canWrite && p.is_reversed === 0 && p.unapplied_paise > 0 && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                  setAllocModalPayment(p);
                                  setUnappliedAllocInputs({});
                                }}
                              >
                                Apply Credit
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void openAuthenticatedPdf(
                                  `/businesses/${business.id}/payments/${p.id}/receipt.pdf`
                                )
                              }
                            >
                              Receipt
                            </Button>
                            {canWrite && p.is_reversed === 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setReverseTarget(p);
                                  setReverseReason('');
                                }}
                              >
                                Reverse
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsPanel>
      )}

      {/* Record Payment Dialog (Single, Multi-Invoice, or Unapplied Advance) */}
      <Dialog open={payOpen} onOpenChange={setPayOpen} maxWidthClassName="max-w-2xl">
        <DialogHeader
          title="Record Payment"
          subtitle="Allocate a payment across one or more open invoices, or leave excess as unapplied client credit."
          onClose={() => setPayOpen(false)}
        />
        <form onSubmit={handleSubmitPayment}>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="pay-client">Client</Label>
                <Select
                  id="pay-client"
                  value={payClientId}
                  onChange={(e) => {
                    setPayClientId(e.target.value);
                    setAllocInputs({});
                  }}
                  required
                >
                  <option value="">Select client...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="pay-date">Payment Date</Label>
                <DatePicker id="pay-date" value={payDate} onChange={setPayDate} />
              </div>
              <div>
                <Label htmlFor="pay-amount">Total Amount (INR)</Label>
                <Input
                  id="pay-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={payAmountRs}
                  onChange={(e) => setPayAmountRs(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </div>
              <div>
                <Label htmlFor="pay-mode">Payment Mode</Label>
                <Select
                  id="pay-mode"
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                >
                  {PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="pay-bank">Receiving Bank Account</Label>
                <Select
                  id="pay-bank"
                  value={payBankId}
                  onChange={(e) => setPayBankId(e.target.value)}
                >
                  <option value="">Not specified</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name} (XXXX{b.account_number_last4})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="pay-ref">Reference / UTR #</Label>
                <Input
                  id="pay-ref"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="UTR / Cheque / Transaction ID"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="pay-notes">Notes</Label>
              <Input
                id="pay-notes"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Optional settlement notes"
              />
            </div>

            {payClientId && (
              <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">Invoice Allocations</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={autoAllocateOldest}
                    disabled={payAmountPaise <= 0 || clientOpenInvoices.length === 0}
                  >
                    Auto-allocate Oldest First
                  </Button>
                </div>

                {clientOpenInvoices.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No open invoices for this client. Full amount will be saved as unapplied credit.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice #</TableHead>
                        <TableHead>Due Date</TableHead>
                        <TableHead className="text-right">Remaining</TableHead>
                        <TableHead className="text-right w-36">Allocate (INR)</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {clientOpenInvoices.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="font-medium">{inv.invoice_number}</TableCell>
                          <TableCell className="text-xs">
                            {inv.due_date || inv.invoice_date}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatInr(inv.remaining_balance_paise)}
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              max={(inv.remaining_balance_paise / 100).toFixed(2)}
                              value={allocInputs[inv.id] ?? ''}
                              onChange={(e) =>
                                setAllocInputs((prev) => ({
                                  ...prev,
                                  [inv.id]: e.target.value,
                                }))
                              }
                              placeholder="0.00"
                              className="text-right"
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}

                <div className="flex flex-wrap justify-between text-xs pt-2 text-[var(--text-muted)]">
                  <span className="tabular-nums">
                    Allocated: <AnimatedNumber value={totalAllocatedPaise} format={formatInr} />
                  </span>
                  <span className="tabular-nums">
                    Unapplied Credit:{' '}
                    <AnimatedNumber value={unappliedPreviewPaise} format={formatInr} />
                  </span>
                </div>

                {overAllocated && (
                  <Alert variant="danger" title="Over-allocation">
                    Total allocated amount exceeds the payment amount.
                  </Alert>
                )}
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={paySubmitting || !payClientId || payAmountPaise <= 0 || overAllocated}
            >
              {paySubmitting ? 'Recording...' : 'Record Payment'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Apply Unapplied Credit Dialog */}
      <Dialog
        open={allocModalPayment !== null}
        onOpenChange={(o) => !o && setAllocModalPayment(null)}
        maxWidthClassName="max-w-xl"
      >
        <DialogHeader
          title="Apply Unapplied Credit"
          subtitle={
            allocModalPayment
              ? `Available credit: ${formatInr(allocModalPayment.unapplied_paise)} (${allocModalPayment.client_name})`
              : ''
          }
          onClose={() => setAllocModalPayment(null)}
        />
        <form onSubmit={handleSubmitApplyCredit}>
          <DialogBody className="space-y-3">
            {unappliedTargetInvoices.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">
                This client has no open invoices to allocate credit to.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice #</TableHead>
                    <TableHead className="text-right">Remaining</TableHead>
                    <TableHead className="text-right w-36">Apply (INR)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unappliedTargetInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell>{inv.invoice_number}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatInr(inv.remaining_balance_paise)}
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          max={(inv.remaining_balance_paise / 100).toFixed(2)}
                          value={unappliedAllocInputs[inv.id] ?? ''}
                          onChange={(e) =>
                            setUnappliedAllocInputs((prev) => ({
                              ...prev,
                              [inv.id]: e.target.value,
                            }))
                          }
                          placeholder="0.00"
                          className="text-right"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAllocModalPayment(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={allocSubmitting}>
              {allocSubmitting ? 'Applying...' : 'Apply Credit'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Follow-up Dialog */}
      <Dialog
        open={followUpInvoice !== null}
        onOpenChange={(o) => !o && setFollowUpInvoice(null)}
        maxWidthClassName="max-w-md"
      >
        <DialogHeader
          title="Update Receivable Follow-up"
          subtitle={followUpInvoice ? `Invoice ${followUpInvoice.invoice_number}` : ''}
          onClose={() => setFollowUpInvoice(null)}
        />
        <form onSubmit={handleSaveFollowUp}>
          <DialogBody className="space-y-3">
            <div>
              <Label htmlFor="fu-status">Follow-up Status</Label>
              <Select
                id="fu-status"
                value={followUpStatus}
                onChange={(e) => setFollowUpStatus(e.target.value as FollowUpStatus)}
              >
                {FOLLOW_UP_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="fu-date">Next Follow-up Date</Label>
              <DatePicker id="fu-date" value={followUpNextDate} onChange={setFollowUpNextDate} />
            </div>
            <div>
              <Label htmlFor="fu-notes">Notes</Label>
              <Textarea
                id="fu-notes"
                rows={3}
                value={followUpNotes}
                onChange={(e) => setFollowUpNotes(e.target.value)}
                placeholder="Reminder sent, promised date, or dispute details..."
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setFollowUpInvoice(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={followUpSaving}>
              {followUpSaving ? 'Saving...' : 'Save Follow-up'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Client Statement Dialog */}
      <Dialog
        open={statementClientId !== null}
        onOpenChange={(o) => !o && setStatementClientId(null)}
        maxWidthClassName="max-w-4xl"
      >
        <DialogHeader
          title={statement ? `Account Statement — ${statement.clientName}` : 'Client Statement'}
          subtitle={
            statement
              ? `Closing Balance: ${formatInr(statement.closingBalancePaise)} • Unapplied Credit: ${formatInr(statement.totalUnappliedPaise)}`
              : 'Loading...'
          }
          onClose={() => setStatementClientId(null)}
        />
        <DialogBody className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <Label htmlFor="stmt-from">From</Label>
              <DatePicker id="stmt-from" value={statementFrom} onChange={setStatementFrom} />
            </div>
            <div>
              <Label htmlFor="stmt-to">To</Label>
              <DatePicker id="stmt-to" value={statementTo} onChange={setStatementTo} />
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                statementClientId &&
                void loadStatement(statementClientId, statementFrom, statementTo)
              }
              disabled={statementLoading}
            >
              Apply Period
            </Button>
            {statementClientId && (
              <div className="ml-auto flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const qs = new URLSearchParams({ format: 'csv' });
                    if (statementFrom) qs.set('fromDate', statementFrom);
                    if (statementTo) qs.set('toDate', statementTo);
                    void downloadAuthenticatedFile(
                      `/businesses/${business.id}/clients/${statementClientId}/statement?${qs.toString()}`,
                      `statement-client-${statementClientId}.csv`
                    );
                  }}
                >
                  CSV
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const qs = new URLSearchParams({ format: 'pdf' });
                    if (statementFrom) qs.set('fromDate', statementFrom);
                    if (statementTo) qs.set('toDate', statementTo);
                    void openAuthenticatedPdf(
                      `/businesses/${business.id}/clients/${statementClientId}/statement?${qs.toString()}`
                    );
                  }}
                >
                  PDF
                </Button>
              </div>
            )}
          </div>

          {statement && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {statement.entries.map((e, idx) => (
                  <TableRow key={`${e.type}-${e.reference}-${idx}`}>
                    <TableCell className="tabular-nums">{e.date}</TableCell>
                    <TableCell className="font-mono text-xs">{e.reference}</TableCell>
                    <TableCell>{e.description}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {e.debitPaise > 0 ? formatInr(e.debitPaise) : '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {e.creditPaise > 0 ? formatInr(e.creditPaise) : '—'}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatInr(e.balancePaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => setStatementClientId(null)}>
            Close
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Reverse Payment Dialog */}
      <Dialog
        open={reverseTarget !== null}
        onOpenChange={(o) => !o && setReverseTarget(null)}
        maxWidthClassName="max-w-md"
      >
        <DialogHeader
          title="Reverse Recorded Payment"
          subtitle={
            reverseTarget
              ? `RCPT-${String(reverseTarget.id).padStart(5, '0')} • ${formatInr(reverseTarget.amount_paise)}`
              : ''
          }
          onClose={() => setReverseTarget(null)}
        />
        <form onSubmit={handleReversePayment}>
          <DialogBody className="space-y-3">
            <Alert variant="warning" title="Balance Reversal">
              Reversing this payment will restore the outstanding balance on all allocated invoices.
            </Alert>
            <div>
              <Label htmlFor="rev-reason">Reversal Reason (min 3 chars)</Label>
              <Textarea
                id="rev-reason"
                rows={3}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                required
                minLength={3}
                maxLength={500}
                placeholder="e.g., Cheque bounced, duplicate entry, wrong bank reference"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReverseTarget(null)}>
              Keep Payment
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={reversing || reverseReason.trim().length < 3}
            >
              {reversing ? 'Reversing...' : 'Confirm Reversal'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </PageContainer>
  );
};
