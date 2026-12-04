import React, { useEffect, useState } from 'react';
import { FileDown, Plus, Trash2, IndianRupee, Search, Eye } from 'lucide-react';
import { INDIAN_STATES } from '../../shared/indianStates';
import type {
  BankAccountPublic,
  Client,
  DiscountType,
  GstRate,
  InvoiceTemplate,
  PricingMode,
  RoundingMode,
  ServiceItem,
  SupplyType,
  TdsDeductionMode,
  TdsRule,
} from '../../shared/types';
import { apiRequest, openAuthenticatedPdf } from '../api';
import {
  bpsToInput,
  formatBps,
  formatInr,
  paiseToInput,
  parsePercentToBps,
  parseRupeesToPaise,
} from '../utils/format';

interface InvoiceSummaryRow {
  id: number;
  invoice_number: string;
  invoice_date: string;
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
  status: string;
}

interface LineDraft {
  serviceId: string;
  description: string;
  sacCode: string;
  qty: string;
  unitPrice: string;
  discount: string;
  gstRateId: string;
}

interface Props {
  businessId: number;
  clients: Client[];
  services: ServiceItem[];
  gstRates: GstRate[];
  tdsRules: TdsRule[];
  bankAccounts: BankAccountPublic[];
  templates: InvoiceTemplate[];
  onRefresh: () => void;
  onOpenInvoice?: (invoiceId: number) => void;
  refreshTrigger?: number;
}

export const InvoicesTab: React.FC<Props> = ({
  businessId,
  clients,
  services,
  gstRates,
  tdsRules,
  bankAccounts,
  templates,
  onRefresh,
  onOpenInvoice,
  refreshTrigger,
}) => {
  const [invoices, setInvoices] = useState<InvoiceSummaryRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showBuilder, setShowBuilder] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Builder state
  const [clientId, setClientId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [posStateCode, setPosStateCode] = useState('');
  const [pricingMode, setPricingMode] = useState<PricingMode>('EXCLUSIVE');
  const [roundingMode, setRoundingMode] = useState<RoundingMode>('NEAREST_RUPEE');
  const [discountType, setDiscountType] = useState<DiscountType>('NONE');
  const [discountInput, setDiscountInput] = useState('0');
  const [bankAccountId, setBankAccountId] = useState('');
  const [templateId, setTemplateId] = useState('');

  // Supply type override
  const [supplyOverride, setSupplyOverride] = useState<string>('');
  const [supplyAuthBy, setSupplyAuthBy] = useState('');
  const [supplyReason, setSupplyReason] = useState('');

  // TDS settings on invoice
  const [tdsRuleId, setTdsRuleId] = useState('');
  const [tdsMode, setTdsMode] = useState<string>('');
  const [tdsCustomBase, setTdsCustomBase] = useState('');
  const [tdsRateOverridePct, setTdsRateOverridePct] = useState('');
  const [tdsIsOverridden, setTdsIsOverridden] = useState(false);
  const [tdsAuthBy, setTdsAuthBy] = useState('');
  const [tdsReason, setTdsReason] = useState('');
  const [enforceThreshold, setEnforceThreshold] = useState(false);

  const [lines, setLines] = useState<LineDraft[]>([
    {
      serviceId: '',
      description: 'Consulting Services',
      sacCode: '998314',
      qty: '1',
      unitPrice: '50000',
      discount: '0',
      gstRateId: '',
    },
  ]);

  const [preview, setPreview] = useState<any>(null);

  // Payment Modal
  const [payInvoice, setPayInvoice] = useState<InvoiceSummaryRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payBankId, setPayBankId] = useState('');
  const [payMode, setPayMode] = useState('NEFT');
  const [payRef, setPayRef] = useState('');

  const loadInvoices = async () => {
    try {
      const res = await apiRequest<{ invoices: InvoiceSummaryRow[] }>(
        `/businesses/${businessId}/invoices`
      );
      setInvoices(res.invoices);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  useEffect(() => {
    loadInvoices();
    setShowBuilder(false);
    setPreview(null);
  }, [businessId]);

  useEffect(() => {
    if (refreshTrigger) {
      loadInvoices();
    }
  }, [refreshTrigger]);

  useEffect(() => {
    if (clients.length > 0 && !clients.some((c) => String(c.id) === clientId)) {
      const first = clients[0];
      setClientId(String(first.id));
      setPosStateCode(first.state_code);
      if (first.preferred_bank_account_id) {
        setBankAccountId(String(first.preferred_bank_account_id));
      }
    }
  }, [clients]);

  const handleClientChange = (cid: string) => {
    setClientId(cid);
    const c = clients.find((x) => String(x.id) === cid);
    if (c) {
      setPosStateCode(c.state_code);
      if (c.preferred_bank_account_id) setBankAccountId(String(c.preferred_bank_account_id));
    }
  };

  const buildPayload = () => ({
    clientId: Number(clientId),
    templateId: templateId ? Number(templateId) : null,
    bankAccountId: bankAccountId ? Number(bankAccountId) : null,
    invoiceDate,
    dueDate: dueDate || null,
    placeOfSupplyStateCode: posStateCode || null,
    supplyTypeOverride: (supplyOverride as SupplyType) || null,
    supplyTypeAuthorizedBy: supplyOverride ? supplyAuthBy.trim() || null : null,
    supplyTypeOverrideReason: supplyOverride ? supplyReason.trim() || null : null,
    pricingMode,
    roundingMode,
    discountType,
    discountValue:
      discountType === 'PERCENTAGE'
        ? parsePercentToBps(discountInput)
        : discountType === 'FIXED'
          ? parseRupeesToPaise(discountInput)
          : 0,
    items: lines.map((l) => ({
      serviceId: l.serviceId ? Number(l.serviceId) : null,
      description: l.description || 'Service',
      sacCode: l.sacCode.trim() || null,
      quantityMilli: Math.max(1, Math.round(Number(l.qty || '1') * 1000)),
      unitPricePaise: parseRupeesToPaise(l.unitPrice || '0'),
      discountPaise: parseRupeesToPaise(l.discount || '0'),
      gstRateId: l.gstRateId ? Number(l.gstRateId) : null,
    })),
    tds: {
      tdsRuleId: tdsRuleId ? Number(tdsRuleId) : undefined,
      deductionMode: (tdsMode as TdsDeductionMode) || undefined,
      rateBps: tdsRateOverridePct.trim() ? parsePercentToBps(tdsRateOverridePct) : undefined,
      customBasePaise:
        tdsMode === 'CUSTOM_BASE' ? parseRupeesToPaise(tdsCustomBase || '0') : undefined,
      enforceThreshold,
      isOverridden: tdsIsOverridden,
      authorizedBy: tdsIsOverridden ? tdsAuthBy.trim() || null : null,
      overrideReason: tdsIsOverridden ? tdsReason.trim() || null : null,
    },
  });

  const runPreview = async () => {
    if (!clientId) return;
    setMsg(null);
    try {
      const res = await apiRequest<{ calculation: any }>(
        `/businesses/${businessId}/invoices/preview`,
        {
          method: 'POST',
          body: JSON.stringify(buildPayload()),
        }
      );
      setPreview(res.calculation);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const createInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/invoices`, {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setShowBuilder(false);
      setPreview(null);
      setMsg({ type: 'success', text: 'Invoice created and GST/TDS ledgers updated.' });
      loadInvoices();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const openPaymentModal = (inv: InvoiceSummaryRow) => {
    setPayInvoice(inv);
    setPayAmount(paiseToInput(Math.max(0, inv.remaining_balance_paise)));
    const defBank = bankAccounts.find((b) => b.is_default === 1) || bankAccounts[0];
    setPayBankId(defBank ? String(defBank.id) : '');
    setPayRef('');
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice) return;
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/invoices/${payInvoice.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          bankAccountId: payBankId ? Number(payBankId) : null,
          paymentDate: payDate,
          amountPaise: parseRupeesToPaise(payAmount),
          paymentMode: payMode,
          referenceNumber: payRef.trim() || null,
        }),
      });
      setPayInvoice(null);
      setMsg({ type: 'success', text: 'Payment allocated and remaining balance updated.' });
      loadInvoices();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const totals = invoices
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
    );

  return (
    <div>
      {msg && (
        <div className={`alert ${msg.type === 'success' ? 'alert-success' : 'alert-error'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid-4" style={{ marginBottom: 16 }}>
        <div className="stat-card">
          <div className="stat-label">Gross Invoiced</div>
          <div className="stat-value">{formatInr(totals.gross)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">GST Collected</div>
          <div className="stat-value">{formatInr(totals.gst)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">TDS Credit Receivable</div>
          <div className="stat-value" style={{ color: 'var(--warning)' }}>
            {formatInr(totals.tds)}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Cash Received / Balance</div>
          <div className="stat-value" style={{ color: 'var(--success)' }}>
            {formatInr(totals.cash)}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
            Remaining: {formatInr(totals.rem)}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="card-title">Invoices</h2>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-52"
                placeholder="Search invoice # or client..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="ISSUED">Issued</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="PAID">Paid</option>
              <option value="DRAFT">Draft</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => setShowBuilder(!showBuilder)}
          >
            <Plus size={16} /> {showBuilder ? 'Close Invoice Builder' : 'New Invoice'}
          </button>
        </div>

        {showBuilder && (
          <form
            onSubmit={createInvoice}
            style={{
              border: '1px solid #bfdbfe',
              background: '#f8fafc',
              borderRadius: 10,
              padding: 16,
              marginBottom: 18,
            }}
          >
            <h3 className="card-title" style={{ marginBottom: 12 }}>
              Invoice Calculation Engine &amp; Builder
            </h3>

            <div className="grid-4">
              <div className="field">
                <label>Client</label>
                <select
                  value={clientId}
                  onChange={(e) => handleClientChange(e.target.value)}
                  required
                >
                  <option value="">-- Select Client --</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.state_name})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Invoice Date</label>
                <input
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Place of Supply</label>
                <select value={posStateCode} onChange={(e) => setPosStateCode(e.target.value)}>
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Pricing Mode / Rounding</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    value={pricingMode}
                    onChange={(e) => setPricingMode(e.target.value as PricingMode)}
                  >
                    <option value="EXCLUSIVE">Exclusive GST</option>
                    <option value="INCLUSIVE">Inclusive GST</option>
                  </select>
                  <select
                    value={roundingMode}
                    onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
                  >
                    <option value="NEAREST_RUPEE">Nearest ₹</option>
                    <option value="UP_RUPEE">Up ₹</option>
                    <option value="DOWN_RUPEE">Down ₹</option>
                    <option value="NONE">Exact</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid-3">
              <div className="field">
                <label>Bank Account for PDF</label>
                <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
                  <option value="">Client Preferred / Business Default</option>
                  {bankAccounts
                    .filter((b) => b.is_active === 1)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bank_name} ({b.masked_account_number})
                      </option>
                    ))}
                </select>
              </div>
              <div className="field">
                <label>Invoice PDF Template</label>
                <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                  <option value="">Default Template</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Invoice-Level Discount</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                  >
                    <option value="NONE">None</option>
                    <option value="PERCENTAGE">Percentage (%)</option>
                    <option value="FIXED">Fixed (INR)</option>
                  </select>
                  {discountType !== 'NONE' && (
                    <input
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                      placeholder={discountType === 'PERCENTAGE' ? '10' : '1000'}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Line Items */}
            <div style={{ margin: '10px 0' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <strong style={{ fontSize: '0.86rem' }}>Line Items</strong>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      {
                        serviceId: '',
                        description: '',
                        sacCode: '998314',
                        qty: '1',
                        unitPrice: '10000',
                        discount: '0',
                        gstRateId: '',
                      },
                    ])
                  }
                >
                  + Add Line
                </button>
              </div>

              {lines.map((line, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.2fr 1.6fr 0.7fr 0.6fr 1fr 0.8fr 1.2fr auto',
                    gap: 8,
                    marginBottom: 8,
                    alignItems: 'center',
                  }}
                >
                  <select
                    value={line.serviceId}
                    onChange={(e) => {
                      const sid = e.target.value;
                      const srv = services.find((s) => String(s.id) === sid);
                      setLines((prev) =>
                        prev.map((item, i) =>
                          i !== idx
                            ? item
                            : {
                                ...item,
                                serviceId: sid,
                                description: srv ? srv.name : item.description,
                                sacCode: srv?.sac_code || item.sacCode,
                                unitPrice: srv
                                  ? paiseToInput(srv.default_unit_price_paise)
                                  : item.unitPrice,
                                gstRateId: srv?.gst_rate_id ? String(srv.gst_rate_id) : item.gstRateId,
                              }
                        )
                      );
                    }}
                  >
                    <option value="">Custom Service</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="Description"
                    value={line.description}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, description: e.target.value } : it))
                      )
                    }
                    required
                  />
                  <input
                    placeholder="SAC"
                    value={line.sacCode}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, sacCode: e.target.value } : it))
                      )
                    }
                  />
                  <input
                    placeholder="Qty"
                    value={line.qty}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, qty: e.target.value } : it))
                      )
                    }
                  />
                  <input
                    placeholder="Price INR"
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, unitPrice: e.target.value } : it))
                      )
                    }
                  />
                  <input
                    placeholder="Disc INR"
                    value={line.discount}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, discount: e.target.value } : it))
                      )
                    }
                  />
                  <select
                    value={line.gstRateId}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, gstRateId: e.target.value } : it))
                      )
                    }
                  >
                    <option value="">Default Rate</option>
                    {gstRates.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Overrides & TDS Controls */}
            <div className="grid-2" style={{ marginTop: 12 }}>
              <div className="card" style={{ marginBottom: 0 }}>
                <strong style={{ fontSize: '0.85rem', display: 'block', marginBottom: 8 }}>
                  Supply Type Override (Audited)
                </strong>
                <div className="grid-3">
                  <div className="field">
                    <label>Override Supply Type</label>
                    <select
                      value={supplyOverride}
                      onChange={(e) => setSupplyOverride(e.target.value)}
                    >
                      <option value="">Auto-Determine from POS</option>
                      <option value="INTRA_STATE">Force Intra-State (CGST+SGST)</option>
                      <option value="INTER_STATE">Force Inter-State (IGST)</option>
                      <option value="EXEMPT">Exempt</option>
                      <option value="ZERO_RATED">Zero-Rated</option>
                      <option value="NON_GST">Non-GST</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Authorized By</label>
                    <input
                      value={supplyAuthBy}
                      onChange={(e) => setSupplyAuthBy(e.target.value)}
                      placeholder="Approver name"
                      disabled={!supplyOverride}
                    />
                  </div>
                  <div className="field">
                    <label>Override Reason</label>
                    <input
                      value={supplyReason}
                      onChange={(e) => setSupplyReason(e.target.value)}
                      placeholder="Audit note"
                      disabled={!supplyOverride}
                    />
                  </div>
                </div>
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <strong style={{ fontSize: '0.85rem', display: 'block', marginBottom: 8 }}>
                  Invoice TDS Configuration &amp; Override
                </strong>
                <div className="grid-3">
                  <div className="field">
                    <label>TDS Rule</label>
                    <select value={tdsRuleId} onChange={(e) => setTdsRuleId(e.target.value)}>
                      <option value="">Client / Business Default</option>
                      {tdsRules
                        .filter((r) => r.is_active === 1)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.section} ({formatBps(r.rate_bps)})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Deduction Mode</label>
                    <select value={tdsMode} onChange={(e) => setTdsMode(e.target.value)}>
                      <option value="">Default from Rule/Client</option>
                      <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                      <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                      <option value="CUSTOM_BASE">Custom Taxable Base</option>
                      <option value="NO_TDS">No TDS</option>
                    </select>
                  </div>
                  {tdsMode === 'CUSTOM_BASE' ? (
                    <div className="field">
                      <label>Custom TDS Base (INR)</label>
                      <input
                        value={tdsCustomBase}
                        onChange={(e) => setTdsCustomBase(e.target.value)}
                        placeholder="e.g. 25000"
                      />
                    </div>
                  ) : (
                    <div className="field">
                      <label>Override Rate % (Optional)</label>
                      <input
                        value={tdsRateOverridePct}
                        onChange={(e) => {
                          setTdsRateOverridePct(e.target.value);
                          setTdsIsOverridden(Boolean(e.target.value.trim()));
                        }}
                        placeholder="Optional %"
                      />
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={enforceThreshold}
                      onChange={(e) => setEnforceThreshold(e.target.checked)}
                    />
                    Enforce TDS Threshold Gate
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={tdsIsOverridden}
                      onChange={(e) => setTdsIsOverridden(e.target.checked)}
                    />
                    Mark as Audited TDS Override
                  </label>
                  {tdsIsOverridden && (
                    <>
                      <input
                        style={{ width: 140 }}
                        placeholder="Authorized By"
                        value={tdsAuthBy}
                        onChange={(e) => setTdsAuthBy(e.target.value)}
                      />
                      <input
                        style={{ width: 180 }}
                        placeholder="Override Reason"
                        value={tdsReason}
                        onChange={(e) => setTdsReason(e.target.value)}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button type="button" className="btn" onClick={runPreview}>
                Calculate Preview
              </button>
              <button type="submit" className="btn btn-primary">
                Create &amp; Issue Invoice
              </button>
            </div>

            {preview && (
              <div className="summary-box" style={{ marginTop: 14 }}>
                <div className="grid-2">
                  <div>
                    <div className="summary-row">
                      <span>1. Service Value</span>
                      <strong>{formatInr(preview.serviceValuePaise)}</strong>
                    </div>
                    <div className="summary-row">
                      <span>2. Discount</span>
                      <span>-{formatInr(preview.discountPaise)}</span>
                    </div>
                    <div className="summary-row">
                      <span>3. Taxable Value</span>
                      <strong>{formatInr(preview.taxableValuePaise)}</strong>
                    </div>
                    <div className="summary-row">
                      <span>
                        4. GST ({preview.supplyType}
                        {preview.isSupplyTypeOverridden ? ' - OVERRIDDEN' : ''})
                      </span>
                      <span>
                        {preview.supplyType === 'INTRA_STATE'
                          ? `CGST ${formatInr(preview.cgstPaise)} + SGST ${formatInr(preview.sgstPaise)}`
                          : preview.supplyType === 'INTER_STATE'
                            ? `IGST ${formatInr(preview.igstPaise)}`
                            : formatInr(preview.gstAmountPaise)}
                      </span>
                    </div>
                    {preview.roundingAdjustmentPaise !== 0 && (
                      <div className="summary-row">
                        <span>Rounding Adjustment</span>
                        <span>{formatInr(preview.roundingAdjustmentPaise)}</span>
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="summary-row">
                      <span>5. Gross Invoice Amount</span>
                      <strong>{formatInr(preview.grossInvoiceAmountPaise)}</strong>
                    </div>
                    <div className="summary-row">
                      <span>
                        6. TDS Deduction ({preview.tds.tdsSection || 'None'} @{' '}
                        {bpsToInput(preview.tds.rateBps)}% • {preview.tds.deductionMode})
                      </span>
                      <span style={{ color: 'var(--warning)' }}>
                        -{formatInr(preview.tdsDeductionPaise)}
                      </span>
                    </div>
                    <div className="summary-row">
                      <span>TDS Credit Receivable (Asset)</span>
                      <span>{formatInr(preview.tdsCreditReceivablePaise)}</span>
                    </div>
                    <div className="summary-row total">
                      <span>7. Net Client Payable</span>
                      <span style={{ color: 'var(--primary)' }}>
                        {formatInr(preview.netPayablePaise)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </form>
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Date / Client</th>
                <th>POS / Supply</th>
                <th className="num">Taxable</th>
                <th className="num">GST</th>
                <th className="num">Gross</th>
                <th className="num">TDS Credit</th>
                <th className="num">Net Payable</th>
                <th className="num">Balance</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {invoices
                .filter((inv) => {
                  if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
                  if (searchQuery.trim()) {
                    const q = searchQuery.trim().toLowerCase();
                    return (
                      inv.invoice_number.toLowerCase().includes(q) ||
                      inv.client_name.toLowerCase().includes(q)
                    );
                  }
                  return true;
                })
                .map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td>
                    <strong>{inv.invoice_number}</strong>
                    <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                      {inv.financial_year}
                    </div>
                  </td>
                  <td>
                    <div>{inv.client_name}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                      {inv.invoice_date}
                    </div>
                  </td>
                  <td>
                    <div>{inv.place_of_supply_state_name}</div>
                    <span className="badge badge-gray">{inv.supply_type || '-'}</span>
                  </td>
                  <td className="num">{formatInr(inv.taxable_value_paise)}</td>
                  <td className="num">{formatInr(inv.gst_amount_paise)}</td>
                  <td className="num">
                    <strong>{formatInr(inv.gross_invoice_amount_paise)}</strong>
                  </td>
                  <td className="num" style={{ color: 'var(--warning)' }}>
                    {formatInr(inv.tds_credit_receivable_paise)}
                    {inv.tds_section && (
                      <div style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>
                        {inv.tds_section}
                      </div>
                    )}
                  </td>
                  <td className="num">
                    <strong>{formatInr(inv.net_payable_paise)}</strong>
                  </td>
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
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {onOpenInvoice && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOpenInvoice(inv.id)}
                          title="Inspect invoice details"
                        >
                          <Eye size={12} /> View
                        </button>
                      )}
                      {inv.status !== 'PAID' && inv.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openPaymentModal(inv)}
                        >
                          <IndianRupee size={12} /> Pay
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          void openAuthenticatedPdf(
                            `/businesses/${businessId}/invoices/${inv.id}/pdf`
                          ).catch((err) => setMsg({ type: 'error', text: err.message }))
                        }
                      >
                        <FileDown size={12} /> PDF
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {payInvoice && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <div className="card-header">
              <h3 className="card-title">Record Payment for {payInvoice.invoice_number}</h3>
              <button className="btn btn-sm" type="button" onClick={() => setPayInvoice(null)}>
                Close
              </button>
            </div>
            <form onSubmit={submitPayment}>
              <div className="grid-2">
                <div className="field">
                  <label>Cash Amount Received (INR)</label>
                  <input
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Payment Date</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Receiving Bank Account</label>
                  <select value={payBankId} onChange={(e) => setPayBankId(e.target.value)}>
                    <option value="">-- Select Bank --</option>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bank_name} ({b.masked_account_number})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Payment Mode</label>
                  <select value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="IMPS">IMPS</option>
                    <option value="UPI">UPI</option>
                    <option value="WIRE">Wire</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label>UTR / Reference Number</label>
                <input value={payRef} onChange={(e) => setPayRef(e.target.value)} />
              </div>
              <button className="btn btn-primary" type="submit">
                Allocate Payment
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
