import React, { useEffect, useMemo, useState } from 'react';
import {
  CurrencyInr,
  Eye,
  FilePdf,
  FileText,
  MagnifyingGlass,
  PencilSimple,
  Plus,
} from '@phosphor-icons/react';
import type { BankAccountPublic } from '../../shared/types';
import { openAuthenticatedPdf } from '../api';
import { formatInr } from '../utils/format';
import { Badge, type BadgeVariant } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { EmptyState } from './ui/empty-state';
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

export interface InvoiceSummaryRow {
  id: number;
  invoice_number: string;
  invoice_date: string;
  billing_period_from?: string | null;
  billing_period_to?: string | null;
  duration_months?: number | null;
  billing_period_label?: string | null;
  financial_year: string;
  client_name: string;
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

interface Props {
  businessId: number;
  invoices: InvoiceSummaryRow[];
  bankAccounts: BankAccountPublic[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  statusFilter: string;
  onStatusFilterChange: (s: string) => void;
  onNewInvoice: () => void;
  onOpenInvoice?: (invoiceId: number) => void;
  onModifyInvoice: (invoiceId: number) => void;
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
}

export const InvoiceListSection: React.FC<Props> = ({
  businessId,
  invoices,
  bankAccounts,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  onNewInvoice,
  onOpenInvoice,
  onModifyInvoice,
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
}) => {
  const [sortBy, setSortBy] = useState<SortKey>('invoice_date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir(key === 'invoice_number' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const totals = useMemo(
    () =>
      invoices
        .filter((i) => i.status !== 'CANCELLED')
        .reduce(
          (acc, i) => ({
            gross: acc.gross + i.gross_invoice_amount_paise,
            gst: acc.gst + i.gst_amount_paise,
            tds: acc.tds + i.tds_credit_receivable_paise,
            cash: acc.cash + i.actual_cash_received_paise,
            rem: acc.rem + i.remaining_balance_paise,
          }),
          { gross: 0, gst: 0, tds: 0, cash: 0, rem: 0 }
        ),
    [invoices]
  );

  const sortedInvoices = useMemo(() => {
    const filtered = invoices.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          inv.invoice_number.toLowerCase().includes(q) ||
          inv.client_name.toLowerCase().includes(q)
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
  }, [invoices, statusFilter, searchQuery, sortBy, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [businessId, searchQuery, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(sortedInvoices.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleInvoices = sortedInvoices.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="stat-card">
          <div className="stat-label">Gross Invoiced</div>
          <div className="stat-value tabular-nums">{formatInr(totals.gross)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">GST Collected</div>
          <div className="stat-value tabular-nums">{formatInr(totals.gst)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">TDS Credit Receivable</div>
          <div className="stat-value tabular-nums text-[var(--status-warning)]">
            {formatInr(totals.tds)}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Cash Received / Balance</div>
          <div className="stat-value tabular-nums text-[var(--status-success)]">
            {formatInr(totals.cash)}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-1 tabular-nums">
            Remaining: {formatInr(totals.rem)}
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-4 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <CardTitle>Invoices ({sortedInvoices.length})</CardTitle>
              <CardDescription>
                Issued tax invoices, billing periods, TDS credits &amp; payment allocation
              </CardDescription>
            </div>
            <div className="relative">
              <MagnifyingGlass
                className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                aria-label="Search invoices by number or client"
                className="pl-8 w-56 h-8 text-xs"
                placeholder="Search invoice # or client..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
              />
            </div>
            <Select
              aria-label="Filter invoices by status"
              className="w-40 h-8 text-xs py-1"
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="ISSUED">Issued</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="PAID">Paid</option>
              <option value="DRAFT">Draft</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </div>
          <Button variant="primary" size="md" onClick={onNewInvoice}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Invoice</span>
          </Button>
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
                      label="Invoice # & Period"
                      active={sortBy === 'invoice_number'}
                      direction={sortDir}
                      onClick={() => toggleSort('invoice_number')}
                    />
                    <SortableTableHead
                      label="Client & Date"
                      active={sortBy === 'invoice_date'}
                      direction={sortDir}
                      onClick={() => toggleSort('invoice_date')}
                    />
                    <TableHead>POS &amp; Supply</TableHead>
                    <SortableTableHead
                      label="Gross (Taxable + GST)"
                      align="right"
                      active={sortBy === 'gross_invoice_amount_paise'}
                      direction={sortDir}
                      onClick={() => toggleSort('gross_invoice_amount_paise')}
                    />
                    <SortableTableHead
                      label="Net Payable (TDS)"
                      align="right"
                      active={sortBy === 'net_payable_paise'}
                      direction={sortDir}
                      onClick={() => toggleSort('net_payable_paise')}
                    />
                    <SortableTableHead
                      label="Balance Due"
                      align="right"
                      active={sortBy === 'remaining_balance_paise'}
                      direction={sortDir}
                      onClick={() => toggleSort('remaining_balance_paise')}
                    />
                    <TableHead>Status &amp; Actions</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {visibleInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-[var(--accent-primary)]">
                            {inv.invoice_number}
                          </strong>
                          {(inv.revision_number ?? 0) > 0 && (
                            <Badge variant="amber">Rev {inv.revision_number}</Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          FY {inv.financial_year}
                        </div>
                        {(inv.billing_period_label || inv.duration_months) && (
                          <div className="text-[11px] font-medium text-[var(--accent-primary)] mt-0.5">
                            {inv.billing_period_label || `${inv.duration_months} mo`}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="py-3.5">
                        <div className="font-medium">{inv.client_name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          Issued {inv.invoice_date}
                        </div>
                      </TableCell>
                      <TableCell className="py-3.5">
                        <div className="text-xs">{inv.place_of_supply_state_name}</div>
                        <Badge variant="neutral" className="mt-1">
                          {inv.supply_type || '-'}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3.5 text-right tabular-nums">
                        <div className="font-semibold">
                          {formatInr(inv.gross_invoice_amount_paise)}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {formatInr(inv.taxable_value_paise)} + {formatInr(inv.gst_amount_paise)}
                        </div>
                      </TableCell>
                      <TableCell className="py-3.5 text-right tabular-nums">
                        <div className="font-semibold">{formatInr(inv.net_payable_paise)}</div>
                        <div className="text-[11px] text-[var(--status-warning)]">
                          {inv.tds_credit_receivable_paise > 0
                            ? `TDS -${formatInr(inv.tds_credit_receivable_paise)}${inv.tds_section ? ` (${inv.tds_section})` : ''}`
                            : 'No TDS'}
                        </div>
                      </TableCell>
                      <TableCell className="py-3.5 text-right tabular-nums">
                        <div className="font-semibold">
                          {formatInr(inv.remaining_balance_paise)}
                        </div>
                        <div className="text-[11px] text-[var(--status-success)]">
                          Paid: {formatInr(inv.actual_cash_received_paise)}
                        </div>
                      </TableCell>
                      <TableCell className="py-3.5">
                        <div className="space-y-1.5">
                          <Badge variant={statusBadge(inv.status)}>{inv.status}</Badge>
                          <div className="flex items-center gap-1.5">
                            {onOpenInvoice && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onOpenInvoice(inv.id)}
                                title="Inspect invoice details"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>View</span>
                              </Button>
                            )}
                            {inv.status !== 'CANCELLED' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onModifyInvoice(inv.id)}
                                title="Modify invoice and add revision"
                              >
                                <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Modify</span>
                              </Button>
                            )}
                            {inv.status !== 'PAID' && inv.status !== 'CANCELLED' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => onOpenPaymentModal(inv)}
                              >
                                <CurrencyInr className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Pay</span>
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                void openAuthenticatedPdf(
                                  `/businesses/${businessId}/invoices/${inv.id}/pdf`
                                ).catch((err) => onError(err.message))
                              }
                            >
                              <FilePdf className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>PDF</span>
                            </Button>
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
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
      >
        <DialogHeader
          titleId="pay-modal-title"
          title={payInvoice ? `Record Payment for ${payInvoice.invoice_number}` : 'Record Payment'}
          subtitle={payInvoice ? `Client: ${payInvoice.client_name}` : undefined}
          onClose={onClosePaymentModal}
        />
        <form onSubmit={onSubmitPayment}>
          <DialogBody>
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
            <Button type="submit" variant="primary">
              Allocate Payment
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </>
  );
};
