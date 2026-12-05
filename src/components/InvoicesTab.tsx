import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  CalendarBlank,
  CurrencyInr,
  Eye,
  FilePdf,
  FileText,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  PlusCircle,
  Trash,
} from '@phosphor-icons/react';
import { paiseToIndianWords } from '../../shared/amountInWords';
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
import { TenantServicesModal } from './TenantServicesModal';
import { Badge, type BadgeVariant } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select, Textarea } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

interface InvoiceSummaryRow {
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
  businessName?: string;
  clients: Client[];
  services: ServiceItem[];
  gstRates: GstRate[];
  tdsRules: TdsRule[];
  bankAccounts: BankAccountPublic[];
  templates: InvoiceTemplate[];
  onRefresh: () => void;
  onOpenInvoice?: (invoiceId: number) => void;
  refreshTrigger?: number;
  reviseRequest?: { invoiceId: number; nonce: number } | null;
}

const statusBadge = (status: string): BadgeVariant => {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'amber';
  if (status === 'CANCELLED') return 'danger';
  return 'info';
};

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function computeMonthPeriod(startMonthYm: string, months: number): {
  from: string;
  to: string;
  label: string;
} {
  const [yStr, mStr] = startMonthYm.split('-');
  const startYear = Number(yStr) || new Date().getFullYear();
  const startMonth = Number(mStr) || new Date().getMonth() + 1;
  const from = `${String(startYear).padStart(4, '0')}-${String(startMonth).padStart(2, '0')}-01`;

  const totalIdx = startYear * 12 + (startMonth - 1) + (Math.max(1, months) - 1);
  const endYear = Math.floor(totalIdx / 12);
  const endMonth = (totalIdx % 12) + 1;
  const lastDay = new Date(endYear, endMonth, 0).getDate();
  const to = `${String(endYear).padStart(4, '0')}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const startLabel = `${MONTH_NAMES[startMonth - 1]} ${startYear}`;
  const endLabel = `${MONTH_NAMES[endMonth - 1]} ${endYear}`;
  const label =
    months === 1 ? `${startLabel} (1 Month)` : `${startLabel} - ${endLabel} (${months} Months)`;
  return { from, to, label };
}

export const InvoicesTab: React.FC<Props> = ({
  businessId,
  businessName,
  clients,
  services,
  gstRates,
  tdsRules,
  bankAccounts,
  templates,
  onRefresh,
  onOpenInvoice,
  refreshTrigger,
  reviseRequest,
}) => {
  const [invoices, setInvoices] = useState<InvoiceSummaryRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showBuilder, setShowBuilder] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<{
    id: number;
    invoice_number: string;
    revision_number: number;
    status: string;
    digitally_signed: number;
  } | null>(null);
  const [revisionReason, setRevisionReason] = useState('');
  const [showRatesModal, setShowRatesModal] = useState(false);
  const [savingDefaultLineIdx, setSavingDefaultLineIdx] = useState<number | null>(null);

  // Builder state
  const [clientId, setClientId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [durationMode, setDurationMode] = useState<'MONTHS' | 'CUSTOM_DATES' | 'ONE_TIME'>('MONTHS');
  const [startMonth, setStartMonth] = useState(new Date().toISOString().slice(0, 7));
  const [durationMonths, setDurationMonths] = useState('1');
  const [customFromDate, setCustomFromDate] = useState('');
  const [customToDate, setCustomToDate] = useState('');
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
  const [notes, setNotes] = useState('');
  const [digitallySign, setDigitallySign] = useState(false);

  const [lines, setLines] = useState<LineDraft[]>([
    {
      serviceId: '',
      description: 'Consultant Charges',
      sacCode: '998314',
      qty: '1',
      unitPrice: '25000',
      discount: '0',
      gstRateId: '',
    },
  ]);

  useEffect(() => {
    if (!showBuilder || editingInvoice || services.length === 0) return;
    const defaultConsultant =
      services.find((s) => s.name.toLowerCase() === 'consultant charges' && s.is_active === 1) ||
      services.find((s) => s.is_active === 1);
    if (!defaultConsultant) return;
    setLines((prev) => {
      if (prev.length === 1 && !prev[0].serviceId && prev[0].description === 'Consultant Charges') {
        return [
          {
            ...prev[0],
            serviceId: String(defaultConsultant.id),
            description: defaultConsultant.name,
            sacCode: defaultConsultant.sac_code || prev[0].sacCode,
            unitPrice: paiseToInput(defaultConsultant.default_unit_price_paise),
            gstRateId: defaultConsultant.gst_rate_id
              ? String(defaultConsultant.gst_rate_id)
              : prev[0].gstRateId,
          },
        ];
      }
      return prev;
    });
  }, [showBuilder, services]);

  const [preview, setPreview] = useState<any>(null);
  const [previewStatus, setPreviewStatus] = useState<
    'idle' | 'calculating' | 'stale' | 'ready' | 'error'
  >('idle');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewSeqRef = useRef(0);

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
    setEditingInvoice(null);
    setPreview(null);
  }, [businessId]);

  useEffect(() => {
    if (refreshTrigger) {
      void loadInvoices();
    }
  }, [refreshTrigger]);

  useEffect(() => {
    if (reviseRequest?.invoiceId) {
      void startModifyInvoice(reviseRequest.invoiceId);
    }
  }, [reviseRequest?.nonce]);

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

  const computedDurationMonths = Math.min(60, Math.max(1, Math.trunc(Number(durationMonths) || 1)));
  const resolvedPeriod =
    durationMode === 'MONTHS'
      ? {
          ...computeMonthPeriod(startMonth, computedDurationMonths),
          months: computedDurationMonths,
        }
      : durationMode === 'CUSTOM_DATES'
        ? {
            from: customFromDate || null,
            to: customToDate || null,
            label:
              customFromDate && customToDate
                ? `${customFromDate} to ${customToDate}`
                : customFromDate || customToDate || null,
            months: null,
          }
        : { from: null, to: null, label: null, months: null };

  const buildPayload = () => ({
    clientId: Number(clientId),
    templateId: templateId ? Number(templateId) : null,
    bankAccountId: bankAccountId ? Number(bankAccountId) : null,
    invoiceDate,
    dueDate: dueDate || null,
    billingPeriodFrom: resolvedPeriod.from,
    billingPeriodTo: resolvedPeriod.to,
    durationMonths: resolvedPeriod.months,
    billingPeriodLabel: resolvedPeriod.label,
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
    notes: notes.trim() || null,
    digitallySign,
  });

  const previewPayloadStr =
    showBuilder && clientId && lines.length > 0 ? JSON.stringify(buildPayload()) : '';

  useEffect(() => {
    if (!showBuilder || !clientId || lines.length === 0 || !previewPayloadStr) {
      return;
    }
    setPreviewStatus((prev) => (prev === 'ready' ? 'stale' : 'calculating'));
    const seq = ++previewSeqRef.current;
    const timer = window.setTimeout(async () => {
      setPreviewStatus('calculating');
      try {
        const res = await apiRequest<{ calculation: any }>(
          `/businesses/${businessId}/invoices/preview`,
          {
            method: 'POST',
            body: previewPayloadStr,
          }
        );
        if (previewSeqRef.current !== seq) return;
        setPreview(res.calculation);
        setPreviewError(null);
        setPreviewStatus('ready');
      } catch (err: any) {
        if (previewSeqRef.current !== seq) return;
        setPreviewError(err?.message || 'Unable to compute preview');
        setPreviewStatus('error');
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [businessId, showBuilder, clientId, lines.length, previewPayloadStr]);

  const runPreview = async () => {
    if (!clientId) return;
    setMsg(null);
    setBusyPreview(true);
    setPreviewStatus('calculating');
    const seq = ++previewSeqRef.current;
    try {
      const res = await apiRequest<{ calculation: any }>(
        `/businesses/${businessId}/invoices/preview`,
        {
          method: 'POST',
          body: JSON.stringify(buildPayload()),
        }
      );
      if (previewSeqRef.current !== seq) return;
      setPreview(res.calculation);
      setPreviewError(null);
      setPreviewStatus('ready');
    } catch (err: any) {
      if (previewSeqRef.current !== seq) return;
      setPreviewError(err?.message || 'Unable to compute preview');
      setPreviewStatus('error');
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyPreview(false);
    }
  };

  const openNewBuilder = () => {
    setEditingInvoice(null);
    setRevisionReason('');
    setMsg(null);
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setDueDate('');
    setDurationMode('MONTHS');
    setStartMonth(new Date().toISOString().slice(0, 7));
    setDurationMonths('1');
    setCustomFromDate('');
    setCustomToDate('');
    setPricingMode('EXCLUSIVE');
    setRoundingMode('NEAREST_RUPEE');
    setDiscountType('NONE');
    setDiscountInput('0');
    setSupplyOverride('');
    setSupplyAuthBy('');
    setSupplyReason('');
    setTdsRuleId('');
    setTdsMode('');
    setTdsCustomBase('');
    setTdsRateOverridePct('');
    setTdsIsOverridden(false);
    setTdsAuthBy('');
    setTdsReason('');
    setEnforceThreshold(false);
    setNotes('');
    setDigitallySign(false);
    setLines([
      {
        serviceId: '',
        description: 'Consultant Charges',
        sacCode: '998314',
        qty: '1',
        unitPrice: '25000',
        discount: '0',
        gstRateId: '',
      },
    ]);
    setPreview(null);
    setShowBuilder(true);
  };

  const startModifyInvoice = async (invoiceId: number) => {
    setMsg(null);
    try {
      const detail = await apiRequest<{
        invoice: any;
        items: any[];
        taxDetails: any;
        tdsDetails: any;
      }>(`/businesses/${businessId}/invoices/${invoiceId}`);
      const inv = detail.invoice;
      if (inv.status === 'CANCELLED') {
        setMsg({ type: 'error', text: 'Cancelled invoices cannot be modified.' });
        return;
      }

      setEditingInvoice({
        id: inv.id,
        invoice_number: inv.invoice_number,
        revision_number: Number(inv.revision_number || 0),
        status: inv.status,
        digitally_signed: Number(inv.digitally_signed || 0),
      });
      setRevisionReason('');
      setClientId(String(inv.client_id));
      setTemplateId(inv.template_id ? String(inv.template_id) : '');
      setBankAccountId(inv.bank_account_id ? String(inv.bank_account_id) : '');
      setInvoiceDate(inv.invoice_date);
      setDueDate(inv.due_date || '');

      if (inv.duration_months && inv.billing_period_from) {
        setDurationMode('MONTHS');
        setStartMonth(String(inv.billing_period_from).slice(0, 7));
        setDurationMonths(String(inv.duration_months));
        setCustomFromDate('');
        setCustomToDate('');
      } else if (inv.billing_period_from || inv.billing_period_to) {
        setDurationMode('CUSTOM_DATES');
        setCustomFromDate(inv.billing_period_from || '');
        setCustomToDate(inv.billing_period_to || '');
      } else {
        setDurationMode('ONE_TIME');
        setCustomFromDate('');
        setCustomToDate('');
      }

      setPosStateCode(inv.place_of_supply_state_code || '');
      const tax = detail.taxDetails;
      if (tax?.is_supply_type_overridden === 1) {
        setSupplyOverride(tax.supply_type || '');
        setSupplyAuthBy(tax.authorized_by || '');
        setSupplyReason(tax.override_reason || '');
      } else {
        setSupplyOverride('');
        setSupplyAuthBy('');
        setSupplyReason('');
      }

      setPricingMode(inv.pricing_mode || 'EXCLUSIVE');
      setRoundingMode(inv.rounding_mode || 'NEAREST_RUPEE');
      setDiscountType(inv.discount_type || 'NONE');
      setDiscountInput(
        inv.discount_type === 'PERCENTAGE'
          ? bpsToInput(inv.discount_value)
          : inv.discount_type === 'FIXED'
            ? paiseToInput(inv.discount_value)
            : '0'
      );

      const loadedLines: LineDraft[] = (detail.items || []).map((it: any) => ({
        serviceId: it.service_id ? String(it.service_id) : '',
        description: it.description || '',
        sacCode: it.sac_code || '',
        qty: String(Number((it.quantity_milli / 1000).toFixed(3))),
        unitPrice: paiseToInput(it.unit_price_paise),
        discount: paiseToInput(it.discount_paise || 0),
        gstRateId: it.gst_rate_id ? String(it.gst_rate_id) : '',
      }));
      setLines(
        loadedLines.length > 0
          ? loadedLines
          : [
              {
                serviceId: '',
                description: 'Consultant Charges',
                sacCode: '998314',
                qty: '1',
                unitPrice: '25000',
                discount: '0',
                gstRateId: '',
              },
            ]
      );

      const tds = detail.tdsDetails;
      setTdsRuleId(tds?.tds_rule_id ? String(tds.tds_rule_id) : '');
      setTdsMode(tds?.deduction_mode || '');
      setTdsCustomBase(tds?.custom_base_paise ? paiseToInput(tds.custom_base_paise) : '');
      setTdsIsOverridden(tds?.is_overridden === 1);
      setTdsRateOverridePct(tds?.is_overridden === 1 ? bpsToInput(tds.rate_bps) : '');
      setTdsAuthBy(tds?.authorized_by || '');
      setTdsReason(tds?.override_reason || '');
      setEnforceThreshold(false);
      setNotes(inv.notes || '');
      setDigitallySign(inv.digitally_signed === 1);
      setPreview(null);
      setShowBuilder(true);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const createInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusyCreate(true);
    try {
      if (editingInvoice) {
        const nextRev = editingInvoice.revision_number + 1;
        await apiRequest(`/businesses/${businessId}/invoices/${editingInvoice.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            ...buildPayload(),
            status: editingInvoice.status === 'DRAFT' ? 'DRAFT' : 'ISSUED',
            revisionReason: revisionReason.trim() || `Modified invoice (Rev ${nextRev})`,
          }),
        });
        setShowBuilder(false);
        setEditingInvoice(null);
        setRevisionReason('');
        setPreview(null);
        setMsg({
          type: 'success',
          text: `Saved Revision Rev ${nextRev} for ${editingInvoice.invoice_number} and updated GST/TDS ledgers.`,
        });
      } else {
        await apiRequest(`/businesses/${businessId}/invoices`, {
          method: 'POST',
          body: JSON.stringify(buildPayload()),
        });
        setShowBuilder(false);
        setPreview(null);
        setNotes('');
        setDigitallySign(false);
        setMsg({ type: 'success', text: 'Invoice created and GST/TDS ledgers updated.' });
      }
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
    <div className="space-y-6">
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}

      {showBuilder ? (
        /* =================================================================
           FOCUSED ROOMY INVOICE BUILDER MODE
           ================================================================= */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                {editingInvoice
                  ? `Modify Invoice ${editingInvoice.invoice_number} (Creates Rev ${editingInvoice.revision_number + 1})`
                  : 'New Tax Invoice'}
              </h1>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {editingInvoice
                  ? 'Prior revision is archived automatically in revision history; cancelled invoices cannot be modified.'
                  : 'Configure billing duration, GST place-of-supply, line items, and TDS settings'}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowBuilder(false);
                setEditingInvoice(null);
                setRevisionReason('');
              }}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Invoices List</span>
            </Button>
          </div>

          <form
            onSubmit={createInvoice}
            className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start"
          >
            {/* Left 8 Columns: Structured Sections */}
            <div className="xl:col-span-8 space-y-6">
              {/* Section 1: Client, Schedule & Billing Period */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <CalendarBlank
                      className="h-4 w-4 text-[var(--accent-primary)]"
                      weight="duotone"
                      aria-hidden="true"
                    />
                    <span>1. Client, Dates &amp; Billing Period</span>
                  </CardTitle>
                  <CardDescription>
                    Select the recipient client, invoice date, place of supply, and billing duration in months
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                      <Label htmlFor="inv-pos">Place of Supply (GST State)</Label>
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

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                      <Label htmlFor="inv-due-date">Payment Due Date (Optional)</Label>
                      <Input
                        id="inv-due-date"
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Single Clean Billing Duration & Period Box */}
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        Billing Duration &amp; Period
                      </span>
                      {resolvedPeriod.label && (
                        <Badge variant="info">
                          {resolvedPeriod.label}
                          {resolvedPeriod.from && resolvedPeriod.to
                            ? ` • ${resolvedPeriod.from} to ${resolvedPeriod.to}`
                            : ''}
                        </Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="inv-dur-mode">Duration Type</Label>
                        <Select
                          id="inv-dur-mode"
                          value={durationMode}
                          onChange={(e) =>
                            setDurationMode(e.target.value as 'MONTHS' | 'CUSTOM_DATES' | 'ONE_TIME')
                          }
                        >
                          <option value="MONTHS">Monthly / Fixed Months</option>
                          <option value="CUSTOM_DATES">Custom Date Range</option>
                          <option value="ONE_TIME">One-Time / Milestone</option>
                        </Select>
                      </div>

                      {durationMode === 'MONTHS' && (
                        <div>
                          <Label htmlFor="inv-start-month">Start Month</Label>
                          <Input
                            id="inv-start-month"
                            type="month"
                            value={startMonth}
                            onChange={(e) => setStartMonth(e.target.value)}
                            required
                          />
                        </div>
                      )}
                    </div>

                    {durationMode === 'MONTHS' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                        <div>
                          <Label htmlFor="inv-dur-months">Duration Preset</Label>
                          <Select
                            id="inv-dur-months"
                            value={
                              ['1', '2', '3', '6', '12'].includes(durationMonths)
                                ? durationMonths
                                : 'CUSTOM'
                            }
                            onChange={(e) => {
                              if (e.target.value !== 'CUSTOM') {
                                setDurationMonths(e.target.value);
                              }
                            }}
                          >
                            <option value="1">1 Month</option>
                            <option value="2">2 Months</option>
                            <option value="3">3 Months (Quarter)</option>
                            <option value="6">6 Months (Half-Year)</option>
                            <option value="12">12 Months (Annual)</option>
                            <option value="CUSTOM">Other Months...</option>
                          </Select>
                        </div>
                        <div>
                          <Label htmlFor="inv-months-num">Exact Months (1–60)</Label>
                          <Input
                            id="inv-months-num"
                            type="number"
                            min={1}
                            max={60}
                            value={durationMonths}
                            onChange={(e) => setDurationMonths(e.target.value)}
                          />
                        </div>
                        <div>
                          {computedDurationMonths > 1 && (
                            <Button
                              size="md"
                              variant="outline"
                              className="w-full"
                              title="Set all line item quantities to match selected months"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((l) => ({ ...l, qty: String(computedDurationMonths) }))
                                )
                              }
                            >
                              Sync Qty to {computedDurationMonths} Months
                            </Button>
                          )}
                        </div>
                      </div>
                    )}

                    {durationMode === 'CUSTOM_DATES' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <Label htmlFor="inv-period-from">Period From</Label>
                          <Input
                            id="inv-period-from"
                            type="date"
                            value={customFromDate}
                            onChange={(e) => setCustomFromDate(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label htmlFor="inv-period-to">Period To</Label>
                          <Input
                            id="inv-period-to"
                            type="date"
                            value={customToDate}
                            onChange={(e) => setCustomToDate(e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Section 2: Pricing, Remittance & Line Items */}
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3">
                  <div>
                    <CardTitle className="text-base">2. Line Items, Pricing &amp; Bank Details</CardTitle>
                    <CardDescription>
                      Add services or custom charges; quantities and unit prices support exact paise
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setShowRatesModal(true)}>
                      <CurrencyInr className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tenant Default Rates</span>
                    </Button>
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
                      <span>Add Line Item</span>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="inv-bank">Receiving Bank Account (for PDF)</Label>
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
                      <Label htmlFor="inv-template">Invoice PDF Template</Label>
                      <Select
                        id="inv-template"
                        value={templateId}
                        onChange={(e) => setTemplateId(e.target.value)}
                      >
                        <option value="">
                          Business Default (
                          {templates.find((t) => t.is_default === 1)?.name || 'Executive Clean'})
                        </option>
                        {templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.is_default === 1 ? ' (Default)' : ''}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                      <Label htmlFor="inv-rounding">Rounding Rule</Label>
                      <Select
                        id="inv-rounding"
                        value={roundingMode}
                        onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
                      >
                        <option value="NEAREST_RUPEE">Nearest Rupee (₹)</option>
                        <option value="UP_RUPEE">Round Up Rupee (₹)</option>
                        <option value="DOWN_RUPEE">Round Down Rupee (₹)</option>
                        <option value="NONE">Exact Paise (No Rounding)</option>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="inv-discount-type">Invoice-Level Discount</Label>
                      <div className="flex gap-2">
                        <Select
                          id="inv-discount-type"
                          value={discountType}
                          onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                        >
                          <option value="NONE">None</option>
                          <option value="PERCENTAGE">% Off</option>
                          <option value="FIXED">Fixed ₹</option>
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

                  {/* Spacious 2-Row Line Item Cards */}
                  <div className="space-y-3">
                    {lines.map((line, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[var(--text-secondary)]">
                            Line Item #{idx + 1}
                          </span>
                          {lines.length > 1 && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Remove</span>
                            </Button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                          <div className="md:col-span-4">
                            <Label htmlFor={`l-srv-${idx}`}>Service Preset</Label>
                            <Select
                              id={`l-srv-${idx}`}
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
                                  {s.name} ({formatInr(s.default_unit_price_paise)})
                                </option>
                              ))}
                            </Select>
                            {(() => {
                              const selectedSrv = services.find((s) => String(s.id) === line.serviceId);
                              const cleaned = line.unitPrice.replace(/,/g, '').trim();
                              const isValid = /^\d+(?:\.\d{1,2})?$/.test(cleaned);
                              if (!selectedSrv || !isValid) return null;
                              const nextPaise = parseRupeesToPaise(cleaned);
                              if (nextPaise === selectedSrv.default_unit_price_paise) return null;
                              return (
                                <button
                                  type="button"
                                  disabled={savingDefaultLineIdx === idx}
                                  className="mt-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                                  onClick={async () => {
                                    setSavingDefaultLineIdx(idx);
                                    setMsg(null);
                                    try {
                                      await apiRequest(
                                        `/businesses/${businessId}/services/${selectedSrv.id}`,
                                        {
                                          method: 'PUT',
                                          body: JSON.stringify({
                                            default_unit_price_paise: nextPaise,
                                          }),
                                        }
                                      );
                                      setMsg({
                                        type: 'success',
                                        text: `Saved ₹${cleaned} as default "${selectedSrv.name}" rate for this tenant.`,
                                      });
                                      onRefresh();
                                    } catch (err: any) {
                                      setMsg({ type: 'error', text: err.message });
                                    } finally {
                                      setSavingDefaultLineIdx(null);
                                    }
                                  }}
                                >
                                  {savingDefaultLineIdx === idx
                                    ? 'Saving default...'
                                    : `Save ₹${cleaned} as tenant default`}
                                </button>
                              );
                            })()}
                          </div>
                          <div className="md:col-span-5">
                            <Label htmlFor={`l-desc-${idx}`}>Description *</Label>
                            <Input
                              id={`l-desc-${idx}`}
                              placeholder="Service description"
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
                          <div className="md:col-span-3">
                            <Label htmlFor={`l-sac-${idx}`}>SAC Code</Label>
                            <Input
                              id={`l-sac-${idx}`}
                              placeholder="998314"
                              className="font-mono"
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
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
                          <div>
                            <Label htmlFor={`l-qty-${idx}`}>Quantity</Label>
                            <Input
                              id={`l-qty-${idx}`}
                              placeholder="1"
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
                          <div>
                            <Label htmlFor={`l-price-${idx}`}>Unit Price (₹)</Label>
                            <Input
                              id={`l-price-${idx}`}
                              placeholder="50000"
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
                          <div>
                            <Label htmlFor={`l-disc-${idx}`}>Line Discount (₹)</Label>
                            <Input
                              id={`l-disc-${idx}`}
                              placeholder="0"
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
                          <div>
                            <Label htmlFor={`l-gst-${idx}`}>GST Rate</Label>
                            <Select
                              id={`l-gst-${idx}`}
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
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Section 3: Audited Tax Overrides */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Card className="p-5 space-y-3.5">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Supply Type Override (Audited)
                    </h4>
                  </div>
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
                  <div className="grid grid-cols-2 gap-3">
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
                </Card>

                <Card className="p-5 space-y-3.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    Invoice TDS Configuration &amp; Override
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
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

                  <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)] pt-1">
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
                    <div className="grid grid-cols-2 gap-3">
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
                </Card>

                <Card className="p-4 space-y-2">
                  <Label htmlFor="inv-notes">
                    Additional Payment Terms / Invoice Notes (Optional — appends to Template Terms)
                  </Label>
                  <Textarea
                    id="inv-notes"
                    rows={2}
                    className="text-xs"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. PO #4501 · 30 days net payment terms · Bank charges borne by remitter."
                  />
                </Card>
              </div>
            </div>

            {/* Right 4 Columns: Sticky Live Financial Breakdown */}
            <div className="xl:col-span-4 xl:sticky xl:top-4 space-y-4">
              <div className="summary-box p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    9-Step Live Breakdown
                  </span>
                  <div className="flex items-center gap-1.5">
                    {previewStatus === 'calculating' && (
                      <Badge variant="amber">Calculating...</Badge>
                    )}
                    {previewStatus === 'stale' && (
                      <Badge variant="amber">Updating...</Badge>
                    )}
                    {previewStatus === 'ready' && (
                      <Badge variant="success">Live</Badge>
                    )}
                    {previewStatus === 'error' && (
                      <Badge variant="danger">Error</Badge>
                    )}
                    {preview && <Badge variant="info">{preview.supplyType}</Badge>}
                  </div>
                </div>

                {previewError && (
                  <Alert variant="warning">{previewError}</Alert>
                )}

                {!preview ? (
                  <div className="py-8 text-center text-xs text-[var(--text-secondary)] space-y-2.5">
                    <Calculator
                      className="h-8 w-8 mx-auto text-[var(--accent-primary)]"
                      weight="duotone"
                      aria-hidden="true"
                    />
                    <p>
                      Select a client and add line items to see live GST &amp; TDS computation, or
                      click <strong>Recalculate</strong>.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5 text-xs">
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
                    <div className="pt-2.5 border-t border-[var(--border-default)] text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">In Words: </span>
                      {paiseToIndianWords(preview.netPayablePaise)}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2.5 pt-2">
                  {editingInvoice && (
                    <div className="rounded-lg border border-amber-300/70 bg-amber-50/70 dark:bg-amber-950/20 p-2.5 space-y-1.5">
                      <Label htmlFor="rev-reason" className="text-[11px] font-semibold">
                        Revision Reason (for Rev {editingInvoice.revision_number + 1}) *
                      </Label>
                      <Input
                        id="rev-reason"
                        placeholder="e.g. Updated consulting hours / rate"
                        value={revisionReason}
                        onChange={(e) => setRevisionReason(e.target.value)}
                        required
                      />
                      {editingInvoice.digitally_signed === 1 && (
                        <p className="text-[10px] text-[var(--text-secondary)]">
                          Prior signature will be cleared on edit; keep digital sign checked to sign Rev{' '}
                          {editingInvoice.revision_number + 1}.
                        </p>
                      )}
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={runPreview}
                    disabled={busyPreview || !clientId}
                  >
                    <Calculator className="h-4 w-4" aria-hidden="true" />
                    <span>{busyPreview ? 'Calculating...' : 'Recalculate'}</span>
                  </Button>
                  <label className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={digitallySign}
                      onChange={(e) => setDigitallySign(e.target.checked)}
                      className="rounded border-[var(--border-strong)]"
                    />
                    <span>
                      <strong className="text-[var(--text-primary)]">
                        {editingInvoice
                          ? `Digitally sign Rev ${editingInvoice.revision_number + 1} by Tenant`
                          : 'Digitally sign by Tenant upon issue'}
                      </strong>{' '}
                      (Ed25519 key seal)
                    </span>
                  </label>
                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full"
                    disabled={busyCreate || !clientId}
                  >
                    {editingInvoice ? (
                      <PencilSimple className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <PlusCircle className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>
                      {busyCreate
                        ? editingInvoice
                          ? 'Saving Revision...'
                          : 'Creating...'
                        : editingInvoice
                          ? `Save Revision (Rev ${editingInvoice.revision_number + 1})`
                          : 'Create & Issue Invoice'}
                    </span>
                  </Button>
                </div>
              </div>
            </div>
          </form>
        </div>
      ) : (
        /* =================================================================
           AIRY INVOICES LIST MODE
           ================================================================= */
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
                  <CardTitle>Invoices ({filteredInvoices.length})</CardTitle>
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
              <Button variant="primary" size="md" onClick={openNewBuilder}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Invoice</span>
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
                      <Button size="sm" variant="primary" onClick={openNewBuilder}>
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
                      <TableHead>Invoice # &amp; Period</TableHead>
                      <TableHead>Client &amp; Date</TableHead>
                      <TableHead>POS &amp; Supply</TableHead>
                      <TableHead className="text-right">Gross (Taxable + GST)</TableHead>
                      <TableHead className="text-right">Net Payable (TDS)</TableHead>
                      <TableHead className="text-right">Balance Due</TableHead>
                      <TableHead>Status &amp; Actions</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {filteredInvoices.map((inv) => (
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
                                  onClick={() => void startModifyInvoice(inv.id)}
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
                                  onClick={() => openPaymentModal(inv)}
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
                                  ).catch((err) => setMsg({ type: 'error', text: err.message }))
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
              )}
            </CardContent>
          </Card>
        </>
      )}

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

      <TenantServicesModal
        open={showRatesModal}
        onOpenChange={setShowRatesModal}
        business={{ id: businessId, name: businessName || 'Current Tenant' }}
        onUpdated={onRefresh}
      />
    </div>
  );
};
