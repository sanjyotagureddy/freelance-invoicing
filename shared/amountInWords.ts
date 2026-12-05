const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const unit = n % 10;
  return unit > 0 ? `${TENS[ten]}-${ONES[unit]}` : TENS[ten];
}

function threeDigitsToWords(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

function integerToIndianWords(whole: number): string {
  if (whole === 0) return 'Zero';
  const parts: string[] = [];
  let n = Math.trunc(whole);

  const crore = Math.floor(n / 10_000_000);
  if (crore > 0) {
    parts.push(`${crore >= 100 ? integerToIndianWords(crore) : twoDigitsToWords(crore)} Crore`);
    n %= 10_000_000;
  }

  const lakh = Math.floor(n / 100_000);
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    n %= 100_000;
  }

  const thousand = Math.floor(n / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    n %= 1000;
  }

  if (n > 0) {
    parts.push(threeDigitsToWords(n));
  }

  return parts.join(' ').trim();
}

/**
 * Converts integer paise into standard Indian Rupee currency words
 * (Crore / Lakh / Thousand / Hundred / Paise).
 */
export function paiseToIndianWords(paise: number): string {
  const rounded = Math.trunc(paise || 0);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const rupeePart = integerToIndianWords(rupees);
  const paisePart = remPaise > 0 ? `${twoDigitsToWords(remPaise)} Paise` : '';

  const body = paisePart
    ? `Indian Rupees ${rupeePart} and ${paisePart} Only`
    : `Indian Rupees ${rupeePart} Only`;

  return negative ? `Minus ${body}` : body;
}

/**
 * Extracts a 10-character Income Tax PAN embedded in characters 3..12 of a 15-char Indian GSTIN.
 */
export function extractPanFromGstin(gstin: string | null | undefined): string | null {
  if (!gstin) return null;
  const clean = gstin.trim().toUpperCase();
  if (clean.length !== 15) return null;
  const candidate = clean.slice(2, 12);
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(candidate) ? candidate : null;
}
