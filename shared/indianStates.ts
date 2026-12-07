export interface IndianState {
  code: string;
  name: string;
  isUnionTerritory?: boolean;
}

export const INDIAN_STATES: IndianState[] = [
  { code: '01', name: 'Jammu & Kashmir', isUnionTerritory: true },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh', isUnionTerritory: true },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi', isUnionTerritory: true },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu', isUnionTerritory: true },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep', isUnionTerritory: true },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry', isUnionTerritory: true },
  { code: '35', name: 'Andaman & Nicobar Islands', isUnionTerritory: true },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh', isUnionTerritory: true },
  { code: '96', name: 'Foreign Country (Export)' },
  { code: '97', name: 'Other Territory' },
];

export const PAN_REGEX = /^[A-Z]{5}\d{4}[A-Z]$/;
export const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export interface TaxIdValidationResult {
  normalizedPan: string | null;
  normalizedGstin: string | null;
  error?: { field: 'pan' | 'gstin'; message: string };
}

/**
 * Validate Indian PAN and GSTIN syntax and verify state code and embedded PAN consistency.
 */
export function validateGstinAndPan(opts: {
  pan?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
}): TaxIdValidationResult {
  const normalizedPan = opts.pan ? opts.pan.trim().toUpperCase() : null;
  const normalizedGstin = opts.gstin ? opts.gstin.trim().toUpperCase() : null;

  if (normalizedPan && !PAN_REGEX.test(normalizedPan)) {
    return {
      normalizedPan,
      normalizedGstin,
      error: {
        field: 'pan',
        message: 'Invalid PAN format (expected 10 characters, e.g. AABCS1234K).',
      },
    };
  }

  if (normalizedGstin) {
    if (!GSTIN_REGEX.test(normalizedGstin)) {
      return {
        normalizedPan,
        normalizedGstin,
        error: {
          field: 'gstin',
          message: 'Invalid GSTIN format (expected 15 characters, e.g. 27AABCS1234K1Z5).',
        },
      };
    }
    const gstState = normalizedGstin.slice(0, 2);
    if (gstState === '96' || !findStateByCode(gstState)) {
      return {
        normalizedPan,
        normalizedGstin,
        error: {
          field: 'gstin',
          message: `Invalid GSTIN state code prefix "${gstState}".`,
        },
      };
    }
    const normState = opts.stateCode ? opts.stateCode.trim().padStart(2, '0') : null;
    if (normState && normState !== '96' && gstState !== normState) {
      return {
        normalizedPan,
        normalizedGstin,
        error: {
          field: 'gstin',
          message: `GSTIN state code (${gstState}) does not match selected state (${normState}).`,
        },
      };
    }
    if (normalizedPan && normalizedGstin.slice(2, 12) !== normalizedPan) {
      return {
        normalizedPan,
        normalizedGstin,
        error: {
          field: 'gstin',
          message: 'GSTIN embedded PAN (characters 3–12) does not match PAN.',
        },
      };
    }
  }

  return { normalizedPan, normalizedGstin };
}

export function findStateByCode(code?: string | null): IndianState | undefined {
  if (!code) return undefined;
  const normalized = code.trim().padStart(2, '0');
  return INDIAN_STATES.find((s) => s.code === normalized);
}

export function extractStateCodeFromGstin(gstin?: string | null): string | null {
  if (!gstin) return null;
  const clean = gstin.trim().toUpperCase();
  if (/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(clean)) {
    return clean.slice(0, 2);
  }
  return null;
}
