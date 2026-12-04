export function formatInr(paise: number | null | undefined): string {
  const val = paise ?? 0;
  const negative = val < 0;
  const abs = Math.abs(Math.trunc(val));
  const whole = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, '0');
  const formattedWhole = whole.toLocaleString('en-IN');
  return `${negative ? '-' : ''}₹${formattedWhole}.${dec}`;
}

export function formatBps(bps: number | null | undefined): string {
  const val = bps ?? 0;
  const whole = Math.floor(val / 100);
  const rem = val % 100;
  if (rem === 0) return `${whole}%`;
  return `${whole}.${String(rem).padStart(2, '0').replace(/0+$/, '')}%`;
}

export function parseRupeesToPaise(input: string): number {
  const clean = input.trim();
  if (!clean) return 0;
  const match = clean.match(/^(-)?(\d+)(?:\.(\d+))?$/);
  if (!match) return 0;
  const sign = match[1] ? -1 : 1;
  const whole = Number(match[2]);
  const frac = ((match[3] || '') + '00').slice(0, 2);
  return sign * (whole * 100 + Number(frac));
}

export function paiseToInput(paise: number | null | undefined): string {
  if (!paise) return '0.00';
  const whole = Math.floor(Math.abs(paise) / 100);
  const rem = String(Math.abs(paise) % 100).padStart(2, '0');
  return `${paise < 0 ? '-' : ''}${whole}.${rem}`;
}

export function parsePercentToBps(input: string): number {
  const clean = input.trim();
  if (!clean) return 0;
  const match = clean.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return 0;
  const whole = Number(match[1]);
  const frac = ((match[2] || '') + '00').slice(0, 2);
  return whole * 100 + Number(frac);
}

export function bpsToInput(bps: number | null | undefined): string {
  if (!bps) return '0';
  const whole = Math.floor(bps / 100);
  const rem = bps % 100;
  if (rem === 0) return String(whole);
  return `${whole}.${String(rem).padStart(2, '0').replace(/0+$/, '')}`;
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
