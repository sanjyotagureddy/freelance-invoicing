import React, { useEffect, useState } from 'react';
import { CurrencyInr, FilePdf, Prohibit } from '@phosphor-icons/react';
import { apiRequest, openAuthenticatedPdf } from '../api';
import { paiseToIndianWords } from '../../shared/amountInWords';
import { useToast } from '../lib/toast';
import { formatBps, formatInr } from '../utils/format';
import { Badge, type BadgeVariant } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

interface Props {
  businessId: number;
  invoiceId: number | null;
  onClose: () => void;
  onUpdated: () => void;
  onRecordPayment?: (inv: any) => void;
}

const statusVariant = (status: string): BadgeVariant => {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'CANCELLED') return 'danger';
  return 'info';
};

export const InvoiceDetailModal: React.FC<Props> = ({
  businessId,
  invoiceId,
  onClose,
  onUpdated,
  onRecordPayment,
}) => {
  const { notify } = useToast();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!invoiceId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    apiRequest(`/businesses/${businessId}/invoices/${invoiceId}`)
      .then(setDetail)
      .catch((err) =>
        notify({ type: 'error', title: 'Load Failed', description: err.message })
      )
      .finally(() => setLoading(false));
  }, [businessId, invoiceId, notify]);

  const handleCancel = async () => {
    if (!invoiceId) return;
    if (!window.confirm('Cancel this invoice? This marks it CANCELLED in reports and TDS ledgers.')) {
      return;
    }
    try {
      await apiRequest(`/businesses/${businessId}/invoices/${invoiceId}/cancel`, {
        method: 'PUT',
        body: JSON.stringify({ reason: 'Cancelled via invoice detail view' }),
      });
      notify({ type: 'info', title: 'Invoice Cancelled' });
      onUpdated();
      onClose();
    } catch (err: any) {
      notify({ type: 'error', title: 'Cancel Failed', description: err.message });
    }
  };

  return (
    <Dialog
      open={Boolean(invoiceId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      labelledBy="invoice-detail-title"
      maxWidthClassName="max-w-4xl"
    >
      <DialogHeader
        titleId="invoice-detail-title"
        title={detail?.invoice ? `Invoice ${detail.invoice.invoice_number}` : 'Invoice Details'}
        subtitle={
          detail?.invoice
            ? `Date: ${detail.invoice.invoice_date} • FY: ${detail.invoice.financial_year}`
            : undefined
        }
        badge={
          detail?.invoice ? (
            <Badge variant={statusVariant(detail.invoice.status)}>{detail.invoice.status}</Badge>
          ) : undefined
        }
        onClose={onClose}
      />

      <DialogBody>
        {loading || !detail ? (
          <div className="py-12 text-center text-xs text-[var(--text-secondary)]">
            Loading invoice details...
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-[var(--border-default)] p-4 bg-[var(--bg-surface-muted)]/60">
                <div className="font-semibold text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                  Bill To
                </div>
                <div className="text-sm font-bold text-[var(--text-primary)] mt-1">
                  {detail.invoice.client_name}
                </div>
                <div className="text-[var(--text-secondary)] mt-0.5">{detail.invoice.client_address}</div>
                <div className="text-[var(--text-secondary)] mt-1.5 font-mono text-[11px]">
                  GSTIN: {detail.invoice.client_gstin || 'Unregistered'} &bull; PAN:{' '}
                  {detail.invoice.client_pan || '-'}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border-default)] p-4 bg-[var(--bg-surface-muted)]/60">
                <div className="font-semibold text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                  Supply &amp; Bank Details
                </div>
                <div className="text-[var(--text-primary)] mt-1">
                  Place of Supply: <strong>{detail.invoice.place_of_supply_state_name}</strong> (
                  {detail.invoice.place_of_supply_state_code})
                </div>
                {(detail.invoice.billing_period_label ||
                  detail.invoice.billing_period_from ||
                  detail.invoice.duration_months) && (
                  <div className="text-[var(--text-primary)] mt-1">
                    Billing Period:{' '}
                    <strong>
                      {detail.invoice.billing_period_label ||
                        [detail.invoice.billing_period_from, detail.invoice.billing_period_to]
                          .filter(Boolean)
                          .join(' to ')}
                    </strong>
                    {detail.invoice.duration_months
                      ? ` (${detail.invoice.duration_months} mo)`
                      : ''}
                  </div>
                )}
                <div className="text-[var(--text-primary)] mt-1 flex items-center gap-1.5 flex-wrap">
                  <span>
                    Supply Type: <strong>{detail.taxDetails?.supply_type || '-'}</strong>
                  </span>
                  {detail.taxDetails?.is_supply_type_overridden === 1 && (
                    <Badge variant="amber">Overridden</Badge>
                  )}
                </div>
                <div className="text-[var(--text-secondary)] mt-1">
                  Bank:{' '}
                  {detail.bankAccount
                    ? `${detail.bankAccount.bank_name} (${detail.bankAccount.masked_account_number})`
                    : 'Not assigned'}
                </div>
              </div>
            </div>

            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Description</TableHead>
                  <TableHead>SAC</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Taxable</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Line Total</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {detail.items.map((it: any) => (
                  <TableRow key={it.id}>
                    <TableCell className="font-medium">{it.description}</TableCell>
                    <TableCell className="font-mono text-xs text-[var(--text-secondary)]">
                      {it.sac_code || '-'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {(it.quantity_milli / 1000).toFixed(2)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(it.taxable_value_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-[var(--text-secondary)]">
                      {formatInr(it.total_gst_paise)} ({formatBps(it.gst_rate_bps)})
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {formatInr(it.line_total_paise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <div className="summary-box">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <div className="summary-row">
                    <span className="text-[var(--text-secondary)]">Taxable Amount</span>
                    <strong className="tabular-nums">{formatInr(detail.invoice.taxable_value_paise)}</strong>
                  </div>
                  <div className="summary-row">
                    <span className="text-[var(--text-secondary)]">CGST / SGST / IGST</span>
                    <span className="tabular-nums">
                      {formatInr(detail.taxDetails?.cgst_paise || 0)} /{' '}
                      {formatInr(detail.taxDetails?.sgst_paise || 0)} /{' '}
                      {formatInr(detail.taxDetails?.igst_paise || 0)}
                    </span>
                  </div>
                  <div className="summary-row">
                    <span className="text-[var(--text-secondary)]">Rounding Adjustment</span>
                    <span className="tabular-nums">
                      {formatInr(detail.invoice.rounding_adjustment_paise)}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="summary-row">
                    <span className="text-[var(--text-secondary)]">Gross Invoice Value</span>
                    <strong className="tabular-nums">
                      {formatInr(detail.invoice.gross_invoice_amount_paise)}
                    </strong>
                  </div>
                  <div className="summary-row">
                    <span className="text-[var(--text-secondary)]">
                      TDS Credit ({detail.tdsDetails?.tds_section || 'None'}{' '}
                      {detail.tdsDetails?.rate_bps ? `@ ${formatBps(detail.tdsDetails.rate_bps)}` : ''})
                    </span>
                    <span className="tabular-nums text-[var(--status-warning)] font-medium">
                      -{formatInr(detail.invoice.tds_deduction_paise)}
                    </span>
                  </div>
                  <div className="summary-row total">
                    <span>Net Payable / Cash / Due</span>
                    <span className="tabular-nums text-[var(--accent-primary)]">
                      {formatInr(detail.invoice.net_payable_paise)} /{' '}
                      {formatInr(detail.invoice.actual_cash_received_paise)} /{' '}
                      {formatInr(detail.invoice.remaining_balance_paise)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[var(--border-default)] text-xs text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)] uppercase tracking-wide text-[10px]">
                  Net Payable in Words:{' '}
                </strong>
                <span>{paiseToIndianWords(detail.invoice.net_payable_paise)}</span>
              </div>
            </div>

            {detail.payments?.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                  Allocated Payments ({detail.payments.length})
                </h3>
                <Table>
                  <TableHeader>
                    <tr>
                      <TableHead>Date</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Bank</TableHead>
                      <TableHead>Reference</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {detail.payments.map((p: any) => (
                      <TableRow key={p.id}>
                        <TableCell className="tabular-nums">{p.payment_date}</TableCell>
                        <TableCell>
                          <Badge variant="neutral">{p.payment_mode}</Badge>
                        </TableCell>
                        <TableCell className="text-[var(--text-secondary)]">
                          {p.bank_name ? `${p.bank_name} (XXXX${p.account_number_last4})` : '-'}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{p.reference_number || '-'}</TableCell>
                        <TableCell className="text-right tabular-nums font-semibold text-[var(--status-success)]">
                          {formatInr(p.amount_paise)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}
      </DialogBody>

      <DialogFooter className="justify-between">
        <div>
          {detail?.invoice && detail.invoice.status !== 'CANCELLED' && (
            <Button size="sm" variant="danger" onClick={handleCancel}>
              <Prohibit className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel Invoice</span>
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {detail?.invoice && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void openAuthenticatedPdf(
                  `/businesses/${businessId}/invoices/${invoiceId}/pdf`
                ).catch((err) =>
                  notify({ type: 'error', title: 'PDF Failed', description: err.message })
                )
              }
            >
              <FilePdf className="h-4 w-4 text-rose-500" weight="duotone" aria-hidden="true" />
              <span>Open PDF</span>
            </Button>
          )}
          {detail?.invoice &&
            detail.invoice.status !== 'PAID' &&
            detail.invoice.status !== 'CANCELLED' &&
            onRecordPayment && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onClose();
                  onRecordPayment(detail.invoice);
                }}
              >
                <CurrencyInr className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Record Payment</span>
              </Button>
            )}
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogFooter>
    </Dialog>
  );
};
