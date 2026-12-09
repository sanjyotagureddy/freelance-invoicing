import type { DatabaseSync } from 'node:sqlite';
import type {
  DiscountType,
  GstConfiguration,
  GstRate,
  GstTaxabilityType,
  InvoiceDocumentType,
  PricingMode,
  RoundingMode,
  SupplyType,
  TdsConfiguration,
  TdsDeductionMode,
  TdsRule,
} from '../../shared/types.js';
import { findStateByCode } from '../../shared/indianStates.js';
import {
  computeSubItemAmountPaise,
  type FuelType,
  type InvoiceSubItem,
} from '../../shared/subItems.js';
import { badRequest, notFound } from '../utils/errors.js';
import {
  getFinancialYearForDate,
  isEffectiveOnDate,
  mulDivRoundHalfUp,
  roundPaiseToRupee,
} from './money.js';

export interface InvoiceSubItemInput {
  label: string;
  date?: string | null;
  quantityMilli?: number | null;
  unitPricePaise?: number | null;
  unit?: string | null;
  fuelType?: FuelType | null;
  amountPaise?: number | null;
}

export interface InvoiceLineInput {
  serviceId?: number | null;
  itemKind?: 'SERVICE' | 'EXPENSE';
  description: string;
  itemDate?: string | null;
  subItems?: InvoiceSubItemInput[];
  sacCode?: string | null;
  quantityMilli: number; // 1000 = 1.000
  unitPricePaise: number;
  discountPaise?: number;
  pricingMode?: PricingMode;
  gstRateId?: number | null;
  gstRateBpsOverride?: number | null;
  gstTaxabilityOverride?: GstTaxabilityType | null;
}

export interface TdsOverrideInput {
  tdsRuleId?: number | null;
  deductionMode?: TdsDeductionMode;
  rateBps?: number | null;
  customBasePaise?: number | null;
  enforceThreshold?: boolean;
  isOverridden?: boolean;
  overrideReason?: string | null;
  authorizedBy?: string | null;
}

export interface InvoiceCalculationInput {
  businessId: number;
  clientId: number;
  invoiceDate: string;
  placeOfSupplyStateCode?: string | null;
  supplyTypeOverride?: SupplyType | null;
  supplyTypeOverrideReason?: string | null;
  supplyTypeAuthorizedBy?: string | null;
  pricingMode?: PricingMode;
  roundingMode?: RoundingMode;
  discountType?: DiscountType;
  discountValue?: number; // bps if PERCENTAGE, paise if FIXED
  items: InvoiceLineInput[];
  tds?: TdsOverrideInput;
  documentType?: InvoiceDocumentType;
  originalInvoiceId?: number | null;
  reverseCharge?: boolean;
  lutArn?: string | null;
  actualCashReceivedPaise?: number;
  excludeInvoiceIdForThreshold?: number | null;
}

export interface CalculatedLineItem {
  serviceId: number | null;
  itemKind: 'SERVICE' | 'EXPENSE';
  description: string;
  itemDate: string | null;
  subItems: InvoiceSubItem[];
  sacCode: string | null;
  quantityMilli: number;
  unitPricePaise: number;
  lineDiscountPaise: number;
  allocatedInvoiceDiscountPaise: number;
  totalDiscountPaise: number;
  pricingMode: PricingMode;
  gstTaxability: GstTaxabilityType;
  gstRateId: number | null;
  gstRateBps: number;
  serviceValuePaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalGstPaise: number;
  lineTotalPaise: number;
}

export interface TaxRateBreakdownEntry {
  gstRateId: number | null;
  rateBps: number;
  taxability: GstTaxabilityType;
  sacCode: string | null;
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalGstPaise: number;
}

export interface InvoiceCalculationResult {
  financialYear: string;
  gstEnabled: boolean;
  gstin: string | null;
  lutArn: string | null;
  reverseCharge: boolean;
  registrationType: string;
  businessStateCode: string;
  businessStateName: string;
  placeOfSupplyStateCode: string;
  placeOfSupplyStateName: string;
  autoDeterminedSupplyType: SupplyType;
  supplyType: SupplyType;
  isSupplyTypeOverridden: boolean;
  supplyTypeOverrideReason: string | null;
  supplyTypeAuthorizedBy: string | null;
  pricingMode: PricingMode;
  roundingMode: RoundingMode;
  serviceValuePaise: number;
  discountPaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  gstAmountPaise: number;
  roundingAdjustmentPaise: number;
  grossInvoiceAmountPaise: number;
  tds: {
    tdsApplicable: boolean;
    tdsRuleId: number | null;
    tdsName: string | null;
    tdsSection: string | null;
    deductionMode: TdsDeductionMode;
    rateBps: number;
    thresholdPaise: number;
    cumulativeClientFyBasePaise: number;
    thresholdExceeded: boolean;
    deductionBasePaise: number;
    customBasePaise: number | null;
    tdsAmountPaise: number;
    isOverridden: boolean;
    overrideReason: string | null;
    authorizedBy: string | null;
  };
  tdsDeductionPaise: number;
  netPayablePaise: number;
  actualCashReceivedPaise: number;
  tdsCreditReceivablePaise: number;
  remainingBalancePaise: number;
  items: CalculatedLineItem[];
  rateBreakdown: TaxRateBreakdownEntry[];
}

function selectEffectiveGstConfig(
  db: DatabaseSync,
  businessId: number,
  dateIso: string
): GstConfiguration | undefined {
  const rows = db
    .prepare(
      `SELECT * FROM gst_configurations
       WHERE business_id = ? AND is_active = 1
       ORDER BY effective_from DESC, id DESC`
    )
    .all(businessId) as unknown as GstConfiguration[];
  return rows.find((r) => isEffectiveOnDate(dateIso, r.effective_from, r.effective_to)) || rows[0];
}

function selectEffectiveTdsConfig(
  db: DatabaseSync,
  businessId: number,
  dateIso: string
): TdsConfiguration | undefined {
  const rows = db
    .prepare(
      `SELECT * FROM tds_configurations
       WHERE business_id = ? AND is_active = 1
       ORDER BY effective_from DESC, id DESC`
    )
    .all(businessId) as unknown as TdsConfiguration[];
  return rows.find((r) => isEffectiveOnDate(dateIso, r.effective_from, r.effective_to)) || rows[0];
}

function selectGstRateById(
  db: DatabaseSync,
  businessId: number,
  rateId: number,
  dateIso: string
): GstRate | undefined {
  const rate = db
    .prepare('SELECT * FROM gst_rates WHERE id = ? AND business_id = ?')
    .get(rateId, businessId) as unknown as GstRate | undefined;
  if (!rate) {
    throw notFound(`GST rate #${rateId} not found for business ${businessId}`);
  }
  if (rate.is_active === 1 && isEffectiveOnDate(dateIso, rate.effective_from, rate.effective_to)) {
    return rate;
  }
  const replacement = (
    db
      .prepare(
        `SELECT * FROM gst_rates
         WHERE business_id = ? AND name = ? AND is_active = 1
         ORDER BY effective_from DESC, id DESC`
      )
      .all(businessId, rate.name) as unknown as GstRate[]
  ).find((r) => isEffectiveOnDate(dateIso, r.effective_from, r.effective_to));
  if (replacement) {
    return replacement;
  }
  throw badRequest(`GST rate "${rate.name}" is inactive or not effective on ${dateIso}`);
}

function selectTdsRule(
  db: DatabaseSync,
  businessId: number,
  ruleId: number,
  dateIso: string
): TdsRule | undefined {
  const rule = db
    .prepare('SELECT * FROM tds_rules WHERE id = ? AND business_id = ?')
    .get(ruleId, businessId) as unknown as TdsRule | undefined;
  if (!rule) return undefined;
  // If another active version of the same section/name exists for this invoice date, prefer exact effective match
  if (rule.is_active === 1 && isEffectiveOnDate(dateIso, rule.effective_from, rule.effective_to)) {
    return rule;
  }
  const effectiveMatch = (
    db
      .prepare(
        `SELECT * FROM tds_rules
         WHERE business_id = ? AND section = ? AND is_active = 1
         ORDER BY effective_from DESC, id DESC`
      )
      .all(businessId, rule.section) as unknown as TdsRule[]
  ).find((r) => r.id === ruleId || isEffectiveOnDate(dateIso, r.effective_from, r.effective_to));
  return effectiveMatch || rule;
}

function splitGstPaise(
  totalGstPaise: bigint,
  supplyType: SupplyType,
  cgstBps: number,
  sgstBps: number
): { cgst: bigint; sgst: bigint; igst: bigint } {
  if (
    totalGstPaise <= 0n ||
    supplyType === 'EXEMPT' ||
    supplyType === 'ZERO_RATED' ||
    supplyType === 'NON_GST'
  ) {
    return { cgst: 0n, sgst: 0n, igst: 0n };
  }
  if (supplyType === 'INTER_STATE') {
    return { cgst: 0n, sgst: 0n, igst: totalGstPaise };
  }
  // INTRA_STATE: CGST + SGST
  const totalSplitBps = BigInt(cgstBps + sgstBps);
  if (totalSplitBps > 0n && cgstBps !== sgstBps) {
    const cgst = mulDivRoundHalfUp(totalGstPaise, BigInt(cgstBps), totalSplitBps);
    const sgst = totalGstPaise - cgst;
    return { cgst, sgst, igst: 0n };
  }
  const cgst = totalGstPaise / 2n;
  const sgst = totalGstPaise - cgst;
  return { cgst, sgst, igst: 0n };
}

export function calculateInvoiceFinancials(
  db: DatabaseSync,
  input: InvoiceCalculationInput
): InvoiceCalculationResult {
  const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(input.businessId) as
    { id: number; state_code: string; state_name: string } | undefined;
  if (!business) {
    throw notFound(`Business ${input.businessId} not found`);
  }

  const client = db
    .prepare('SELECT * FROM clients WHERE id = ? AND business_id = ?')
    .get(input.clientId, input.businessId) as
    | {
        id: number;
        state_code: string;
        state_name: string;
        gst_treatment: string;
        default_gst_rate_id: number | null;
        default_tds_rule_id: number | null;
        tds_override_mode: TdsDeductionMode | null;
      }
    | undefined;
  if (!client) {
    throw notFound(`Client ${input.clientId} not found for business ${input.businessId}`);
  }

  const financialYear = getFinancialYearForDate(input.invoiceDate);
  const gstConfig = selectEffectiveGstConfig(db, input.businessId, input.invoiceDate);
  const tdsConfig = selectEffectiveTdsConfig(db, input.businessId, input.invoiceDate);

  const gstEnabled = gstConfig ? gstConfig.gst_enabled === 1 : false;
  const reverseCharge = Boolean(input.reverseCharge && gstEnabled);
  const registrationType = gstConfig?.registration_type || 'UNREGISTERED';
  const businessStateCode = (gstConfig?.state_code || business.state_code).padStart(2, '0');
  const businessStateName =
    gstConfig?.state_name || findStateByCode(businessStateCode)?.name || business.state_name;

  const posCode = (input.placeOfSupplyStateCode || client.state_code || businessStateCode).padStart(
    2,
    '0'
  );
  const posName = findStateByCode(posCode)?.name || client.state_name || businessStateName;

  // Determine intra-state vs inter-state vs non-GST/exempt/zero-rated automatically
  let autoDeterminedSupplyType: SupplyType;
  if (!gstEnabled || registrationType === 'UNREGISTERED' || registrationType === 'COMPOSITION') {
    autoDeterminedSupplyType = 'NON_GST';
  } else if (
    registrationType === 'SEZ' ||
    registrationType === 'EXPORT' ||
    client.gst_treatment === 'SEZ' ||
    client.gst_treatment === 'EXPORT'
  ) {
    autoDeterminedSupplyType = 'ZERO_RATED';
  } else if (client.gst_treatment === 'EXEMPT') {
    autoDeterminedSupplyType = 'EXEMPT';
  } else if (businessStateCode === posCode) {
    autoDeterminedSupplyType = 'INTRA_STATE';
  } else {
    autoDeterminedSupplyType = 'INTER_STATE';
  }

  const supplyType: SupplyType = input.supplyTypeOverride || autoDeterminedSupplyType;
  const isSupplyTypeOverridden = Boolean(
    input.supplyTypeOverride && input.supplyTypeOverride !== autoDeterminedSupplyType
  );
  if (isSupplyTypeOverridden && !input.supplyTypeAuthorizedBy?.trim()) {
    throw badRequest(
      'Authorized approver (supplyTypeAuthorizedBy) is required when manually overriding supply type'
    );
  }

  const invoicePricingMode: PricingMode =
    input.pricingMode || gstConfig?.default_pricing_mode || 'EXCLUSIVE';
  const roundingMode: RoundingMode =
    input.roundingMode || gstConfig?.rounding_mode || 'NEAREST_RUPEE';

  // Step 1: Prepare line items & resolve effective GST rates (item -> service -> client -> business default)
  const resolvedLines = input.items.map((item) => {
    const service = item.serviceId
      ? (db
          .prepare('SELECT * FROM services WHERE id = ? AND business_id = ?')
          .get(item.serviceId, input.businessId) as
          | {
              id: number;
              item_kind?: 'SERVICE' | 'EXPENSE';
              sac_code: string | null;
              default_unit_price_paise: number;
              gst_rate_id: number | null;
              gst_taxability: GstTaxabilityType;
            }
          | undefined)
      : undefined;

    const effectiveItemKind: 'SERVICE' | 'EXPENSE' =
      item.itemKind ?? (service?.item_kind === 'EXPENSE' ? 'EXPENSE' : 'SERVICE');
    const serviceIsNonTaxable =
      service?.gst_taxability !== undefined && service.gst_taxability !== 'TAXABLE';

    const effectiveRateId =
      item.gstRateId ??
      service?.gst_rate_id ??
      (serviceIsNonTaxable || effectiveItemKind === 'EXPENSE'
        ? null
        : (client.default_gst_rate_id ?? gstConfig?.default_gst_rate_id ?? null));

    const rateRecord = effectiveRateId
      ? selectGstRateById(db, input.businessId, effectiveRateId, input.invoiceDate)
      : undefined;

    let effectiveTaxability: GstTaxabilityType =
      item.gstTaxabilityOverride ||
      (item.gstRateId ? rateRecord?.taxability_type : undefined) ||
      service?.gst_taxability ||
      (effectiveItemKind === 'EXPENSE' ? 'NON_GST' : undefined) ||
      rateRecord?.taxability_type ||
      'TAXABLE';

    if (supplyType === 'NON_GST') effectiveTaxability = 'NON_GST';
    else if (supplyType === 'EXEMPT') effectiveTaxability = 'EXEMPT';
    else if (supplyType === 'ZERO_RATED') effectiveTaxability = 'ZERO_RATED';

    const effectiveRateBps =
      effectiveTaxability !== 'TAXABLE'
        ? 0
        : item.gstRateBpsOverride !== undefined && item.gstRateBpsOverride !== null
          ? item.gstRateBpsOverride
          : (rateRecord?.rate_bps ?? 0);

    const cgstBps =
      item.gstRateBpsOverride !== undefined && item.gstRateBpsOverride !== null
        ? Math.floor(effectiveRateBps / 2)
        : (rateRecord?.cgst_bps ?? Math.floor(effectiveRateBps / 2));
    const sgstBps =
      item.gstRateBpsOverride !== undefined && item.gstRateBpsOverride !== null
        ? effectiveRateBps - cgstBps
        : (rateRecord?.sgst_bps ?? effectiveRateBps - cgstBps);

    const pricingMode: PricingMode = item.pricingMode || invoicePricingMode;
    const quantityMilli = BigInt(item.quantityMilli);
    const unitPricePaise = BigInt(item.unitPricePaise);
    const enteredBeforeDiscount = mulDivRoundHalfUp(quantityMilli, unitPricePaise, 1000n);
    const lineDiscount = BigInt(Math.max(0, item.discountPaise || 0));
    const afterLineDiscount =
      enteredBeforeDiscount > lineDiscount ? enteredBeforeDiscount - lineDiscount : 0n;

    return {
      item,
      serviceId: item.serviceId ?? null,
      effectiveItemKind,
      sacCode: item.sacCode ?? service?.sac_code ?? rateRecord?.sac_code ?? null,
      pricingMode,
      effectiveTaxability,
      effectiveRateId,
      effectiveRateBps,
      cgstBps,
      sgstBps,
      enteredBeforeDiscount,
      lineDiscount,
      afterLineDiscount,
    };
  });

  // Step 2: Calculate and allocate invoice-level discount proportionally across lines
  const totalAfterLineDiscounts = resolvedLines.reduce((acc, l) => acc + l.afterLineDiscount, 0n);

  let totalInvoiceDiscount = 0n;
  const discountType = input.discountType || 'NONE';
  const discountValue = BigInt(Math.max(0, input.discountValue || 0));
  if (discountType === 'PERCENTAGE' && totalAfterLineDiscounts > 0n) {
    totalInvoiceDiscount = mulDivRoundHalfUp(totalAfterLineDiscounts, discountValue, 10000n);
  } else if (discountType === 'FIXED') {
    totalInvoiceDiscount =
      discountValue > totalAfterLineDiscounts ? totalAfterLineDiscounts : discountValue;
  }

  let remainingInvoiceDiscount = totalInvoiceDiscount;
  const allocatedDiscounts: bigint[] = resolvedLines.map((line, idx) => {
    if (totalInvoiceDiscount === 0n || totalAfterLineDiscounts === 0n) return 0n;
    if (idx === resolvedLines.length - 1) {
      return remainingInvoiceDiscount > line.afterLineDiscount
        ? line.afterLineDiscount
        : remainingInvoiceDiscount;
    }
    const share = mulDivRoundHalfUp(
      totalInvoiceDiscount,
      line.afterLineDiscount,
      totalAfterLineDiscounts
    );
    const capped = share > remainingInvoiceDiscount ? remainingInvoiceDiscount : share;
    remainingInvoiceDiscount -= capped;
    return capped;
  });

  // Steps 3 & 4: Compute taxable value and GST for each line
  let sumServiceValue = 0n;
  let sumTotalDiscount = 0n;
  let sumTaxableValue = 0n;
  let sumCgst = 0n;
  let sumSgst = 0n;
  let sumIgst = 0n;
  let sumTotalGst = 0n;

  const breakdownMap = new Map<string, TaxRateBreakdownEntry>();

  const calculatedItems: CalculatedLineItem[] = resolvedLines.map((line, idx) => {
    const allocDiscount = allocatedDiscounts[idx];
    const netAmount = line.afterLineDiscount - allocDiscount;
    const totalEnteredDiscount = line.lineDiscount + allocDiscount;

    let serviceValuePreDiscount: bigint;
    let taxableValue: bigint;
    let totalGst: bigint;
    let lineTotal: bigint;

    if (line.effectiveTaxability !== 'TAXABLE' || !gstEnabled || line.effectiveRateBps === 0) {
      serviceValuePreDiscount = line.enteredBeforeDiscount;
      taxableValue = netAmount;
      totalGst = 0n;
      lineTotal = netAmount;
    } else if (line.pricingMode === 'INCLUSIVE') {
      const denom = 10000n + BigInt(line.effectiveRateBps);
      serviceValuePreDiscount = mulDivRoundHalfUp(line.enteredBeforeDiscount, 10000n, denom);
      taxableValue = mulDivRoundHalfUp(netAmount, 10000n, denom);
      totalGst = netAmount - taxableValue;
      lineTotal = reverseCharge ? taxableValue : netAmount;
    } else {
      serviceValuePreDiscount = line.enteredBeforeDiscount;
      taxableValue = netAmount;
      totalGst = mulDivRoundHalfUp(taxableValue, BigInt(line.effectiveRateBps), 10000n);
      lineTotal = reverseCharge ? taxableValue : taxableValue + totalGst;
    }

    const lineDiscountInTaxableTerms =
      line.pricingMode === 'INCLUSIVE' &&
      line.effectiveTaxability === 'TAXABLE' &&
      gstEnabled &&
      line.effectiveRateBps > 0
        ? serviceValuePreDiscount - taxableValue
        : totalEnteredDiscount;

    const { cgst, sgst, igst } = splitGstPaise(totalGst, supplyType, line.cgstBps, line.sgstBps);

    sumServiceValue += serviceValuePreDiscount;
    sumTotalDiscount += lineDiscountInTaxableTerms;
    sumTaxableValue += taxableValue;
    sumCgst += cgst;
    sumSgst += sgst;
    sumIgst += igst;
    sumTotalGst += totalGst;

    const bdKey = `${line.effectiveRateId ?? 'null'}:${line.effectiveRateBps}:${line.effectiveTaxability}:${line.sacCode ?? ''}`;
    const existingBd = breakdownMap.get(bdKey);
    if (existingBd) {
      existingBd.taxableAmountPaise += Number(taxableValue);
      existingBd.cgstPaise += Number(cgst);
      existingBd.sgstPaise += Number(sgst);
      existingBd.igstPaise += Number(igst);
      existingBd.totalGstPaise += Number(totalGst);
    } else {
      breakdownMap.set(bdKey, {
        gstRateId: line.effectiveRateId,
        rateBps: line.effectiveRateBps,
        taxability: line.effectiveTaxability,
        sacCode: line.sacCode,
        taxableAmountPaise: Number(taxableValue),
        cgstPaise: Number(cgst),
        sgstPaise: Number(sgst),
        igstPaise: Number(igst),
        totalGstPaise: Number(totalGst),
      });
    }

    const effectiveItemKind = line.effectiveItemKind;
    const cleanSubItems: InvoiceSubItem[] =
      effectiveItemKind === 'EXPENSE'
        ? (line.item.subItems || [])
            .map((s) => {
              const quantityMilli =
                typeof s.quantityMilli === 'number' &&
                Number.isFinite(s.quantityMilli) &&
                s.quantityMilli > 0
                  ? Math.round(s.quantityMilli)
                  : null;
              const unitPricePaise =
                typeof s.unitPricePaise === 'number' &&
                Number.isFinite(s.unitPricePaise) &&
                s.unitPricePaise >= 0
                  ? Math.round(s.unitPricePaise)
                  : null;
              const unit = s.unit?.trim() || null;
              const fuelType =
                s.fuelType === 'PETROL' || s.fuelType === 'DIESEL' || s.fuelType === 'CNG'
                  ? s.fuelType
                  : null;
              const amountPaise = computeSubItemAmountPaise(
                quantityMilli,
                unitPricePaise,
                s.amountPaise
              );
              return {
                label: s.label.trim(),
                date: s.date?.trim() || null,
                quantityMilli,
                unitPricePaise,
                unit,
                fuelType,
                amountPaise,
              };
            })
            .filter((s) => s.label.length > 0)
        : [];

    return {
      serviceId: line.serviceId,
      itemKind: effectiveItemKind,
      description: line.item.description,
      itemDate: effectiveItemKind === 'EXPENSE' ? line.item.itemDate?.trim() || null : null,
      subItems: cleanSubItems,
      sacCode: line.sacCode,
      quantityMilli: line.item.quantityMilli,
      unitPricePaise: line.item.unitPricePaise,
      lineDiscountPaise: Number(line.lineDiscount),
      allocatedInvoiceDiscountPaise: Number(allocDiscount),
      totalDiscountPaise: Number(lineDiscountInTaxableTerms),
      pricingMode: line.pricingMode,
      gstTaxability: line.effectiveTaxability,
      gstRateId: line.effectiveRateId,
      gstRateBps: line.effectiveRateBps,
      serviceValuePaise: Number(serviceValuePreDiscount),
      taxableValuePaise: Number(taxableValue),
      cgstPaise: Number(cgst),
      sgstPaise: Number(sgst),
      igstPaise: Number(igst),
      totalGstPaise: Number(totalGst),
      lineTotalPaise: Number(lineTotal),
    };
  });

  // Step 5: Gross invoice amount & rounding (exclude GST from payable total under RCM)
  const unroundedGross = reverseCharge ? sumTaxableValue : sumTaxableValue + sumTotalGst;
  const { roundedPaise: grossInvoiceAmount, adjustmentPaise: roundingAdjustment } =
    roundPaiseToRupee(unroundedGross, roundingMode);

  // Step 6: Calculate applicable TDS (Business -> Client -> Invoice override)
  const tdsInput = input.tds || {};
  const tdsEnabled = tdsConfig ? tdsConfig.tds_enabled === 1 : false;

  const resolvedRuleId =
    tdsInput.tdsRuleId !== undefined
      ? tdsInput.tdsRuleId
      : (client.default_tds_rule_id ?? tdsConfig?.default_tds_rule_id ?? null);

  const tdsRule = resolvedRuleId
    ? selectTdsRule(db, input.businessId, resolvedRuleId, input.invoiceDate)
    : undefined;

  const resolvedDeductionMode: TdsDeductionMode =
    tdsInput.deductionMode ??
    client.tds_override_mode ??
    tdsRule?.deduction_basis ??
    tdsConfig?.default_deduction_mode ??
    'NO_TDS';

  const hasTdsOverride = Boolean(
    tdsInput.isOverridden ||
    (tdsInput.rateBps !== undefined &&
      tdsInput.rateBps !== null &&
      tdsRule &&
      tdsInput.rateBps !== tdsRule.rate_bps) ||
    (tdsInput.deductionMode && tdsRule && tdsInput.deductionMode !== tdsRule.deduction_basis) ||
    tdsInput.deductionMode === 'CUSTOM_BASE'
  );

  if (tdsInput.isOverridden && !tdsInput.authorizedBy?.trim()) {
    throw badRequest('Authorized approver (tds.authorizedBy) is required for TDS overrides');
  }

  const effectiveTdsRateBps =
    resolvedDeductionMode === 'NO_TDS' ||
    (!tdsEnabled && !tdsInput.isOverridden && tdsInput.tdsRuleId == null)
      ? 0
      : tdsInput.rateBps !== undefined && tdsInput.rateBps !== null
        ? tdsInput.rateBps
        : (tdsRule?.rate_bps ?? 0);

  const deductionBase =
    resolvedDeductionMode === 'EXCLUSIVE_OF_GST'
      ? sumTaxableValue
      : resolvedDeductionMode === 'INCLUSIVE_OF_GST'
        ? grossInvoiceAmount
        : resolvedDeductionMode === 'CUSTOM_BASE'
          ? BigInt(Math.max(0, tdsInput.customBasePaise ?? 0))
          : 0n;

  // Compute cumulative FY taxable base for this client for threshold awareness
  const prevFyRow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN document_type = 'CREDIT_NOTE' THEN -taxable_value_paise ELSE taxable_value_paise END), 0) AS total_base
       FROM invoices
       WHERE business_id = ? AND client_id = ? AND financial_year = ? AND status NOT IN ('CANCELLED', 'DRAFT')
         AND (? IS NULL OR id != ?)`
    )
    .get(
      input.businessId,
      input.clientId,
      financialYear,
      input.excludeInvoiceIdForThreshold ?? null,
      input.excludeInvoiceIdForThreshold ?? null
    ) as { total_base: number };

  const isCreditNote = input.documentType === 'CREDIT_NOTE';
  const origInvoiceForTds =
    isCreditNote && input.originalInvoiceId
      ? (db
          .prepare('SELECT tds_deduction_paise FROM invoices WHERE id = ? AND business_id = ?')
          .get(input.originalInvoiceId, input.businessId) as
          { tds_deduction_paise: number } | undefined)
      : undefined;
  const origHadNoTds = Boolean(
    isCreditNote && origInvoiceForTds && origInvoiceForTds.tds_deduction_paise <= 0
  );

  const cumulativeClientFyBasePaise =
    Number(prevFyRow.total_base) +
    (isCreditNote ? -Number(sumTaxableValue) : Number(sumTaxableValue));
  const thresholdPaise = tdsRule?.threshold_paise ?? 0;
  const singleTxnThreshold = tdsRule?.single_transaction_threshold_paise ?? thresholdPaise;
  const thresholdExceeded =
    thresholdPaise === 0 ||
    Number(deductionBase) >= singleTxnThreshold ||
    cumulativeClientFyBasePaise >= thresholdPaise;

  const tdsApplicable =
    !origHadNoTds &&
    resolvedDeductionMode !== 'NO_TDS' &&
    effectiveTdsRateBps > 0 &&
    deductionBase > 0n &&
    (!tdsInput.enforceThreshold || thresholdExceeded);

  const tdsAmount = tdsApplicable
    ? mulDivRoundHalfUp(deductionBase, BigInt(effectiveTdsRateBps), 10000n)
    : 0n;

  // Steps 7, 8, 9: Net payable, cash allocated, TDS credit receivable, remaining balance
  const netPayable = grossInvoiceAmount - tdsAmount;
  const actualCashReceived = BigInt(Math.max(0, input.actualCashReceivedPaise || 0));
  const remainingBalance = netPayable - actualCashReceived;

  const effectiveLutArn =
    input.lutArn !== undefined ? input.lutArn?.trim() || null : (gstConfig?.lut_arn ?? null);

  return {
    financialYear,
    gstEnabled,
    gstin: gstConfig?.gstin ?? null,
    lutArn: effectiveLutArn,
    reverseCharge,
    registrationType,
    businessStateCode,
    businessStateName,
    placeOfSupplyStateCode: posCode,
    placeOfSupplyStateName: posName,
    autoDeterminedSupplyType,
    supplyType,
    isSupplyTypeOverridden,
    supplyTypeOverrideReason: input.supplyTypeOverrideReason ?? null,
    supplyTypeAuthorizedBy: input.supplyTypeAuthorizedBy ?? null,
    pricingMode: invoicePricingMode,
    roundingMode,
    serviceValuePaise: Number(sumServiceValue),
    discountPaise: Number(sumTotalDiscount),
    taxableValuePaise: Number(sumTaxableValue),
    cgstPaise: Number(sumCgst),
    sgstPaise: Number(sumSgst),
    igstPaise: Number(sumIgst),
    gstAmountPaise: Number(sumTotalGst),
    roundingAdjustmentPaise: Number(roundingAdjustment),
    grossInvoiceAmountPaise: Number(grossInvoiceAmount),
    tds: {
      tdsApplicable,
      tdsRuleId: tdsRule?.id ?? null,
      tdsName: tdsRule?.name ?? (tdsApplicable ? 'Custom TDS' : null),
      tdsSection: tdsRule?.section ?? (tdsApplicable ? 'CUSTOM' : null),
      deductionMode: resolvedDeductionMode,
      rateBps: effectiveTdsRateBps,
      thresholdPaise,
      cumulativeClientFyBasePaise,
      thresholdExceeded,
      deductionBasePaise: Number(deductionBase),
      customBasePaise:
        resolvedDeductionMode === 'CUSTOM_BASE' ? (tdsInput.customBasePaise ?? 0) : null,
      tdsAmountPaise: Number(tdsAmount),
      isOverridden: hasTdsOverride,
      overrideReason: tdsInput.overrideReason ?? null,
      authorizedBy: tdsInput.authorizedBy ?? null,
    },
    tdsDeductionPaise: Number(tdsAmount),
    netPayablePaise: Number(netPayable),
    actualCashReceivedPaise: Number(actualCashReceived),
    tdsCreditReceivablePaise: Number(tdsAmount),
    remainingBalancePaise: Number(remainingBalance),
    items: calculatedItems,
    rateBreakdown: Array.from(breakdownMap.values()),
  };
}
