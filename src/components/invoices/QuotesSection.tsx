import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, FilePdf, FileText, Plus, Trash } from '@phosphor-icons/react';
import type { QuoteDTO, QuoteStatus } from '../../../shared/types';
import { apiRequest, openAuthenticatedPdf } from '../../api';
import { formatInr } from '../../utils/format';
import { Alert } from '../ui/alert';
import { Badge, type BadgeVariant } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { EmptyState } from '../ui/empty-state';
import { Select } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';

interface Props {
  businessId: number;
  refreshTrigger?: number;
  onNewQuoteInBuilder: () => void;
  onConvertedToInvoice: (
    invoiceId: number,
    invoiceNumber: string,
    status: 'DRAFT' | 'ISSUED'
  ) => void;
  onOpenInvoice?: (invoiceId: number) => void;
}

const quoteStatusVariant = (status: QuoteStatus): BadgeVariant => {
  if (status === 'CONVERTED' || status === 'ACCEPTED') return 'success';
  if (status === 'SENT') return 'info';
  if (status === 'DECLINED') return 'danger';
  return 'neutral';
};

export const QuotesSection: React.FC<Props> = ({
  businessId,
  refreshTrigger,
  onNewQuoteInBuilder,
  onConvertedToInvoice,
  onOpenInvoice,
}) => {
  const [quotes, setQuotes] = useState<QuoteDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadQuotes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ quotes: QuoteDTO[] }>(`/businesses/${businessId}/quotes`);
      setQuotes(res.quotes);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    void loadQuotes();
  }, [loadQuotes, refreshTrigger]);

  const handleStatusChange = async (
    quoteId: number,
    nextStatus: Exclude<QuoteStatus, 'CONVERTED'>
  ) => {
    setMsg(null);
    setBusyId(quoteId);
    try {
      await apiRequest(`/businesses/${businessId}/quotes/${quoteId}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadQuotes();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleConvert = async (quote: QuoteDTO, targetStatus: 'DRAFT' | 'ISSUED') => {
    setMsg(null);
    setBusyId(quote.id);
    try {
      const res = await apiRequest<{
        quote: QuoteDTO;
        invoice: { id: number; invoice_number: string };
      }>(`/businesses/${businessId}/quotes/${quote.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({ status: targetStatus }),
      });
      setMsg({
        type: 'success',
        text: `Converted ${quote.quote_number} into ${targetStatus === 'DRAFT' ? 'draft' : 'issued'} invoice ${res.invoice.invoice_number}.`,
      });
      await loadQuotes();
      onConvertedToInvoice(res.invoice.id, res.invoice.invoice_number, targetStatus);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (quote: QuoteDTO) => {
    setMsg(null);
    setBusyId(quote.id);
    try {
      await apiRequest(`/businesses/${businessId}/quotes/${quote.id}`, { method: 'DELETE' });
      setMsg({ type: 'success', text: `Deleted ${quote.quote_number}.` });
      await loadQuotes();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle>Quotes, Estimates &amp; Proformas ({quotes.length})</CardTitle>
            <CardDescription>
              Non-tax commercial proposals that stay outside GST &amp; TDS ledgers until converted
              into an invoice.
            </CardDescription>
          </div>
          <Button variant="primary" onClick={onNewQuoteInBuilder}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Quote / Proforma</span>
          </Button>
        </CardHeader>

        <CardContent className="pt-0">
          {loading && quotes.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
              Loading quotes and proforma invoices...
            </div>
          ) : quotes.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" weight="duotone" aria-hidden="true" />}
              title="No quotes or proformas yet"
              description="Build a proposal in the Invoice Builder and click Save as Quote / Proforma."
              action={
                <Button variant="primary" onClick={onNewQuoteInBuilder}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create Quote / Proforma</span>
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Number &amp; Type</TableHead>
                  <TableHead>Client &amp; Dates</TableHead>
                  <TableHead className="text-right">Estimated Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {quotes.map((q) => (
                  <TableRow key={q.id}>
                    <TableCell>
                      <div className="font-mono font-semibold text-xs text-[var(--text-primary)]">
                        {q.quote_number}
                      </div>
                      <Badge variant="neutral" className="mt-1">
                        {q.quote_type}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-sm text-[var(--text-primary)]">
                        {q.client_name || `Client #${q.client_id}`}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] tabular-nums">
                        Issued {q.quote_date}
                        {q.valid_until ? ` • Valid until ${q.valid_until}` : ''}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {formatInr(q.gross_amount_paise)}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        Taxable {formatInr(q.taxable_value_paise)} + GST{' '}
                        {formatInr(q.gst_amount_paise)}
                      </div>
                    </TableCell>
                    <TableCell>
                      {q.status === 'CONVERTED' ? (
                        <div className="space-y-1">
                          <Badge variant="success">Converted</Badge>
                          {q.converted_invoice_id && (
                            <div>
                              <button
                                type="button"
                                className="text-xs font-mono text-[var(--accent-primary)] underline"
                                onClick={() => onOpenInvoice?.(q.converted_invoice_id!)}
                              >
                                {q.converted_invoice_number || `Invoice #${q.converted_invoice_id}`}
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Badge variant={quoteStatusVariant(q.status)}>{q.status}</Badge>
                          <Select
                            aria-label={`Status for ${q.quote_number}`}
                            className="h-7 py-0.5 text-xs w-28"
                            value={q.status}
                            disabled={busyId === q.id}
                            onChange={(e) =>
                              void handleStatusChange(
                                q.id,
                                e.target.value as Exclude<QuoteStatus, 'CONVERTED'>
                              )
                            }
                          >
                            <option value="DRAFT">DRAFT</option>
                            <option value="SENT">SENT</option>
                            <option value="ACCEPTED">ACCEPTED</option>
                            <option value="DECLINED">DECLINED</option>
                          </Select>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void openAuthenticatedPdf(
                              `/businesses/${businessId}/quotes/${q.id}/pdf`
                            ).catch((err) => setMsg({ type: 'error', text: err.message }))
                          }
                        >
                          <FilePdf className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>PDF</span>
                        </Button>
                        {q.status === 'DRAFT' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === q.id}
                            onClick={() => void handleStatusChange(q.id, 'SENT')}
                          >
                            <span>Issue Quote</span>
                          </Button>
                        )}
                        {q.status !== 'CONVERTED' && q.status !== 'DECLINED' && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === q.id}
                              onClick={() => void handleConvert(q, 'DRAFT')}
                            >
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>To Draft</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busyId === q.id}
                              onClick={() => void handleConvert(q, 'ISSUED')}
                            >
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Convert &amp; Issue</span>
                            </Button>
                          </>
                        )}
                        {q.status !== 'CONVERTED' && (
                          <Button
                            size="sm"
                            variant="danger"
                            aria-label={`Delete ${q.quote_number}`}
                            disabled={busyId === q.id}
                            onClick={() => void handleDelete(q)}
                          >
                            <Trash className="h-3.5 w-3.5" aria-hidden="true" />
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
    </div>
  );
};
