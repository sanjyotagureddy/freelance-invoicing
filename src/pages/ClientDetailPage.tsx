import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowsClockwise,
  CurrencyInr,
  DownloadSimple,
  FilePdf,
  FileText,
  HandCoins,
  Receipt,
  Warning,
} from '@phosphor-icons/react';
import type { ClientStatementDTO, ClientSummaryDTO } from '../../shared/types';
import { apiRequest, downloadAuthenticatedFile, openAuthenticatedPdf } from '../api';
import { useToast } from '../lib/toast';
import { formatInr } from '../utils/format';
import { Alert } from '../components/ui/alert';
import { AnimatedNumber } from '../components/ui/animated-number';
import { Badge, type BadgeVariant } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { DatePicker } from '../components/ui/date-picker';
import { EmptyState } from '../components/ui/empty-state';
import { Label } from '../components/ui/input';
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
  businessId: number;
  clientId: number;
  onBack: () => void;
  onOpenInvoice: (invoiceId: number) => void;
}

const invoiceStatusVariant = (status: string): BadgeVariant => {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'CANCELLED') return 'danger';
  if (status === 'DRAFT') return 'neutral';
  return 'info';
};

export const ClientDetailPage: React.FC<Props> = ({
  businessId,
  clientId,
  onBack,
  onOpenInvoice,
}) => {
  const { notify } = useToast();
  const [summary, setSummary] = useState<ClientSummaryDTO | null>(null);
  const [statement, setStatement] = useState<ClientStatementDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'invoices' | 'payments' | 'statement'>('invoices');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ summary: ClientSummaryDTO }>(
        `/businesses/${businessId}/clients/${clientId}/summary`
      );
      setSummary(res.summary);
      setStatement(res.summary.statement);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load client details');
    } finally {
      setLoading(false);
    }
  }, [businessId, clientId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const loadFilteredStatement = async () => {
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);
      const res = await apiRequest<{ statement: ClientStatementDTO }>(
        `/businesses/${businessId}/clients/${clientId}/statement?${qs.toString()}`
      );
      setStatement(res.statement);
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Statement Error',
        description: err instanceof Error ? err.message : 'Failed to filter statement',
      });
    }
  };

  const exportStatement = async (fmt: 'csv' | 'pdf') => {
    const qs = new URLSearchParams({ format: fmt });
    if (fromDate) qs.set('fromDate', fromDate);
    if (toDate) qs.set('toDate', toDate);
    const url = `/businesses/${businessId}/clients/${clientId}/statement?${qs.toString()}`;
    if (fmt === 'pdf') {
      await openAuthenticatedPdf(url);
    } else {
      await downloadAuthenticatedFile(url, `statement-client-${clientId}.csv`);
    }
  };

  const c = summary?.client;
  const totals = summary?.totals;

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Clients & Services"
        title={
          <div className="flex flex-wrap items-center gap-2">
            <span>{c ? c.name : `Client #${clientId}`}</span>
            {c && (
              <>
                <Badge variant={c.is_active === 1 ? 'success' : 'neutral'}>
                  {c.is_active === 1 ? 'Active' : 'Archived'}
                </Badge>
                <Badge variant="neutral">{c.gst_treatment}</Badge>
              </>
            )}
          </div>
        }
        description={
          c
            ? `${c.billing_address} • ${c.state_code} (${c.state_name})`
            : 'Loading client details...'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={onBack}>
              <ArrowLeft className="w-4 h-4" />
              <span>All Clients</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadSummary()}
              disabled={loading}
            >
              <ArrowsClockwise className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => void exportStatement('csv')}>
              <DownloadSimple className="w-4 h-4" />
              <span>Statement CSV</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => void exportStatement('pdf')}>
              <FilePdf className="w-4 h-4" />
              <span>Statement PDF</span>
            </Button>
          </div>
        }
      />

      {error && (
        <Alert variant="danger" title="Error loading client">
          {error}
        </Alert>
      )}

      {summary && totals && c && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Total Invoiced"
              value={<AnimatedNumber value={totals.totalInvoicedPaise} format={formatInr} />}
              detail={`${totals.invoiceCount} total invoice(s)`}
              icon={<FileText className="h-5 w-5" weight="duotone" aria-hidden="true" />}
            />
            <StatCard
              label="Total Collected"
              value={<AnimatedNumber value={totals.totalCollectedPaise} format={formatInr} />}
              detail={`${totals.paymentCount} confirmed payment(s)`}
              icon={<Receipt className="h-5 w-5" weight="duotone" aria-hidden="true" />}
              tone="success"
            />
            <StatCard
              label="Outstanding Balance"
              value={<AnimatedNumber value={totals.outstandingPaise} format={formatInr} />}
              detail={`${totals.openInvoiceCount} open invoice(s)`}
              icon={
                totals.outstandingPaise > 0 ? (
                  <Warning className="h-5 w-5" weight="duotone" aria-hidden="true" />
                ) : (
                  <CurrencyInr className="h-5 w-5" weight="duotone" aria-hidden="true" />
                )
              }
              tone={totals.outstandingPaise > 0 ? 'warning' : 'neutral'}
            />
            <StatCard
              label="Unapplied Credit"
              value={<AnimatedNumber value={totals.unappliedCreditPaise} format={formatInr} />}
              detail="Advance balance"
              icon={<HandCoins className="h-5 w-5" weight="duotone" aria-hidden="true" />}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Contact &amp; Tax Profile</CardTitle>
              <CardDescription>
                Authoritative billing, GSTIN/PAN, and contact directory details.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div className="space-y-1">
                <div className="text-xs font-medium text-[var(--text-muted)]">Tax Identifiers</div>
                <div>
                  GSTIN: <span className="font-mono">{c.gstin || 'Unregistered'}</span>
                </div>
                <div>
                  PAN: <span className="font-mono">{c.pan || '—'}</span>
                </div>
                <div>
                  Place of Supply: {c.state_code} ({c.state_name})
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-xs font-medium text-[var(--text-muted)]">Primary Contact</div>
                <div>Email: {c.email || '—'}</div>
                <div>Phone: {c.phone || '—'}</div>
                {c.contacts && c.contacts.length > 0 && (
                  <div className="text-xs text-[var(--text-secondary)] pt-1">
                    {c.contacts
                      .map((ct) => `${ct.name}${ct.role_title ? ` (${ct.role_title})` : ''}`)
                      .join(', ')}
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <div className="text-xs font-medium text-[var(--text-muted)]">Tags &amp; Notes</div>
                <div className="flex flex-wrap gap-1">
                  {(c.tags || []).length > 0 ? (
                    (c.tags || []).map((t) => (
                      <Badge key={t} variant="info">
                        {t}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-[var(--text-muted)]">No tags</span>
                  )}
                </div>
                {c.notes && (
                  <p className="text-xs text-[var(--text-secondary)] italic pt-1">{c.notes}</p>
                )}
              </div>
            </CardContent>
          </Card>

          <TabsList
            baseId="client-detail"
            ariaLabel="Client financial history"
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'invoices', label: 'Invoice History', badge: summary.invoices.length },
              { id: 'payments', label: 'Payment History', badge: summary.payments.length },
              {
                id: 'statement',
                label: 'Account Statement',
                badge: statement?.entries.length ?? 0,
              },
            ]}
          />

          {activeTab === 'invoices' && (
            <TabsPanel baseId="client-detail" id="invoices">
              <Card>
                <CardHeader>
                  <CardTitle>Invoice History</CardTitle>
                </CardHeader>
                <CardContent>
                  {summary.invoices.length === 0 ? (
                    <EmptyState
                      icon={<FileText className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                      title="No invoices yet"
                      description="This client has no invoices recorded yet."
                    />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Invoice #</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Due Date</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Net Payable</TableHead>
                          <TableHead className="text-right">Collected</TableHead>
                          <TableHead className="text-right">Outstanding</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {summary.invoices.map((inv) => (
                          <TableRow key={inv.id}>
                            <TableCell>
                              <button
                                type="button"
                                onClick={() => onOpenInvoice(inv.id)}
                                className="font-semibold text-[var(--primary)] hover:underline"
                              >
                                {inv.invoice_number}
                              </button>
                            </TableCell>
                            <TableCell className="tabular-nums">{inv.invoice_date}</TableCell>
                            <TableCell className="tabular-nums">{inv.due_date || '—'}</TableCell>
                            <TableCell>
                              <Badge variant={invoiceStatusVariant(inv.status)}>{inv.status}</Badge>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatInr(inv.net_payable_paise)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {formatInr(inv.actual_cash_received_paise)}
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              {formatInr(inv.remaining_balance_paise)}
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

          {activeTab === 'payments' && (
            <TabsPanel baseId="client-detail" id="payments">
              <Card>
                <CardHeader>
                  <CardTitle>Payment History</CardTitle>
                </CardHeader>
                <CardContent>
                  {summary.payments.length === 0 ? (
                    <EmptyState
                      icon={<Receipt className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                      title="No payments recorded"
                      description="No payments have been recorded for this client yet."
                    />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Receipt #</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Mode / Ref</TableHead>
                          <TableHead>Allocated Invoices</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Receipt</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {summary.payments.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell className="font-mono text-xs">
                              RCPT-{String(p.id).padStart(5, '0')}
                            </TableCell>
                            <TableCell className="tabular-nums">{p.payment_date}</TableCell>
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
                              {(p.allocations || []).length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {(p.allocations || []).map((a) => (
                                    <button
                                      key={a.id}
                                      type="button"
                                      onClick={() => onOpenInvoice(a.invoice_id)}
                                      className="text-xs px-1.5 py-0.5 rounded bg-[var(--bg-muted)] hover:underline"
                                    >
                                      {a.invoice_number} ({formatInr(a.allocated_paise)})
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--text-muted)]">Unapplied</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              {formatInr(p.amount_paise)}
                            </TableCell>
                            <TableCell>
                              {p.is_reversed === 1 ? (
                                <Badge variant="danger">Reversed</Badge>
                              ) : (
                                <Badge variant="success">Confirmed</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  void openAuthenticatedPdf(
                                    `/businesses/${businessId}/payments/${p.id}/receipt.pdf`
                                  )
                                }
                              >
                                PDF
                              </Button>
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

          {activeTab === 'statement' && (
            <TabsPanel baseId="client-detail" id="statement">
              <Card>
                <CardHeader>
                  <CardTitle>Client Account Statement</CardTitle>
                  <CardDescription>
                    {statement
                      ? `Opening: ${formatInr(statement.openingBalancePaise)} • Closing: ${formatInr(statement.closingBalancePaise)}`
                      : 'Chronological ledger of invoices, credit notes, payments, and reversals.'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <Label htmlFor="cd-stmt-from">From Date</Label>
                      <DatePicker id="cd-stmt-from" value={fromDate} onChange={setFromDate} />
                    </div>
                    <div>
                      <Label htmlFor="cd-stmt-to">To Date</Label>
                      <DatePicker id="cd-stmt-to" value={toDate} onChange={setToDate} />
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void loadFilteredStatement()}
                    >
                      Apply Period
                    </Button>
                  </div>

                  {!statement || statement.entries.length === 0 ? (
                    <EmptyState
                      icon={<FileText className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                      title="No statement entries"
                      description="No transactions found for the selected period."
                    />
                  ) : (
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
                </CardContent>
              </Card>
            </TabsPanel>
          )}
        </>
      )}
    </PageContainer>
  );
};
