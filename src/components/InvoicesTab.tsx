import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  CalendarBlank,
  CurrencyInr,
  FilePdf,
  PencilSimple,
  Plus,
  PlusCircle,
  Trash,
} from '@phosphor-icons/react';
import { paiseToIndianWords } from '../../shared/amountInWords';
import { INDIAN_STATES } from '../../shared/indianStates';
import type {
  BankAccountPublic,
  CatalogItemKind,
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
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Input, Label, Select, Textarea } from './ui/input';
import { InvoiceListSection, type InvoiceSummaryRow } from './InvoiceListSection';
import { TenantServicesModal } from './TenantServicesModal';

interface SubItemDraft {
  label: string;
  date: string;
  amount: string;
}

interface LineDraft {
  serviceId: string;
  itemKind: CatalogItemKind;
  description: string;
  itemDate: string;
  subItems: SubItemDraft[];
  sacCode: string;
  qty: string;
  unitPrice: string;
  discount: string;
  gstRateId: string;
}

function parseSavedSubItems(rawJson: unknown): SubItemDraft[] {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry: any) => ({
        label: typeof entry?.label === 'string' ? entry.label : '',
        date: typeof entry?.date === 'string' ? entry.date : '',
        amount:
          typeof entry?.amountPaise === 'number' && entry.amountPaise > 0
            ? paiseToInput(entry.amountPaise)
            : '',
      }))
      .filter((entry) => entry.label.trim().length > 0 || entry.date.trim().length > 0);
  } catch {
    return [];
  }
}

function resolveSubItemPlaceholder(serviceName: string, description: string): string {
  const hint = `${serviceName} ${description}`.toLowerCase();
  if (/(travel|conveyance|cab|taxi|flight|train|rail|bus|fuel|petrol|toll|trip)/.test(hint)) {
    return 'e.g. Pune to Mumbai cab, Mumbai to Pune, Local travel';
  }
  if (/(food|meal|lunch|dinner|breakfast|snack|tea|coffee|catering)/.test(hint)) {
    return 'e.g. Working lunch, Team dinner, Refreshments';
  }
  if (/(hotel|lodg|accommod|stay|room|resort)/.test(hint)) {
    return 'e.g. Hotel room night 1, Night 2 outstation stay';
  }
  if (/(courier|print|stationery|postage|book|software)/.test(hint)) {
    return 'e.g. Courier dispatch, Document printing, Supplies';
  }
  return 'e.g. Expense breakdown item';
}

function hasSubItemAmounts(subItems: SubItemDraft[]): boolean {
  return subItems.some((s) => s.amount.trim().length > 0);
}

function syncLineWithSubItems(line: LineDraft): LineDraft {
  if (line.itemKind !== 'EXPENSE' || !hasSubItemAmounts(line.subItems)) {
    return line;
  }
  const totalPaise = line.subItems.reduce((sum, s) => {
    const cleaned = s.amount.replace(/,/g, '').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return sum;
    return sum + parseRupeesToPaise(cleaned);
  }, 0);
  return {
    ...line,
    qty: '1',
    unitPrice: paiseToInput(totalPaise),
  };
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
      itemKind: 'SERVICE',
      description: 'Consultant Charges',
      itemDate: '',
      subItems: [],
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
  const [busyPdfPreview, setBusyPdfPreview] = useState(false);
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
      const first = clients.find((c) => c.is_active === 1) || clients[0];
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
      itemKind: l.itemKind,
      description: l.description || 'Service',
      itemDate: l.itemKind === 'EXPENSE' ? l.itemDate.trim() || null : null,
      subItems:
        l.itemKind === 'EXPENSE'
          ? l.subItems
              .map((s) => {
                const cleaned = s.amount.replace(/,/g, '').trim();
                const validAmt = /^\d+(?:\.\d{1,2})?$/.test(cleaned);
                return {
                  label: s.label.trim(),
                  date: s.date.trim() || null,
                  amountPaise: validAmt ? parseRupeesToPaise(cleaned) : null,
                };
              })
              .filter((s) => s.label.length > 0)
          : [],
      sacCode: l.sacCode.trim() || null,
      quantityMilli: Math.max(1, Math.round(Number(l.qty || '1') * 1000)),
      unitPricePaise: parseRupeesToPaise(l.unitPrice || '0'),
      discountPaise: parseRupeesToPaise(l.discount || '0'),
      gstRateId: l.gstRateId ? Number(l.gstRateId) : null,
      gstTaxabilityOverride: l.itemKind === 'EXPENSE' && !l.gstRateId ? ('NON_GST' as const) : null,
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

  const runPdfPreview = async () => {
    if (!clientId) return;
    setMsg(null);
    setBusyPdfPreview(true);
    try {
      const payload = {
        ...buildPayload(),
        ...(editingInvoice?.invoice_number
          ? { invoiceNumber: editingInvoice.invoice_number }
          : {}),
      };
      await openAuthenticatedPdf(`/businesses/${businessId}/invoices/preview-pdf`, payload);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyPdfPreview(false);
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
        itemKind: 'SERVICE',
        description: 'Consultant Charges',
        itemDate: '',
        subItems: [],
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

      const loadedLines: LineDraft[] = (detail.items || []).map((it: any) => {
        const subItems = parseSavedSubItems(it.sub_items_json);
        const itemKind: CatalogItemKind =
          it.item_kind === 'EXPENSE' || subItems.length > 0 || Boolean(it.item_date)
            ? 'EXPENSE'
            : 'SERVICE';
        return {
          serviceId: it.service_id ? String(it.service_id) : '',
          itemKind,
          description: it.description || '',
          itemDate: it.item_date || '',
          subItems,
          sacCode: it.sac_code || '',
          qty: String(Number((it.quantity_milli / 1000).toFixed(3))),
          unitPrice: paiseToInput(it.unit_price_paise),
          discount: paiseToInput(it.discount_paise || 0),
          gstRateId: it.gst_rate_id ? String(it.gst_rate_id) : '',
        };
      });
      setLines(
        loadedLines.length > 0
          ? loadedLines
          : [
              {
                serviceId: '',
                itemKind: 'SERVICE',
                description: 'Consultant Charges',
                itemDate: '',
                subItems: [],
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

  const submitInvoice = async (targetStatus: 'DRAFT' | 'ISSUED') => {
    setMsg(null);
    setBusyCreate(true);
    try {
      if (editingInvoice) {
        const isEditingDraft = editingInvoice.status === 'DRAFT';
        if (isEditingDraft) {
          const res = await apiRequest<{ invoice: any }>(
            `/businesses/${businessId}/invoices/${editingInvoice.id}`,
            {
              method: 'PUT',
              body: JSON.stringify({
                ...buildPayload(),
                status: targetStatus,
              }),
            }
          );
          setShowBuilder(false);
          setEditingInvoice(null);
          setRevisionReason('');
          setPreview(null);
          setMsg({
            type: 'success',
            text:
              targetStatus === 'ISSUED'
                ? `Issued invoice ${res.invoice.invoice_number} and updated GST/TDS ledgers.`
                : `Saved draft changes for ${res.invoice.invoice_number}.`,
          });
        } else {
          const nextRev = editingInvoice.revision_number + 1;
          await apiRequest(`/businesses/${businessId}/invoices/${editingInvoice.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              ...buildPayload(),
              status: 'ISSUED',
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
        }
      } else {
        const res = await apiRequest<{ invoice: any }>(`/businesses/${businessId}/invoices`, {
          method: 'POST',
          body: JSON.stringify({
            ...buildPayload(),
            status: targetStatus,
          }),
        });
        setShowBuilder(false);
        setPreview(null);
        setNotes('');
        setDigitallySign(false);
        setMsg({
          type: 'success',
          text:
            targetStatus === 'DRAFT'
              ? `Saved as draft (${res.invoice.invoice_number}). Issue it later with zero revision.`
              : `Issued invoice ${res.invoice.invoice_number} and updated GST/TDS ledgers.`,
        });
      }
      await loadInvoices();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyCreate(false);
    }
  };

  const createInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    void submitInvoice('ISSUED');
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
                  ? editingInvoice.status === 'DRAFT'
                    ? `Edit Draft ${editingInvoice.invoice_number}`
                    : `Modify Invoice ${editingInvoice.invoice_number} (Creates Rev ${editingInvoice.revision_number + 1})`
                  : 'New Tax Invoice'}
              </h1>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {editingInvoice
                  ? editingInvoice.status === 'DRAFT'
                    ? 'Drafts do not consume an invoice sequence number or create revisions until issued.'
                    : 'Prior revision is archived automatically in revision history; cancelled invoices cannot be modified.'
                  : 'Configure billing duration, GST place-of-supply, line items, and save as draft or issue'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void runPdfPreview()}
                disabled={busyPdfPreview || !clientId}
              >
                <FilePdf className="h-4 w-4 text-rose-500" aria-hidden="true" />
                <span>{busyPdfPreview ? 'Rendering PDF...' : 'Preview PDF'}</span>
              </Button>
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
          </div>

          <form
            onSubmit={createInvoice}
            className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start"
          >
            {/* Left 8 Columns: Structured Sections */}
            <div className="xl:col-span-8 space-y-5">
              {/* Section 1: Compact Client, Dates & Billing Period */}
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-2.5">
                  <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                    <CalendarBlank
                      className="h-4 w-4 text-[var(--accent-primary)]"
                      weight="duotone"
                      aria-hidden="true"
                    />
                    <span>1. Client, Dates &amp; Billing Period</span>
                  </CardTitle>
                  {resolvedPeriod.label && (
                    <Badge variant="info">
                      {resolvedPeriod.label}
                      {resolvedPeriod.from && resolvedPeriod.to
                        ? ` • ${resolvedPeriod.from} to ${resolvedPeriod.to}`
                        : ''}
                    </Badge>
                  )}
                </CardHeader>
                <CardContent className="pt-0 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-7">
                      <Label htmlFor="inv-client" className="text-[11px] mb-1">Client</Label>
                      <Select
                        id="inv-client"
                        className="h-8 py-1 text-xs"
                        value={clientId}
                        onChange={(e) => handleClientChange(e.target.value)}
                        required
                      >
                        <option value="">-- Select Client --</option>
                        {clients
                          .filter((c) => c.is_active === 1 || String(c.id) === clientId)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.state_name}){c.is_active === 0 ? ' [Inactive]' : ''}
                            </option>
                          ))}
                      </Select>
                    </div>
                    <div className="md:col-span-5">
                      <Label htmlFor="inv-pos" className="text-[11px] mb-1">Place of Supply (GST State)</Label>
                      <Select
                        id="inv-pos"
                        className="h-8 py-1 text-xs"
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

                  <div className="flex flex-wrap items-end gap-2.5">
                    <div className="w-36">
                      <Label htmlFor="inv-date" className="text-[11px] mb-1">Invoice Date</Label>
                      <Input
                        id="inv-date"
                        type="date"
                        className="h-8 py-1 text-xs"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        required
                      />
                    </div>
                    <div className="w-36">
                      <Label htmlFor="inv-due-date" className="text-[11px] mb-1">Due Date (Opt.)</Label>
                      <Input
                        id="inv-due-date"
                        type="date"
                        className="h-8 py-1 text-xs"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                      />
                    </div>
                    <div className="w-40">
                      <Label htmlFor="inv-dur-mode" className="text-[11px] mb-1">Billing Period</Label>
                      <Select
                        id="inv-dur-mode"
                        className="h-8 py-1 text-xs"
                        value={durationMode}
                        onChange={(e) =>
                          setDurationMode(e.target.value as 'MONTHS' | 'CUSTOM_DATES' | 'ONE_TIME')
                        }
                      >
                        <option value="MONTHS">Monthly / Months</option>
                        <option value="CUSTOM_DATES">Custom Dates</option>
                        <option value="ONE_TIME">One-Time / Milestone</option>
                      </Select>
                    </div>

                    {durationMode === 'MONTHS' && (
                      <>
                        <div className="w-40">
                          <Label htmlFor="inv-start-month" className="text-[11px] mb-1">Start Month</Label>
                          <Input
                            id="inv-start-month"
                            type="month"
                            className="h-8 py-1 text-xs"
                            value={startMonth}
                            onChange={(e) => setStartMonth(e.target.value)}
                            required
                          />
                        </div>
                        <div className="w-20">
                          <Label htmlFor="inv-months-num" className="text-[11px] mb-1">Months</Label>
                          <Input
                            id="inv-months-num"
                            type="number"
                            min={1}
                            max={60}
                            className="h-8 py-1 text-xs"
                            value={durationMonths}
                            onChange={(e) => setDurationMonths(e.target.value)}
                          />
                        </div>
                        {computedDurationMonths > 1 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            title="Set all line item quantities to match selected months"
                            onClick={() =>
                              setLines((prev) =>
                                prev.map((l) => ({ ...l, qty: String(computedDurationMonths) }))
                              )
                            }
                          >
                            Sync Qty ({computedDurationMonths}m)
                          </Button>
                        )}
                      </>
                    )}

                    {durationMode === 'CUSTOM_DATES' && (
                      <>
                        <div className="w-36">
                          <Label htmlFor="inv-period-from" className="text-[11px] mb-1">Period From</Label>
                          <Input
                            id="inv-period-from"
                            type="date"
                            className="h-8 py-1 text-xs"
                            value={customFromDate}
                            onChange={(e) => setCustomFromDate(e.target.value)}
                          />
                        </div>
                        <div className="w-36">
                          <Label htmlFor="inv-period-to" className="text-[11px] mb-1">Period To</Label>
                          <Input
                            id="inv-period-to"
                            type="date"
                            className="h-8 py-1 text-xs"
                            value={customToDate}
                            onChange={(e) => setCustomToDate(e.target.value)}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Section 2: Highlighted Line Items Card */}
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3">
                  <div>
                    <CardTitle className="text-base">2. Invoice Line Items ({lines.length})</CardTitle>
                    <CardDescription>
                      Add consulting services or reimbursable expenses; quantities and prices support exact paise
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setShowRatesModal(true)}>
                      <CurrencyInr className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tenant Default Rates</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        setLines((prev) => [
                          ...prev,
                          {
                            serviceId: '',
                            itemKind: 'SERVICE',
                            description: '',
                            itemDate: '',
                            subItems: [],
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
                <CardContent className="space-y-4">

                  {/* Spacious Separated Line Item Cards */}
                  <div className="space-y-4">
                    {lines.map((line, idx) => (
                      <div
                        key={idx}
                        className={`rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] shadow-sm overflow-hidden border-l-4 ${
                          line.itemKind === 'EXPENSE'
                            ? 'border-l-amber-500'
                            : 'border-l-[var(--accent-primary)]'
                        }`}
                      >
                        <div
                          className={`flex items-center justify-between gap-2 px-4 py-2.5 border-b ${
                            line.itemKind === 'EXPENSE'
                              ? 'bg-amber-50 border-amber-200 dark:bg-amber-950/35 dark:border-amber-900/60'
                              : 'bg-blue-50 border-blue-200 dark:bg-blue-950/35 dark:border-blue-900/60'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[var(--text-primary)]">
                              Line Item #{idx + 1}
                            </span>
                            <Badge variant={line.itemKind === 'EXPENSE' ? 'amber' : 'info'}>
                              {line.itemKind === 'EXPENSE' ? 'Expense' : 'Service'}
                            </Badge>
                          </div>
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
                        <div className="p-4 space-y-3.5">

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                          <div className="md:col-span-4">
                            <Label htmlFor={`l-srv-${idx}`}>Service / Expense Preset</Label>
                            <Select
                              id={`l-srv-${idx}`}
                              value={line.serviceId}
                              onChange={(e) => {
                                const sid = e.target.value;
                                const srv = services.find((s) => String(s.id) === sid);
                                const nextKind: CatalogItemKind =
                                  srv?.item_kind === 'EXPENSE' ? 'EXPENSE' : 'SERVICE';
                                setLines((prev) =>
                                  prev.map((item, i) =>
                                    i !== idx
                                      ? item
                                      : {
                                          ...item,
                                          serviceId: sid,
                                          itemKind: srv ? nextKind : item.itemKind,
                                          itemDate: nextKind === 'EXPENSE' ? item.itemDate : '',
                                          subItems: nextKind === 'EXPENSE' ? item.subItems : [],
                                          description: srv ? srv.name : item.description,
                                          sacCode: srv?.sac_code || item.sacCode,
                                          unitPrice: srv
                                            ? paiseToInput(srv.default_unit_price_paise)
                                            : item.unitPrice,
                                          gstRateId: srv
                                            ? srv.gst_rate_id
                                              ? String(srv.gst_rate_id)
                                              : ''
                                            : item.gstRateId,
                                        }
                                  )
                                );
                              }}
                            >
                              <option value="">Custom Item</option>
                              {services.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.item_kind === 'EXPENSE' ? '[Expense] ' : ''}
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
                          <div className="md:col-span-2">
                            <Label htmlFor={`l-kind-${idx}`}>Type</Label>
                            <Select
                              id={`l-kind-${idx}`}
                              value={line.itemKind}
                              onChange={(e) => {
                                const nextKind = e.target.value as CatalogItemKind;
                                setLines((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          itemKind: nextKind,
                                          itemDate: nextKind === 'EXPENSE' ? it.itemDate : '',
                                          subItems: nextKind === 'EXPENSE' ? it.subItems : [],
                                          gstRateId: nextKind === 'EXPENSE' ? '' : it.gstRateId,
                                        }
                                      : it
                                  )
                                );
                              }}
                            >
                              <option value="SERVICE">Service</option>
                              <option value="EXPENSE">Expense</option>
                            </Select>
                          </div>
                          <div className="md:col-span-4">
                            <Label htmlFor={`l-desc-${idx}`}>
                              {line.itemKind === 'EXPENSE'
                                ? 'Expense Category / Heading *'
                                : 'Service Description *'}
                            </Label>
                            <Input
                              id={`l-desc-${idx}`}
                              placeholder={
                                line.itemKind === 'EXPENSE'
                                  ? 'e.g. Travel Expenses, Food'
                                  : 'e.g. Consultant Charges'
                              }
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
                          <div className="md:col-span-2">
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

                        {/* Item Date & Repeatable Sub-items List (Expenses Only) */}
                        {line.itemKind === 'EXPENSE' && (
                          <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-[var(--bg-surface)] p-3 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <Label htmlFor={`l-date-${idx}`} className="mb-0 text-[11px]">
                                  Expense Date (Optional):
                                </Label>
                                <Input
                                  id={`l-date-${idx}`}
                                  type="date"
                                  className="w-40 h-8 py-1 text-xs"
                                  value={line.itemDate}
                                  onChange={(e) =>
                                    setLines((prev) =>
                                      prev.map((it, i) =>
                                        i === idx ? { ...it, itemDate: e.target.value } : it
                                      )
                                    )
                                  }
                                />
                                {line.itemDate && (
                                  <button
                                    type="button"
                                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                    onClick={() =>
                                      setLines((prev) =>
                                        prev.map((it, i) =>
                                          i === idx ? { ...it, itemDate: '' } : it
                                        )
                                      )
                                    }
                                  >
                                    Clear
                                  </button>
                                )}
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setLines((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? {
                                            ...it,
                                            subItems: [
                                              ...it.subItems,
                                              { label: '', date: '', amount: '' },
                                            ],
                                          }
                                        : it
                                    )
                                  )
                                }
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Add Sub-item</span>
                              </Button>
                            </div>

                            {line.subItems.length > 0 && (() => {
                              const selectedSrv = services.find(
                                (s) => String(s.id) === line.serviceId
                              );
                              const subPlaceholder = resolveSubItemPlaceholder(
                                selectedSrv?.name || '',
                                line.description
                              );
                              return (
                                <div className="space-y-2 pt-2 border-t border-[var(--border-default)]">
                                  {line.subItems.map((sub, subIdx) => (
                                    <div
                                      key={subIdx}
                                      className="flex flex-wrap sm:flex-nowrap items-center gap-2"
                                    >
                                      <span className="text-[11px] font-medium text-[var(--text-muted)] w-12 shrink-0">
                                        Item {subIdx + 1}:
                                      </span>
                                      <Input
                                        aria-label={`Line ${idx + 1} sub-item ${subIdx + 1}`}
                                        className="h-8 py-1 text-xs flex-1 min-w-[160px]"
                                        placeholder={subPlaceholder}
                                        value={sub.label}
                                        onChange={(e) =>
                                          setLines((prev) =>
                                            prev.map((it, i) =>
                                              i === idx
                                                ? {
                                                    ...it,
                                                    subItems: it.subItems.map((s, si) =>
                                                      si === subIdx
                                                        ? { ...s, label: e.target.value }
                                                        : s
                                                    ),
                                                  }
                                                : it
                                            )
                                          )
                                        }
                                      />
                                      <Input
                                        type="date"
                                        aria-label={`Line ${idx + 1} sub-item ${subIdx + 1} date`}
                                        title="Optional date for this sub-item"
                                        className="h-8 py-1 text-xs w-36 shrink-0"
                                        value={sub.date}
                                        onChange={(e) =>
                                          setLines((prev) =>
                                            prev.map((it, i) =>
                                              i === idx
                                                ? {
                                                    ...it,
                                                    subItems: it.subItems.map((s, si) =>
                                                      si === subIdx
                                                        ? { ...s, date: e.target.value }
                                                        : s
                                                    ),
                                                  }
                                                : it
                                            )
                                          )
                                        }
                                      />
                                      <div className="relative w-28 shrink-0">
                                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[var(--text-muted)] pointer-events-none">
                                          ₹
                                        </span>
                                        <Input
                                          aria-label={`Line ${idx + 1} sub-item ${subIdx + 1} amount`}
                                          title="Sub-item amount in INR (auto-totals onto line item)"
                                          className="h-8 py-1 pl-6 text-xs text-right font-mono"
                                          placeholder="0.00"
                                          value={sub.amount}
                                          onChange={(e) =>
                                            setLines((prev) =>
                                              prev.map((it, i) => {
                                                if (i !== idx) return it;
                                                const updated = {
                                                  ...it,
                                                  subItems: it.subItems.map((s, si) =>
                                                    si === subIdx
                                                      ? { ...s, amount: e.target.value }
                                                      : s
                                                  ),
                                                };
                                                return syncLineWithSubItems(updated);
                                              })
                                            )
                                          }
                                        />
                                      </div>
                                      <Button
                                        type="button"
                                        size="icon"
                                        variant="outline"
                                        className="h-8 w-8 shrink-0 text-[var(--status-danger)]"
                                        aria-label={`Remove sub-item ${subIdx + 1}`}
                                        onClick={() =>
                                          setLines((prev) =>
                                            prev.map((it, i) => {
                                              if (i !== idx) return it;
                                              const updated = {
                                                ...it,
                                                subItems: it.subItems.filter(
                                                  (_, si) => si !== subIdx
                                                ),
                                              };
                                              return syncLineWithSubItems(updated);
                                            })
                                          )
                                        }
                                      >
                                        <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                                      </Button>
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
                          <div>
                            <Label htmlFor={`l-qty-${idx}`}>Quantity</Label>
                            <Input
                              id={`l-qty-${idx}`}
                              placeholder="1"
                              disabled={
                                line.itemKind === 'EXPENSE' && hasSubItemAmounts(line.subItems)
                              }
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
                            <Label htmlFor={`l-price-${idx}`}>
                              {line.itemKind === 'EXPENSE' && hasSubItemAmounts(line.subItems)
                                ? 'Line Total (₹, Auto)'
                                : 'Unit Price (₹)'}
                            </Label>
                            <Input
                              id={`l-price-${idx}`}
                              placeholder="50000"
                              readOnly={
                                line.itemKind === 'EXPENSE' && hasSubItemAmounts(line.subItems)
                              }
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
                              <option value="">
                                {line.itemKind === 'EXPENSE'
                                  ? 'No GST (Non-GST Expense)'
                                  : 'Default Rate'}
                              </option>
                              {gstRates.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Section 3: Bank Account, Template & Pricing Options */}
              <Card>
                <CardHeader className="pb-2.5">
                  <CardTitle className="text-sm font-semibold">
                    3. Receiving Bank, PDF Template &amp; Pricing Options
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="inv-bank" className="text-[11px] mb-1">
                        Receiving Bank Account (for PDF)
                      </Label>
                      <Select
                        id="inv-bank"
                        className="h-8 py-1 text-xs"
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
                      <Label htmlFor="inv-template" className="text-[11px] mb-1">
                        Invoice PDF Template
                      </Label>
                      <Select
                        id="inv-template"
                        className="h-8 py-1 text-xs"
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

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <Label htmlFor="inv-pricing" className="text-[11px] mb-1">
                        Pricing Mode
                      </Label>
                      <Select
                        id="inv-pricing"
                        className="h-8 py-1 text-xs"
                        value={pricingMode}
                        onChange={(e) => setPricingMode(e.target.value as PricingMode)}
                      >
                        <option value="EXCLUSIVE">Exclusive GST</option>
                        <option value="INCLUSIVE">Inclusive GST</option>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="inv-rounding" className="text-[11px] mb-1">
                        Rounding Rule
                      </Label>
                      <Select
                        id="inv-rounding"
                        className="h-8 py-1 text-xs"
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
                      <Label htmlFor="inv-discount-type" className="text-[11px] mb-1">
                        Invoice-Level Discount
                      </Label>
                      <div className="flex gap-2">
                        <Select
                          id="inv-discount-type"
                          className="h-8 py-1 text-xs"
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
                            className="h-8 py-1 text-xs"
                            value={discountInput}
                            onChange={(e) => setDiscountInput(e.target.value)}
                            placeholder={discountType === 'PERCENTAGE' ? '10' : '1000'}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Section 4: Audited Tax Overrides */}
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
                  {editingInvoice && editingInvoice.status !== 'DRAFT' && (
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
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={runPreview}
                      disabled={busyPreview || !clientId}
                    >
                      <Calculator className="h-4 w-4" aria-hidden="true" />
                      <span>{busyPreview ? 'Calculating...' : 'Recalculate'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void runPdfPreview()}
                      disabled={busyPdfPreview || !clientId}
                    >
                      <FilePdf className="h-4 w-4 text-rose-500" aria-hidden="true" />
                      <span>{busyPdfPreview ? 'Rendering...' : 'Preview PDF'}</span>
                    </Button>
                  </div>
                  <label className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={digitallySign}
                      onChange={(e) => setDigitallySign(e.target.checked)}
                      className="rounded border-[var(--border-strong)]"
                    />
                    <span>
                      <strong className="text-[var(--text-primary)]">
                        {editingInvoice && editingInvoice.status !== 'DRAFT'
                          ? `Digitally sign Rev ${editingInvoice.revision_number + 1} by Tenant`
                          : 'Digitally sign by Tenant upon issue'}
                      </strong>{' '}
                      (Ed25519 key seal)
                    </span>
                  </label>
                  {(!editingInvoice || editingInvoice.status === 'DRAFT') && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={busyCreate || !clientId}
                      onClick={(e) => {
                        const form = e.currentTarget.form;
                        if (form && !form.reportValidity()) return;
                        void submitInvoice('DRAFT');
                      }}
                    >
                      <PencilSimple className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {busyCreate
                          ? 'Saving Draft...'
                          : editingInvoice
                            ? 'Save Draft Changes'
                            : 'Save as Draft'}
                      </span>
                    </Button>
                  )}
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
                        ? editingInvoice && editingInvoice.status !== 'DRAFT'
                          ? 'Saving Revision...'
                          : 'Issuing...'
                        : editingInvoice
                          ? editingInvoice.status === 'DRAFT'
                            ? 'Issue Invoice Now'
                            : `Save Revision (Rev ${editingInvoice.revision_number + 1})`
                          : 'Create & Issue Invoice'}
                    </span>
                  </Button>
                </div>
              </div>
            </div>
          </form>
        </div>
      ) : (
        <InvoiceListSection
          businessId={businessId}
          invoices={invoices}
          bankAccounts={bankAccounts}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          onNewInvoice={openNewBuilder}
          onOpenInvoice={onOpenInvoice}
          onModifyInvoice={(id) => void startModifyInvoice(id)}
          onError={(text) => setMsg({ type: 'error', text })}
          payInvoice={payInvoice}
          payAmount={payAmount}
          payDate={payDate}
          payBankId={payBankId}
          payMode={payMode}
          payRef={payRef}
          onOpenPaymentModal={openPaymentModal}
          onClosePaymentModal={() => setPayInvoice(null)}
          onPayAmountChange={setPayAmount}
          onPayDateChange={setPayDate}
          onPayBankIdChange={setPayBankId}
          onPayModeChange={setPayMode}
          onPayRefChange={setPayRef}
          onSubmitPayment={submitPayment}
        />
      )}

      <TenantServicesModal
        open={showRatesModal}
        onOpenChange={setShowRatesModal}
        business={{ id: businessId, name: businessName || 'Current Tenant' }}
        onUpdated={onRefresh}
      />
    </div>
  );
};
