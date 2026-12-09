import React, { useEffect, useMemo, useState } from 'react';
import { DotsThreeVertical, FileText, MagnifyingGlass, Plus } from '@phosphor-icons/react';
import type { BankAccountPublic } from '../../shared/types';
import { openAuthenticatedPdf } from '../api';
import { formatInr, parseRupeesToPaise } from '../utils/format';
import { Alert } from './ui/alert';
import { AnimatedNumber } from './ui/animated-number';
import { Badge, type BadgeVariant } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Combobox } from './ui/combobox';
import { DatePicker } from './ui/date-picker';
import { EmptyState } from './ui/empty-state';
import { FilterBar } from './ui/filter-bar';
import { Input, Label, Select } from './ui/input';
import {
  PaginationBar,
  SortableTableHead,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';
import { TabsList } from './ui/tabs';

export interface InvoiceSummaryRow {
  id: number;
  client_id?: number;
  invoice_number: string;
  document_type?: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  original_invoice_id?: number | null;
  invoice_date: string;
  due_date?: string | null;
  billing_period_from?: string | null;
  billing_period_to?: string | null;
  duration_months?: number | null;
  billing_period_label?: string | null;
  financial_year: string;
  client_name: string;
  place_of_supply_state_code?: string | null;
  place_of_supply_state_name: string;
  supply_type: string;
  taxable_value_paise: number;
  gst_amount_paise: number;
  gross_invoice_amount_paise: number;
  tds_deduction_paise: number;
  tds_section: string | null;
  net_payable_paise: number;
  actual_cash_received_paise: number;
  tds_credit_receivable_paise: number;
  remaining_balance_paise: number;
  revision_number?: number;
  last_revision_reason?: string | null;
  status: string;
}

type SortKey =
  | 'invoice_number'
  | 'invoice_date'
  | 'gross_invoice_amount_paise'
  | 'net_payable_paise'
  | 'remaining_balance_paise';

const statusBadge = (status: string): BadgeVariant => {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'CANCELLED') return 'danger';
  return 'info';
};

const formatStatusLabel = (status: string): string => {
  if (status === 'PARTIALLY_PAID') return 'Part Paid';
  if (status === 'ISSUED') return 'Issued';
  if (status === 'PAID') return 'Paid';
  if (status === 'DRAFT') return 'Draft';
  if (status === 'CANCELLED') return 'Cancelled';
  return status;
};

const isInvoiceOverdue = (inv: InvoiceSummaryRow): boolean => {
  if (inv.status !== 'ISSUED' && inv.status !== 'PARTIALLY_PAID') return false;
  if (inv.remaining_balance_paise <= 0 || !inv.due_date) return false;
  const today = new Date().toISOString().slice(0, 10);
  return inv.due_date < today;
};

interface Props {
  businessId: number;
  invoices: InvoiceSummaryRow[];
  bankAccounts: BankAccountPublic[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: string;
  onStatusFilterChange: (s: string) => void;
  fromDate?: string;
  onFromDateChange?: (d: string) => void;
  toDate?: string;
  onToDateChange?: (d: string) => void;
  onNewInvoice: () => void;
  onOpenInvoice?: (invoiceId: number) => void;
  onModifyInvoice: (invoiceId: number) => void;
  onDuplicateInvoice?: (invoiceId: number) => void;
  onBillNextMonth?: (invoiceId: number) => void;
  onCreateCreditNote?: (invoiceId: number) => void;
  onError: (msg: string) => void;
  // Payment modal props
  payInvoice: InvoiceSummaryRow | null;
  payAmount: string;
  payDate: string;
  payBankId: string;
  payMode: string;
  payRef: string;
  onOpenPaymentModal: (inv: InvoiceSummaryRow) => void;
  onClosePaymentModal: () => void;
  onPayAmountChange: (v: string) => void;
  onPayDateChange: (v: string) => void;
  onPayBankIdChange: (v: string) => void;
  onPayModeChange: (v: string) => void;
  onPayRefChange: (v: string) => void;
  onSubmitPayment: (e: React.FormEvent) => void;
  readOnly?: boolean;
}

export const InvoiceListSection: React.FC<Props> = ({
  businessId,
  invoices,
  bankAccounts,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  fromDate: controlledFromDate,
  onFromDateChange,
  toDate: controlledToDate,
  onToDateChange,
  onNewInvoice,
  onOpenInvoice,
  onModifyInvoice,
  onDuplicateInvoice,
  onBillNextMonth,
  onCreateCreditNote,
  onError,
  payInvoice,
  payAmount,
  payDate,
  payBankId,
  payMode,
  payRef,
  onOpenPaymentModal,
  onClosePaymentModal,
  onPayAmountChange,
  onPayDateChange,
  onPayBankIdChange,
  onPayModeChange,
  onPayRefChange,
  onSubmitPayment,
  readOnly = false,
}) => {
  const [sortBy, setSortBy] = useState<SortKey>('invoice_date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [clientFilter, setClientFilter] = useState('ALL');
  const [uncontrolledFromDate, setUncontrolledFromDate] = useState('');
  const [uncontrolledToDate, setUncontrolledToDate] = useState('');
  const fromDate = controlledFromDate ?? uncontrolledFromDate;
  const toDate = controlledToDate ?? uncontrolledToDate;
  const setFromDate = (next: string) => {
    if (onFromDateChange) onFromDateChange(next);
    else setUncontrolledFromDate(next);
  };
  const setToDate = (next: string) => {
    if (onToDateChange) onToDateChange(next);
    else setUncontrolledToDate(next);
  };
  const [actionMenu, setActionMenu] = useState<{
    inv: InvoiceSummaryRow;
    top: number;
    left: number;
    openUp: boolean;
  } | null>(null);

  useEffect(() => {
    if (!actionMenu) return;
    const close = () => setActionMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [actionMenu]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir(key === 'invoice_number' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const sortedInvoices = useMemo(() => {
    const filtered = invoices.filter((inv) => {
      if (statusFilter === 'OPEN') {
        if (inv.status !== 'ISSUED' && inv.status !== 'PARTIALLY_PAID') return false;
      } else if (statusFilter === 'OVERDUE') {
        if (!isInvoiceOverdue(inv)) return false;
      } else if (statusFilter !== 'ALL' && inv.status !== statusFilter) {
        return false;
      }
      if (clientFilter !== 'ALL' && String(inv.client_id) !== clientFilter) return false;
      if (fromDate && inv.invoice_date < fromDate) return false;
      if (toDate && inv.invoice_date > toDate) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          inv.invoice_number.toLowerCase().includes(q) || inv.client_name.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const cmp =
        sortBy === 'invoice_number' || sortBy === 'invoice_date'
          ? String(a[sortBy]).localeCompare(String(b[sortBy]))
          : (a[sortBy] ?? 0) - (b[sortBy] ?? 0);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [invoices, statusFilter, searchQuery, clientFilter, fromDate, toDate, sortBy, sortDir]);

  const totals = useMemo(() => {
    const includeNonIssued = statusFilter === 'DRAFT' || statusFilter === 'CANCELLED';
    return sortedInvoices
      .filter((i) => includeNonIssued || (i.status !== 'CANCELLED' && i.status !== 'DRAFT'))
      .reduce(
        (acc, i) => {
          const sign = i.document_type === 'CREDIT_NOTE' ? -1 : 1;
          return {
            gross: acc.gross + sign * i.gross_invoice_amount_paise,
            gst: acc.gst + sign * i.gst_amount_paise,
            tds: acc.tds + sign * i.tds_credit_receivable_paise,
            cash: acc.cash + i.actual_cash_received_paise,
            rem: acc.rem + i.remaining_balance_paise,
          };
        },
        { gross: 0, gst: 0, tds: 0, cash: 0, rem: 0 }
      );
  }, [sortedInvoices, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [businessId, searchQuery, statusFilter, clientFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(sortedInvoices.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleInvoices = sortedInvoices.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="stat-card">
          <div className="stat-label">Gross Invoiced</div>
          <div className="stat-value tabular-nums">
            <AnimatedNumber value={totals.gross} format={formatInr} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">GST Collected</div>
          <div className="stat-value tabular-nums">
            <AnimatedNumber value={totals.gst} format={formatInr} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">TDS Credit Receivable</div>
          <div className="stat-value tabular-nums text-[var(--status-warning)]">
            <AnimatedNumber value={totals.tds} format={formatInr} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Cash Received / Balance</div>
          <div className="stat-value tabular-nums text-[var(--status-success)]">
            <AnimatedNumber value={totals.cash} format={formatInr} />
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-1 tabular-nums">
            Remaining: <AnimatedNumber value={totals.rem} format={formatInr} />
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="space-y-3 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Invoices ({sortedInvoices.length})</CardTitle>
              <CardDescription>
                Issued tax invoices, billing periods, TDS credits &amp; payment allocation
              </CardDescription>
            </div>
          </div>
          <TabsList
            ariaLabel="Invoice saved views"
            value={
              (['ALL', 'DRAFT', 'OPEN', 'OVERDUE', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'].includes(
                statusFilter
              )
                ? statusFilter
                : 'ALL') as
                'ALL' | 'DRAFT' | 'OPEN' | 'OVERDUE' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED'
            }
            onChange={(next) => onStatusFilterChange(next)}
            items={[
              { id: 'ALL', label: 'All', badge: invoices.length },
              {
                id: 'DRAFT',
                label: 'Drafts',
                badge: invoices.filter((i) => i.status === 'DRAFT').length,
              },
              {
                id: 'OPEN',
                label: 'Awaiting Payment',
                badge: invoices.filter(
                  (i) => i.status === 'ISSUED' || i.status === 'PARTIALLY_PAID'
                ).length,
              },
              {
                id: 'OVERDUE',
                label: 'Overdue',
                badge: invoices.filter((i) => isInvoiceOverdue(i)).length,
              },
              {
                id: 'PARTIALLY_PAID',
                label: 'Partially Paid',
                badge: invoices.filter((i) => i.status === 'PARTIALLY_PAID').length,
              },
              {
                id: 'PAID',
                label: 'Paid',
                badge: invoices.filter((i) => i.status === 'PAID').length,
              },
              {
                id: 'CANCELLED',
                label: 'Cancelled',
                badge: invoices.filter((i) => i.status === 'CANCELLED').length,
              },
            ]}
          />
          <FilterBar className="w-full border-0 p-0">
            <div className="relative">
              <MagnifyingGlass
                className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                data-search-input="true"
                aria-label="Search invoices by number or client"
                title="Search invoices (Ctrl+K or /)"
                className="pl-8 w-56 h-8 text-xs"
                placeholder="Search invoice # or client..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
              />
            </div>
            <Select
              aria-label="Filter invoices by status"
              className="w-44 text-xs"
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="OPEN">Awaiting Payment</option>
              <option value="OVERDUE">Overdue</option>
              <option value="ISSUED">Issued</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="PAID">Paid</option>
              <option value="DRAFT">Draft</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
            <div className="w-52">
              <Combobox
                aria-label="Filter invoices by client"
                value={clientFilter}
                onChange={setClientFilter}
                searchable
                options={[
                  { value: 'ALL', label: 'All Clients' },
                  ...Array.from(
                    new Map(
                      invoices.map((invoice) => [
                        String(invoice.client_id),
                        {
                          value: String(invoice.client_id),
                          label: invoice.client_name,
                        },
                      ])
                    ).values()
                  ),
                ]}
              />
            </div>
            <div className="w-40">
              <DatePicker
                aria-label="Invoice date from"
                value={fromDate}
                onChange={setFromDate}
                max={toDate || undefined}
                placeholder="From date"
              />
            </div>
            <div className="w-40">
              <DatePicker
                aria-label="Invoice date to"
                value={toDate}
                onChange={setToDate}
                min={fromDate || undefined}
                placeholder="To date"
              />
            </div>
            {(clientFilter !== 'ALL' || fromDate || toDate) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setClientFilter('ALL');
                  setFromDate('');
                  setToDate('');
                }}
              >
                Clear dates &amp; client
              </Button>
            )}
          </FilterBar>
        </CardHeader>
        <CardContent className="pt-0">
          {sortedInvoices.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" weight="duotone" aria-hidden="true" />}
              title="No matching invoices"
              description={
                invoices.length === 0
                  ? 'Click New Invoice above to generate your first GST & TDS tax invoice.'
                  : 'Try adjusting your search query or status filter.'
              }
              action={
                invoices.length === 0 ? (
                  <Button size="sm" variant="primary" onClick={onNewInvoice}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>New Invoice</span>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <tr>
                    <SortableTableHead
                      label="Invoice"
                      active={sortBy === 'invoice_number'}
                      direction={sortDir}
                      onClick={() => toggleSort('invoice_number')}
                    />
                    <TableHead>Client</TableHead>
                    <SortableTableHead
                      label="Issue Date"
                      active={sortBy === 'invoice_date'}
                      direction={sortDir}
                      onClick={() => toggleSort('invoice_date')}
                    />
                    <TableHead>Due Date</TableHead>
                    <SortableTableHead
                      label="Total"
                      align="right"
                      active={sortBy === 'net_payable_paise'}
                      direction={sortDir}
                      onClick={() => toggleSort('net_payable_paise')}
                    />
                    <TableHead className="text-right">Received</TableHead>
                    <SortableTableHead
                      label="Balance"
                      align="right"
                      active={sortBy === 'remaining_balance_paise'}
                      direction={sortDir}
                      onClick={() => toggleSort('remaining_balance_paise')}
                    />
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {visibleInvoices.map((inv) => {
                    const isCancelled = inv.status === 'CANCELLED';
                    const overdue = isInvoiceOverdue(inv);
                    return (
                      <TableRow key={inv.id} className={isCancelled ? 'opacity-70' : undefined}>
                        <TableCell className="py-3.5 align-top">
                          <div>
                            {onOpenInvoice ? (
                              <button
                                type="button"
                                onClick={() => onOpenInvoice(inv.id)}
                                className="font-semibold text-[var(--accent-primary)] hover:underline text-left cursor-pointer"
                              >
                                {inv.invoice_number}
                              </button>
                            ) : (
                              <strong className="text-[var(--accent-primary)]">
                                {inv.invoice_number}
                              </strong>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)] whitespace-nowrap">
                            <span>FY {inv.financial_year}</span>
                            {inv.document_type === 'CREDIT_NOTE' && (
                              <span className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                Credit Note
                              </span>
                            )}
                            {inv.document_type === 'DEBIT_NOTE' && (
                              <span className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold bg-sky-50 text-sky-800 border border-sky-200">
                                Debit Note
                              </span>
                            )}
                            {(inv.revision_number ?? 0) > 0 && (
                              <span
                                className="inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold bg-[var(--status-warning-bg)] text-[var(--status-warning)] border border-[var(--status-warning-border)]"
                                title={
                                  inv.last_revision_reason || `Revision v${inv.revision_number}`
                                }
                              >
                                v{inv.revision_number}
                              </span>
                            )}
                          </div>
                          {(inv.billing_period_label || inv.duration_months) && (
                            <div className="text-xs font-medium text-[var(--accent-primary)] mt-0.5">
                              {inv.billing_period_label || `${inv.duration_months} mo`}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="py-3.5 align-top">
                          <div className="font-medium">{inv.client_name}</div>
                        </TableCell>
                        <TableCell className="py-3.5 align-top tabular-nums text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {inv.invoice_date}
                        </TableCell>
                        <TableCell className="py-3.5 align-top tabular-nums text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {inv.due_date || '—'}
                        </TableCell>
                        <TableCell className="py-3.5 align-top text-right tabular-nums">
                          <div
                            className={`font-semibold ${isCancelled ? 'line-through text-[var(--text-muted)]' : ''}`}
                          >
                            {formatInr(inv.net_payable_paise)}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] mt-0.5">
                            Gross {formatInr(inv.gross_invoice_amount_paise)}
                            {inv.tds_credit_receivable_paise > 0
                              ? ` · TDS -${formatInr(inv.tds_credit_receivable_paise)}`
                              : ''}
                          </div>
                        </TableCell>
                        <TableCell className="py-3.5 align-top text-right tabular-nums">
                          {isCancelled ? (
                            <div className="text-xs font-medium text-[var(--text-muted)]">—</div>
                          ) : (
                            <div className="text-sm font-medium text-[var(--status-success)]">
                              {formatInr(inv.actual_cash_received_paise)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="py-3.5 align-top text-right tabular-nums">
                          {isCancelled ? (
                            <div className="text-xs font-medium text-[var(--text-muted)]">—</div>
                          ) : (
                            <div className="font-semibold">
                              {formatInr(inv.remaining_balance_paise)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="py-3.5 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={statusBadge(inv.status)}>
                              {formatStatusLabel(inv.status)}
                            </Badge>
                            {overdue && <Badge variant="danger">Overdue</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="py-3.5 align-top text-right">
                          <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                            {!readOnly &&
                              inv.status !== 'PAID' &&
                              inv.status !== 'CANCELLED' &&
                              inv.status !== 'DRAFT' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)] hover:brightness-95"
                                  onClick={() => onOpenPaymentModal(inv)}
                                >
                                  Pay
                                </Button>
                              )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-xs border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info)] hover:brightness-95"
                              onClick={() =>
                                void openAuthenticatedPdf(
                                  `/businesses/${businessId}/invoices/${inv.id}/pdf`
                                ).catch((err) => onError(err.message))
                              }
                            >
                              PDF
                            </Button>
                            {!readOnly && (onOpenInvoice || inv.status !== 'CANCELLED') && (
                              <Button
                                size="icon"
                                variant="outline"
                                className="h-7 w-7"
                                aria-label={`More actions for ${inv.invoice_number}`}
                                aria-expanded={actionMenu?.inv.id === inv.id}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  if (actionMenu?.inv.id === inv.id) {
                                    setActionMenu(null);
                                    return;
                                  }
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const menuWidth = 192;
                                  const openUp = rect.bottom + 190 > window.innerHeight;
                                  setActionMenu({
                                    inv,
                                    top: openUp ? rect.top - 4 : rect.bottom + 4,
                                    left: Math.max(8, rect.right - menuWidth),
                                    openUp,
                                  });
                                }}
                              >
                                <DotsThreeVertical className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <PaginationBar
                page={safePage}
                totalItems={sortedInvoices.length}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={(n) => {
                  setPageSize(n);
                  setPage(1);
                }}
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* Payment Allocation Dialog */}
      <Dialog
        open={Boolean(payInvoice)}
        onOpenChange={(open) => {
          if (!open) onClosePaymentModal();
        }}
        labelledBy="pay-modal-title"
        maxWidthClassName="max-w-lg"
        dirty={Boolean(payInvoice && (payRef.trim().length > 0 || payBankId !== ''))}
      >
        <DialogHeader
          titleId="pay-modal-title"
          title={payInvoice ? `Record Payment for ${payInvoice.invoice_number}` : 'Record Payment'}
          subtitle={payInvoice ? `Client: ${payInvoice.client_name}` : undefined}
          onClose={onClosePaymentModal}
        />
        <form onSubmit={onSubmitPayment}>
          <DialogBody className="space-y-3">
            {payInvoice && (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3 py-2 flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Remaining Payable Balance</span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatInr(Math.max(0, payInvoice.remaining_balance_paise))}
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="pay-amount">Cash Amount Received (INR)</Label>
                <Input
                  id="pay-amount"
                  value={payAmount}
                  onChange={(e) => onPayAmountChange(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="pay-date">Payment Date</Label>
                <Input
                  id="pay-date"
                  type="date"
                  value={payDate}
                  onChange={(e) => onPayDateChange(e.target.value)}
                  required
                />
              </div>
            </div>
            {payInvoice &&
              parseRupeesToPaise(payAmount) > Math.max(0, payInvoice.remaining_balance_paise) && (
                <Alert variant="danger" title="Overpayment Not Permitted">
                  Entered amount exceeds the remaining payable balance of{' '}
                  <strong>{formatInr(Math.max(0, payInvoice.remaining_balance_paise))}</strong>.
                  Reduce the payment amount or check prior receipts.
                </Alert>
              )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="pay-bank">Receiving Bank Account</Label>
                <Select
                  id="pay-bank"
                  value={payBankId}
                  onChange={(e) => onPayBankIdChange(e.target.value)}
                >
                  <option value="">-- Select Bank --</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name} ({b.masked_account_number})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="pay-mode">Payment Mode</Label>
                <Select
                  id="pay-mode"
                  value={payMode}
                  onChange={(e) => onPayModeChange(e.target.value)}
                >
                  <option value="NEFT">NEFT</option>
                  <option value="RTGS">RTGS</option>
                  <option value="IMPS">IMPS</option>
                  <option value="UPI">UPI</option>
                  <option value="WIRE">Wire</option>
                  <option value="CHEQUE">Cheque</option>
                </Select>
              </div>
            </div>
            <div>
              <Label htmlFor="pay-ref">UTR / Reference Number</Label>
              <Input
                id="pay-ref"
                value={payRef}
                onChange={(e) => onPayRefChange(e.target.value)}
                placeholder="e.g. UTR1234567890"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={onClosePaymentModal}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={Boolean(
                payInvoice &&
                parseRupeesToPaise(payAmount) > Math.max(0, payInvoice.remaining_balance_paise)
              )}
            >
              Allocate Payment
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {actionMenu && (
        <div
          role="menu"
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            top: actionMenu.top,
            left: actionMenu.left,
            transform: actionMenu.openUp ? 'translateY(-100%)' : undefined,
          }}
          className="fixed z-50 w-48 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] py-1 shadow-lg text-xs"
        >
          {onOpenInvoice && (
            <button
              type="button"
              role="menuitem"
              className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              onClick={() => {
                const id = actionMenu.inv.id;
                setActionMenu(null);
                onOpenInvoice(id);
              }}
            >
              Inspect Details
            </button>
          )}
          {actionMenu.inv.status !== 'CANCELLED' && (
            <button
              type="button"
              role="menuitem"
              className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              onClick={() => {
                const id = actionMenu.inv.id;
                setActionMenu(null);
                onModifyInvoice(id);
              }}
            >
              {actionMenu.inv.status === 'DRAFT' ? 'Edit / Issue Draft' : 'Modify / Revise'}
            </button>
          )}
          {(!actionMenu.inv.document_type || actionMenu.inv.document_type === 'INVOICE') &&
            onDuplicateInvoice && (
              <button
                type="button"
                role="menuitem"
                className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                onClick={() => {
                  const id = actionMenu.inv.id;
                  setActionMenu(null);
                  onDuplicateInvoice(id);
                }}
              >
                Duplicate Invoice
              </button>
            )}
          {(!actionMenu.inv.document_type || actionMenu.inv.document_type === 'INVOICE') &&
            onBillNextMonth && (
              <button
                type="button"
                role="menuitem"
                className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                onClick={() => {
                  const id = actionMenu.inv.id;
                  setActionMenu(null);
                  onBillNextMonth(id);
                }}
              >
                Bill Again Next Month
              </button>
            )}
          {(!actionMenu.inv.document_type || actionMenu.inv.document_type === 'INVOICE') &&
            actionMenu.inv.status !== 'DRAFT' &&
            actionMenu.inv.status !== 'CANCELLED' &&
            onCreateCreditNote && (
              <button
                type="button"
                role="menuitem"
                className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                onClick={() => {
                  const id = actionMenu.inv.id;
                  setActionMenu(null);
                  onCreateCreditNote(id);
                }}
              >
                Create Credit Note
              </button>
            )}
        </div>
      )}
    </div>
  );
};
