import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Clock,
  FileText,
  IndianRupee,
  Landmark,
  PlusCircle,
  ReceiptIndianRupee,
  RefreshCw,
  Users,
} from 'lucide-react';
import type { Business, DashboardStatsDTO, GstConfiguration } from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from '../lib/toast';
import { formatInr } from '../utils/format';

interface Props {
  business: Business;
  gstConfig: GstConfiguration | null;
  onNavigate: (tab: string) => void;
  onOpenInvoice: (invoiceId: number) => void;
}

export const DashboardPage: React.FC<Props> = ({
  business,
  gstConfig,
  onNavigate,
  onOpenInvoice,
}) => {
  const { notify } = useToast();
  const [stats, setStats] = useState<DashboardStatsDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiRequest<{ stats: DashboardStatsDTO }>(
        `/businesses/${business.id}/dashboard`
      );
      setStats(res.stats);
    } catch (err: any) {
      const msg = err?.message || 'Unable to load dashboard metrics';
      setLoadError(msg);
      notify({ type: 'error', title: 'Dashboard Load Failed', description: msg });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [business.id]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {business.name} — Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {business.legal_name} &bull; State {business.state_code} ({business.state_name}) &bull;{' '}
            {gstConfig?.gst_enabled === 1 && gstConfig.gstin
              ? `GSTIN ${gstConfig.gstin}`
              : gstConfig?.registration_type || 'GST Disabled'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onNavigate('invoices')}
          >
            <PlusCircle className="h-4 w-4" /> Create / Manage Invoices
          </button>
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error flex items-center justify-between gap-3 mb-0">
          <span>
            <strong>Dashboard failed to load:</strong> {loadError}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <div className="stat-card flex items-center justify-between">
          <div>
            <div className="stat-label">Clients</div>
            <div className="stat-value text-slate-900">{stats?.clientCount ?? 0}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {stats?.bankAccountCount ?? 0} bank account(s)
            </div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
            <Users className="h-5 w-5" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between">
          <div>
            <div className="stat-label">Gross Invoiced</div>
            <div className="stat-value text-slate-900">
              {formatInr(stats?.grossInvoicedPaise ?? 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {stats?.invoiceCount ?? 0} invoice(s)
            </div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
            <FileText className="h-5 w-5" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between">
          <div>
            <div className="stat-label">GST Collected</div>
            <div className="stat-value text-slate-900">
              {formatInr(stats?.gstCollectedPaise ?? 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">CGST + SGST + IGST</div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
            <Building2 className="h-5 w-5" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between">
          <div>
            <div className="stat-label">TDS Credit Receivable</div>
            <div className="stat-value text-amber-700">
              {formatInr(stats?.tdsCreditReceivablePaise ?? 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {stats?.tdsPendingReconciliationCount ?? 0} pending Form 16A
            </div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <ReceiptIndianRupee className="h-5 w-5" />
          </div>
        </div>

        <div className="stat-card flex items-center justify-between">
          <div>
            <div className="stat-label">Cash Received / Due</div>
            <div className="stat-value text-emerald-700">
              {formatInr(stats?.cashReceivedPaise ?? 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Due: {formatInr(stats?.remainingBalancePaise ?? 0)}
            </div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <IndianRupee className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Action Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card mb-0 flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-sm font-semibold text-slate-900">TDS Form 16A Reconciliation</div>
            <p className="text-xs text-slate-500 mt-0.5">
              {stats?.tdsPendingReconciliationCount
                ? `${stats.tdsPendingReconciliationCount} invoice TDS credit(s) awaiting Form 16A matching.`
                : 'All recorded TDS deductions are reconciled.'}
            </p>
            <button
              type="button"
              className="text-xs font-semibold text-blue-700 hover:underline mt-2"
              onClick={() => onNavigate('tds')}
            >
              Open TDS Ledger &rarr;
            </button>
          </div>
        </div>

        <div className="card mb-0 flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Landmark className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-sm font-semibold text-slate-900">Bank Accounts &amp; UPI</div>
            <p className="text-xs text-slate-500 mt-0.5">
              {stats?.bankAccountCount
                ? `${stats.bankAccountCount} active encrypted bank account(s) configured for PDFs.`
                : 'No bank accounts added yet for this business.'}
            </p>
            <button
              type="button"
              className="text-xs font-semibold text-blue-700 hover:underline mt-2"
              onClick={() => onNavigate('banking')}
            >
              Manage Bank Accounts &rarr;
            </button>
          </div>
        </div>

        <div className="card mb-0 flex items-start gap-3">
          <div className="h-9 w-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Clock className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-sm font-semibold text-slate-900">Invoice Numbering</div>
            <p className="text-xs text-slate-500 mt-0.5">
              Format: <code className="font-mono">{business.invoice_prefix}-FY-{String(business.next_invoice_seq).padStart(business.seq_padding, '0')}</code>
            </p>
            <button
              type="button"
              className="text-xs font-semibold text-blue-700 hover:underline mt-2"
              onClick={() => onNavigate('businesses')}
            >
              Configure Tenant Settings &rarr;
            </button>
          </div>
        </div>
      </div>

      {/* Recent Invoices Table */}
      <div className="card mb-0">
        <div className="card-header">
          <h2 className="card-title">Recent Invoices</h2>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onNavigate('invoices')}
          >
            View All Invoices
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Date</th>
                <th>Client</th>
                <th className="num">Gross</th>
                <th className="num">TDS</th>
                <th className="num">Net Payable</th>
                <th className="num">Balance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {!stats || stats.recentInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-slate-400">
                    No invoices issued for {business.name} yet.
                  </td>
                </tr>
              ) : (
                stats.recentInvoices.map((inv) => (
                  <tr
                    key={inv.id}
                    className="hover:bg-slate-50 cursor-pointer"
                    onClick={() => onOpenInvoice(inv.id)}
                  >
                    <td className="font-semibold text-blue-700">{inv.invoice_number}</td>
                    <td>{inv.invoice_date}</td>
                    <td>{inv.client_name}</td>
                    <td className="num">{formatInr(inv.gross_invoice_amount_paise)}</td>
                    <td className="num text-amber-700">{formatInr(inv.tds_deduction_paise)}</td>
                    <td className="num font-semibold">{formatInr(inv.net_payable_paise)}</td>
                    <td className="num">{formatInr(inv.remaining_balance_paise)}</td>
                    <td>
                      <span
                        className={`badge ${
                          inv.status === 'PAID'
                            ? 'badge-green'
                            : inv.status === 'PARTIALLY_PAID'
                              ? 'badge-amber'
                              : inv.status === 'CANCELLED'
                                ? 'badge-red'
                                : 'badge-blue'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
