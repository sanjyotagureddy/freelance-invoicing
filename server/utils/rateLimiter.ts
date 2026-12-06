import type { DatabaseSync } from 'node:sqlite';
import { logAudit } from '../db/database.js';

export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const PASSKEY_MAX_ATTEMPTS = 20;
export const PASSKEY_WINDOW_MS = 15 * 60 * 1000;

interface ThrottleBucket {
  count: number;
  windowStartMs: number;
  lockedUntilMs: number;
  lockoutLogged: boolean;
}

interface AuthThrottleStore {
  loginByUser: Map<string, ThrottleBucket>;
  loginByIp: Map<string, ThrottleBucket>;
  passkeyByIp: Map<string, ThrottleBucket>;
}

const stores = new WeakMap<DatabaseSync, AuthThrottleStore>();

function getStore(db: DatabaseSync): AuthThrottleStore {
  let store = stores.get(db);
  if (!store) {
    store = {
      loginByUser: new Map(),
      loginByIp: new Map(),
      passkeyByIp: new Map(),
    };
    stores.set(db, store);
  }
  return store;
}

export function normalizeClientIp(rawIp: string | undefined | null): string {
  if (!rawIp) return 'unknown';
  const cleaned = rawIp.trim().toLowerCase();
  if (cleaned === '::1' || cleaned === '::ffff:127.0.0.1') return '127.0.0.1';
  return cleaned.slice(0, 64) || 'unknown';
}

function getActiveBucket(
  map: Map<string, ThrottleBucket>,
  key: string,
  nowMs: number,
  windowMs: number
): ThrottleBucket | null {
  const b = map.get(key);
  if (!b) return null;
  if (b.lockedUntilMs > nowMs) return b;
  if (nowMs - b.windowStartMs > windowMs) {
    map.delete(key);
    return null;
  }
  return b;
}

function incrementBucket(
  map: Map<string, ThrottleBucket>,
  key: string,
  nowMs: number,
  windowMs: number,
  maxAttempts: number
): { bucket: ThrottleBucket; newlyLocked: boolean } {
  let b = getActiveBucket(map, key, nowMs, windowMs);
  if (!b) {
    b = { count: 0, windowStartMs: nowMs, lockedUntilMs: 0, lockoutLogged: false };
    map.set(key, b);
  }
  b.count += 1;
  let newlyLocked = false;
  if (b.count >= maxAttempts && b.lockedUntilMs <= nowMs) {
    b.lockedUntilMs = nowMs + windowMs;
    if (!b.lockoutLogged) {
      b.lockoutLogged = true;
      newlyLocked = true;
    }
  }
  return { bucket: b, newlyLocked };
}

export function checkLoginAllowed(
  db: DatabaseSync,
  normalizedUsername: string,
  clientIp: string
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const nowMs = Date.now();
  const store = getStore(db);
  const userBucket = normalizedUsername
    ? getActiveBucket(store.loginByUser, normalizedUsername, nowMs, LOGIN_WINDOW_MS)
    : null;
  const ipBucket = getActiveBucket(store.loginByIp, clientIp, nowMs, LOGIN_WINDOW_MS);

  const lockedUntil = Math.max(userBucket?.lockedUntilMs ?? 0, ipBucket?.lockedUntilMs ?? 0);
  if (lockedUntil > nowMs) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((lockedUntil - nowMs) / 1000)),
    };
  }
  return { allowed: true };
}

export function recordLoginFailure(
  db: DatabaseSync,
  normalizedUsername: string,
  clientIp: string
): void {
  const nowMs = Date.now();
  const store = getStore(db);
  const safeUser = (normalizedUsername || 'anonymous').slice(0, 50);

  const userRes = incrementBucket(
    store.loginByUser,
    safeUser,
    nowMs,
    LOGIN_WINDOW_MS,
    LOGIN_MAX_ATTEMPTS
  );
  const ipRes = incrementBucket(
    store.loginByIp,
    clientIp,
    nowMs,
    LOGIN_WINDOW_MS,
    LOGIN_MAX_ATTEMPTS * 2
  );

  // Log lockouts ONCE per lockout window, not on every rejected retry
  if (userRes.newlyLocked || ipRes.newlyLocked) {
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: 0,
      action: 'AUTH_LOCKOUT',
      changedBy: safeUser,
      reason: `Repeated failed logins exceeded limit; locked for 15 minutes (IP ${clientIp})`,
      newValues: {
        username: safeUser,
        clientIp,
        userLocked: userRes.bucket.lockedUntilMs > nowMs,
        ipLocked: ipRes.bucket.lockedUntilMs > nowMs,
      },
    });
  }
}

export function clearLoginFailures(
  db: DatabaseSync,
  normalizedUsername: string,
  clientIp: string
): void {
  const store = getStore(db);
  if (normalizedUsername) {
    store.loginByUser.delete(normalizedUsername);
  }
  store.loginByIp.delete(clientIp);
}

export function checkPasskeyEndpointRateLimit(
  db: DatabaseSync,
  clientIp: string,
  endpointTag: string
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const nowMs = Date.now();
  const store = getStore(db);
  const key = `${clientIp}:${endpointTag}`;
  const res = incrementBucket(
    store.passkeyByIp,
    key,
    nowMs,
    PASSKEY_WINDOW_MS,
    PASSKEY_MAX_ATTEMPTS
  );

  if (res.bucket.count > PASSKEY_MAX_ATTEMPTS) {
    if (res.newlyLocked) {
      logAudit(db, {
        businessId: null,
        entityType: 'user',
        entityId: 0,
        action: 'WEBAUTHN_RATE_LIMITED',
        changedBy: 'anonymous',
        reason: `Unauthenticated passkey endpoint ${endpointTag} rate-limited for IP ${clientIp}`,
      });
    }
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((res.bucket.lockedUntilMs - nowMs) / 1000)),
    };
  }
  return { allowed: true };
}
