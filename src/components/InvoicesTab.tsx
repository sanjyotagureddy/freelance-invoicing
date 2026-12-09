import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowLeft, FilePdf, PlusCircle } from '@phosphor-icons/react';
import { INDIAN_STATES } from '../../shared/indianStates';
import type {
  BankAccountPublic,
  CatalogItemKind,
  Client,
  DiscountType,
  GstRate,
  InvoiceDocumentType,
  InvoiceTemplate,
  PricingMode,
  QuoteType,
  RecurringFrequency,
  RoundingMode,
  ServiceItem,
  TdsRule,
} from '../../shared/types';
import { apiRequest, getFieldErrorMap, openAuthenticatedPdf } from '../api';
import {
  bpsToInput,
  formatBps,
  formatInr,
  paiseToInput,
  parseRupeesToPaise,
} from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { ConfirmDialog, Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Input, Label, Select, Textarea } from './ui/input';
import { InvoiceListSection, type InvoiceSummaryRow } from './InvoiceListSection';
import { TenantServicesModal } from './TenantServicesModal';
import {
  buildInvoicePayload,
  computeMonthPeriod,
  createInitialBuilderState,
  defaultLineDraft,
  invoiceBuilderReducer,
  isConsultationServiceName,
  parseSavedSubItems,
  type InvoiceBuilderState,
  type LineDraft,
} from './invoices/invoiceBuilderReducer';
import { InvoiceCalculationSidebar } from './invoices/InvoiceCalculationSidebar';
import { InvoiceLineItemsSection } from './invoices/InvoiceLineItemsSection';
import { QuotesSection } from './invoices/QuotesSection';
import { RecurringSection } from './invoices/RecurringSection';
import { PageContainer, PageHeader } from './ui/layout';
import { DatePicker } from './ui/date-picker';
import { TabsList, TabsPanel } from './ui/tabs';

function shiftIsoMonths(iso: string, monthsToAdd: number): string {
  const [yStr, mStr, dStr] = iso.slice(0, 10).split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);
  const first = new Date(Date.UTC(y, m + monthsToAdd, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, lastDay)))
    .toISOString()
    .slice(0, 10);
}

function addDaysToIso(iso: string, days: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00.000Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

interface Props {
  businessId: number;
  businessName?: string;
  invoicePrefix?: string;
  nextInvoiceSeq?: number;
  seqPadding?: number;
  clients: Client[];
  services: ServiceItem[];
  gstRates: GstRate[];
  tdsRules: TdsRule[];
  bankAccounts: BankAccountPublic[];
  templates: InvoiceTemplate[];
  onRefresh: () => void;
  onOpenInvoice?: (invoiceId: number) => void;
  refreshTrigger?: number;
  reviseRequest?: {
    invoiceId: number;
    mode?: 'revise' | 'duplicate' | 'next_month' | 'credit_note';
    nonce: number;
  } | null;
  newInvoiceTrigger?: number;
  newQuoteTrigger?: number;
  newRecurringTrigger?: number;
  initialStatusFilter?: string;
  initialFromDate?: string;
  initialToDate?: string;
  initialSubTab?: 'invoices' | 'quotes' | 'recurring';
  filterSyncKey?: string;
  readOnly?: boolean;
  onNavigate?: (path: string) => void;
}

export const InvoicesTab: React.FC<Props> = ({
  businessId,
  businessName,
  invoicePrefix = 'INV',
  nextInvoiceSeq = 1,
  seqPadding = 4,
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
  newInvoiceTrigger,
  newQuoteTrigger,
  newRecurringTrigger,
  initialStatusFilter = 'ALL',
  initialFromDate = '',
  initialToDate = '',
  initialSubTab = 'invoices',
  filterSyncKey,
  readOnly = false,
  onNavigate,
}) => {
  const [invoices, setInvoices] = useState<InvoiceSummaryRow[]>([]);
  const [subTab, setSubTab] = useState<'invoices' | 'quotes' | 'recurring'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [workflowRefreshKey, setWorkflowRefreshKey] = useState(0);
  const [builderGoal, setBuilderGoal] = useState<'invoice' | 'quote' | 'recurring'>('invoice');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [fromDate, setFromDate] = useState(initialFromDate);
  const [toDate, setToDate] = useState(initialToDate);
  const [showBuilder, setShowBuilder] = useState(false);
  const [builderStep, setBuilderStep] = useState(1);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [inlineClientOpen, setInlineClientOpen] = useState(false);
  const [inlineClientBusy, setInlineClientBusy] = useState(false);
  const [inlineClientError, setInlineClientError] = useState<string | null>(null);
  const [inlineClientName, setInlineClientName] = useState('');
  const [inlineClientAddress, setInlineClientAddress] = useState('');
  const [inlineClientState, setInlineClientState] = useState('27');
  const [inlineClientGstTreatment, setInlineClientGstTreatment] = useState('REGISTERED');
  const [inlineClientGstin, setInlineClientGstin] = useState('');
  const [editingInvoiceNumber, setEditingInvoiceNumber] = useState(false);
  const [editingPlaceOfSupply, setEditingPlaceOfSupply] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);
  const submitInFlightRef = useRef(false);
  const [summaryModalOpen, setSummaryModalOpen] = useState(false);
  const [issueConfirmationOpen, setIssueConfirmationOpen] = useState(false);
  const [showRatesModal, setShowRatesModal] = useState(false);

  // Save as Quote / Proforma modal (F3)
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [quoteType, setQuoteType] = useState<QuoteType>('QUOTE');
  const [quoteValidUntil, setQuoteValidUntil] = useState('');
  const [savingWorkflow, setSavingWorkflow] = useState(false);

  // Save as Recurring Schedule modal (F2)
  const [recurringModalOpen, setRecurringModalOpen] = useState(false);
  const [recTitle, setRecTitle] = useState('');
  const [recFrequency, setRecFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [recStartDate, setRecStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [recDueDays, setRecDueDays] = useState('15');
  const [recEndDate, setRecEndDate] = useState('');
  const [recAutoIssue, setRecAutoIssue] = useState(false);

  const [builder, dispatch] = useReducer(invoiceBuilderReducer, undefined, () =>
    createInitialBuilderState()
  );

  const setField = <K extends keyof InvoiceBuilderState>(field: K, value: InvoiceBuilderState[K]) =>
    dispatch({ type: 'SET_FIELD', field, value });
  const setLines = (updater: (prev: LineDraft[]) => LineDraft[]) =>
    dispatch({ type: 'SET_LINES', updater });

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

  useEffect(() => {
    if (!showBuilder || builder.editingInvoice || services.length === 0) return;
    const defaultConsultant =
      services.find((s) => s.name.toLowerCase() === 'consultant charges' && s.is_active === 1) ||
      services.find((s) => s.is_active === 1);
    if (!defaultConsultant) return;
    setLines((prev) => {
      if (prev.length === 1 && !prev[0].serviceId && prev[0].description === 'Consultant Charges') {
        const isConsult = isConsultationServiceName(defaultConsultant.name);
        return [
          {
            ...prev[0],
            serviceId: String(defaultConsultant.id),
            billingUnit: isConsult ? 'DAYS' : 'QTY',
            qty: isConsult ? '30' : '1',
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
  }, [showBuilder, builder.editingInvoice, services]);

  const loadInvoices = async () => {
    setLoadingInvoices(true);
    try {
      const res = await apiRequest<{ invoices: InvoiceSummaryRow[] }>(
        `/businesses/${businessId}/invoices`
      );
      setInvoices(res.invoices);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setLoadingInvoices(false);
    }
  };

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
    setFromDate(initialFromDate);
    setToDate(initialToDate);
  }, [filterSyncKey, initialStatusFilter, initialFromDate, initialToDate]);

  useEffect(() => {
    void loadInvoices();
    setShowBuilder(false);
    setField('editingInvoice', null);
    setPreview(null);
  }, [businessId]);

  useEffect(() => {
    if (refreshTrigger) void loadInvoices();
  }, [refreshTrigger]);

  useEffect(() => {
    if (reviseRequest?.invoiceId) {
      void startModifyInvoice(reviseRequest.invoiceId, reviseRequest.mode || 'revise');
    }
  }, [reviseRequest?.nonce]);

  useEffect(() => {
    if (newInvoiceTrigger) {
      openNewBuilder('invoice');
    }
  }, [newInvoiceTrigger]);

  useEffect(() => {
    if (newQuoteTrigger) {
      openNewBuilder('quote');
    }
  }, [newQuoteTrigger]);

  useEffect(() => {
    if (newRecurringTrigger) {
      openNewBuilder('recurring');
    }
  }, [newRecurringTrigger]);

  useEffect(() => {
    if (clients.length > 0 && !clients.some((c) => String(c.id) === builder.clientId)) {
      const first = clients.find((c) => c.is_active === 1) || clients[0];
      dispatch({
        type: 'PATCH',
        patch: {
          clientId: String(first.id),
          posStateCode: first.state_code,
          ...(first.preferred_bank_account_id
            ? { bankAccountId: String(first.preferred_bank_account_id) }
            : {}),
        },
      });
    }
  }, [clients, builder.clientId]);

  const handleClientChange = (cid: string) => {
    const c = clients.find((x) => String(x.id) === cid);
    dispatch({
      type: 'PATCH',
      patch: {
        clientId: cid,
        ...(c
          ? {
              posStateCode: c.state_code,
              ...(c.preferred_bank_account_id
                ? { bankAccountId: String(c.preferred_bank_account_id) }
                : {}),
            }
          : {}),
      },
    });
  };

  const computedDurationMonths = Math.min(
    60,
    Math.max(1, Math.trunc(Number(builder.durationMonths) || 1))
  );

  const latestIssuedInvoiceDate = useMemo(() => {
    const editingId = builder.editingInvoice?.id;
    let latest: string | null = null;
    for (const inv of invoices) {
      if (editingId && inv.id === editingId) continue;
      if (inv.status === 'DRAFT' || inv.status === 'CANCELLED') continue;
      if (!latest || inv.invoice_date > latest) {
        latest = inv.invoice_date;
      }
    }
    return latest;
  }, [invoices, builder.editingInvoice?.id]);

  const isDateEarlierThanLatest = Boolean(
    builder.invoiceDate && latestIssuedInvoiceDate && builder.invoiceDate < latestIssuedInvoiceDate
  );
  const _resolvedPeriod =
    builder.durationMode === 'MONTHS'
      ? {
          ...computeMonthPeriod(builder.startMonth, computedDurationMonths),
          months: computedDurationMonths,
        }
      : builder.durationMode === 'CUSTOM_DATES'
        ? {
            from: builder.customFromDate || null,
            to: builder.customToDate || null,
            label:
              builder.customFromDate && builder.customToDate
                ? `${builder.customFromDate} to ${builder.customToDate}`
                : builder.customFromDate || builder.customToDate || null,
            months: null,
          }
        : { from: null, to: null, label: null, months: null };

  const previewPayloadStr =
    showBuilder && builder.clientId && builder.lines.length > 0
      ? JSON.stringify(buildInvoicePayload(builder))
      : '';

  useEffect(() => {
    if (!showBuilder || !builder.clientId || builder.lines.length === 0 || !previewPayloadStr) {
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
  }, [businessId, showBuilder, builder.clientId, builder.lines.length, previewPayloadStr]);

  const runPreview = async () => {
    if (!builder.clientId) return;
    setMsg(null);
    setBusyPreview(true);
    setPreviewStatus('calculating');
    const seq = ++previewSeqRef.current;
    try {
      const res = await apiRequest<{ calculation: any }>(
        `/businesses/${businessId}/invoices/preview`,
        {
          method: 'POST',
          body: JSON.stringify(buildInvoicePayload(builder)),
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
    if (!builder.clientId) return;
    setMsg(null);
    setBusyPdfPreview(true);
    try {
      const payload = {
        ...buildInvoicePayload(builder),
        ...(builder.editingInvoice?.invoice_number
          ? { invoiceNumber: builder.editingInvoice.invoice_number }
          : {}),
      };
      await openAuthenticatedPdf(`/businesses/${businessId}/invoices/preview-pdf`, payload);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
      setFieldErrors(getFieldErrorMap(err));
    } finally {
      setBusyPdfPreview(false);
    }
  };

  const openNewBuilder = (goal: 'invoice' | 'quote' | 'recurring' = 'invoice') => {
    setMsg(null);
    setFieldErrors({});
    setBuilderGoal(goal);
    dispatch({ type: 'RESET_FOR_NEW' });
    setPreview(null);
    setShowBuilder(true);
    setBuilderStep(1);
    if (goal === 'invoice') onNavigate?.('/invoices/new');
  };

  const startModifyInvoice = async (
    invoiceId: number,
    mode: 'revise' | 'duplicate' | 'next_month' | 'credit_note' = 'revise'
  ) => {
    setMsg(null);
    try {
      const detail = await apiRequest<{
        invoice: any;
        items: any[];
        taxDetails: any;
        tdsDetails: any;
      }>(`/businesses/${businessId}/invoices/${invoiceId}`);
      const inv = detail.invoice;
      if (mode === 'revise' && inv.status === 'CANCELLED') {
        setMsg({ type: 'error', text: 'Cancelled invoices cannot be modified.' });
        return;
      }
      if (mode === 'credit_note' && (inv.status === 'DRAFT' || inv.status === 'CANCELLED')) {
        setMsg({
          type: 'error',
          text: 'Credit Notes can only be created against an issued invoice.',
        });
        return;
      }

      const loadedLines: LineDraft[] = (detail.items || []).map((it: any) => {
        const subItems = parseSavedSubItems(it.sub_items_json);
        const itemKind: CatalogItemKind =
          it.item_kind === 'EXPENSE' || subItems.length > 0 || Boolean(it.item_date)
            ? 'EXPENSE'
            : 'SERVICE';
        const qtyNum = Number((it.quantity_milli / 1000).toFixed(3));
        const billingUnit: 'QTY' | 'DAYS' =
          itemKind === 'SERVICE' &&
          isConsultationServiceName(it.description || '') &&
          it.quantity_milli !== 1000
            ? 'DAYS'
            : 'QTY';
        return {
          serviceId: it.service_id ? String(it.service_id) : '',
          itemKind,
          billingUnit,
          description: it.description || '',
          itemDate: it.item_date || '',
          subItems,
          sacCode: it.sac_code || '',
          qty: String(qtyNum),
          unitPrice: paiseToInput(it.unit_price_paise),
          discount: paiseToInput(it.discount_paise || 0),
          gstRateId: it.gst_rate_id ? String(it.gst_rate_id) : '',
        };
      });

      const tax = detail.taxDetails;
      const tds = detail.tdsDetails;
      const hasMonths = Boolean(inv.duration_months && inv.billing_period_from);
      const hasCustom = !hasMonths && Boolean(inv.billing_period_from || inv.billing_period_to);
      const todayIso = new Date().toISOString().slice(0, 10);
      const origDueGap = inv.due_date ? diffDaysIso(inv.invoice_date, inv.due_date) : 15;

      let targetInvoiceDate = inv.invoice_date;
      let targetDueDate = inv.due_date || '';
      let targetStartMonth = hasMonths
        ? String(inv.billing_period_from).slice(0, 7)
        : builder.startMonth;
      let targetCustomFrom = hasCustom ? inv.billing_period_from || '' : '';
      let targetCustomTo = hasCustom ? inv.billing_period_to || '' : '';

      if (mode === 'duplicate') {
        targetInvoiceDate = todayIso;
        targetDueDate = inv.due_date ? addDaysToIso(todayIso, origDueGap) : '';
      } else if (mode === 'next_month') {
        targetInvoiceDate = shiftIsoMonths(inv.invoice_date, 1);
        targetDueDate = inv.due_date ? addDaysToIso(targetInvoiceDate, origDueGap) : '';
        if (hasMonths) {
          const stepMonths = Math.max(1, Number(inv.duration_months || 1));
          const shiftedFrom = shiftIsoMonths(inv.billing_period_from, stepMonths);
          targetStartMonth = shiftedFrom.slice(0, 7);
        } else if (hasCustom) {
          targetCustomFrom = inv.billing_period_from
            ? shiftIsoMonths(inv.billing_period_from, 1)
            : '';
          targetCustomTo = inv.billing_period_to ? shiftIsoMonths(inv.billing_period_to, 1) : '';
        }
      } else if (mode === 'credit_note') {
        targetInvoiceDate = todayIso >= inv.invoice_date ? todayIso : inv.invoice_date;
        targetDueDate = '';
      }

      const isRevise = mode === 'revise';
      const isCreditNote = mode === 'credit_note';

      dispatch({
        type: 'PATCH',
        patch: {
          editingInvoice: isRevise
            ? {
                id: inv.id,
                invoice_number: inv.invoice_number,
                revision_number: Number(inv.revision_number || 0),
                status: inv.status,
                digitally_signed: Number(inv.digitally_signed || 0),
              }
            : null,
          revisionReason: '',
          documentType: isCreditNote
            ? 'CREDIT_NOTE'
            : (inv.document_type as InvoiceDocumentType) || 'INVOICE',
          originalInvoiceId: isCreditNote
            ? String(inv.id)
            : isRevise && inv.original_invoice_id
              ? String(inv.original_invoice_id)
              : '',
          reverseCharge: inv.reverse_charge === 1,
          isPureAgentReimbursement: inv.is_pure_agent_reimbursement === 1,
          invoiceNumber: isRevise && inv.status !== 'DRAFT' ? inv.invoice_number || '' : '',
          clientId: String(inv.client_id),
          templateId: inv.template_id ? String(inv.template_id) : '',
          bankAccountId: inv.bank_account_id ? String(inv.bank_account_id) : '',
          invoiceDate: targetInvoiceDate,
          dueDate: targetDueDate,
          durationMode: isCreditNote
            ? 'ONE_TIME'
            : hasMonths
              ? 'MONTHS'
              : hasCustom
                ? 'CUSTOM_DATES'
                : 'ONE_TIME',
          startMonth: targetStartMonth,
          durationMonths: hasMonths ? String(inv.duration_months) : builder.durationMonths,
          customFromDate: targetCustomFrom,
          customToDate: targetCustomTo,
          posStateCode: inv.place_of_supply_state_code || '',
          supplyOverride: tax?.is_supply_type_overridden === 1 ? tax.supply_type || '' : '',
          supplyAuthBy: tax?.is_supply_type_overridden === 1 ? tax.authorized_by || '' : '',
          supplyReason: tax?.is_supply_type_overridden === 1 ? tax.override_reason || '' : '',
          pricingMode: inv.pricing_mode || 'EXCLUSIVE',
          roundingMode: inv.rounding_mode || 'NEAREST_RUPEE',
          discountType: inv.discount_type || 'NONE',
          discountInput:
            inv.discount_type === 'PERCENTAGE'
              ? bpsToInput(inv.discount_value)
              : inv.discount_type === 'FIXED'
                ? paiseToInput(inv.discount_value)
                : '0',
          lines: loadedLines.length > 0 ? loadedLines : [defaultLineDraft()],
          tdsRuleId: tds?.tds_rule_id ? String(tds.tds_rule_id) : '',
          tdsMode: tds?.deduction_mode || '',
          tdsCustomBase: tds?.custom_base_paise ? paiseToInput(tds.custom_base_paise) : '',
          tdsIsOverridden: tds?.is_overridden === 1,
          tdsRateOverridePct: tds?.is_overridden === 1 ? bpsToInput(tds.rate_bps) : '',
          tdsAuthBy: tds?.authorized_by || '',
          tdsReason: tds?.override_reason || '',
          enforceThreshold: false,
          notes: inv.notes || '',
          digitallySign: isRevise ? inv.digitally_signed === 1 : false,
        },
      });
      setBuilderGoal('invoice');
      setPreview(null);
      setShowBuilder(true);
      onNavigate?.(
        mode === 'revise' ? `/invoices/${invoiceId}/edit` : `/invoices/new?source=${invoiceId}`
      );
      if (mode === 'duplicate') {
        setMsg({
          type: 'success',
          text: `Prefilled duplicate of ${inv.invoice_number}. Review dates and save as draft or issue.`,
        });
      } else if (mode === 'next_month') {
        setMsg({
          type: 'success',
          text: `Prefilled next month's bill from ${inv.invoice_number} (${targetInvoiceDate}).`,
        });
      } else if (mode === 'credit_note') {
        setMsg({
          type: 'success',
          text: `Creating Credit Note against ${inv.invoice_number} (${inv.invoice_date}). Adjust quantities or rates if partial.`,
        });
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const openSaveQuoteDialog = () => {
    setQuoteType('QUOTE');
    setQuoteValidUntil(builder.dueDate || addDaysToIso(builder.invoiceDate, 15));
    setQuoteModalOpen(true);
  };

  const submitQuoteWithStatus = async (quoteStatus: 'DRAFT' | 'SENT') => {
    setSavingWorkflow(true);
    setMsg(null);
    const payload = buildInvoicePayload(builder);
    try {
      const res = await apiRequest<{ quote: { quote_number: string } }>(
        `/businesses/${businessId}/quotes`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            quoteType,
            validUntil: quoteValidUntil || null,
            status: quoteStatus,
          }),
        }
      );
      setQuoteModalOpen(false);
      setShowBuilder(false);
      setBuilderGoal('invoice');
      setSubTab('quotes');
      setWorkflowRefreshKey((k) => k + 1);
      setMsg({
        type: 'success',
        text: `${quoteStatus === 'SENT' ? 'Issued' : 'Saved draft'} ${quoteType.toLowerCase()} ${res.quote.quote_number} outside statutory GST/TDS ledgers.`,
      });
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setSavingWorkflow(false);
    }
  };

  const handleConfirmSaveQuote = (e: React.FormEvent) => {
    e.preventDefault();
    void submitQuoteWithStatus('SENT');
  };

  const openSaveRecurringDialog = () => {
    const client = clients.find((c) => String(c.id) === builder.clientId);
    setRecTitle(client ? `Retainer — ${client.name}` : 'Monthly Retainer');
    setRecFrequency('MONTHLY');
    setRecStartDate(builder.invoiceDate || new Date().toISOString().slice(0, 10));
    setRecDueDays('15');
    setRecEndDate('');
    setRecAutoIssue(false);
    setRecurringModalOpen(true);
  };

  const handleConfirmSaveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWorkflow(true);
    setMsg(null);
    const payload = buildInvoicePayload(builder);
    try {
      const res = await apiRequest<{ recurring: { title: string; next_run_date: string } }>(
        `/businesses/${businessId}/recurring-invoices`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            title: recTitle.trim() || 'Recurring Invoice',
            frequency: recFrequency,
            startDate: recStartDate,
            endDate: recEndDate || null,
            dueDays: Math.max(0, Math.min(365, Number(recDueDays) || 0)),
            autoIssue: recAutoIssue,
          }),
        }
      );
      setRecurringModalOpen(false);
      setShowBuilder(false);
      setSubTab('recurring');
      setWorkflowRefreshKey((k) => k + 1);
      setMsg({
        type: 'success',
        text: `Scheduled "${res.recurring.title}" (next run ${res.recurring.next_run_date}).`,
      });
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setSavingWorkflow(false);
    }
  };

  const submitInvoice = async (targetStatus: 'DRAFT' | 'ISSUED') => {
    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    setMsg(null);
    setFieldErrors({});
    setBusyCreate(true);
    const payload = buildInvoicePayload(builder);
    try {
      if (builder.editingInvoice) {
        const isEditingDraft = builder.editingInvoice.status === 'DRAFT';
        if (isEditingDraft) {
          const res = await apiRequest<{ invoice: any }>(
            `/businesses/${businessId}/invoices/${builder.editingInvoice.id}`,
            {
              method: 'PUT',
              body: JSON.stringify({ ...payload, status: targetStatus }),
            }
          );
          setShowBuilder(false);
          dispatch({ type: 'PATCH', patch: { editingInvoice: null, revisionReason: '' } });
          setPreview(null);
          setMsg({
            type: 'success',
            text:
              targetStatus === 'ISSUED'
                ? `Issued invoice ${res.invoice.invoice_number} and updated GST/TDS ledgers.`
                : `Saved draft changes for ${res.invoice.invoice_number}.`,
          });
        } else {
          const nextRev = builder.editingInvoice.revision_number + 1;
          const revRes = await apiRequest<{ warnings?: string[] }>(
            `/businesses/${businessId}/invoices/${builder.editingInvoice.id}`,
            {
              method: 'PUT',
              body: JSON.stringify({
                ...payload,
                status: 'ISSUED',
                revisionReason:
                  builder.revisionReason.trim() || `Internal revision (Rev ${nextRev})`,
              }),
            }
          );
          setShowBuilder(false);
          dispatch({ type: 'PATCH', patch: { editingInvoice: null, revisionReason: '' } });
          setPreview(null);
          const warnNote =
            revRes.warnings && revRes.warnings.length > 0
              ? ` Notice: ${revRes.warnings.join(' ')}`
              : '';
          setMsg({
            type: 'success',
            text: `Saved Internal Revision Rev ${nextRev} for ${builder.editingInvoice.invoice_number} and updated GST/TDS ledgers.${warnNote}`,
          });
        }
      } else {
        const res = await apiRequest<{ invoice: any; warnings?: string[] }>(
          `/businesses/${businessId}/invoices`,
          {
            method: 'POST',
            body: JSON.stringify({ ...payload, status: targetStatus }),
          }
        );
        setShowBuilder(false);
        setPreview(null);
        dispatch({
          type: 'PATCH',
          patch: {
            documentType: 'INVOICE',
            originalInvoiceId: '',
            reverseCharge: false,
            isPureAgentReimbursement: false,
            notes: '',
            digitallySign: false,
          },
        });
        const warnNote =
          res.warnings && res.warnings.length > 0 ? ` Notice: ${res.warnings.join(' ')}` : '';
        const docLabel =
          res.invoice.document_type === 'CREDIT_NOTE'
            ? 'credit note'
            : res.invoice.document_type === 'DEBIT_NOTE'
              ? 'debit note'
              : 'invoice';
        setMsg({
          type: 'success',
          text:
            targetStatus === 'DRAFT'
              ? `Saved as draft (${res.invoice.invoice_number}). Issue it later with zero revision.`
              : `Issued ${docLabel} ${res.invoice.invoice_number} and updated GST/TDS ledgers.${warnNote}`,
        });
      }
      await loadInvoices();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
      setFieldErrors(getFieldErrorMap(err));
    } finally {
      submitInFlightRef.current = false;
      setBusyCreate(false);
    }
  };

  const createInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    setIssueConfirmationOpen(true);
  };

  const selectedClient = clients.find((client) => String(client.id) === builder.clientId);
  const selectedClientTds = tdsRules.find(
    (rule) => String(rule.id) === String(selectedClient?.default_tds_rule_id)
  );
  const selectedClientInvoices = invoices.filter(
    (invoice) => String(invoice.client_id) === builder.clientId
  );
  const selectedClientOutstanding = selectedClientInvoices.reduce(
    (sum, invoice) => sum + Math.max(0, invoice.remaining_balance_paise || 0),
    0
  );
  const invoiceYear = Number((builder.invoiceDate || '').slice(0, 4));
  const invoiceMonth = Number((builder.invoiceDate || '').slice(5, 7));
  const financialYearStart =
    Number.isFinite(invoiceYear) && invoiceMonth > 0
      ? invoiceMonth >= 4
        ? invoiceYear
        : invoiceYear - 1
      : new Date().getFullYear();
  const financialYearLabel = `${financialYearStart}-${String((financialYearStart + 1) % 100).padStart(2, '0')}`;
  const predictedInvoiceNumber = `${invoicePrefix}-${financialYearLabel}-${String(nextInvoiceSeq).padStart(seqPadding, '0')}`;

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
    <PageContainer>
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}
      {loadingInvoices && (
        <div className="text-xs text-[var(--text-muted)]">Loading invoices...</div>
      )}

      {showBuilder ? (
        <div className="space-y-3">
          <PageHeader
            eyebrow="Invoice workflow"
            title={
              <>
                {builder.editingInvoice
                  ? builder.editingInvoice.status === 'DRAFT'
                    ? `Edit Draft ${builder.editingInvoice.invoice_number}`
                    : `Internal Revision: ${builder.editingInvoice.invoice_number} (Creates Internal Rev ${builder.editingInvoice.revision_number + 1})`
                  : builderGoal === 'quote'
                    ? 'New Quote / Estimate / Proforma'
                    : builderGoal === 'recurring'
                      ? 'New Recurring Invoice Schedule'
                      : 'New Tax Invoice'}
              </>
            }
            description={
              <>
                {builder.editingInvoice
                  ? builder.editingInvoice.status === 'DRAFT'
                    ? 'Drafts do not consume an invoice sequence number or create revisions until issued.'
                    : 'Internal correction log only (not a statutory GST Credit/Debit Note). Cancelled invoices cannot be modified.'
                  : builderGoal === 'quote'
                    ? 'Build a non-tax quotation, estimate, or proforma invoice and issue it or save as draft'
                    : builderGoal === 'recurring'
                      ? 'Configure items & GST/TDS defaults once and schedule automatic recurring drafts'
                      : 'Configure billing duration, GST place-of-supply, line items, and save as draft or issue'}
              </>
            }
            actions={
              <>
                <div className="w-44">
                  <Select
                    aria-label="Document type"
                    value={builder.documentType}
                    disabled={Boolean(
                      builder.editingInvoice && builder.editingInvoice.status !== 'DRAFT'
                    )}
                    onChange={(event) => {
                      const nextType = event.target.value as InvoiceDocumentType;
                      dispatch({
                        type: 'PATCH',
                        patch: {
                          documentType: nextType,
                          ...(nextType === 'INVOICE' ? { originalInvoiceId: '' } : {}),
                        },
                      });
                    }}
                  >
                    <option value="INVOICE">Tax Invoice</option>
                    <option value="CREDIT_NOTE">Credit Note</option>
                    <option value="DEBIT_NOTE">Debit Note</option>
                  </Select>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onNavigate?.('/invoices');
                    setShowBuilder(false);
                    dispatch({
                      type: 'PATCH',
                      patch: { editingInvoice: null, revisionReason: '' },
                    });
                  }}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Back to Invoices List</span>
                </Button>
              </>
            }
          />
          <nav
            className="flex items-center overflow-x-auto py-1"
            aria-label="Jump to invoice section"
          >
            {[
              { label: 'Client & dates', target: 'invoice-step-client' },
              { label: 'Items & quantities', target: 'invoice-step-items' },
              { label: 'Review & save', target: 'invoice-step-review' },
            ].map(({ label, target }, index) => (
              <div key={label} className="flex min-w-0 items-center">
                {index > 0 && (
                  <span
                    aria-hidden="true"
                    className={`mx-2 h-px w-8 shrink-0 ${
                      index < builderStep
                        ? 'bg-[var(--accent-primary)]'
                        : 'bg-[var(--border-strong)]'
                    }`}
                  />
                )}
                <button
                  type="button"
                  aria-current={builderStep === index + 1 ? 'location' : undefined}
                  onClick={() => {
                    setBuilderStep(index + 1);
                    document.getElementById(target)?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }}
                  className={`group flex items-center gap-2 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold ${
                    builderStep === index + 1
                      ? 'text-[var(--accent-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] ${
                      builderStep === index + 1
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                        : index + 1 < builderStep
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {index + 1}
                  </span>
                  {label}
                </button>
              </div>
            ))}
          </nav>

          <form
            onSubmit={createInvoice}
            className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_clamp(320px,28%,440px)]"
          >
            <div className="min-w-0 space-y-3">
              <div
                id="invoice-step-client"
                className="grid scroll-mt-4 items-stretch gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
              >
                <Card className="flex h-full flex-col">
                  <CardHeader className="py-3">
                    <CardTitle as="h2" className="text-sm font-semibold">
                      Bill to
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col space-y-3 px-4 pb-4 pt-0">
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <Label htmlFor="inv-client" className="mb-0 text-xs">
                          Client
                        </Label>
                        <button
                          type="button"
                          className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline"
                          onClick={() => {
                            setInlineClientError(null);
                            setInlineClientOpen(true);
                          }}
                        >
                          + Add client
                        </button>
                      </div>
                      <Select
                        id="inv-client"
                        aria-invalid={Boolean(fieldErrors.clientId)}
                        value={builder.clientId}
                        onChange={(e) => handleClientChange(e.target.value)}
                        required
                      >
                        <option value="">Select a client</option>
                        {clients
                          .filter((c) => c.is_active === 1 || String(c.id) === builder.clientId)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </Select>
                      {fieldErrors.clientId && (
                        <p className="mt-1 text-xs text-[var(--status-danger)]">
                          {fieldErrors.clientId}
                        </p>
                      )}
                    </div>

                    {selectedClient && (
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/45 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                              {selectedClient.name}
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                              {selectedClient.billing_address}
                            </div>
                          </div>
                          {selectedClient.gstin && <Badge variant="success">GSTIN valid</Badge>}
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                          <div>
                            <span className="text-[var(--text-muted)]">GSTIN</span>
                            <div className="font-medium">
                              {selectedClient.gstin || 'Not registered'}
                            </div>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">Default TDS</span>
                            <div className="font-medium">
                              {selectedClientTds
                                ? `${selectedClientTds.section} · ${formatBps(selectedClientTds.rate_bps)}`
                                : 'From business default'}
                            </div>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">Place of Supply</span>
                            <div className="flex items-center gap-1.5 font-medium">
                              {selectedClient.state_name}{' '}
                              <button
                                type="button"
                                className="text-[var(--accent-primary)] hover:underline"
                                onClick={() => setEditingPlaceOfSupply((v) => !v)}
                              >
                                change
                              </button>
                            </div>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">Outstanding</span>
                            <div className="font-medium tabular-nums">
                              {formatInr(selectedClientOutstanding)}
                            </div>
                          </div>
                        </div>
                        {editingPlaceOfSupply && (
                          <div className="mt-3">
                            <Label htmlFor="inv-pos" className="text-xs">
                              Override Place of Supply
                            </Label>
                            <Select
                              id="inv-pos"
                              value={builder.posStateCode}
                              onChange={(e) => setField('posStateCode', e.target.value)}
                            >
                              {INDIAN_STATES.map((s) => (
                                <option key={s.code} value={s.code}>
                                  {s.code} — {s.name}
                                </option>
                              ))}
                            </Select>
                          </div>
                        )}
                      </div>
                    )}

                    {builder.documentType !== 'INVOICE' && (
                      <div>
                        <Label htmlFor="inv-orig-invoice">Original issued invoice</Label>
                        <Select
                          id="inv-orig-invoice"
                          value={builder.originalInvoiceId}
                          onChange={(e) => setField('originalInvoiceId', e.target.value)}
                          required
                        >
                          <option value="">Select original invoice</option>
                          {invoices
                            .filter(
                              (i) =>
                                (i.document_type ?? 'INVOICE') === 'INVOICE' &&
                                i.status !== 'DRAFT' &&
                                i.status !== 'CANCELLED'
                            )
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.invoice_number} — {i.client_name}
                              </option>
                            ))}
                        </Select>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="py-3">
                    <CardTitle as="h2" className="text-sm font-semibold">
                      Invoice details
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 px-4 pb-4 pt-0">
                    <div>
                      <Label className="text-xs">Invoice Number</Label>
                      {editingInvoiceNumber || builder.invoiceNumber ? (
                        <Input
                          id="inv-custom-number"
                          maxLength={16}
                          className="font-mono text-xs"
                          value={builder.invoiceNumber}
                          onChange={(e) => setField('invoiceNumber', e.target.value.toUpperCase())}
                          placeholder={predictedInvoiceNumber}
                        />
                      ) : (
                        <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-3 py-2">
                          <span className="font-mono text-xs font-semibold">
                            {predictedInvoiceNumber}
                          </span>
                          <button
                            type="button"
                            className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
                            onClick={() => setEditingInvoiceNumber(true)}
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="inv-date" className="text-xs">
                          Invoice Date
                        </Label>
                        <DatePicker
                          id="inv-date"
                          aria-label="Invoice Date"
                          value={builder.invoiceDate}
                          onChange={(value) => setField('invoiceDate', value)}
                        />
                      </div>
                      <div>
                        <Label htmlFor="inv-due-date" className="text-xs">
                          Due
                        </Label>
                        <DatePicker
                          id="inv-due-date"
                          aria-label="Due Date"
                          value={builder.dueDate}
                          onChange={(value) => setField('dueDate', value)}
                          min={builder.invoiceDate || undefined}
                          placeholder="Choose due date"
                        />
                      </div>
                    </div>
                    <div className="flex items-end gap-2">
                      <div className="min-w-0 flex-1">
                        <Label htmlFor="inv-start-month" className="text-xs">
                          Billing Period
                        </Label>
                        <Input
                          id="inv-start-month"
                          type="month"
                          value={builder.startMonth}
                          onChange={(e) => setField('startMonth', e.target.value)}
                          required
                        />
                      </div>
                      <div className="w-20">
                        <Label htmlFor="inv-months-num" className="text-xs">
                          Months
                        </Label>
                        <Input
                          id="inv-months-num"
                          type="number"
                          min={1}
                          max={60}
                          value={builder.durationMonths}
                          onChange={(e) => setField('durationMonths', e.target.value)}
                        />
                      </div>
                    </div>
                    {isDateEarlierThanLatest && (
                      <Alert variant="warning" title="Date sequence warning">
                        Invoice date is earlier than the latest issued invoice.
                      </Alert>
                    )}
                  </CardContent>
                </Card>
              </div>

              <div id="invoice-step-items" className="scroll-mt-4">
                <InvoiceLineItemsSection
                  businessId={businessId}
                  lines={builder.lines}
                  services={services}
                  gstRates={gstRates}
                  onSetLines={setLines}
                  onOpenRatesModal={() => setShowRatesModal(true)}
                  onRefresh={onRefresh}
                  onMessage={setMsg}
                />
              </div>

              {/* Section 3: Bank Account, Template & Pricing Options */}
              <Card id="invoice-step-review" className="scroll-mt-4">
                <CardHeader className="py-3">
                  <CardTitle as="h2" className="text-sm font-semibold">
                    3. Receiving Bank, PDF Template &amp; Pricing Options
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 px-4 pb-4 pt-0">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <Label htmlFor="inv-bank" className="text-xs mb-1">
                        Receiving Bank Account (for PDF)
                      </Label>
                      <Select
                        id="inv-bank"
                        className="h-8 py-1 text-xs"
                        value={builder.bankAccountId}
                        onChange={(e) => setField('bankAccountId', e.target.value)}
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
                      <Label htmlFor="inv-template" className="text-xs mb-1">
                        Invoice PDF Template
                      </Label>
                      <Select
                        id="inv-template"
                        className="h-8 py-1 text-xs"
                        value={builder.templateId}
                        onChange={(e) => setField('templateId', e.target.value)}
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
                      <Label htmlFor="inv-pricing" className="text-xs mb-1">
                        Pricing Mode
                      </Label>
                      <Select
                        id="inv-pricing"
                        className="h-8 py-1 text-xs"
                        value={builder.pricingMode}
                        onChange={(e) => setField('pricingMode', e.target.value as PricingMode)}
                      >
                        <option value="EXCLUSIVE">Exclusive GST</option>
                        <option value="INCLUSIVE">Inclusive GST</option>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="inv-rounding" className="text-xs mb-1">
                        Rounding Rule
                      </Label>
                      <Select
                        id="inv-rounding"
                        className="h-8 py-1 text-xs"
                        value={builder.roundingMode}
                        onChange={(e) => setField('roundingMode', e.target.value as RoundingMode)}
                      >
                        <option value="NEAREST_RUPEE">Nearest Rupee (₹)</option>
                        <option value="UP_RUPEE">Round Up Rupee (₹)</option>
                        <option value="DOWN_RUPEE">Round Down Rupee (₹)</option>
                        <option value="NONE">Exact Paise (No Rounding)</option>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="inv-discount-type" className="text-xs mb-1">
                        Invoice-Level Discount
                      </Label>
                      <div className="flex gap-2">
                        <Select
                          id="inv-discount-type"
                          className="h-8 py-1 text-xs"
                          value={builder.discountType}
                          onChange={(e) => setField('discountType', e.target.value as DiscountType)}
                        >
                          <option value="NONE">None</option>
                          <option value="PERCENTAGE">% Off</option>
                          <option value="FIXED">Fixed ₹</option>
                        </Select>
                        {builder.discountType !== 'NONE' && (
                          <Input
                            aria-label="Discount Value"
                            className="h-8 py-1 text-xs"
                            value={builder.discountInput}
                            onChange={(e) => setField('discountInput', e.target.value)}
                            placeholder={builder.discountType === 'PERCENTAGE' ? '10' : '1000'}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Section 4: Audited Tax Overrides */}
              <details className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-[var(--text-primary)]">
                  Advanced tax, TDS &amp; invoice notes
                </summary>
                <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-default)] p-3 md:grid-cols-2">
                  <Card className="space-y-2.5 p-3.5">
                    <div>
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        Supply Type Override (Audited)
                      </h2>
                    </div>
                    <div>
                      <Label htmlFor="supply-override">Override Supply Type</Label>
                      <Select
                        id="supply-override"
                        value={builder.supplyOverride}
                        onChange={(e) => setField('supplyOverride', e.target.value)}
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
                          value={builder.supplyAuthBy}
                          onChange={(e) => setField('supplyAuthBy', e.target.value)}
                          placeholder="Approver name"
                          disabled={!builder.supplyOverride}
                        />
                      </div>
                      <div>
                        <Label htmlFor="supply-reason">Override Reason</Label>
                        <Input
                          id="supply-reason"
                          value={builder.supplyReason}
                          onChange={(e) => setField('supplyReason', e.target.value)}
                          placeholder="Audit note"
                          disabled={!builder.supplyOverride}
                        />
                      </div>
                    </div>
                    <div className="pt-2 border-t border-[var(--border-default)] space-y-2">
                      <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                        <input
                          id="inv-reverse-charge"
                          type="checkbox"
                          className="h-3.5 w-3.5 rounded border-[var(--border-default)] accent-[var(--accent-primary)]"
                          checked={builder.reverseCharge}
                          onChange={(e) => setField('reverseCharge', e.target.checked)}
                        />
                        <span>Reverse Charge Applicable (CGST Rule 46(p))</span>
                      </label>
                      {builder.lines.some((l) => l.itemKind === 'EXPENSE') && (
                        <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                          <input
                            id="inv-pure-agent"
                            type="checkbox"
                            className="h-3.5 w-3.5 rounded border-[var(--border-default)] accent-[var(--accent-primary)]"
                            checked={builder.isPureAgentReimbursement}
                            onChange={(e) => setField('isPureAgentReimbursement', e.target.checked)}
                          />
                          <span>Pure Agent Reimbursement (CGST Rule 33)</span>
                        </label>
                      )}
                    </div>
                  </Card>

                  <Card className="space-y-2.5 p-3.5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Invoice TDS Configuration &amp; Override
                    </h2>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="inv-tds-rule">TDS Rule</Label>
                        <Select
                          id="inv-tds-rule"
                          value={builder.tdsRuleId}
                          onChange={(e) => setField('tdsRuleId', e.target.value)}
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
                          value={builder.tdsMode}
                          onChange={(e) => setField('tdsMode', e.target.value)}
                        >
                          <option value="">Rule Default</option>
                          <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                          <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                          <option value="CUSTOM_BASE">Custom Base</option>
                          <option value="NO_TDS">No TDS</option>
                        </Select>
                      </div>
                    </div>

                    {builder.tdsMode === 'CUSTOM_BASE' ? (
                      <div>
                        <Label htmlFor="inv-tds-custom">Custom TDS Base (INR)</Label>
                        <Input
                          id="inv-tds-custom"
                          value={builder.tdsCustomBase}
                          onChange={(e) => setField('tdsCustomBase', e.target.value)}
                          placeholder="e.g. 25000"
                        />
                      </div>
                    ) : (
                      <div>
                        <Label htmlFor="inv-tds-rate">Override Rate % (Optional)</Label>
                        <Input
                          id="inv-tds-rate"
                          value={builder.tdsRateOverridePct}
                          onChange={(e) =>
                            dispatch({
                              type: 'PATCH',
                              patch: {
                                tdsRateOverridePct: e.target.value,
                                tdsIsOverridden: Boolean(e.target.value.trim()),
                              },
                            })
                          }
                          placeholder="Optional %"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)] pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={builder.enforceThreshold}
                          onChange={(e) => setField('enforceThreshold', e.target.checked)}
                        />
                        <span>Enforce Threshold Gate</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={builder.tdsIsOverridden}
                          onChange={(e) => setField('tdsIsOverridden', e.target.checked)}
                        />
                        <span>Audited TDS Override</span>
                      </label>
                    </div>

                    {builder.tdsIsOverridden && (
                      <div className="grid grid-cols-2 gap-3">
                        <Input
                          placeholder="Authorized By"
                          aria-label="TDS Authorized By"
                          value={builder.tdsAuthBy}
                          onChange={(e) => setField('tdsAuthBy', e.target.value)}
                        />
                        <Input
                          placeholder="Override Reason"
                          aria-label="TDS Override Reason"
                          value={builder.tdsReason}
                          onChange={(e) => setField('tdsReason', e.target.value)}
                        />
                      </div>
                    )}
                  </Card>

                  <Card className="p-4 space-y-2">
                    <Label htmlFor="inv-notes">
                      Additional Payment Terms / Invoice Notes (Optional — appends to Template
                      Terms)
                    </Label>
                    <Textarea
                      id="inv-notes"
                      rows={2}
                      className="text-xs"
                      value={builder.notes}
                      onChange={(e) => setField('notes', e.target.value)}
                      placeholder="e.g. PO #4501 · 30 days net payment terms · Bank charges borne by remitter."
                    />
                  </Card>
                </div>
              </details>
            </div>

            <InvoiceCalculationSidebar
              preview={preview}
              previewStatus={previewStatus}
              previewError={previewError}
              editingInvoice={builder.editingInvoice}
              builderGoal={builderGoal}
              documentType={builder.documentType}
              revisionReason={builder.revisionReason}
              onRevisionReasonChange={(val) => setField('revisionReason', val)}
              digitallySign={builder.digitallySign}
              onDigitallySignChange={(val) => setField('digitallySign', val)}
              clientId={builder.clientId}
              busyPreview={busyPreview}
              busyPdfPreview={busyPdfPreview}
              busyCreate={busyCreate}
              onRecalculate={() => void runPreview()}
              onOpenSummaryReview={() => setSummaryModalOpen(true)}
              onPdfPreview={() => void runPdfPreview()}
              onSaveDraft={() => void submitInvoice('DRAFT')}
              onSaveAsQuote={openSaveQuoteDialog}
              onSaveAsRecurring={openSaveRecurringDialog}
            />
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <PageHeader
            eyebrow="Workspace"
            title="Invoices"
            description="Manage drafts, issued invoices, quotes, recurring schedules, and collections."
            actions={
              !readOnly ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    onNavigate?.('/invoices/new');
                    openNewBuilder('invoice');
                  }}
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  New Invoice
                </Button>
              ) : undefined
            }
          />
          <TabsList
            baseId="invoices-workspace"
            ariaLabel="Invoice workspace sections"
            value={subTab}
            onChange={(next) => {
              setSubTab(next);
              if (next === 'quotes') onNavigate?.('/quotes');
              else if (next === 'recurring') onNavigate?.('/recurring');
              else onNavigate?.('/invoices');
            }}
            items={[
              { id: 'invoices', label: 'Tax Invoices', badge: invoices.length },
              { id: 'quotes', label: 'Quotes & Proformas' },
              { id: 'recurring', label: 'Recurring Schedules' },
            ]}
          />

          {subTab === 'invoices' && (
            <TabsPanel baseId="invoices-workspace" id="invoices">
              <InvoiceListSection
                businessId={businessId}
                invoices={invoices}
                bankAccounts={bankAccounts}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                statusFilter={statusFilter}
                onStatusFilterChange={(nextStatus) => {
                  setStatusFilter(nextStatus);
                  const params = new URLSearchParams();
                  if (nextStatus && nextStatus !== 'ALL') params.set('status', nextStatus);
                  if (fromDate) params.set('from', fromDate);
                  if (toDate) params.set('to', toDate);
                  const qs = params.toString();
                  onNavigate?.(qs ? `/invoices?${qs}` : '/invoices');
                }}
                fromDate={fromDate}
                onFromDateChange={(nextFrom) => {
                  setFromDate(nextFrom);
                  const params = new URLSearchParams();
                  if (statusFilter && statusFilter !== 'ALL') params.set('status', statusFilter);
                  if (nextFrom) params.set('from', nextFrom);
                  if (toDate) params.set('to', toDate);
                  const qs = params.toString();
                  onNavigate?.(qs ? `/invoices?${qs}` : '/invoices');
                }}
                toDate={toDate}
                onToDateChange={(nextTo) => {
                  setToDate(nextTo);
                  const params = new URLSearchParams();
                  if (statusFilter && statusFilter !== 'ALL') params.set('status', statusFilter);
                  if (fromDate) params.set('from', fromDate);
                  if (nextTo) params.set('to', nextTo);
                  const qs = params.toString();
                  onNavigate?.(qs ? `/invoices?${qs}` : '/invoices');
                }}
                onNewInvoice={() => openNewBuilder('invoice')}
                onOpenInvoice={onOpenInvoice}
                onModifyInvoice={(id) => void startModifyInvoice(id, 'revise')}
                onDuplicateInvoice={(id) => void startModifyInvoice(id, 'duplicate')}
                onBillNextMonth={(id) => void startModifyInvoice(id, 'next_month')}
                onCreateCreditNote={(id) => void startModifyInvoice(id, 'credit_note')}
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
                readOnly={readOnly}
              />
            </TabsPanel>
          )}

          {subTab === 'quotes' && (
            <TabsPanel baseId="invoices-workspace" id="quotes">
              <QuotesSection
                businessId={businessId}
                refreshTrigger={workflowRefreshKey}
                onNewQuoteInBuilder={() => openNewBuilder('quote')}
                onOpenInvoice={onOpenInvoice}
                onConvertedToInvoice={(invId, invNum, status) => {
                  void loadInvoices();
                  onRefresh();
                  setSubTab('invoices');
                  setMsg({
                    type: 'success',
                    text: `Converted quote into ${status === 'DRAFT' ? 'draft' : 'issued'} invoice ${invNum}.`,
                  });
                  if (onOpenInvoice) onOpenInvoice(invId);
                }}
              />
            </TabsPanel>
          )}

          {subTab === 'recurring' && (
            <TabsPanel baseId="invoices-workspace" id="recurring">
              <RecurringSection
                businessId={businessId}
                refreshTrigger={workflowRefreshKey}
                onNewScheduleInBuilder={() => openNewBuilder('recurring')}
                onDraftsGenerated={() => {
                  void loadInvoices();
                  onRefresh();
                  setSubTab('invoices');
                }}
              />
            </TabsPanel>
          )}
        </div>
      )}

      <Dialog
        open={quoteModalOpen}
        onOpenChange={(open) => {
          if (!open) setQuoteModalOpen(false);
        }}
        labelledBy="save-quote-title"
        maxWidthClassName="max-w-md"
      >
        <DialogHeader
          titleId="save-quote-title"
          title="Save as Quote / Proforma"
          subtitle="Creates a non-tax proposal without entering GST/TDS ledgers"
          onClose={() => setQuoteModalOpen(false)}
        />
        <form onSubmit={(e) => void handleConfirmSaveQuote(e)}>
          <DialogBody className="space-y-3">
            <div>
              <Label htmlFor="quote-doc-type">Document Type</Label>
              <Select
                id="quote-doc-type"
                value={quoteType}
                onChange={(e) => setQuoteType(e.target.value as QuoteType)}
              >
                <option value="QUOTE">Quotation (QT)</option>
                <option value="ESTIMATE">Estimate (EST)</option>
                <option value="PROFORMA">Proforma Invoice (PI)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="quote-valid-until">Valid Until Date (Optional)</Label>
              <Input
                id="quote-valid-until"
                type="date"
                value={quoteValidUntil}
                onChange={(e) => setQuoteValidUntil(e.target.value)}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setQuoteModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={savingWorkflow}
              onClick={() => void submitQuoteWithStatus('DRAFT')}
            >
              Save as Draft
            </Button>
            <Button type="submit" variant="primary" disabled={savingWorkflow}>
              {savingWorkflow ? 'Issuing...' : 'Issue Quote / Proforma'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog
        open={recurringModalOpen}
        onOpenChange={(open) => {
          if (!open) setRecurringModalOpen(false);
        }}
        labelledBy="save-recurring-title"
        maxWidthClassName="max-w-md"
      >
        <DialogHeader
          titleId="save-recurring-title"
          title="Save Recurring Invoice Schedule"
          subtitle="Automatically prepares invoice drafts when due on app open"
          onClose={() => setRecurringModalOpen(false)}
        />
        <form onSubmit={(e) => void handleConfirmSaveRecurring(e)}>
          <DialogBody className="space-y-3">
            <div>
              <Label htmlFor="rec-title">Schedule Title *</Label>
              <Input
                id="rec-title"
                value={recTitle}
                onChange={(e) => setRecTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="rec-frequency">Frequency</Label>
                <Select
                  id="rec-frequency"
                  value={recFrequency}
                  onChange={(e) => setRecFrequency(e.target.value as RecurringFrequency)}
                >
                  <option value="WEEKLY">Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="YEARLY">Yearly</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="rec-start-date">Next Run Date *</Label>
                <Input
                  id="rec-start-date"
                  type="date"
                  value={recStartDate}
                  onChange={(e) => setRecStartDate(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="rec-due-days">Payment Terms (Days)</Label>
                <Input
                  id="rec-due-days"
                  type="number"
                  min={0}
                  max={365}
                  value={recDueDays}
                  onChange={(e) => setRecDueDays(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="rec-end-date">End Date (Optional)</Label>
                <Input
                  id="rec-end-date"
                  type="date"
                  value={recEndDate}
                  onChange={(e) => setRecEndDate(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={recAutoIssue}
                onChange={(e) => setRecAutoIssue(e.target.checked)}
              />
              <span>Auto-issue generated invoices (unchecked creates drafts for review)</span>
            </label>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRecurringModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={savingWorkflow}>
              {savingWorkflow ? 'Saving...' : 'Create Schedule'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <TenantServicesModal
        open={showRatesModal}
        onOpenChange={setShowRatesModal}
        business={{ id: businessId, name: businessName || 'Current Business' }}
        onUpdated={onRefresh}
      />
      <Dialog
        open={inlineClientOpen}
        onOpenChange={setInlineClientOpen}
        labelledBy="inline-client-title"
        maxWidthClassName="max-w-lg"
        dirty={Boolean(inlineClientName || inlineClientAddress)}
      >
        <DialogHeader
          titleId="inline-client-title"
          title="Create Client"
          subtitle="Add only the details needed to continue this invoice."
        />
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setInlineClientBusy(true);
            setInlineClientError(null);
            try {
              const res = await apiRequest<{ client: Client }>(
                `/businesses/${businessId}/clients`,
                {
                  method: 'POST',
                  body: JSON.stringify({
                    name: inlineClientName.trim(),
                    billing_address: inlineClientAddress.trim(),
                    state_code: inlineClientState,
                    gst_treatment: inlineClientGstTreatment,
                    gstin: inlineClientGstin.trim() || null,
                    is_active: true,
                  }),
                }
              );
              onRefresh();
              dispatch({
                type: 'PATCH',
                patch: { clientId: String(res.client.id), posStateCode: res.client.state_code },
              });
              setInlineClientName('');
              setInlineClientAddress('');
              setInlineClientGstin('');
              setInlineClientOpen(false);
            } catch (err) {
              setInlineClientError(err instanceof Error ? err.message : 'Unable to create client.');
            } finally {
              setInlineClientBusy(false);
            }
          }}
        >
          <DialogBody className="space-y-3">
            {inlineClientError && <Alert variant="danger">{inlineClientError}</Alert>}
            <div>
              <Label htmlFor="inline-client-name">Client Name</Label>
              <Input
                id="inline-client-name"
                data-autofocus="true"
                value={inlineClientName}
                onChange={(event) => setInlineClientName(event.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="inline-client-address">Billing Address</Label>
              <Input
                id="inline-client-address"
                value={inlineClientAddress}
                onChange={(event) => setInlineClientAddress(event.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="inline-client-state">State</Label>
                <Select
                  id="inline-client-state"
                  value={inlineClientState}
                  onChange={(event) => setInlineClientState(event.target.value)}
                >
                  {INDIAN_STATES.map((state) => (
                    <option key={state.code} value={state.code}>
                      {state.code} — {state.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="inline-client-treatment">GST Treatment</Label>
                <Select
                  id="inline-client-treatment"
                  value={inlineClientGstTreatment}
                  onChange={(event) => setInlineClientGstTreatment(event.target.value)}
                >
                  <option value="REGISTERED">Registered</option>
                  <option value="UNREGISTERED">Unregistered</option>
                  <option value="COMPOSITION">Composition</option>
                  <option value="SEZ">SEZ</option>
                  <option value="EXPORT">Export</option>
                  <option value="EXEMPT">Exempt</option>
                </Select>
              </div>
            </div>
            <div>
              <Label htmlFor="inline-client-gstin">GSTIN (Optional)</Label>
              <Input
                id="inline-client-gstin"
                value={inlineClientGstin}
                onChange={(event) => setInlineClientGstin(event.target.value.toUpperCase())}
                maxLength={15}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={inlineClientBusy}
              onClick={() => setInlineClientOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={inlineClientBusy}>
              {inlineClientBusy ? 'Creating...' : 'Create & use client'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
      <Dialog
        open={summaryModalOpen}
        onOpenChange={setSummaryModalOpen}
        labelledBy="invoice-summary-review-title"
        maxWidthClassName="max-w-2xl"
        closeOnBackdrop
      >
        <DialogHeader
          titleId="invoice-summary-review-title"
          title="Invoice Summary &amp; Review"
          subtitle="Verify parties, line items, GST, TDS, and final payable before saving or issuing."
          onClose={() => setSummaryModalOpen(false)}
        />
        <DialogBody className="space-y-4 text-sm">
          {(() => {
            const selectedClient = clients.find((c) => String(c.id) === builder.clientId);
            const jumpToSection = (sectionId: string) => {
              setSummaryModalOpen(false);
              window.setTimeout(() => {
                document
                  .getElementById(sectionId)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 60);
            };
            return (
              <>
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-3.5 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {businessName || 'Business'} &rarr; {selectedClient?.name || 'Select Client'}
                    </div>
                    <div className="text-[var(--text-secondary)]">
                      Invoice Date: <strong className="font-mono">{builder.invoiceDate}</strong>
                      {builder.dueDate ? (
                        <>
                          {' '}
                          &bull; Due Date: <strong className="font-mono">{builder.dueDate}</strong>
                        </>
                      ) : null}{' '}
                      &bull; POS: <strong>{builder.posStateCode}</strong>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => jumpToSection('invoice-step-client')}
                  >
                    Edit Client &amp; Dates
                  </Button>
                </div>

                <div className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Line Items ({builder.lines.length})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => jumpToSection('invoice-step-items')}
                    >
                      Edit Line Items
                    </Button>
                  </div>
                  <div className="divide-y divide-[var(--border-default)] text-xs">
                    {builder.lines.map((line, idx) => (
                      <div key={idx} className="py-1.5 flex items-center justify-between gap-3">
                        <span className="truncate text-[var(--text-primary)]">
                          {line.description || `Item ${idx + 1}`} &times; {line.qty || '1'}
                        </span>
                        <span className="font-mono shrink-0 text-[var(--text-secondary)]">
                          ₹{line.unitPrice || '0'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {preview && (
                  <div className="rounded-xl border border-[var(--border-default)] p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--border-default)]">
                      <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Tax &amp; Payable Breakdown
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => jumpToSection('invoice-step-review')}
                      >
                        Edit Tax &amp; Details
                      </Button>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Subtotal (Service Value)</span>
                      <span className="tabular-nums font-medium">
                        {formatInr(preview.serviceValuePaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Discounts</span>
                      <span className="tabular-nums">-{formatInr(preview.discountPaise)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">Taxable Value</span>
                      <span className="tabular-nums font-medium">
                        {formatInr(preview.taxableValuePaise)}
                      </span>
                    </div>
                    {preview.supplyType === 'INTRA_STATE' ? (
                      <>
                        <div className="flex justify-between">
                          <span className="text-[var(--text-secondary)]">CGST</span>
                          <span className="tabular-nums">{formatInr(preview.cgstPaise)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[var(--text-secondary)]">SGST</span>
                          <span className="tabular-nums">{formatInr(preview.sgstPaise)}</span>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">IGST</span>
                        <span className="tabular-nums">{formatInr(preview.igstPaise)}</span>
                      </div>
                    )}
                    {preview.roundingAdjustmentPaise !== 0 && (
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">Round-off</span>
                        <span className="tabular-nums">
                          {formatInr(preview.roundingAdjustmentPaise)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">
                        TDS ({preview.tds.tdsSection || 'None'})
                      </span>
                      <span className="tabular-nums text-[var(--status-warning)]">
                        -{formatInr(preview.tdsDeductionPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[var(--border-strong)] text-sm font-bold">
                      <span>Final Net Payable</span>
                      <span className="tabular-nums text-[var(--accent-primary)]">
                        {formatInr(preview.netPayablePaise)}
                      </span>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </DialogBody>
        <DialogFooter className="flex-wrap justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void runPdfPreview()}
            disabled={busyPdfPreview || !builder.clientId}
          >
            <FilePdf className="h-4 w-4 text-rose-500" aria-hidden="true" />
            <span>{busyPdfPreview ? 'Rendering PDF...' : 'Preview PDF'}</span>
          </Button>
          <div className="flex flex-wrap gap-2">
            {(!builder.editingInvoice || builder.editingInvoice.status === 'DRAFT') && (
              <Button
                type="button"
                variant="outline"
                disabled={busyCreate || !builder.clientId}
                onClick={() => {
                  setSummaryModalOpen(false);
                  void submitInvoice('DRAFT');
                }}
              >
                Save Draft
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              disabled={busyCreate || !builder.clientId}
              onClick={() => {
                setSummaryModalOpen(false);
                if (builder.editingInvoice && builder.editingInvoice.status !== 'DRAFT') {
                  void submitInvoice('ISSUED');
                } else {
                  setIssueConfirmationOpen(true);
                }
              }}
            >
              {builder.editingInvoice?.status === 'DRAFT'
                ? 'Issue Draft'
                : builder.editingInvoice
                  ? 'Save Revision'
                  : 'Issue Invoice'}
            </Button>
          </div>
        </DialogFooter>
      </Dialog>

      <ConfirmDialog
        open={issueConfirmationOpen}
        onOpenChange={setIssueConfirmationOpen}
        title={
          builder.editingInvoice?.status === 'DRAFT' ? 'Issue draft invoice?' : 'Issue invoice?'
        }
        description="Issuing allocates the permanent invoice identity and makes the financial record visible in tax and collection workflows. Review the PDF and totals before continuing."
        confirmLabel={builder.editingInvoice?.status === 'DRAFT' ? 'Issue draft' : 'Create & issue'}
        busy={busyCreate}
        onConfirm={async () => {
          setIssueConfirmationOpen(false);
          await submitInvoice('ISSUED');
        }}
      />
    </PageContainer>
  );
};
