import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  CalendarPlus,
  Copy,
  CurrencyInr,
  DownloadSimple,
  FileMinus,
  FilePdf,
  PencilSimple,
  Prohibit,
  Receipt,
  SealCheck,
} from '@phosphor-icons/react';
import { apiRequest, downloadAuthenticatedFile, openAuthenticatedPdf } from '../api';
import { SealVerifierDialog } from './SealVerifierDialog';
import { paiseToIndianWords } from '../../shared/amountInWords';
import {
  formatSubItemBreakdown,
  parseSubItemsJson,
  type InvoiceSubItem,
} from '../../shared/subItems';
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
  onDuplicateInvoice?: (invoiceId: number) => void;
  onBillNextMonth?: (invoiceId: number) => void;
  onCreateCreditNote?: (invoiceId: number) => void;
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
  onDuplicateInvoice,
  onBillNextMonth,
  onCreateCreditNote,
}) => {
  const { notify } = useToast();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [signing, setSigning] = useState(false);
  const [sealVerifierOpen, setSealVerifierOpen] = useState(false);
  const [updatingTemplate, setUpdatingTemplate] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<any>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);

  const loadDetail = useCallback(() => {
    if (!invoiceId) return;
    setLoading(true);
    apiRequest(`/businesses/${businessId}/invoices/${invoiceId}`)
      .then(setDetail)
      .catch((err) => notify({ type: 'error', title: 'Load Failed', description: err.message }))
      .finally(() => setLoading(false));
  }, [businessId, invoiceId, notify]);

  useEffect(() => {
    setConfirmCancelOpen(false);
    setCancelReason('');
    setReverseTarget(null);
    setReverseReason('');
    if (!invoiceId) {
      setDetail(null);
      return;
    }
    loadDetail();
  }, [invoiceId, loadDetail]);

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceId || !reverseTarget) return;
    setReversing(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/invoices/${invoiceId}/payments/${reverseTarget.id}/reverse`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: reverseReason.trim() }),
        }
      );
      notify({
        type: 'info',
        title: 'Payment Entry Reversed',
        description: `Reversed ${formatInr(reverseTarget.amount_paise)} on ${detail?.invoice?.invoice_number || ''}.`,
      });
      setReverseTarget(null);
      setReverseReason('');
      onUpdated();
      loadDetail();
    } catch (err: any) {
      notify({ type: 'error', title: 'Reversal Failed', description: err.message });
    } finally {
      setReversing(false);
    }
  };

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
        title: 'Self-Signed Integrity Seal Applied',
        description: `Sealed with Ed25519 key (${res.signatureVerification?.signerFingerprint || ''}) — tamper detection only, not a CA DSC.`,
      });
      onUpdated();
    } catch (err: any) {
      notify({ type: 'error', title: 'Integrity Seal Failed', description: err.message });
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
          title={
            detail?.invoice
              ? `${
                  detail.invoice.document_type === 'CREDIT_NOTE'
                    ? 'Credit Note'
                    : detail.invoice.document_type === 'DEBIT_NOTE'
                      ? 'Debit Note'
                      : 'Invoice'
                } ${detail.invoice.invoice_number}`
              : 'Invoice Details'
          }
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
                {detail.invoice.document_type === 'CREDIT_NOTE' && (
                  <Badge variant="amber">Credit Note</Badge>
                )}
                {detail.invoice.document_type === 'DEBIT_NOTE' && (
                  <Badge variant="info">Debit Note</Badge>
                )}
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
                <div className="rounded-xl border border-[var(--border-default)] p-4 bg-[var(--bg-surface-muted)]/40 flex flex-col justify-between">
                  <div>
                    <div className="font-semibold text-[var(--text-muted)] uppercase text-[11px] tracking-wider">
                      Bill To
                    </div>
                    <div className="text-sm font-bold text-[var(--text-primary)] mt-1.5">
                      {detail.invoice.client_name}
                    </div>
                    <div className="text-[var(--text-secondary)] mt-1 leading-relaxed">
                      {detail.invoice.client_address}
                    </div>
                  </div>
                  <div className="text-[var(--text-secondary)] mt-3 pt-2.5 border-t border-[var(--border-default)] font-mono text-[11px] flex flex-wrap gap-x-3 gap-y-1">
                    <span>GSTIN: {detail.invoice.client_gstin || 'Unregistered'}</span>
                    <span>PAN: {detail.invoice.client_pan || '-'}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-default)] p-4 bg-[var(--bg-surface-muted)]/40 space-y-2">
                  <div className="font-semibold text-[var(--text-muted)] uppercase text-[11px] tracking-wider">
                    Supply &amp; Bank Details
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">Place of Supply</span>
                      <span className="font-semibold text-[var(--text-primary)] text-right">
                        {detail.invoice.place_of_supply_state_name} (
                        {detail.invoice.place_of_supply_state_code})
                      </span>
                    </div>
                    {(detail.invoice.billing_period_label ||
                      detail.invoice.billing_period_from ||
                      detail.invoice.duration_months) && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[var(--text-secondary)]">Billing Period</span>
                        <span className="font-semibold text-[var(--text-primary)] text-right">
                          {detail.invoice.billing_period_label ||
                            [detail.invoice.billing_period_from, detail.invoice.billing_period_to]
                              .filter(Boolean)
                              .join(' to ')}
                          {detail.invoice.duration_months
                            ? ` (${detail.invoice.duration_months} mo)`
                            : ''}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">Supply Type</span>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                        <span>
                          {String(detail.taxDetails?.supply_type || '-').replace(/_/g, ' ')}
                        </span>
                        {detail.taxDetails?.is_supply_type_overridden === 1 && (
                          <Badge variant="amber">Overridden</Badge>
                        )}
                      </span>
                    </div>
                    {detail.taxDetails?.gst_enabled === 1 && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[var(--text-secondary)]">Reverse Charge</span>
                        <span className="font-semibold text-[var(--text-primary)]">
                          {detail.invoice.reverse_charge === 1 ||
                          detail.taxDetails?.reverse_charge === 1
                            ? 'Yes (RCM)'
                            : 'No'}
                        </span>
                      </div>
                    )}
                    {detail.originalInvoice && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[var(--text-secondary)]">Original Invoice</span>
                        <span className="font-semibold text-[var(--text-primary)] font-mono">
                          {detail.originalInvoice.invoice_number} (
                          {detail.originalInvoice.invoice_date})
                        </span>
                      </div>
                    )}
                    {Array.isArray(detail.linkedNotes) && detail.linkedNotes.length > 0 && (
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-[var(--text-secondary)]">Linked Notes</span>
                        <span className="font-mono text-[11px] text-[var(--text-primary)] text-right">
                          {detail.linkedNotes
                            .map(
                              (n: any) =>
                                `${n.document_type === 'CREDIT_NOTE' ? 'CN' : 'DN'}: ${n.invoice_number}`
                            )
                            .join(', ')}
                        </span>
                      </div>
                    )}
                    {detail.invoice.is_pure_agent_reimbursement === 1 && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[var(--text-secondary)]">Reimbursement Mode</span>
                        <Badge variant="neutral">Pure Agent (CGST Rule 33)</Badge>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--text-secondary)]">Bank Account</span>
                      <span className="text-[var(--text-primary)] text-right">
                        {detail.bankAccount
                          ? `${detail.bankAccount.bank_name} (${detail.bankAccount.masked_account_number})`
                          : 'Not assigned'}
                      </span>
                    </div>
                  </div>
                  {templates.length > 0 && (
                    <div className="pt-2 border-t border-[var(--border-default)] flex items-center justify-between gap-3">
                      <label
                        htmlFor="detail-pdf-template"
                        className="text-[var(--text-secondary)] shrink-0"
                      >
                        PDF Template
                      </label>
                      <Select
                        id="detail-pdf-template"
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

              {(() => {
                const isExpenseItem = (it: any) =>
                  it.item_kind === 'EXPENSE' ||
                  Boolean(it.item_date) ||
                  (typeof it.sub_items_json === 'string' && it.sub_items_json.trim().length > 2);
                const serviceRows = detail.items.filter((it: any) => !isExpenseItem(it));
                const expenseRows = detail.items.filter((it: any) => isExpenseItem(it));
                const sections =
                  serviceRows.length > 0 && expenseRows.length > 0
                    ? [
                        { title: 'Services & Consultancy', rows: serviceRows },
                        { title: 'Reimbursable Expenses', rows: expenseRows },
                      ]
                    : [{ title: null as string | null, rows: detail.items }];

                return (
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
                      {sections.map((section, secIdx) => (
                        <React.Fragment key={secIdx}>
                          {section.title && (
                            <TableRow className="bg-[var(--bg-surface-muted)]/60 hover:bg-[var(--bg-surface-muted)]/60">
                              <TableCell
                                colSpan={6}
                                className="py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                              >
                                {section.title}
                              </TableCell>
                            </TableRow>
                          )}
                          {section.rows.map((it: any) => {
                            const rawLines = String(it.description || '')
                              .split(/\r?\n/)
                              .filter((l: string) => l.trim().length > 0);
                            const headline = rawLines[0] || '';
                            const parsedSubItems: InvoiceSubItem[] = parseSubItemsJson(
                              it.sub_items_json
                            );
                            const textSubLines: InvoiceSubItem[] = rawLines
                              .slice(1)
                              .map((label) => ({
                                label,
                                date: null,
                                quantityMilli: null,
                                unitPricePaise: null,
                                unit: null,
                                fuelType: null,
                                amountPaise: null,
                              }));
                            const subEntries = [...textSubLines, ...parsedSubItems];
                            const qtyFormatted = Number((it.quantity_milli / 1000).toFixed(3));
                            return (
                              <TableRow key={it.id}>
                                <TableCell className="align-top">
                                  <div className="font-semibold text-[var(--text-primary)]">
                                    {headline}
                                    {it.item_date && (
                                      <span className="ml-2 text-xs font-normal text-[var(--text-muted)] tabular-nums">
                                        {it.item_date}
                                      </span>
                                    )}
                                  </div>
                                  {subEntries.length > 0 && (
                                    <ul className="mt-1.5 space-y-1 pl-3 border-l-2 border-[var(--border-default)] text-xs text-[var(--text-secondary)]">
                                      {subEntries.map((sub, idx) => {
                                        const { fuelLabel, breakdownText } = formatSubItemBreakdown(
                                          sub,
                                          formatInr,
                                          '×'
                                        );
                                        return (
                                          <li
                                            key={idx}
                                            className="flex items-baseline justify-between gap-4"
                                          >
                                            <div className="min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                              <span className="text-[var(--text-primary)]">
                                                {sub.label}
                                              </span>
                                              {fuelLabel && (
                                                <span className="inline-block px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-semibold">
                                                  {fuelLabel}
                                                </span>
                                              )}
                                              {sub.date && (
                                                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                                  · {sub.date}
                                                </span>
                                              )}
                                              {breakdownText && (
                                                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                                  · {breakdownText}
                                                </span>
                                              )}
                                            </div>
                                            {typeof sub.amountPaise === 'number' &&
                                              sub.amountPaise > 0 && (
                                                <span className="font-medium text-[var(--text-primary)] tabular-nums shrink-0">
                                                  {formatInr(sub.amountPaise)}
                                                </span>
                                              )}
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}
                                </TableCell>
                                <TableCell className="align-top font-mono text-xs text-[var(--text-secondary)]">
                                  {it.sac_code || '-'}
                                </TableCell>
                                <TableCell className="align-top text-right tabular-nums">
                                  {qtyFormatted}
                                </TableCell>
                                <TableCell className="align-top text-right tabular-nums">
                                  {formatInr(it.taxable_value_paise)}
                                </TableCell>
                                <TableCell className="align-top text-right tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                                  {it.gst_rate_bps > 0
                                    ? `${formatInr(it.total_gst_paise)} (${formatBps(it.gst_rate_bps)})`
                                    : '0%'}
                                </TableCell>
                                <TableCell className="align-top text-right tabular-nums font-semibold">
                                  {formatInr(it.line_total_paise)}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </TableBody>
                  </Table>
                );
              })()}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-5 space-y-3">
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-3.5 text-xs space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Amount in Words
                    </div>
                    <p className="text-[var(--text-primary)] leading-relaxed">
                      {paiseToIndianWords(detail.invoice.net_payable_paise)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 text-xs space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Integrity Seal
                      </span>
                      {detail.signatureVerification?.signed ? (
                        <Badge variant={detail.signatureVerification.valid ? 'success' : 'danger'}>
                          {detail.signatureVerification.valid ? 'Verified' : 'Seal Mismatch'}
                        </Badge>
                      ) : (
                        <Badge variant="neutral">Unsealed</Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {detail.signatureVerification?.signed ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() =>
                            void downloadAuthenticatedFile(
                              `/businesses/${businessId}/invoices/${detail.invoice.id}/seal-proof`,
                              `${detail.invoice.invoice_number}.lekhyra-seal.json`
                            )
                          }
                        >
                          <DownloadSimple className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Export Seal (.json)</span>
                        </Button>
                      ) : (
                        detail.invoice.status !== 'CANCELLED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            disabled={signing}
                            onClick={() => void handleDigitallySign()}
                          >
                            <SealCheck
                              className="h-3.5 w-3.5 text-emerald-600"
                              weight="duotone"
                              aria-hidden="true"
                            />
                            <span>{signing ? 'Sealing...' : 'Apply Seal'}</span>
                          </Button>
                        )
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => setSealVerifierOpen(true)}
                      >
                        Verify File...
                      </Button>
                    </div>
                    {detail.signatureVerification?.signed && (
                      <div className="text-[11px] text-[var(--text-secondary)] space-y-1 pt-1 border-t border-[var(--border-default)]">
                        <div className="font-mono break-all">
                          {detail.signatureVerification.signedBy}
                          {detail.signatureVerification.signedByUser
                            ? ` (@${detail.signatureVerification.signedByUser})`
                            : ''}{' '}
                          · Key {detail.signatureVerification.signerFingerprint?.slice(0, 12)} ·
                          SHA256 {detail.signatureVerification.digest?.slice(0, 12)}
                        </div>
                        {detail.signatureVerification.reason && (
                          <div className="text-[var(--status-danger)] font-medium">
                            {detail.signatureVerification.reason}
                          </div>
                        )}
                        <div className="text-[var(--text-muted)]">
                          Self-signed Ed25519 software seal — not a CA-issued DSC / e-Sign.
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="md:col-span-7 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[var(--text-secondary)]">Taxable Amount</span>
                    <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatInr(detail.invoice.taxable_value_paise)}
                    </span>
                  </div>
                  {(detail.taxDetails?.cgst_paise > 0 ||
                    detail.taxDetails?.supply_type === 'INTRA_STATE') && (
                    <>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-[var(--text-secondary)]">CGST</span>
                        <span className="text-[var(--text-primary)] tabular-nums">
                          {formatInr(detail.taxDetails?.cgst_paise || 0)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-[var(--text-secondary)]">SGST / UTGST</span>
                        <span className="text-[var(--text-primary)] tabular-nums">
                          {formatInr(detail.taxDetails?.sgst_paise || 0)}
                        </span>
                      </div>
                    </>
                  )}
                  {(detail.taxDetails?.igst_paise > 0 ||
                    detail.taxDetails?.supply_type === 'INTER_STATE') && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-[var(--text-secondary)]">IGST</span>
                      <span className="text-[var(--text-primary)] tabular-nums">
                        {formatInr(detail.taxDetails?.igst_paise || 0)}
                      </span>
                    </div>
                  )}
                  {detail.invoice.rounding_adjustment_paise !== 0 && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-[var(--text-secondary)]">Rounding Adjustment</span>
                      <span className="text-[var(--text-primary)] tabular-nums">
                        {formatInr(detail.invoice.rounding_adjustment_paise)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-4 pt-2 border-t border-[var(--border-default)]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Gross Invoice Value
                    </span>
                    <span className="font-bold text-[var(--text-primary)] tabular-nums">
                      {formatInr(detail.invoice.gross_invoice_amount_paise)}
                    </span>
                  </div>

                  {detail.invoice.tds_deduction_paise > 0 && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-[var(--text-secondary)]">
                        Less: TDS ({detail.tdsDetails?.tds_section || 'TDS'}
                        {detail.tdsDetails?.rate_bps
                          ? ` @ ${formatBps(detail.tdsDetails.rate_bps)}`
                          : ''}
                        )
                      </span>
                      <span className="tabular-nums text-[var(--status-warning)] font-semibold">
                        -{formatInr(detail.invoice.tds_deduction_paise)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-4 rounded-lg bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] px-3 py-2">
                    <span className="text-sm font-bold text-[var(--text-primary)]">
                      Net Amount Payable
                    </span>
                    <span className="text-sm font-bold text-[var(--accent-primary)] tabular-nums">
                      {formatInr(detail.invoice.net_payable_paise)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 pt-1">
                    <span className="text-[var(--text-secondary)]">Cash Received</span>
                    <span className="font-medium text-[var(--status-success)] tabular-nums">
                      {formatInr(detail.invoice.actual_cash_received_paise)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-[var(--border-default)]">
                    <span className="font-semibold text-[var(--text-primary)]">Balance Due</span>
                    <span className="font-bold text-[var(--text-primary)] tabular-nums">
                      {formatInr(detail.invoice.remaining_balance_paise)}
                    </span>
                  </div>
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
                        <TableHead className="text-right">Status / Action</TableHead>
                      </tr>
                    </TableHeader>
                    <TableBody>
                      {detail.payments.map((p: any) => {
                        const reversed = p.is_reversed === 1;
                        return (
                          <TableRow key={p.id} className={reversed ? 'opacity-65' : undefined}>
                            <TableCell className="tabular-nums">{p.payment_date}</TableCell>
                            <TableCell>
                              <Badge variant="neutral">{p.payment_mode}</Badge>
                            </TableCell>
                            <TableCell className="text-[var(--text-secondary)]">
                              {p.bank_name ? `${p.bank_name} (XXXX${p.account_number_last4})` : '-'}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              <div>{p.reference_number || '-'}</div>
                              {reversed && p.reversal_reason && (
                                <div className="font-sans text-xs text-[var(--status-danger)] mt-0.5">
                                  Reversed: {p.reversal_reason}
                                </div>
                              )}
                            </TableCell>
                            <TableCell
                              className={`text-right tabular-nums font-semibold ${
                                reversed
                                  ? 'line-through text-[var(--text-muted)]'
                                  : 'text-[var(--status-success)]'
                              }`}
                            >
                              {formatInr(p.allocated_paise ?? p.amount_paise)}
                              {p.allocated_paise && p.allocated_paise < p.amount_paise && (
                                <div className="text-[11px] font-normal text-[var(--text-muted)]">
                                  of {formatInr(p.amount_paise)}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {reversed ? (
                                <Badge variant="danger">Reversed</Badge>
                              ) : (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      void openAuthenticatedPdf(
                                        `/businesses/${businessId}/invoices/${invoiceId}/payments/${p.id}/receipt.pdf`
                                      ).catch((err) =>
                                        notify({
                                          type: 'error',
                                          title: 'Receipt PDF Failed',
                                          description: err.message,
                                        })
                                      )
                                    }
                                  >
                                    <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Receipt</span>
                                  </Button>
                                  {detail.invoice.status !== 'CANCELLED' && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setReverseReason('');
                                        setReverseTarget(p);
                                      }}
                                    >
                                      <ArrowCounterClockwise
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>Reverse</span>
                                    </Button>
                                  )}
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
              {detail.revisions?.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                      Internal Revision History ({detail.revisions.length})
                    </h3>
                    <span className="text-xs text-[var(--text-muted)]">
                      Internal record edits only — issue a Credit/Debit Note separately after GST
                      filing
                    </span>
                  </div>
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
          <div className="flex flex-wrap items-center gap-2">
            {detail?.invoice && detail.invoice.status !== 'CANCELLED' && (
              <>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={Number(detail.invoice.actual_cash_received_paise || 0) > 0}
                  title={
                    Number(detail.invoice.actual_cash_received_paise || 0) > 0
                      ? 'Reverse active payments before cancelling this invoice'
                      : 'Cancel invoice'
                  }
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
                      {detail.invoice.status === 'DRAFT'
                        ? 'Edit / Issue Draft'
                        : 'Internal Revision'}
                    </span>
                  </Button>
                )}
              </>
            )}
            {detail?.invoice &&
              (!detail.invoice.document_type || detail.invoice.document_type === 'INVOICE') &&
              detail.invoice.status !== 'DRAFT' &&
              detail.invoice.status !== 'CANCELLED' &&
              onCreateCreditNote && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onCreateCreditNote(detail.invoice.id)}
                >
                  <FileMinus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Create Credit Note</span>
                </Button>
              )}
            {detail?.invoice &&
              (!detail.invoice.document_type || detail.invoice.document_type === 'INVOICE') &&
              onDuplicateInvoice && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onDuplicateInvoice(detail.invoice.id)}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Duplicate</span>
                </Button>
              )}
            {detail?.invoice &&
              (!detail.invoice.document_type || detail.invoice.document_type === 'INVOICE') &&
              onBillNextMonth && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onBillNextMonth(detail.invoice.id)}
                >
                  <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Bill Next Month</span>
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
              <Label htmlFor="cancel-inv-reason">Cancellation Reason (min 3 chars) *</Label>
              <Input
                id="cancel-inv-reason"
                minLength={3}
                maxLength={500}
                required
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
      <Dialog
        open={Boolean(reverseTarget && detail?.invoice)}
        onOpenChange={(open) => {
          if (!open && !reversing) setReverseTarget(null);
        }}
        labelledBy="reverse-payment-title"
        maxWidthClassName="max-w-md"
        dirty={!reversing && reverseReason.trim().length > 0}
      >
        <DialogHeader
          titleId="reverse-payment-title"
          title="Reverse Recorded Payment"
          subtitle={
            reverseTarget
              ? `${formatInr(reverseTarget.amount_paise)} • ${reverseTarget.payment_mode} (${reverseTarget.payment_date})`
              : undefined
          }
          onClose={() => {
            if (!reversing) setReverseTarget(null);
          }}
        />
        <form onSubmit={handleConfirmReverse}>
          <DialogBody className="space-y-4">
            <Alert variant="warning" title="Ledger-Preserving Reversal">
              This marks the receipt as <strong>Reversed</strong> (with audit trail) and restores{' '}
              <strong>{reverseTarget ? formatInr(reverseTarget.amount_paise) : ''}</strong> back to
              the invoice&apos;s remaining balance.
            </Alert>
            <div>
              <Label htmlFor="rev-pay-reason">Reversal Reason (min 3 chars) *</Label>
              <Input
                id="rev-pay-reason"
                minLength={3}
                maxLength={500}
                required
                placeholder="e.g. Cheque bounced, duplicate UTR, or refunded to client"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={reversing}
              onClick={() => setReverseTarget(null)}
            >
              Keep Payment
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={reversing || reverseReason.trim().length < 3}
            >
              <ArrowCounterClockwise className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{reversing ? 'Reversing...' : 'Confirm Payment Reversal'}</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <SealVerifierDialog open={sealVerifierOpen} onOpenChange={setSealVerifierOpen} />
    </>
  );
};
