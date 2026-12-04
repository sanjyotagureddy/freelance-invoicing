import React, { useEffect, useState } from 'react';
import { Ban, FileDown, IndianRupee } from 'lucide-react';
import { apiRequest, openAuthenticatedPdf } from '../api';
import { useToast } from '../lib/toast';
import { formatBps, formatInr } from '../utils/format';

interface Props {
  businessId: number;
  invoiceId: number | null;
  onClose: () => void;
  onUpdated: () => void;
  onRecordPayment?: (inv: any) => void;
}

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
  }, [businessId, invoiceId]);

  if (!invoiceId) return null;

  const handleCancel = async () => {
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
    <div className="modal-backdrop">
      <div className="modal-panel max-w-3xl">
        <div className="card-header">
          <div>
            <h3 className="card-title text-lg">
              {detail?.invoice ? `Invoice ${detail.invoice.invoice_number}` : 'Invoice Details'}
            </h3>
            {detail?.invoice && (
              <div className="text-xs text-slate-500 mt-0.5">
                Date: {detail.invoice.invoice_date} &bull; FY: {detail.invoice.financial_year} &bull;{' '}
                Status: <strong>{detail.invoice.status}</strong>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            {detail?.invoice && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  void openAuthenticatedPdf(
                    `/businesses/${businessId}/invoices/${invoiceId}/pdf`
                  ).catch((err) =>
                    notify({ type: 'error', title: 'PDF Failed', description: err.message })
                  )
                }
              >
                <FileDown className="h-3.5 w-3.5" /> Open PDF
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        {loading || !detail ? (
          <div className="py-10 text-center text-xs text-slate-500">Loading invoice details...</div>
        ) : (
          <div className="space-y-4">
            <div className="grid-2 text-xs">
              <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                <div className="font-semibold text-slate-500 uppercase text-[10px]">Bill To</div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {detail.invoice.client_name}
                </div>
                <div className="text-slate-600 mt-0.5">{detail.invoice.client_address}</div>
                <div className="text-slate-600 mt-1">
                  GSTIN: {detail.invoice.client_gstin || 'Unregistered'} &bull; PAN:{' '}
                  {detail.invoice.client_pan || '-'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                <div className="font-semibold text-slate-500 uppercase text-[10px]">
                  Supply &amp; Bank Details
                </div>
                <div className="text-slate-700 mt-1">
                  Place of Supply: <strong>{detail.invoice.place_of_supply_state_name}</strong> (
                  {detail.invoice.place_of_supply_state_code})
                </div>
                <div className="text-slate-700 mt-0.5">
                  Supply Type: <strong>{detail.taxDetails?.supply_type || '-'}</strong>
                  {detail.taxDetails?.is_supply_type_overridden === 1 && (
                    <span className="badge badge-amber ml-1">Overridden</span>
                  )}
                </div>
                <div className="text-slate-600 mt-0.5">
                  Bank:{' '}
                  {detail.bankAccount
                    ? `${detail.bankAccount.bank_name} (${detail.bankAccount.masked_account_number})`
                    : 'Not assigned'}
                </div>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>SAC</th>
                    <th className="num">Qty</th>
                    <th className="num">Taxable</th>
                    <th className="num">GST</th>
                    <th className="num">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((it: any) => (
                    <tr key={it.id}>
                      <td>{it.description}</td>
                      <td>{it.sac_code || '-'}</td>
                      <td className="num">{(it.quantity_milli / 1000).toFixed(2)}</td>
                      <td className="num">{formatInr(it.taxable_value_paise)}</td>
                      <td className="num">
                        {formatInr(it.total_gst_paise)} ({formatBps(it.gst_rate_bps)})
                      </td>
                      <td className="num font-semibold">{formatInr(it.line_total_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="summary-box">
              <div className="grid-2">
                <div>
                  <div className="summary-row">
                    <span>Taxable Amount</span>
                    <strong>{formatInr(detail.invoice.taxable_value_paise)}</strong>
                  </div>
                  <div className="summary-row">
                    <span>CGST / SGST / IGST</span>
                    <span>
                      {formatInr(detail.taxDetails?.cgst_paise || 0)} /{' '}
                      {formatInr(detail.taxDetails?.sgst_paise || 0)} /{' '}
                      {formatInr(detail.taxDetails?.igst_paise || 0)}
                    </span>
                  </div>
                  <div className="summary-row">
                    <span>Rounding Adjustment</span>
                    <span>{formatInr(detail.invoice.rounding_adjustment_paise)}</span>
                  </div>
                </div>
                <div>
                  <div className="summary-row">
                    <span>Gross Invoice Value</span>
                    <strong>{formatInr(detail.invoice.gross_invoice_amount_paise)}</strong>
                  </div>
                  <div className="summary-row">
                    <span>
                      TDS Credit ({detail.tdsDetails?.tds_section || 'None'}{' '}
                      {detail.tdsDetails?.rate_bps ? `@ ${formatBps(detail.tdsDetails.rate_bps)}` : ''})
                    </span>
                    <span className="text-amber-700">
                      -{formatInr(detail.invoice.tds_deduction_paise)}
                    </span>
                  </div>
                  <div className="summary-row total">
                    <span>Net Payable / Cash Received / Due</span>
                    <span className="text-blue-700">
                      {formatInr(detail.invoice.net_payable_paise)} /{' '}
                      {formatInr(detail.invoice.actual_cash_received_paise)} /{' '}
                      {formatInr(detail.invoice.remaining_balance_paise)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {detail.payments?.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-1.5">
                  Allocated Payments ({detail.payments.length})
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Mode</th>
                        <th>Bank</th>
                        <th>Reference</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.payments.map((p: any) => (
                        <tr key={p.id}>
                          <td>{p.payment_date}</td>
                          <td>{p.payment_mode}</td>
                          <td>
                            {p.bank_name
                              ? `${p.bank_name} (XXXX${p.account_number_last4})`
                              : '-'}
                          </td>
                          <td>{p.reference_number || '-'}</td>
                          <td className="num font-semibold text-emerald-700">
                            {formatInr(p.amount_paise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-between items-center pt-2 border-t border-slate-200">
              {detail.invoice.status !== 'CANCELLED' ? (
                <button type="button" className="btn btn-sm btn-danger" onClick={handleCancel}>
                  <Ban className="h-3.5 w-3.5" /> Cancel Invoice
                </button>
              ) : (
                <span />
              )}
              {detail.invoice.status !== 'PAID' &&
                detail.invoice.status !== 'CANCELLED' &&
                onRecordPayment && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      onClose();
                      onRecordPayment(detail.invoice);
                    }}
                  >
                    <IndianRupee className="h-3.5 w-3.5" /> Record Payment
                  </button>
                )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
