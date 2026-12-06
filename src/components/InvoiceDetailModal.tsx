import React, { useEffect, useState } from 'react';
import { CurrencyInr, FilePdf, PencilSimple, Prohibit, SealCheck } from '@phosphor-icons/react';
import { apiRequest, openAuthenticatedPdf } from '../api';
import { paiseToIndianWords } from '../../shared/amountInWords';
import type { InvoiceTemplate } from '../../shared/types';
import { useToast } from '../lib/toast';
import { formatBps, formatInr } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge, type BadgeVariant } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Input, Label, Select } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

interface Props {
  businessId: number;
  invoiceId: number | null;
  templates?: InvoiceTemplate[];
  onClose: () => void;
  onUpdated: () => void;
  onRecordPayment?: (inv: any) => void;
  onModifyInvoice?: (invoiceId: number) => void;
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
  templates = [],
  onClose,
  onUpdated,
  onRecordPayment,
  onModifyInvoice,
}) => {
  const { notify } = useToast();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [signing, setSigning] = useState(false);
  const [updatingTemplate, setUpdatingTemplate] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setConfirmCancelOpen(false);
    setCancelReason('');
    if (!invoiceId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    apiRequest(`/businesses/${businessId}/invoices/${invoiceId}`)
      .then(setDetail)
      .catch((err) => notify({ type: 'error', title: 'Load Failed', description: err.message }))
      .finally(() => setLoading(false));
  }, [businessId, invoiceId, notify]);

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceId) return;
    setCancelling(true);
    try {
      await apiRequest(`/businesses/${businessId}/invoices/${invoiceId}/cancel`, {
        method: 'PUT',
        body: JSON.stringify({
          reason: cancelReason.trim() || 'Cancelled via invoice detail view',
        }),
      });
      notify({
        type: 'info',
        title: 'Invoice Cancelled',
        description: detail?.invoice
          ? `${detail.invoice.invoice_number} marked CANCELLED.`
          : undefined,
      });
      setConfirmCancelOpen(false);
      onUpdated();
      onClose();
    } catch (err: any) {
      notify({ type: 'error', title: 'Cancel Failed', description: err.message });
    } finally {
      setCancelling(false);
    }
  };

  const handleDigitallySign = async () => {
    if (!invoiceId) return;
    setSigning(true);
    try {
      const res = await apiRequest<{ invoice: any; signatureVerification: any }>(
        `/businesses/${businessId}/invoices/${invoiceId}/sign`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setDetail((prev: any) =>
        prev
          ? {
              ...prev,
              invoice: { ...prev.invoice, ...res.invoice },
              signatureVerification: res.signatureVerification,
            }
          : prev
      );
      notify({
        type: 'success',
        title: 'Invoice Digitally Signed',
        description: `Signed with Ed25519 key (${res.signatureVerification?.signerFingerprint || ''})`,
      });
      onUpdated();
    } catch (err: any) {
      notify({ type: 'error', title: 'Digital Signing Failed', description: err.message });
    } finally {
      setSigning(false);
    }
  };

  const handleTemplateChange = async (nextTemplateId: string) => {
    if (!invoiceId) return;
    setUpdatingTemplate(true);
    try {
      const templateIdVal = nextTemplateId ? Number(nextTemplateId) : null;
      const res = await apiRequest<{ invoice: any }>(
        `/businesses/${businessId}/invoices/${invoiceId}/template`,
        {
          method: 'PUT',
          body: JSON.stringify({ templateId: templateIdVal }),
        }
      );
      setDetail((prev: any) =>
        prev ? { ...prev, invoice: { ...prev.invoice, ...res.invoice } } : prev
      );
      notify({ type: 'success', title: 'Invoice PDF Template Updated' });
      onUpdated();
    } catch (err: any) {
      notify({ type: 'error', title: 'Template Update Failed', description: err.message });
    } finally {
      setUpdatingTemplate(false);
    }
  };

  return (
    <>
      <Dialog
        open={Boolean(invoiceId)}
        onOpenChange={(open) => {
          if (!open && !confirmCancelOpen) onClose();
        }}
        labelledBy="invoice-detail-title"
        maxWidthClassName="max-w-4xl"
      >
        <DialogHeader
          titleId="invoice-detail-title"
          title={detail?.invoice ? `Invoice ${detail.invoice.invoice_number}` : 'Invoice Details'}
          subtitle={
            detail?.invoice
              ? `Date: ${detail.invoice.invoice_date} • FY: ${detail.invoice.financial_year}${
                  Number(detail.invoice.revision_number || 0) > 0
                    ? ` • Revision: Rev ${detail.invoice.revision_number}`
                    : ''
                }`
              : undefined
          }
          badge={
            detail?.invoice ? (
              <div className="flex items-center gap-1.5">
                {Number(detail.invoice.revision_number || 0) > 0 && (
                  <Badge variant="amber">Rev {detail.invoice.revision_number}</Badge>
                )}
                <Badge variant={statusVariant(detail.invoice.status)}>
                  {detail.invoice.status}
                </Badge>
              </div>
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
                  <div className="font-semibold text-[var(--text-muted)] uppercase text-xs tracking-wider">
                    Bill To
                  </div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-1">
                    {detail.invoice.client_name}
                  </div>
                  <div className="text-[var(--text-secondary)] mt-0.5">
                    {detail.invoice.client_address}
                  </div>
                  <div className="text-[var(--text-secondary)] mt-1.5 font-mono text-xs">
                    GSTIN: {detail.invoice.client_gstin || 'Unregistered'} &bull; PAN:{' '}
                    {detail.invoice.client_pan || '-'}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-default)] p-4 bg-[var(--bg-surface-muted)]/60">
                  <div className="font-semibold text-[var(--text-muted)] uppercase text-xs tracking-wider">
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
                  {templates.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-[var(--border-default)] flex items-center justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">PDF Template</span>
                      <Select
                        aria-label="Invoice PDF Template"
                        className="h-7 w-48 text-xs py-0.5"
                        disabled={updatingTemplate}
                        value={detail.invoice.template_id ? String(detail.invoice.template_id) : ''}
                        onChange={(e) => void handleTemplateChange(e.target.value)}
                      >
                        <option value="">Business Default</option>
                        {templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.is_default === 1 ? ' (Default)' : ''}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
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
                  {detail.items.map((it: any) => {
                    const rawLines = String(it.description || '')
                      .split(/\r?\n/)
                      .filter((l: string) => l.trim().length > 0);
                    const headline = rawLines[0] || '';
                    let parsedSubItems: Array<{
                      label: string;
                      date?: string | null;
                      amountPaise?: number | null;
                    }> = [];
                    if (typeof it.sub_items_json === 'string' && it.sub_items_json.trim()) {
                      try {
                        const arr = JSON.parse(it.sub_items_json);
                        if (Array.isArray(arr)) {
                          parsedSubItems = arr.filter(
                            (x: any) => typeof x?.label === 'string' && x.label.trim().length > 0
                          );
                        }
                      } catch {
                        // ignore malformed sub_items_json
                      }
                    }
                    const textSubLines = rawLines
                      .slice(1)
                      .map((label) => ({ label, date: null, amountPaise: null }));
                    const subEntries = [...textSubLines, ...parsedSubItems];
                    return (
                      <TableRow key={it.id}>
                        <TableCell className="align-top">
                          <div className="font-medium text-[var(--text-primary)]">
                            {headline}
                            {it.item_date && (
                              <span className="ml-2 text-xs font-normal text-[var(--text-muted)] tabular-nums">
                                ({it.item_date})
                              </span>
                            )}
                          </div>
                          {subEntries.length > 0 && (
                            <ul className="mt-1 space-y-0.5 pl-3 border-l-2 border-[var(--border-default)] text-xs text-[var(--text-secondary)]">
                              {subEntries.map((sub, idx) => (
                                <li key={idx}>
                                  <span>{sub.label}</span>
                                  {sub.date && (
                                    <span className="ml-1.5 text-xs text-[var(--text-muted)] tabular-nums">
                                      ({sub.date})
                                    </span>
                                  )}
                                  {typeof sub.amountPaise === 'number' && sub.amountPaise > 0 && (
                                    <span className="ml-1.5 font-medium text-[var(--text-primary)] tabular-nums">
                                      &mdash; {formatInr(sub.amountPaise)}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                        <TableCell className="align-top font-mono text-xs text-[var(--text-secondary)]">
                          {it.sac_code || '-'}
                        </TableCell>
                        <TableCell className="align-top text-right tabular-nums">
                          {(it.quantity_milli / 1000).toFixed(2)}
                        </TableCell>
                        <TableCell className="align-top text-right tabular-nums">
                          {formatInr(it.taxable_value_paise)}
                        </TableCell>
                        <TableCell className="align-top text-right tabular-nums text-[var(--text-secondary)]">
                          {formatInr(it.total_gst_paise)} ({formatBps(it.gst_rate_bps)})
                        </TableCell>
                        <TableCell className="align-top text-right tabular-nums font-semibold">
                          {formatInr(it.line_total_paise)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="summary-box">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <div className="summary-row">
                      <span className="text-[var(--text-secondary)]">Taxable Amount</span>
                      <strong className="tabular-nums">
                        {formatInr(detail.invoice.taxable_value_paise)}
                      </strong>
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
                    <div className="pt-2 mt-2 border-t border-[var(--border-default)] text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-secondary)]">Electronic Signature</span>
                        <div className="flex items-center gap-2">
                          {detail.signatureVerification?.signed ? (
                            <Badge
                              variant={detail.signatureVerification.valid ? 'success' : 'danger'}
                            >
                              {detail.signatureVerification.valid
                                ? 'Digitally Signed (Verified)'
                                : 'Signature Mismatch'}
                            </Badge>
                          ) : (
                            <>
                              <Badge variant="neutral">Unsigned</Badge>
                              {detail.invoice.status !== 'CANCELLED' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-xs"
                                  disabled={signing}
                                  onClick={() => void handleDigitallySign()}
                                >
                                  <SealCheck
                                    className="h-3.5 w-3.5 text-emerald-600"
                                    weight="duotone"
                                    aria-hidden="true"
                                  />
                                  <span>{signing ? 'Signing...' : 'Sign Now'}</span>
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                      {detail.signatureVerification?.signed && (
                        <div className="text-xs text-[var(--text-secondary)] font-mono">
                          Signed by business: {detail.signatureVerification.signedBy} · Key{' '}
                          {detail.signatureVerification.signerFingerprint?.slice(0, 12)} · SHA256{' '}
                          {detail.signatureVerification.digest?.slice(0, 12)}
                        </div>
                      )}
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
                        {detail.tdsDetails?.rate_bps
                          ? `@ ${formatBps(detail.tdsDetails.rate_bps)}`
                          : ''}
                        )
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
                  <strong className="text-[var(--text-primary)] uppercase tracking-wide text-xs">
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
                          <TableCell className="font-mono text-xs">
                            {p.reference_number || '-'}
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-semibold text-[var(--status-success)]">
                            {formatInr(p.amount_paise)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {detail.revisions?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                    Revision History ({detail.revisions.length})
                  </h3>
                  <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/30">
                    {detail.revisions.map((rev: any) => {
                      const snapInv = rev.snapshot?.invoice;
                      const itemCount = Array.isArray(rev.snapshot?.items)
                        ? rev.snapshot.items.length
                        : 0;
                      return (
                        <div
                          key={rev.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={rev.revision_number === 0 ? 'neutral' : 'amber'}>
                                {rev.revision_number === 0
                                  ? 'Original (Rev 0)'
                                  : `Rev ${rev.revision_number}`}
                              </Badge>
                              <span className="font-medium text-[var(--text-primary)]">
                                {rev.revision_reason}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                              By {rev.revised_by} &bull; {rev.created_at}
                              {itemCount > 0 ? ` • ${itemCount} item(s)` : ''}
                            </div>
                          </div>
                          {snapInv && (
                            <div className="text-right tabular-nums shrink-0">
                              <div className="font-semibold text-[var(--text-primary)]">
                                Gross {formatInr(snapInv.gross_invoice_amount_paise)}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">
                                Net Payable {formatInr(snapInv.net_payable_paise)}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogBody>

        <DialogFooter className="justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {detail?.invoice && detail.invoice.status !== 'CANCELLED' && (
              <>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setCancelReason('');
                    setConfirmCancelOpen(true);
                  }}
                >
                  <Prohibit className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel Invoice</span>
                </Button>
                {onModifyInvoice && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onModifyInvoice(detail.invoice.id)}
                  >
                    <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {detail.invoice.status === 'DRAFT' ? 'Edit / Issue Draft' : 'Modify / Revise'}
                    </span>
                  </Button>
                )}
              </>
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

      <Dialog
        open={confirmCancelOpen && Boolean(detail?.invoice)}
        onOpenChange={(open) => {
          if (!open && !cancelling) setConfirmCancelOpen(false);
        }}
        labelledBy="cancel-invoice-title"
        maxWidthClassName="max-w-md"
        dirty={!cancelling && cancelReason.trim().length > 0}
      >
        <DialogHeader
          titleId="cancel-invoice-title"
          title="Cancel Invoice — Permanent Action"
          subtitle={
            detail?.invoice
              ? `${detail.invoice.invoice_number} • ${detail.invoice.client_name}`
              : undefined
          }
          onClose={() => {
            if (!cancelling) setConfirmCancelOpen(false);
          }}
        />
        <form onSubmit={handleConfirmCancel}>
          <DialogBody className="space-y-4">
            <Alert variant="danger" title="This action cannot be undone">
              Cancelling <strong>{detail?.invoice?.invoice_number}</strong> permanently locks this
              invoice as <strong>CANCELLED</strong> in your reports and TDS ledgers. You will not be
              able to modify or reopen it — you will have to issue a <strong>new invoice</strong>{' '}
              instead.
            </Alert>
            <div>
              <Label htmlFor="cancel-inv-reason">Cancellation Reason (optional)</Label>
              <Input
                id="cancel-inv-reason"
                placeholder="e.g. Duplicate entry or scope cancelled by client"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={cancelling}
              onClick={() => setConfirmCancelOpen(false)}
            >
              Keep Invoice Open
            </Button>
            <Button type="submit" variant="danger" disabled={cancelling}>
              <Prohibit className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{cancelling ? 'Cancelling...' : 'Yes, Cancel Permanently'}</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </>
  );
};
