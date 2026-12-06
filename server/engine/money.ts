import type { RoundingMode } from '../../shared/types.js';
import { badRequest } from '../utils/errors.js';

/**
 * Multiply two BigInts and divide by denom using half-up rounding.
 * Works accurately without floating-point arithmetic.
 */
export function mulDivRoundHalfUp(a: bigint, b: bigint, denom: bigint): bigint {
  if (denom <= 0n) {
    throw badRequest('Denominator must be positive');
  }
  const prod = a * b;
  if (prod >= 0n) {
    return (prod + denom / 2n) / denom;
  }
  return -((-prod + denom / 2n) / denom);
}

/**
 * Parse a decimal string or integer rupees string into exact integer paise.
 * Avoids floating-point multiplication bugs (e.g., 19.99 * 100).
 */
export function rupeesToPaise(input: string | number): number {
  const str = typeof input === 'number' ? input.toFixed(2) : String(input).trim();
  if (!str) return 0;
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const match = unsigned.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw badRequest(`Invalid currency amount: ${input}`);
  }
  const whole = BigInt(match[1]);
  const fracRaw = match[2] || '';
  const fracPadded = (fracRaw + '000').slice(0, 3);
  let paise = whole * 100n + BigInt(fracPadded.slice(0, 2));
  if (Number(fracPadded[2]) >= 5) {
    paise += 1n;
  }
  return Number(negative ? -paise : paise);
}

/**
 * Parse a percentage string or number (e.g., "18", "0.1", "2.5") into basis points (1% = 100 bps).
 */
export function percentToBps(input: string | number): number {
  const str = typeof input === 'number' ? input.toFixed(2) : String(input).trim();
  if (!str) return 0;
  const match = str.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw badRequest(`Invalid percentage value: ${input}`);
  }
  const whole = BigInt(match[1]);
  const fracRaw = match[2] || '';
  const fracPadded = (fracRaw + '000').slice(0, 3);
  let bps = whole * 100n + BigInt(fracPadded.slice(0, 2));
  if (Number(fracPadded[2]) >= 5) {
    bps += 1n;
  }
  return Number(bps);
}

export function bpsToPercentString(bps: number): string {
  const negative = bps < 0;
  const abs = Math.abs(Math.trunc(bps));
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  if (rem === 0) return `${negative ? '-' : ''}${whole}%`;
  const remStr = String(rem).padStart(2, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}.${remStr}%`;
}

export function paiseToDecimalString(paise: number): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${rem}`;
}

export function formatIndianNumber(wholeInt: bigint): string {
  const s = wholeInt.toString();
  if (s.length <= 3) return s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const formattedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${formattedRest},${last3}`;
}

export function formatInrPaise(paise: number, symbol = 'Rs. '): string {
  const negative = paise < 0;
  const abs = BigInt(Math.abs(Math.trunc(paise)));
  const whole = abs / 100n;
  const rem = String(Number(abs % 100n)).padStart(2, '0');
  return `${negative ? '-' : ''}${symbol}${formatIndianNumber(whole)}.${rem}`;
}

export function roundPaiseToRupee(
  paise: bigint,
  mode: RoundingMode
): { roundedPaise: bigint; adjustmentPaise: bigint } {
  if (mode === 'NONE') {
    return { roundedPaise: paise, adjustmentPaise: 0n };
  }
  const rem = paise % 100n;
  if (rem === 0n) {
    return { roundedPaise: paise, adjustmentPaise: 0n };
  }
  let rounded: bigint;
  if (mode === 'NEAREST_RUPEE') {
    if (paise >= 0n) {
      rounded = rem >= 50n ? paise - rem + 100n : paise - rem;
    } else {
      const absRem = -rem;
      rounded = absRem >= 50n ? paise - rem - 100n : paise - rem;
    }
  } else if (mode === 'UP_RUPEE') {
    rounded = paise >= 0n ? paise - rem + 100n : paise - rem;
  } else {
    // DOWN_RUPEE
    rounded = paise >= 0n ? paise - rem : paise - rem - 100n;
  }
  return {
    roundedPaise: rounded,
    adjustmentPaise: rounded - paise,
  };
}

export function getFinancialYearForDate(dateIso: string): string {
  const [yStr, mStr] = dateIso.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    throw badRequest(`Invalid ISO date: ${dateIso}`);
  }
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}

export function isEffectiveOnDate(
  dateIso: string,
  effectiveFrom: string,
  effectiveTo?: string | null
): boolean {
  if (dateIso < effectiveFrom) return false;
  if (effectiveTo && dateIso > effectiveTo) return false;
  return true;
}
