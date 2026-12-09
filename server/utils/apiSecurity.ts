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

export const DEFAULT_WEB_ALLOWED_HOSTS = ['lekhyra.com', 'www.lekhyra.com'] as const;
export const DEFAULT_WEB_ALLOWED_ORIGINS = [
  'https://lekhyra.com',
  'https://www.lekhyra.com',
] as const;

export function parseCommaSeparatedEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function splitHostAndPort(rawHost: string): { hostname: string; port: string | null } | null {
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed || /[\s@/\\]/.test(trimmed)) return null;
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx <= 1) return null;
    const hostname = trimmed.slice(0, closeIdx + 1);
    const rest = trimmed.slice(closeIdx + 1);
    if (!rest) return { hostname, port: null };
    if (!/^:\d{1,5}$/.test(rest)) return null;
    return { hostname, port: rest.slice(1) };
  }
  const firstColon = trimmed.indexOf(':');
  if (firstColon === -1) {
    return { hostname: trimmed, port: null };
  }
  if (trimmed.indexOf(':', firstColon + 1) !== -1) {
    return null;
  }
  const hostname = trimmed.slice(0, firstColon);
  const port = trimmed.slice(firstColon + 1);
  if (!hostname || !/^\d{1,5}$/.test(port)) return null;
  return { hostname, port };
}

export function isAllowedHostHeader(
  hostHeader: unknown,
  localPort?: number,
  extraAllowedHosts?: Iterable<string>
): boolean {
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
  } else if (/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
    return true;
  }

  if (extraAllowedHosts) {
    const parsed = splitHostAndPort(host);
    if (!parsed) return false;
    const allowedSet = new Set<string>();
    for (const h of extraAllowedHosts) {
      const cleaned = h.trim().toLowerCase();
      if (cleaned) allowedSet.add(cleaned);
    }
    if (allowedSet.has(parsed.hostname)) {
      if (parsed.port === null || parsed.port === '80' || parsed.port === '443') {
        return true;
      }
      if (
        localPort !== undefined &&
        Number.isInteger(localPort) &&
        Number(parsed.port) === localPort
      ) {
        return true;
      }
    }
  }

  return false;
}

export function isSameLoopbackOrigin(originHeader: string, localPort?: number): boolean {
  const trimmed = originHeader.trim();
  if (!trimmed || trimmed === 'null') return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin !== trimmed) return false;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return false;
    if (localPort !== undefined && Number.isInteger(localPort) && localPort > 0) {
      const originPort = parsed.port
        ? Number(parsed.port)
        : parsed.protocol === 'https:'
          ? 443
          : 80;
      return originPort === localPort;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSameAllowedHostOrigin(
  originHeader: string,
  localPort: number | undefined,
  extraAllowedHosts: Iterable<string>
): boolean {
  const trimmed = originHeader.trim();
  if (!trimmed || trimmed === 'null') return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin !== trimmed) return false;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const hostname = parsed.hostname.toLowerCase();
    const allowedSet = new Set<string>();
    for (const h of extraAllowedHosts) {
      const cleaned = h.trim().toLowerCase();
      if (cleaned) allowedSet.add(cleaned);
    }
    if (!allowedSet.has(hostname)) return false;
    if (!parsed.port) return true;
    const originPort = Number(parsed.port);
    if (originPort === 80 || originPort === 443) return true;
    if (localPort !== undefined && Number.isInteger(localPort) && originPort === localPort) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
