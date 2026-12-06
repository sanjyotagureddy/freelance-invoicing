import type {
  CatalogItemKind,
  DiscountType,
  PricingMode,
  RoundingMode,
  SupplyType,
} from '../../../shared/types';
import { paiseToInput, parsePercentToBps, parseRupeesToPaise } from '../../utils/format';

export interface SubItemDraft {
  label: string;
  date: string;
  amount: string;
}

export interface LineDraft {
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

export interface EditingInvoiceMeta {
  id: number;
  invoice_number: string;
  revision_number: number;
  status: string;
  digitally_signed: number;
}

export interface InvoiceBuilderState {
  editingInvoice: EditingInvoiceMeta | null;
  revisionReason: string;
  invoiceNumber: string;
  clientId: string;
  invoiceDate: string;
  dueDate: string;
  durationMode: 'MONTHS' | 'CUSTOM_DATES' | 'ONE_TIME';
  startMonth: string;
  durationMonths: string;
  customFromDate: string;
  customToDate: string;
  posStateCode: string;
  pricingMode: PricingMode;
  roundingMode: RoundingMode;
  discountType: DiscountType;
  discountInput: string;
  bankAccountId: string;
  templateId: string;
  supplyOverride: string;
  supplyAuthBy: string;
  supplyReason: string;
  tdsRuleId: string;
  tdsMode: string;
  tdsCustomBase: string;
  tdsRateOverridePct: string;
  tdsIsOverridden: boolean;
  tdsAuthBy: string;
  tdsReason: string;
  enforceThreshold: boolean;
  notes: string;
  digitallySign: boolean;
  lines: LineDraft[];
}

export type InvoiceBuilderAction =
  | { type: 'RESET_FOR_NEW'; todayIso?: string }
  | {
      type: 'SET_FIELD';
      field: keyof InvoiceBuilderState;
      value: InvoiceBuilderState[keyof InvoiceBuilderState];
    }
  | { type: 'PATCH'; patch: Partial<InvoiceBuilderState> }
  | { type: 'SET_LINES'; updater: (prev: LineDraft[]) => LineDraft[] };

export function defaultLineDraft(): LineDraft {
  return {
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
  };
}

export function createInitialBuilderState(
  todayIso = new Date().toISOString().slice(0, 10)
): InvoiceBuilderState {
  return {
    editingInvoice: null,
    revisionReason: '',
    invoiceNumber: '',
    clientId: '',
    invoiceDate: todayIso,
    dueDate: '',
    durationMode: 'MONTHS',
    startMonth: todayIso.slice(0, 7),
    durationMonths: '1',
    customFromDate: '',
    customToDate: '',
    posStateCode: '',
    pricingMode: 'EXCLUSIVE',
    roundingMode: 'NEAREST_RUPEE',
    discountType: 'NONE',
    discountInput: '0',
    bankAccountId: '',
    templateId: '',
    supplyOverride: '',
    supplyAuthBy: '',
    supplyReason: '',
    tdsRuleId: '',
    tdsMode: '',
    tdsCustomBase: '',
    tdsRateOverridePct: '',
    tdsIsOverridden: false,
    tdsAuthBy: '',
    tdsReason: '',
    enforceThreshold: false,
    notes: '',
    digitallySign: false,
    lines: [defaultLineDraft()],
  };
}

export function invoiceBuilderReducer(
  state: InvoiceBuilderState,
  action: InvoiceBuilderAction
): InvoiceBuilderState {
  switch (action.type) {
    case 'RESET_FOR_NEW': {
      const fresh = createInitialBuilderState(action.todayIso);
      return {
        ...fresh,
        clientId: state.clientId,
        posStateCode: state.posStateCode,
        bankAccountId: state.bankAccountId,
        templateId: state.templateId,
      };
    }
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };
    case 'PATCH':
      return { ...state, ...action.patch };
    case 'SET_LINES':
      return { ...state, lines: action.updater(state.lines) };
  }
}

export function parseSavedSubItems(rawJson: unknown): SubItemDraft[] {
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

export function resolveSubItemPlaceholder(serviceName: string, description: string): string {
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

export function hasSubItemAmounts(subItems: SubItemDraft[]): boolean {
  return subItems.some((s) => s.amount.trim().length > 0);
}

export function syncLineWithSubItems(line: LineDraft): LineDraft {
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

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function computeMonthPeriod(
  startMonthYm: string,
  months: number
): { from: string; to: string; label: string } {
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

export function buildInvoicePayload(state: InvoiceBuilderState) {
  const computedDurationMonths = Math.min(
    60,
    Math.max(1, Math.trunc(Number(state.durationMonths) || 1))
  );
  const resolvedPeriod =
    state.durationMode === 'MONTHS'
      ? {
          ...computeMonthPeriod(state.startMonth, computedDurationMonths),
          months: computedDurationMonths,
        }
      : state.durationMode === 'CUSTOM_DATES'
        ? {
            from: state.customFromDate || null,
            to: state.customToDate || null,
            label:
              state.customFromDate && state.customToDate
                ? `${state.customFromDate} to ${state.customToDate}`
                : state.customFromDate || state.customToDate || null,
            months: null,
          }
        : { from: null, to: null, label: null, months: null };

  return {
    clientId: Number(state.clientId),
    templateId: state.templateId ? Number(state.templateId) : null,
    bankAccountId: state.bankAccountId ? Number(state.bankAccountId) : null,
    ...(state.invoiceNumber.trim() ? { invoiceNumber: state.invoiceNumber.trim() } : {}),
    invoiceDate: state.invoiceDate,
    dueDate: state.dueDate || null,
    billingPeriodFrom: resolvedPeriod.from,
    billingPeriodTo: resolvedPeriod.to,
    durationMonths: resolvedPeriod.months,
    billingPeriodLabel: resolvedPeriod.label,
    placeOfSupplyStateCode: state.posStateCode || null,
    supplyTypeOverride: (state.supplyOverride as SupplyType) || null,
    supplyTypeAuthorizedBy: state.supplyOverride ? state.supplyAuthBy.trim() || null : null,
    supplyTypeOverrideReason: state.supplyOverride ? state.supplyReason.trim() || null : null,
    pricingMode: state.pricingMode,
    roundingMode: state.roundingMode,
    discountType: state.discountType,
    discountValue:
      state.discountType === 'PERCENTAGE'
        ? parsePercentToBps(state.discountInput)
        : state.discountType === 'FIXED'
          ? parseRupeesToPaise(state.discountInput)
          : 0,
    items: state.lines.map((l) => ({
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
      sacCode: l.sacCode || null,
      quantityMilli: Math.max(1, Math.round((Number(l.qty) || 1) * 1000)),
      unitPricePaise: parseRupeesToPaise(l.unitPrice || '0'),
      discountPaise: parseRupeesToPaise(l.discount || '0'),
      gstRateId: l.gstRateId ? Number(l.gstRateId) : null,
      gstTaxabilityOverride: l.itemKind === 'EXPENSE' && !l.gstRateId ? ('NON_GST' as const) : null,
    })),
    tds: {
      tdsRuleId: state.tdsRuleId ? Number(state.tdsRuleId) : undefined,
      deductionMode: (state.tdsMode as any) || undefined,
      rateBps: state.tdsRateOverridePct.trim()
        ? parsePercentToBps(state.tdsRateOverridePct)
        : undefined,
      customBasePaise:
        state.tdsMode === 'CUSTOM_BASE'
          ? parseRupeesToPaise(state.tdsCustomBase || '0')
          : undefined,
      enforceThreshold: state.enforceThreshold,
      isOverridden: state.tdsIsOverridden,
      authorizedBy: state.tdsIsOverridden ? state.tdsAuthBy.trim() || null : null,
      overrideReason: state.tdsIsOverridden ? state.tdsReason.trim() || null : null,
    },
    notes: state.notes.trim() || null,
    digitallySign: state.digitallySign,
  };
}
