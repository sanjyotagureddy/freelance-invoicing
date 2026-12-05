import React, { useEffect, useState } from 'react';
import {
  Calculator,
  CurrencyInr,
  Eye,
  FilePdf,
  FileText,
  MagnifyingGlass,
  Plus,
  PlusCircle,
  Trash,
  X,
} from '@phosphor-icons/react';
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
import { Alert } from './ui/alert';
import { Badge, type BadgeVariant } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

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

const statusBadge = (status: string): BadgeVariant => {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'CANCELLED') return 'danger';
  return 'info';
};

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
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);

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
    void loadInvoices();
    setShowBuilder(false);
    setPreview(null);
  }, [businessId]);

  useEffect(() => {
    if (refreshTrigger) {
      void loadInvoices();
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
  }, [clients, clientId]);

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
    setBusyPreview(true);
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
    } finally {
      setBusyPreview(false);
    }
  };

  const createInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusyCreate(true);
    try {
      await apiRequest(`/businesses/${businessId}/invoices`, {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setShowBuilder(false);
      setPreview(null);
      setMsg({ type: 'success', text: 'Invoice created and GST/TDS ledgers updated.' });
      await loadInvoices();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyCreate(false);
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
      await loadInvoices();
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

  const filteredInvoices = invoices.filter((inv) => {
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

  return (
    <div className="space-y-5">
      {msg && (
        <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>
      )}

      {/* Summary Strip */}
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

      {/* Split-view Invoice Engine Builder */}
      {showBuilder && (
        <Card className="border-indigo-200 dark:border-indigo-900/70">
          <CardHeader className="flex-row items-center justify-between gap-3 border-b border-[var(--border-default)] pb-4">
            <div>
              <CardTitle>Invoice Calculation Engine &amp; Builder</CardTitle>
              <CardDescription>
                Exact integer-paise GST place-of-supply &amp; TDS section engine
              </CardDescription>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setShowBuilder(false)}>
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Close Builder</span>
            </Button>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={createInvoice} className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Left 8 Columns: Inputs & Lines */}
              <div className="xl:col-span-8 space-y-5">
                {/* Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div>
                    <Label htmlFor="inv-client">Client</Label>
                    <Select
                      id="inv-client"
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
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="inv-date">Invoice Date</Label>
                    <Input
                      id="inv-date"
                      type="date"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="inv-due-date">Due Date (Optional)</Label>
                    <Input
                      id="inv-due-date"
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="inv-pos">Place of Supply</Label>
                    <Select
                      id="inv-pos"
                      value={posStateCode}
                      onChange={(e) => setPosStateCode(e.target.value)}
                    >
                      {INDIAN_STATES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} - {s.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div>
                    <Label htmlFor="inv-pricing">Pricing Mode</Label>
                    <Select
                      id="inv-pricing"
                      value={pricingMode}
                      onChange={(e) => setPricingMode(e.target.value as PricingMode)}
                    >
                      <option value="EXCLUSIVE">Exclusive GST</option>
                      <option value="INCLUSIVE">Inclusive GST</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="inv-rounding">Rounding</Label>
                    <Select
                      id="inv-rounding"
                      value={roundingMode}
                      onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
                    >
                      <option value="NEAREST_RUPEE">Nearest ₹</option>
                      <option value="UP_RUPEE">Up ₹</option>
                      <option value="DOWN_RUPEE">Down ₹</option>
                      <option value="NONE">Exact</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="inv-bank">Bank Account for PDF</Label>
                    <Select
                      id="inv-bank"
                      value={bankAccountId}
                      onChange={(e) => setBankAccountId(e.target.value)}
                    >
                      <option value="">Client Preferred / Default</option>
                      {bankAccounts
                        .filter((b) => b.is_active === 1)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bank_name} ({b.masked_account_number})
                          </option>
                        ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="inv-template">PDF Template</Label>
                    <Select
                      id="inv-template"
                      value={templateId}
                      onChange={(e) => setTemplateId(e.target.value)}
                    >
                      <option value="">Default Template</option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <Label htmlFor="inv-discount-type">Invoice-Level Discount</Label>
                    <div className="flex gap-2">
                      <Select
                        id="inv-discount-type"
                        value={discountType}
                        onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                      >
                        <option value="NONE">None</option>
                        <option value="PERCENTAGE">Percentage (%)</option>
                        <option value="FIXED">Fixed (INR)</option>
                      </Select>
                      {discountType !== 'NONE' && (
                        <Input
                          aria-label="Discount Value"
                          value={discountInput}
                          onChange={(e) => setDiscountInput(e.target.value)}
                          placeholder={discountType === 'PERCENTAGE' ? '10' : '1000'}
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Line Items */}
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Line Items ({lines.length})
                    </h4>
                    <Button
                      size="sm"
                      variant="outline"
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
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add Line</span>
                    </Button>
                  </div>

                  <div className="space-y-2.5">
                    {lines.map((line, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5"
                      >
                        <div className="lg:col-span-2">
                          <Select
                            aria-label={`Line ${idx + 1} Service Preset`}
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
                                        gstRateId: srv?.gst_rate_id
                                          ? String(srv.gst_rate_id)
                                          : item.gstRateId,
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
                          </Select>
                        </div>
                        <div className="lg:col-span-3">
                          <Input
                            aria-label={`Line ${idx + 1} Description`}
                            placeholder="Description"
                            value={line.description}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, description: e.target.value } : it
                                )
                              )
                            }
                            required
                          />
                        </div>
                        <div className="lg:col-span-1">
                          <Input
                            aria-label={`Line ${idx + 1} SAC`}
                            placeholder="SAC"
                            value={line.sacCode}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, sacCode: e.target.value } : it
                                )
                              )
                            }
                          />
                        </div>
                        <div className="lg:col-span-1">
                          <Input
                            aria-label={`Line ${idx + 1} Quantity`}
                            placeholder="Qty"
                            value={line.qty}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, qty: e.target.value } : it
                                )
                              )
                            }
                          />
                        </div>
                        <div className="lg:col-span-2">
                          <Input
                            aria-label={`Line ${idx + 1} Unit Price INR`}
                            placeholder="Price INR"
                            value={line.unitPrice}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, unitPrice: e.target.value } : it
                                )
                              )
                            }
                          />
                        </div>
                        <div className="lg:col-span-1">
                          <Input
                            aria-label={`Line ${idx + 1} Discount INR`}
                            placeholder="Disc"
                            value={line.discount}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, discount: e.target.value } : it
                                )
                              )
                            }
                          />
                        </div>
                        <div className="lg:col-span-2 flex items-center gap-1.5">
                          <Select
                            aria-label={`Line ${idx + 1} GST Rate`}
                            value={line.gstRateId}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, gstRateId: e.target.value } : it
                                )
                              )
                            }
                          >
                            <option value="">Default Rate</option>
                            {gstRates.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </Select>
                          {lines.length > 1 && (
                            <Button
                              size="icon"
                              variant="danger"
                              aria-label={`Remove line ${idx + 1}`}
                              onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audited Overrides */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/30 p-4 space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Supply Type Override (Audited)
                    </h4>
                    <div className="space-y-2.5">
                      <div>
                        <Label htmlFor="supply-override">Override Supply Type</Label>
                        <Select
                          id="supply-override"
                          value={supplyOverride}
                          onChange={(e) => setSupplyOverride(e.target.value)}
                        >
                          <option value="">Auto-Determine from POS</option>
                          <option value="INTRA_STATE">Force Intra-State (CGST+SGST)</option>
                          <option value="INTER_STATE">Force Inter-State (IGST)</option>
                          <option value="EXEMPT">Exempt</option>
                          <option value="ZERO_RATED">Zero-Rated</option>
                          <option value="NON_GST">Non-GST</option>
                        </Select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label htmlFor="supply-auth">Authorized By</Label>
                          <Input
                            id="supply-auth"
                            value={supplyAuthBy}
                            onChange={(e) => setSupplyAuthBy(e.target.value)}
                            placeholder="Approver name"
                            disabled={!supplyOverride}
                          />
                        </div>
                        <div>
                          <Label htmlFor="supply-reason">Override Reason</Label>
                          <Input
                            id="supply-reason"
                            value={supplyReason}
                            onChange={(e) => setSupplyReason(e.target.value)}
                            placeholder="Audit note"
                            disabled={!supplyOverride}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/30 p-4 space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Invoice TDS Configuration &amp; Override
                    </h4>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <Label htmlFor="inv-tds-rule">TDS Rule</Label>
                        <Select
                          id="inv-tds-rule"
                          value={tdsRuleId}
                          onChange={(e) => setTdsRuleId(e.target.value)}
                        >
                          <option value="">Client / Default</option>
                          {tdsRules
                            .filter((r) => r.is_active === 1)
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.section} ({formatBps(r.rate_bps)})
                              </option>
                            ))}
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="inv-tds-mode">Deduction Mode</Label>
                        <Select
                          id="inv-tds-mode"
                          value={tdsMode}
                          onChange={(e) => setTdsMode(e.target.value)}
                        >
                          <option value="">Rule Default</option>
                          <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                          <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                          <option value="CUSTOM_BASE">Custom Base</option>
                          <option value="NO_TDS">No TDS</option>
                        </Select>
                      </div>
                    </div>

                    {tdsMode === 'CUSTOM_BASE' ? (
                      <div>
                        <Label htmlFor="inv-tds-custom">Custom TDS Base (INR)</Label>
                        <Input
                          id="inv-tds-custom"
                          value={tdsCustomBase}
                          onChange={(e) => setTdsCustomBase(e.target.value)}
                          placeholder="e.g. 25000"
                        />
                      </div>
                    ) : (
                      <div>
                        <Label htmlFor="inv-tds-rate">Override Rate % (Optional)</Label>
                        <Input
                          id="inv-tds-rate"
                          value={tdsRateOverridePct}
                          onChange={(e) => {
                            setTdsRateOverridePct(e.target.value);
                            setTdsIsOverridden(Boolean(e.target.value.trim()));
                          }}
                          placeholder="Optional %"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap gap-3 text-xs text-[var(--text-secondary)]">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={enforceThreshold}
                          onChange={(e) => setEnforceThreshold(e.target.checked)}
                        />
                        <span>Enforce Threshold Gate</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={tdsIsOverridden}
                          onChange={(e) => setTdsIsOverridden(e.target.checked)}
                        />
                        <span>Audited TDS Override</span>
                      </label>
                    </div>

                    {tdsIsOverridden && (
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          placeholder="Authorized By"
                          aria-label="TDS Authorized By"
                          value={tdsAuthBy}
                          onChange={(e) => setTdsAuthBy(e.target.value)}
                        />
                        <Input
                          placeholder="Override Reason"
                          aria-label="TDS Override Reason"
                          value={tdsReason}
                          onChange={(e) => setTdsReason(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right 4 Columns: Sticky Financial Breakdown & Actions */}
              <div className="xl:col-span-4 xl:sticky xl:top-4 space-y-4">
                <div className="summary-box space-y-3">
                  <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      9-Step Live Breakdown
                    </span>
                    {preview && <Badge variant="info">{preview.supplyType}</Badge>}
                  </div>

                  {!preview ? (
                    <div className="py-6 text-center text-xs text-[var(--text-secondary)] space-y-2">
                      <Calculator
                        className="h-7 w-7 mx-auto text-[var(--accent-primary)]"
                        weight="duotone"
                        aria-hidden="true"
                      />
                      <p>
                        Click <strong>Calculate Preview</strong> to run exact paise GST &amp; TDS
                        computation before issuing.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1 text-xs">
                      <div className="summary-row">
                        <span className="text-[var(--text-secondary)]">1. Service Value</span>
                        <strong className="tabular-nums">{formatInr(preview.serviceValuePaise)}</strong>
                      </div>
                      <div className="summary-row">
                        <span className="text-[var(--text-secondary)]">2. Discount</span>
                        <span className="tabular-nums">-{formatInr(preview.discountPaise)}</span>
                      </div>
                      <div className="summary-row">
                        <span className="text-[var(--text-secondary)]">3. Taxable Value</span>
                        <strong className="tabular-nums">{formatInr(preview.taxableValuePaise)}</strong>
                      </div>
                      <div className="summary-row">
                        <span className="text-[var(--text-secondary)]">
                          4. GST {preview.isSupplyTypeOverridden ? '(Overridden)' : ''}
                        </span>
                        <span className="tabular-nums text-right">
                          {preview.supplyType === 'INTRA_STATE'
                            ? `CGST ${formatInr(preview.cgstPaise)} + SGST ${formatInr(preview.sgstPaise)}`
                            : preview.supplyType === 'INTER_STATE'
                              ? `IGST ${formatInr(preview.igstPaise)}`
                              : formatInr(preview.gstAmountPaise)}
                        </span>
                      </div>
                      {preview.roundingAdjustmentPaise !== 0 && (
                        <div className="summary-row">
                          <span className="text-[var(--text-secondary)]">Rounding Adj.</span>
                          <span className="tabular-nums">
                            {formatInr(preview.roundingAdjustmentPaise)}
                          </span>
                        </div>
                      )}
                      <div className="summary-row">
                        <span className="text-[var(--text-secondary)]">5. Gross Invoice</span>
                        <strong className="tabular-nums">
                          {formatInr(preview.grossInvoiceAmountPaise)}
                        </strong>
                      </div>
                      <div className="summary-row">
                        <span className="text-[var(--text-secondary)]">
                          6. TDS ({preview.tds.tdsSection || 'None'} @ {bpsToInput(preview.tds.rateBps)}%)
                        </span>
                        <span className="tabular-nums text-[var(--status-warning)] font-medium">
                          -{formatInr(preview.tdsDeductionPaise)}
                        </span>
                      </div>
                      <div className="summary-row">
                        <span className="text-[var(--text-secondary)]">7. TDS Receivable</span>
                        <span className="tabular-nums">
                          {formatInr(preview.tdsCreditReceivablePaise)}
                        </span>
                      </div>
                      <div className="summary-row total">
                        <span>Net Client Payable</span>
                        <span className="tabular-nums text-[var(--accent-primary)]">
                          {formatInr(preview.netPayablePaise)}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      onClick={runPreview}
                      disabled={busyPreview || !clientId}
                    >
                      <Calculator className="h-4 w-4" aria-hidden="true" />
                      <span>{busyPreview ? 'Calculating...' : 'Calculate Preview'}</span>
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      className="w-full"
                      disabled={busyCreate || !clientId}
                    >
                      <PlusCircle className="h-4 w-4" aria-hidden="true" />
                      <span>{busyCreate ? 'Creating...' : 'Create & Issue Invoice'}</span>
                    </Button>
                  </div>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Invoices List Card */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <CardTitle>Invoices ({filteredInvoices.length})</CardTitle>
              <CardDescription>Issued tax invoices, TDS credits &amp; payment allocation</CardDescription>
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
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <Select
              aria-label="Filter invoices by status"
              className="w-40 h-8 text-xs py-1"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="ISSUED">Issued</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="PAID">Paid</option>
              <option value="DRAFT">Draft</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </div>
          <Button variant="primary" size="sm" onClick={() => setShowBuilder(!showBuilder)}>
            {showBuilder ? <X className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
            <span>{showBuilder ? 'Close Builder' : 'New Invoice'}</span>
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          {filteredInvoices.length === 0 ? (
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
                  <Button size="sm" variant="primary" onClick={() => setShowBuilder(true)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>New Invoice</span>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Date / Client</TableHead>
                  <TableHead>POS / Supply</TableHead>
                  <TableHead className="text-right">Taxable</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Gross</TableHead>
                  <TableHead className="text-right">TDS Credit</TableHead>
                  <TableHead className="text-right">Net Payable</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Actions</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {filteredInvoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell>
                      <strong className="text-[var(--accent-primary)]">{inv.invoice_number}</strong>
                      <div className="text-[11px] text-[var(--text-muted)]">{inv.financial_year}</div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{inv.client_name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {inv.invoice_date}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-xs">{inv.place_of_supply_state_name}</div>
                      <Badge variant="neutral" className="mt-0.5">
                        {inv.supply_type || '-'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(inv.taxable_value_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(inv.gst_amount_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {formatInr(inv.gross_invoice_amount_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-[var(--status-warning)]">
                      {formatInr(inv.tds_credit_receivable_paise)}
                      {inv.tds_section && (
                        <div className="text-[11px] text-[var(--text-muted)]">{inv.tds_section}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {formatInr(inv.net_payable_paise)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatInr(inv.remaining_balance_paise)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadge(inv.status)}>{inv.status}</Badge>
                    </TableCell>
                    <TableCell>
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
                        {inv.status !== 'PAID' && inv.status !== 'CANCELLED' && (
                          <Button size="sm" variant="outline" onClick={() => openPaymentModal(inv)}>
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
                            ).catch((err) => setMsg({ type: 'error', text: err.message }))
                          }
                        >
                          <FilePdf className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>PDF</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Payment Allocation Dialog */}
      <Dialog
        open={Boolean(payInvoice)}
        onOpenChange={(open) => {
          if (!open) setPayInvoice(null);
        }}
        labelledBy="pay-modal-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="pay-modal-title"
          title={payInvoice ? `Record Payment for ${payInvoice.invoice_number}` : 'Record Payment'}
          subtitle={payInvoice ? `Client: ${payInvoice.client_name}` : undefined}
          onClose={() => setPayInvoice(null)}
        />
        <form onSubmit={submitPayment}>
          <DialogBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="pay-amount">Cash Amount Received (INR)</Label>
                <Input
                  id="pay-amount"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="pay-date">Payment Date</Label>
                <Input
                  id="pay-date"
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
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
                  onChange={(e) => setPayBankId(e.target.value)}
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
                  onChange={(e) => setPayMode(e.target.value)}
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
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. UTR1234567890"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayInvoice(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Allocate Payment
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};
