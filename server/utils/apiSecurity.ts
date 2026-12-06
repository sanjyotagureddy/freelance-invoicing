import crypto from 'node:crypto';

export const API_SECRET_HEADER = 'x-lekhyra-secret';
export const SETUP_CODE_HEADER = 'x-lekhyra-setup-code';

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Perform a dummy comparison of equal length to keep timing uniform
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateSetupCode(): string {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeSetupCode(code: string): string {
  return code.replace(/[\s-]+/g, '').toUpperCase();
}

export interface SetupCodeGuard {
  hasApiSecret: boolean;
  verify: (providedCode?: string | null) => boolean;
  consume: () => void;
}

export function createSetupCodeGuard(options: {
  hasApiSecret: boolean;
  initialSetupCode?: string;
}): SetupCodeGuard {
  let activeCode: string | null = options.hasApiSecret
    ? null
    : normalizeSetupCode(options.initialSetupCode || generateSetupCode());
  let failedAttempts = 0;

  return {
    hasApiSecret: options.hasApiSecret,
    verify(providedCode?: string | null): boolean {
      if (options.hasApiSecret) return true;
      if (!activeCode || typeof providedCode !== 'string') {
        failedAttempts += 1;
        return false;
      }
      const normalized = normalizeSetupCode(providedCode);
      if (!normalized) {
        failedAttempts += 1;
        return false;
      }
      const ok = timingSafeEqualString(normalized, activeCode);
      if (!ok) {
        failedAttempts += 1;
        if (failedAttempts >= 10) {
          failedAttempts = 0;
          const rotated = generateSetupCode();
          activeCode = normalizeSetupCode(rotated);
          console.warn(
            `[Lekhyra] Setup code rotated after repeated invalid attempts. New code: ${rotated}`
          );
        }
        return false;
      }
      failedAttempts = 0;
      return true;
    },
    consume(): void {
      activeCode = null;
      failedAttempts = 0;
    },
  };
}

export function isAllowedHostHeader(hostHeader: unknown, localPort?: number): boolean {
  if (typeof hostHeader !== 'string') return false;
  const host = hostHeader.trim().toLowerCase();
  if (!host) return false;
  if (localPort !== undefined && Number.isInteger(localPort) && localPort > 0) {
    if (host === `127.0.0.1:${localPort}` || host === `localhost:${localPort}`) {
      return true;
    }
    if (localPort === 80 && (host === '127.0.0.1' || host === 'localhost')) {
      return true;
    }
    return false;
  }
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
}

export function isSameLoopbackOrigin(originHeader: string, localPort?: number): boolean {
  const trimmed = originHeader.trim();
  if (!trimmed || trimmed === 'null') return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin !== trimmed) return false;
    if (parsed.protocol !== 'http:') return false;
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return false;
    if (localPort !== undefined && Number.isInteger(localPort) && localPort > 0) {
      const originPort = parsed.port ? Number(parsed.port) : 80;
      return originPort === localPort;
    }
    return true;
  } catch {
    return false;
  }
}
