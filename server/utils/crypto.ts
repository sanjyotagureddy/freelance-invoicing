import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, badRequest } from './errors.js';

export interface MasterKeyProtector {
  isAvailable: () => boolean;
  encryptHex: (hexKey: string) => Buffer;
  decryptBuffer: (buf: Buffer) => string;
}

const SEALED_PREFIX = 'DPAPI_V1:';
let cachedKey: Buffer | null = null;
let keyProtector: MasterKeyProtector | null = null;

export function registerMasterKeyProtector(protector: MasterKeyProtector | null): void {
  keyProtector = protector;
  cachedKey = null;
}

export function resetMasterKeyCache(): void {
  cachedKey = null;
}

export function getMasterKeyPath(): string {
  const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), '.data');
  return process.env.BANK_KEY_PATH || path.resolve(dataDir, 'master.key');
}

export function isMasterKeyProtectedOnDisk(): boolean {
  const keyPath = getMasterKeyPath();
  if (!fs.existsSync(keyPath)) {
    return Boolean(keyProtector?.isAvailable());
  }
  const content = fs.readFileSync(keyPath, 'utf8').trim();
  return content.startsWith(SEALED_PREFIX);
}

function writeKeyFile(keyPath: string, keyBuf: Buffer): void {
  const hex = keyBuf.toString('hex');
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  if (keyProtector?.isAvailable()) {
    const sealed = keyProtector.encryptHex(hex);
    fs.writeFileSync(keyPath, `${SEALED_PREFIX}${sealed.toString('base64')}`, { mode: 0o600 });
    return;
  }
  fs.writeFileSync(keyPath, hex, { mode: 0o600 });
}

function readKeyFile(keyPath: string): Buffer | null {
  if (!fs.existsSync(keyPath)) return null;
  const raw = fs.readFileSync(keyPath, 'utf8').trim();
  if (raw.startsWith(SEALED_PREFIX)) {
    if (!keyProtector?.isAvailable()) {
      throw new AppError(
        'Bank master key is sealed with OS Keychain (safeStorage) and cannot be unlocked outside Electron without BANK_ENCRYPTION_KEY.',
        400,
        'KEY_UNAVAILABLE'
      );
    }
    const sealedBuf = Buffer.from(raw.slice(SEALED_PREFIX.length), 'base64');
    const hex = keyProtector.decryptBuffer(sealedBuf).trim();
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
      throw new AppError('Decrypted bank master key has an invalid format.', 500, 'INVALID_KEY');
    }
    return Buffer.from(hex, 'hex');
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    const keyBuf = Buffer.from(raw, 'hex');
    // Seamlessly seal legacy plaintext hex key when OS Keychain becomes available
    if (keyProtector?.isAvailable()) {
      writeKeyFile(keyPath, keyBuf);
    }
    return keyBuf;
  }
  return null;
}

function getMasterKey(): Buffer {
  if (cachedKey) return cachedKey;

  if (process.env.BANK_ENCRYPTION_KEY) {
    const raw = process.env.BANK_ENCRYPTION_KEY.trim();
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      cachedKey = Buffer.from(raw, 'hex');
      return cachedKey;
    }
    cachedKey = crypto.createHash('sha256').update(raw).digest();
    return cachedKey;
  }

  const keyPath = getMasterKeyPath();
  const loaded = readKeyFile(keyPath);
  if (loaded) {
    cachedKey = loaded;
    return cachedKey;
  }

  const newKey = crypto.randomBytes(32);
  writeKeyFile(keyPath, newKey);
  cachedKey = newKey;
  return cachedKey;
}

export function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptWithKey(payload: string, key: Buffer): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw badRequest('Invalid encrypted payload format');
  }
  const [ivB64, tagB64, ctB64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function encryptSensitiveText(plaintext: string): string {
  return encryptWithKey(plaintext, getMasterKey());
}

export function decryptSensitiveText(payload: string): string {
  return decryptWithKey(payload, getMasterKey());
}

/**
 * Generates a fresh 256-bit AES key and passes old + new keys to caller
 * so DB rows can be atomically re-encrypted inside a SQLite transaction
 * before committing the new key to disk.
 */
export function prepareKeyRotation(): {
  currentKey: Buffer;
  nextKey: Buffer;
  commitNextKey: () => void;
} {
  if (process.env.BANK_ENCRYPTION_KEY) {
    throw badRequest('Cannot rotate key managed via BANK_ENCRYPTION_KEY environment variable.');
  }
  const currentKey = Buffer.from(getMasterKey());
  const nextKey = crypto.randomBytes(32);
  const keyPath = getMasterKeyPath();
  return {
    currentKey,
    nextKey,
    commitNextKey: () => {
      writeKeyFile(keyPath, nextKey);
      cachedKey = nextKey;
    },
  };
}

export function maskAccountNumber(accountNumber: string): string {
  const clean = accountNumber.replace(/\s+/g, '');
  if (clean.length <= 4) {
    return '*'.repeat(Math.max(clean.length, 4));
  }
  const last4 = clean.slice(-4);
  const maskedLen = clean.length - 4;
  return `${'X'.repeat(maskedLen)}${last4}`;
}

export function getAccountLast4(accountNumber: string): string {
  const clean = accountNumber.replace(/\s+/g, '');
  return clean.slice(-4);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hex] = storedHash.split(':');
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}
