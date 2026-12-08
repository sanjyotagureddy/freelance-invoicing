import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ArrowLeft, CalendarBlank, FilePdf } from '@phosphor-icons/react';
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
import { bpsToInput, formatBps, paiseToInput, parseRupeesToPaise } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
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
  newInvoiceTrigger,
}) => {
  const [invoices, setInvoices] = useState<InvoiceSummaryRow[]>([]);
  const [subTab, setSubTab] = useState<'invoices' | 'quotes' | 'recurring'>('invoices');
  const [workflowRefreshKey, setWorkflowRefreshKey] = useState(0);
  const [builderGoal, setBuilderGoal] = useState<'invoice' | 'quote' | 'recurring'>('invoice');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showBuilder, setShowBuilder] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyCreate, setBusyCreate] = useState(false);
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
      openNewBuilder();
    }
  }, [newInvoiceTrigger]);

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
  const resolvedPeriod =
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
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                {builder.editingInvoice
                  ? builder.editingInvoice.status === 'DRAFT'
                    ? `Edit Draft ${builder.editingInvoice.invoice_number}`
                    : `Internal Revision: ${builder.editingInvoice.invoice_number} (Creates Internal Rev ${builder.editingInvoice.revision_number + 1})`
                  : builderGoal === 'quote'
                    ? 'New Quote / Estimate / Proforma'
                    : builderGoal === 'recurring'
                      ? 'New Recurring Invoice Schedule'
                      : 'New Tax Invoice'}
              </h1>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {builder.editingInvoice
                  ? builder.editingInvoice.status === 'DRAFT'
                    ? 'Drafts do not consume an invoice sequence number or create revisions until issued.'
                    : 'Internal correction log only (not a statutory GST Credit/Debit Note). Cancelled invoices cannot be modified.'
                  : builderGoal === 'quote'
                    ? 'Build a non-tax quotation, estimate, or proforma invoice and issue it or save as draft'
                    : builderGoal === 'recurring'
                      ? 'Configure items & GST/TDS defaults once and schedule automatic recurring drafts'
                      : 'Configure billing duration, GST place-of-supply, line items, and save as draft or issue'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void runPdfPreview()}
                disabled={busyPdfPreview || !builder.clientId}
              >
                <FilePdf className="h-4 w-4 text-rose-500" aria-hidden="true" />
                <span>{busyPdfPreview ? 'Rendering PDF...' : 'Preview PDF'}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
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
            </div>
          </div>

          <form
            onSubmit={createInvoice}
            className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start"
          >
            <div className="xl:col-span-8 space-y-5">
              {/* Section 1: Client, Dates & Billing Period */}
              <Card>
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-2.5">
                  <CardTitle as="h2" className="flex items-center gap-2 text-sm font-semibold">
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
                    <div
                      className={
                        builder.documentType === 'INVOICE' ? 'md:col-span-4' : 'md:col-span-4'
                      }
                    >
                      <Label htmlFor="inv-doc-type" className="text-xs mb-1">
                        Document Type
                      </Label>
                      <Select
                        id="inv-doc-type"
                        className="h-8 py-1 text-xs"
                        value={builder.documentType}
                        disabled={Boolean(
                          builder.editingInvoice && builder.editingInvoice.status !== 'DRAFT'
                        )}
                        onChange={(e) => {
                          const nextType = e.target.value as InvoiceDocumentType;
                          dispatch({
                            type: 'PATCH',
                            patch: {
                              documentType: nextType,
                              ...(nextType === 'INVOICE' ? { originalInvoiceId: '' } : {}),
                            },
                          });
                        }}
                      >
                        <option value="INVOICE">Invoice / Bill (Regular)</option>
                        <option value="CREDIT_NOTE">Credit Note (CGST Sec 34)</option>
                        <option value="DEBIT_NOTE">Debit Note (CGST Sec 34)</option>
                      </Select>
                    </div>
                    {builder.documentType !== 'INVOICE' && (
                      <div className="md:col-span-8">
                        <Label htmlFor="inv-orig-invoice" className="text-xs mb-1">
                          Original Issued Invoice
                        </Label>
                        <Select
                          id="inv-orig-invoice"
                          aria-invalid={Boolean(fieldErrors.originalInvoiceId)}
                          className="h-8 py-1 text-xs"
                          value={builder.originalInvoiceId}
                          disabled={Boolean(
                            builder.editingInvoice && builder.editingInvoice.status !== 'DRAFT'
                          )}
                          onChange={(e) => {
                            const origId = e.target.value;
                            const orig = invoices.find((i) => String(i.id) === origId);
                            dispatch({
                              type: 'PATCH',
                              patch: {
                                originalInvoiceId: origId,
                                ...(orig?.client_id ? { clientId: String(orig.client_id) } : {}),
                                ...(orig?.place_of_supply_state_code
                                  ? { posStateCode: orig.place_of_supply_state_code }
                                  : {}),
                              },
                            });
                            if (fieldErrors.originalInvoiceId) {
                              setFieldErrors((p) => ({ ...p, originalInvoiceId: '' }));
                            }
                          }}
                          required
                        >
                          <option value="">-- Select Original Invoice --</option>
                          {invoices
                            .filter(
                              (i) =>
                                (i.document_type ?? 'INVOICE') === 'INVOICE' &&
                                i.status !== 'DRAFT' &&
                                i.status !== 'CANCELLED'
                            )
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.invoice_number} — {i.client_name} ({i.invoice_date})
                              </option>
                            ))}
                        </Select>
                        {fieldErrors.originalInvoiceId && (
                          <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                            {fieldErrors.originalInvoiceId}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-7">
                      <Label htmlFor="inv-client" className="text-xs mb-1">
                        Client
                      </Label>
                      <Select
                        id="inv-client"
                        aria-invalid={Boolean(fieldErrors.clientId)}
                        className="h-8 py-1 text-xs"
                        value={builder.clientId}
                        onChange={(e) => {
                          handleClientChange(e.target.value);
                          if (fieldErrors.clientId) setFieldErrors((p) => ({ ...p, clientId: '' }));
                        }}
                        required
                      >
                        <option value="">-- Select Client --</option>
                        {clients
                          .filter((c) => c.is_active === 1 || String(c.id) === builder.clientId)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.state_name}){c.is_active === 0 ? ' [Inactive]' : ''}
                            </option>
                          ))}
                      </Select>
                      {fieldErrors.clientId && (
                        <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                          {fieldErrors.clientId}
                        </p>
                      )}
                    </div>
                    <div className="md:col-span-5">
                      <Label htmlFor="inv-pos" className="text-xs mb-1">
                        Place of Supply (GST State)
                      </Label>
                      <Select
                        id="inv-pos"
                        className="h-8 py-1 text-xs"
                        value={builder.posStateCode}
                        onChange={(e) => setField('posStateCode', e.target.value)}
                      >
                        {INDIAN_STATES.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.code} - {s.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  {(!builder.editingInvoice || builder.editingInvoice.status === 'DRAFT') && (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <Label htmlFor="inv-custom-number" className="text-xs">
                          Custom Invoice Number (Optional — leave blank to auto-number)
                        </Label>
                        <span
                          className={`text-xs font-mono tabular-nums ${
                            builder.invoiceNumber.length > 16 ||
                            (builder.invoiceNumber.length > 0 &&
                              !/^[A-Za-z0-9-/]+$/.test(builder.invoiceNumber))
                              ? 'text-[var(--status-danger)] font-semibold'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {builder.invoiceNumber.length}/16 chars
                        </span>
                      </div>
                      <Input
                        id="inv-custom-number"
                        className="h-8 py-1 text-xs font-mono"
                        value={builder.invoiceNumber}
                        aria-invalid={Boolean(
                          fieldErrors.invoiceNumber ||
                          builder.invoiceNumber.length > 16 ||
                          (builder.invoiceNumber.length > 0 &&
                            !/^[A-Za-z0-9-/]+$/.test(builder.invoiceNumber))
                        )}
                        onChange={(e) => {
                          setField('invoiceNumber', e.target.value.toUpperCase());
                          if (fieldErrors.invoiceNumber) {
                            setFieldErrors((p) => ({ ...p, invoiceNumber: '' }));
                          }
                        }}
                        placeholder="e.g. INV-2026-27-0001"
                      />
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        GST Rule 46(b): max 16 characters, using only letters (A–Z), digits (0–9),
                        hyphen (<code className="font-mono">-</code>), or slash (
                        <code className="font-mono">/</code>).
                      </p>
                      {builder.invoiceNumber.length > 0 &&
                        !/^[A-Za-z0-9-/]+$/.test(builder.invoiceNumber) && (
                          <p className="text-xs text-[var(--status-danger)] mt-0.5" role="alert">
                            Only letters, digits, hyphen (-), and slash (/) are permitted.
                          </p>
                        )}
                      {builder.invoiceNumber.length > 16 && (
                        <p className="text-xs text-[var(--status-danger)] mt-0.5" role="alert">
                          Exceeds the 16-character GST Rule 46(b) limit.
                        </p>
                      )}
                      {fieldErrors.invoiceNumber && (
                        <p className="text-xs text-[var(--status-danger)] mt-0.5" role="alert">
                          {fieldErrors.invoiceNumber}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-end gap-2.5">
                    <div className="w-36">
                      <Label htmlFor="inv-date" className="text-xs mb-1">
                        Invoice Date
                      </Label>
                      <Input
                        id="inv-date"
                        type="date"
                        aria-invalid={Boolean(fieldErrors.invoiceDate)}
                        className="h-8 py-1 text-xs"
                        value={builder.invoiceDate}
                        onChange={(e) => {
                          setField('invoiceDate', e.target.value);
                          if (fieldErrors.invoiceDate) {
                            setFieldErrors((p) => ({ ...p, invoiceDate: '' }));
                          }
                        }}
                        required
                      />
                      {fieldErrors.invoiceDate && (
                        <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                          {fieldErrors.invoiceDate}
                        </p>
                      )}
                    </div>
                    <div className="w-36">
                      <Label htmlFor="inv-due-date" className="text-xs mb-1">
                        Due Date (Opt.)
                      </Label>
                      <Input
                        id="inv-due-date"
                        type="date"
                        className="h-8 py-1 text-xs"
                        value={builder.dueDate}
                        onChange={(e) => setField('dueDate', e.target.value)}
                      />
                    </div>
                    <div className="w-40">
                      <Label htmlFor="inv-dur-mode" className="text-xs mb-1">
                        Billing Period
                      </Label>
                      <Select
                        id="inv-dur-mode"
                        className="h-8 py-1 text-xs"
                        value={builder.durationMode}
                        onChange={(e) =>
                          setField(
                            'durationMode',
                            e.target.value as 'MONTHS' | 'CUSTOM_DATES' | 'ONE_TIME'
                          )
                        }
                      >
                        <option value="MONTHS">Monthly / Months</option>
                        <option value="CUSTOM_DATES">Custom Dates</option>
                        <option value="ONE_TIME">One-Time / Milestone</option>
                      </Select>
                    </div>

                    {builder.durationMode === 'MONTHS' && (
                      <>
                        <div className="w-40">
                          <Label htmlFor="inv-start-month" className="text-xs mb-1">
                            Start Month
                          </Label>
                          <Input
                            id="inv-start-month"
                            type="month"
                            className="h-8 py-1 text-xs"
                            value={builder.startMonth}
                            onChange={(e) => setField('startMonth', e.target.value)}
                            required
                          />
                        </div>
                        <div className="w-20">
                          <Label htmlFor="inv-months-num" className="text-xs mb-1">
                            Months
                          </Label>
                          <Input
                            id="inv-months-num"
                            type="number"
                            min={1}
                            max={60}
                            className="h-8 py-1 text-xs"
                            value={builder.durationMonths}
                            onChange={(e) => setField('durationMonths', e.target.value)}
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

                    {builder.durationMode === 'CUSTOM_DATES' && (
                      <>
                        <div className="w-36">
                          <Label htmlFor="inv-period-from" className="text-xs mb-1">
                            Period From
                          </Label>
                          <Input
                            id="inv-period-from"
                            type="date"
                            className="h-8 py-1 text-xs"
                            value={builder.customFromDate}
                            onChange={(e) => setField('customFromDate', e.target.value)}
                          />
                        </div>
                        <div className="w-36">
                          <Label htmlFor="inv-period-to" className="text-xs mb-1">
                            Period To
                          </Label>
                          <Input
                            id="inv-period-to"
                            type="date"
                            className="h-8 py-1 text-xs"
                            value={builder.customToDate}
                            onChange={(e) => setField('customToDate', e.target.value)}
                          />
                        </div>
                      </>
                    )}
                  </div>
                  {isDateEarlierThanLatest && (
                    <Alert variant="warning" title="Chronological Date Warning">
                      Invoice date (<strong>{builder.invoiceDate}</strong>) is earlier than your
                      latest issued invoice date (<strong>{latestIssuedInvoiceDate}</strong>).
                      Verify GST chronological sequencing before issuing.
                    </Alert>
                  )}
                </CardContent>
              </Card>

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

              {/* Section 3: Bank Account, Template & Pricing Options */}
              <Card>
                <CardHeader className="pb-2.5">
                  <CardTitle as="h2" className="text-sm font-semibold">
                    3. Receiving Bank, PDF Template &amp; Pricing Options
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-3">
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Card className="p-5 space-y-3.5">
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

                <Card className="p-5 space-y-3.5">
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
                    Additional Payment Terms / Invoice Notes (Optional — appends to Template Terms)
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
              onPdfPreview={() => void runPdfPreview()}
              onSaveDraft={() => void submitInvoice('DRAFT')}
              onSaveAsQuote={openSaveQuoteDialog}
              onSaveAsRecurring={openSaveRecurringDialog}
            />
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] pb-2.5">
            <Button
              size="sm"
              variant={subTab === 'invoices' ? 'primary' : 'outline'}
              onClick={() => setSubTab('invoices')}
            >
              Tax Invoices ({invoices.length})
            </Button>
            <Button
              size="sm"
              variant={subTab === 'quotes' ? 'primary' : 'outline'}
              onClick={() => setSubTab('quotes')}
            >
              Quotes &amp; Proformas
            </Button>
            <Button
              size="sm"
              variant={subTab === 'recurring' ? 'primary' : 'outline'}
              onClick={() => setSubTab('recurring')}
            >
              Recurring Schedules
            </Button>
          </div>

          {subTab === 'invoices' && (
            <InvoiceListSection
              businessId={businessId}
              invoices={invoices}
              bankAccounts={bankAccounts}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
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
            />
          )}

          {subTab === 'quotes' && (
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
          )}

          {subTab === 'recurring' && (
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
    </div>
  );
};
