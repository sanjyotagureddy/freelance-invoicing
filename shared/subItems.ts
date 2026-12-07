export const FUEL_TYPES = ['PETROL', 'DIESEL', 'CNG'] as const;

export type FuelType = (typeof FUEL_TYPES)[number];

export const FUEL_TYPE_LABELS: Record<FuelType, string> = {
  PETROL: 'Petrol',
  DIESEL: 'Diesel',
  CNG: 'CNG',
};

export interface InvoiceSubItem {
  label: string;
  date: string | null;
  quantityMilli: number | null;
  unitPricePaise: number | null;
  unit: string | null;
  fuelType: FuelType | null;
  amountPaise: number | null;
}

/**
 * Detect whether an expense line represents fuel / mileage reimbursement (Petrol / Diesel / CNG).
 */
export function isFuelExpenseLine(serviceName: string, description: string): boolean {
  return /(petrol|diesel|cng|fuel|mileage)/i.test(`${serviceName} ${description}`);
}

/**
 * Parse a positive decimal quantity/distance string (up to 3 decimals) into milli-units (1000 = 1.000).
 * Returns null if blank, invalid, or <= 0.
 */
export function parseQuantityToMilli(input: string): number | null {
  const cleaned = input.replace(/,/g, '').trim();
  if (!cleaned) return null;
  if (!/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 1000);
}

/**
 * Format milli-units (1000 = 1.000) cleanly without trailing decimal zeros.
 */
export function formatQuantityMilli(quantityMilli: number): string {
  const scaled = Math.round(quantityMilli) / 1000;
  return Number(scaled.toFixed(3)).toString();
}

/**
 * Compute authoritative sub-item amount in paise from quantityMilli and unitPricePaise,
 * falling back to an explicit flat amount when quantity or rate is omitted.
 */
export function computeSubItemAmountPaise(
  quantityMilli: number | null | undefined,
  unitPricePaise: number | null | undefined,
  fallbackAmountPaise?: number | null
): number | null {
  if (
    typeof quantityMilli === 'number' &&
    Number.isFinite(quantityMilli) &&
    quantityMilli > 0 &&
    typeof unitPricePaise === 'number' &&
    Number.isFinite(unitPricePaise) &&
    unitPricePaise >= 0
  ) {
    return Math.round((quantityMilli * unitPricePaise) / 1000);
  }
  if (typeof fallbackAmountPaise === 'number' && Number.isFinite(fallbackAmountPaise)) {
    return Math.max(0, Math.round(fallbackAmountPaise));
  }
  return null;
}

function normalizeFuelType(val: unknown): FuelType | null {
  if (val === 'PETROL' || val === 'DIESEL' || val === 'CNG') return val;
  return null;
}

/**
 * Parse stored sub_items_json into normalized InvoiceSubItem entries,
 * remaining backward-compatible with legacy { label, date, amountPaise } objects.
 */
export function parseSubItemsJson(rawJson: unknown): InvoiceSubItem[] {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const results: InvoiceSubItem[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const label = typeof e.label === 'string' ? e.label.trim() : '';
      const date = typeof e.date === 'string' && e.date.trim() ? e.date.trim() : null;
      if (!label && !date) continue;

      const qRaw = e.quantityMilli;
      const quantityMilli =
        typeof qRaw === 'number' && Number.isFinite(qRaw) && qRaw > 0 ? Math.round(qRaw) : null;

      const rRaw = e.unitPricePaise;
      const unitPricePaise =
        typeof rRaw === 'number' && Number.isFinite(rRaw) && rRaw >= 0 ? Math.round(rRaw) : null;

      const unit = typeof e.unit === 'string' && e.unit.trim() ? e.unit.trim() : null;
      const fuelType = normalizeFuelType(e.fuelType);

      const aRaw = e.amountPaise;
      const rawAmount =
        typeof aRaw === 'number' && Number.isFinite(aRaw) && aRaw >= 0 ? Math.round(aRaw) : null;

      const amountPaise = computeSubItemAmountPaise(quantityMilli, unitPricePaise, rawAmount);

      results.push({
        label,
        date,
        quantityMilli,
        unitPricePaise,
        unit,
        fuelType,
        amountPaise,
      });
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Format optional fuel tag and quantity × rate breakdown text for display in UI or PDFs.
 */
export function formatSubItemBreakdown(
  sub: Pick<InvoiceSubItem, 'quantityMilli' | 'unitPricePaise' | 'unit' | 'fuelType'>,
  formatCurrency: (paise: number) => string,
  separator = '×'
): { fuelLabel: string | null; breakdownText: string | null } {
  const fuelLabel = sub.fuelType ? FUEL_TYPE_LABELS[sub.fuelType] : null;
  if (
    typeof sub.quantityMilli === 'number' &&
    sub.quantityMilli > 0 &&
    typeof sub.unitPricePaise === 'number' &&
    sub.unitPricePaise >= 0
  ) {
    const qtyStr = formatQuantityMilli(sub.quantityMilli);
    const unitClean = sub.unit?.trim() || '';
    const unitSuffix = unitClean ? ` ${unitClean}` : '';
    const rateSuffix = unitClean ? `/${unitClean}` : '';
    const breakdownText = `${qtyStr}${unitSuffix} ${separator} ${formatCurrency(sub.unitPricePaise)}${rateSuffix}`;
    return { fuelLabel, breakdownText };
  }
  return { fuelLabel, breakdownText: null };
}
