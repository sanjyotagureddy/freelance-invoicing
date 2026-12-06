import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, badRequest } from './errors.js';

export interface MasterKeyProtector {
  isAvailable: () => boolean;
  encryptHex: (hexKey: string) => Buffer;
  decryptBuffer: (buf: Buffer) => string;
}

export interface KeyringDiskFormat {
  v: 1;
  activeKid: string;
  keys: Record<string, string>;
}

export interface PortableRecoveryBundle {
  format: 'lekhyra-recovery-key';
  v: 1;
  kdf: 'scrypt';
  activeKid: string;
  keyCount: number;
  exportedAt: string;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

const SEALED_PREFIX = 'DPAPI_V1:';
const RECOVERY_BUNDLE_AAD = 'lekhyra-recovery-bundle-v1';
const ENV_KEY_SCRYPT_SALT = 'lekhyra-env-master-key-v1';

let cachedKey: Buffer | null = null;
let cachedKeyPath: string | null = null;
let keyProtector: MasterKeyProtector | null = null;

export function registerMasterKeyProtector(protector: MasterKeyProtector | null): void {
  keyProtector = protector;
  cachedKey = null;
  cachedKeyPath = null;
}

export function resetMasterKeyCache(): void {
  cachedKey = null;
  cachedKeyPath = null;
}

export function getMasterKeyPath(): string {
  const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), '.data');
  return process.env.BANK_KEY_PATH || path.resolve(dataDir, 'master.key');
}

export function getKeyringPath(keyPath = getMasterKeyPath()): string {
  return path.join(path.dirname(keyPath), 'master.keyring.json');
}

export function getPrevKeyPath(keyPath = getMasterKeyPath()): string {
  return `${keyPath}.prev`;
}

export function getNextKeyPath(keyPath = getMasterKeyPath()): string {
  return `${keyPath}.next`;
}

export function computeKeyId(keyBuf: Buffer): string {
  return crypto.createHash('sha256').update(keyBuf).digest('hex').slice(0, 12);
}

export function extractCiphertextKeyId(payload: string): string | null {
  const parts = payload.split(':');
  if (parts.length === 5 && (parts[0] === 'v1' || parts[0] === 'v2')) {
    return parts[1] || null;
  }
  return null;
}

export function serializeKeyPayload(keyBuf: Buffer): string {
  const hex = keyBuf.toString('hex');
  if (keyProtector?.isAvailable()) {
    const sealed = keyProtector.encryptHex(hex);
    return `${SEALED_PREFIX}${sealed.toString('base64')}`;
  }
  return hex;
}

export function parseKeyPayload(
  rawInput: string,
  options: { allowUnsealFailure?: boolean } = {}
): { key: Buffer; wasLegacyPlaintextHex: boolean } | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  if (raw.startsWith(SEALED_PREFIX)) {
    if (!keyProtector?.isAvailable()) {
      if (options.allowUnsealFailure) return null;
      throw new AppError(
        'Bank master key is sealed with OS Keychain (safeStorage) and cannot be unlocked outside Electron without a Recovery Key or BANK_ENCRYPTION_KEY.',
        400,
        'KEY_UNAVAILABLE'
      );
    }
    try {
      const sealedBuf = Buffer.from(raw.slice(SEALED_PREFIX.length), 'base64');
      const hex = keyProtector.decryptBuffer(sealedBuf).trim();
      if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
        throw new AppError('Decrypted bank master key has an invalid format.', 500, 'INVALID_KEY');
      }
      return { key: Buffer.from(hex, 'hex'), wasLegacyPlaintextHex: false };
    } catch (err) {
      if (options.allowUnsealFailure) return null;
      if (err instanceof AppError) throw err;
      throw new AppError(
        'Failed to unseal DPAPI-protected master key for this Windows account. Use a Recovery Key to unlock.',
        400,
        'KEY_UNAVAILABLE'
      );
    }
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return { key: Buffer.from(raw, 'hex'), wasLegacyPlaintextHex: true };
  }

  return null;
}

export function atomicWriteFileSync(targetPath: string, content: string, mode = 0o600): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const suffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const tempPath = path.join(dir, `${path.basename(targetPath)}.${suffix}`);

  const fd = fs.openSync(tempPath, 'w', mode);
  try {
    fs.writeFileSync(fd, content, { encoding: 'utf8' });
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  fs.renameSync(tempPath, targetPath);
}

function readDiskKeyring(keyPath = getMasterKeyPath()): Map<string, Buffer> {
  const map = new Map<string, Buffer>();
  const keyringPath = getKeyringPath(keyPath);
  if (!fs.existsSync(keyringPath)) return map;

  try {
    const parsed = JSON.parse(fs.readFileSync(keyringPath, 'utf8')) as Partial<KeyringDiskFormat>;
    if (!parsed || typeof parsed.keys !== 'object' || !parsed.keys) return map;
    for (const [kid, payload] of Object.entries(parsed.keys)) {
      if (typeof payload !== 'string') continue;
      const decoded = parseKeyPayload(payload, { allowUnsealFailure: true });
      if (decoded && computeKeyId(decoded.key) === kid) {
        map.set(kid, decoded.key);
      }
    }
  } catch {
    // Corrupt keyring JSON is ignored; individual key files still work
  }
  return map;
}

function writeDiskKeyring(
  keys: Map<string, Buffer>,
  activeKid: string,
  keyPath = getMasterKeyPath()
): void {
  const serializedEntries: Record<string, string> = {};
  for (const [kid, buf] of keys.entries()) {
    serializedEntries[kid] = serializeKeyPayload(buf);
  }
  const payload: KeyringDiskFormat = {
    v: 1,
    activeKid,
    keys: serializedEntries,
  };
  atomicWriteFileSync(getKeyringPath(keyPath), JSON.stringify(payload, null, 2), 0o600);
}

export function isMasterKeyProtectedOnDisk(): boolean {
  const keyPath = getMasterKeyPath();
  if (!fs.existsSync(keyPath)) {
    return Boolean(keyProtector?.isAvailable());
  }
  const content = fs.readFileSync(keyPath, 'utf8').trim();
  return content.startsWith(SEALED_PREFIX);
}

function writeKeyFile(
  keyPath: string,
  keyBuf: Buffer,
  options: { backupPrev?: boolean } = {}
): void {
  const serialized = serializeKeyPayload(keyBuf);
  if (options.backupPrev !== false && fs.existsSync(keyPath)) {
    const existingRaw = fs.readFileSync(keyPath, 'utf8').trim();
    if (existingRaw && existingRaw !== serialized) {
      atomicWriteFileSync(getPrevKeyPath(keyPath), existingRaw, 0o600);
    }
  }

  atomicWriteFileSync(keyPath, serialized, 0o600);

  const kid = computeKeyId(keyBuf);
  const ring = readDiskKeyring(keyPath);
  ring.set(kid, Buffer.from(keyBuf));
  writeDiskKeyring(ring, kid, keyPath);
}

function readKeyFile(keyPath: string): Buffer | null {
  if (!fs.existsSync(keyPath)) return null;
  const raw = fs.readFileSync(keyPath, 'utf8').trim();
  const parsed = parseKeyPayload(raw);
  if (!parsed) return null;

  // Seamlessly seal legacy plaintext hex key when OS Keychain becomes available
  if (parsed.wasLegacyPlaintextHex && keyProtector?.isAvailable()) {
    writeKeyFile(keyPath, parsed.key, { backupPrev: false });
  } else {
    // Ensure keyring contains the loaded active key
    const kid = computeKeyId(parsed.key);
    const ring = readDiskKeyring(keyPath);
    if (!ring.has(kid)) {
      ring.set(kid, parsed.key);
      writeDiskKeyring(ring, kid, keyPath);
    }
  }
  return parsed.key;
}

function getMasterKey(): Buffer {
  if (process.env.BANK_ENCRYPTION_KEY) {
    const raw = process.env.BANK_ENCRYPTION_KEY.trim();
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    // Derive 256-bit key with scrypt KDF rather than fast raw SHA-256
    return crypto.scryptSync(raw, ENV_KEY_SCRYPT_SALT, 32, { N: 16384, r: 8, p: 1 });
  }

  const keyPath = getMasterKeyPath();
  if (cachedKey && cachedKeyPath === keyPath) {
    return cachedKey;
  }

  const loaded = readKeyFile(keyPath);
  if (loaded) {
    cachedKey = loaded;
    cachedKeyPath = keyPath;
    return cachedKey;
  }

  // Fallback to staged .next or .prev if main file was removed/interrupted
  for (const fallbackPath of [getNextKeyPath(keyPath), getPrevKeyPath(keyPath)]) {
    const recovered = readKeyFile(fallbackPath);
    if (recovered) {
      writeKeyFile(keyPath, recovered, { backupPrev: false });
      cachedKey = recovered;
      cachedKeyPath = keyPath;
      return cachedKey;
    }
  }

  const newKey = crypto.randomBytes(32);
  writeKeyFile(keyPath, newKey, { backupPrev: false });
  cachedKey = newKey;
  cachedKeyPath = keyPath;
  return cachedKey;
}

export function getActiveMasterKeyId(): string {
  return computeKeyId(getMasterKey());
}

export function getKnownKeyring(keyPath = getMasterKeyPath()): Map<string, Buffer> {
  const ring = readDiskKeyring(keyPath);

  if (process.env.BANK_ENCRYPTION_KEY) {
    const envKey = getMasterKey();
    ring.set(computeKeyId(envKey), envKey);
  }

  for (const candidatePath of [keyPath, getNextKeyPath(keyPath), getPrevKeyPath(keyPath)]) {
    if (!fs.existsSync(candidatePath)) continue;
    try {
      const parsed = parseKeyPayload(fs.readFileSync(candidatePath, 'utf8'), {
        allowUnsealFailure: true,
      });
      if (parsed) {
        ring.set(computeKeyId(parsed.key), parsed.key);
      }
    } catch {
      // skip unreadable candidate
    }
  }

  if (cachedKey && cachedKeyPath === keyPath) {
    ring.set(computeKeyId(cachedKey), cachedKey);
  }

  return ring;
}

export function mergeExternalKeysIntoKeyring(
  entries: Array<{ key: Buffer }>,
  activeKey?: Buffer,
  keyPath = getMasterKeyPath()
): { addedCount: number; activeKid: string } {
  const ring = readDiskKeyring(keyPath);
  let addedCount = 0;

  for (const entry of entries) {
    const kid = computeKeyId(entry.key);
    if (!ring.has(kid)) {
      addedCount++;
    }
    ring.set(kid, Buffer.from(entry.key));
  }

  let resolvedActiveKid: string;
  if (activeKey) {
    resolvedActiveKid = computeKeyId(activeKey);
    writeKeyFile(keyPath, activeKey, { backupPrev: true });
    ring.set(resolvedActiveKid, Buffer.from(activeKey));
    writeDiskKeyring(ring, resolvedActiveKid, keyPath);
    cachedKey = Buffer.from(activeKey);
    cachedKeyPath = keyPath;
  } else {
    const current = getMasterKey();
    resolvedActiveKid = computeKeyId(current);
    ring.set(resolvedActiveKid, Buffer.from(current));
    writeDiskKeyring(ring, resolvedActiveKid, keyPath);
  }

  return { addedCount, activeKid: resolvedActiveKid };
}

export function exportKeyringForBackup(keyPath = getMasterKeyPath()): {
  activeKid: string;
  keys: Record<string, string>;
} {
  const active = getMasterKey();
  const activeKid = computeKeyId(active);
  const ring = getKnownKeyring(keyPath);
  ring.set(activeKid, active);

  const keys: Record<string, string> = {};
  for (const [kid, buf] of ring.entries()) {
    keys[kid] = serializeKeyPayload(buf);
  }
  return { activeKid, keys };
}

export function encryptWithKey(plaintext: string, key: Buffer, aad?: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const kid = computeKeyId(key);
  const version = aad ? 'v2' : 'v1';
  return `${version}:${kid}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptWithKey(payload: string, key: Buffer, aad?: string): string {
  const parts = payload.split(':');

  let ivB64: string;
  let tagB64: string;
  let ctB64: string;
  let requiresAad = false;

  if (parts.length === 5 && (parts[0] === 'v1' || parts[0] === 'v2')) {
    const [, expectedKid, pIv, pTag, pCt] = parts;
    if (expectedKid !== computeKeyId(key)) {
      throw badRequest('Encryption key mismatch for payload.');
    }
    ivB64 = pIv;
    tagB64 = pTag;
    ctB64 = pCt;
    requiresAad = parts[0] === 'v2';
  } else if (parts.length === 3) {
    [ivB64, tagB64, ctB64] = parts;
  } else {
    throw badRequest('Invalid encrypted payload format');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  if (requiresAad) {
    if (!aad) {
      throw badRequest('Missing authenticated context (AAD) for protected record.');
    }
    decipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function encryptSensitiveText(plaintext: string, aad?: string): string {
  return encryptWithKey(plaintext, getMasterKey(), aad);
}

export function decryptSensitiveText(payload: string, aad?: string): string {
  const activeKey = getMasterKey();
  const targetKid = extractCiphertextKeyId(payload);

  if (targetKid) {
    if (targetKid === computeKeyId(activeKey)) {
      return decryptWithKey(payload, activeKey, aad);
    }
    const ring = getKnownKeyring();
    const matched = ring.get(targetKid);
    if (matched) {
      return decryptWithKey(payload, matched, aad);
    }
    throw new AppError(
      `Encryption key ${targetKid} is missing from the local keyring. Restore a matching backup key or import your Recovery Key.`,
      400,
      'MISSING_KEY_ID'
    );
  }

  // Legacy 3-part payload: try active key first, then remaining known keys
  try {
    return decryptWithKey(payload, activeKey, aad);
  } catch (primaryErr) {
    const ring = getKnownKeyring();
    for (const candidate of ring.values()) {
      if (candidate.equals(activeKey)) continue;
      try {
        return decryptWithKey(payload, candidate, aad);
      } catch {
        // continue trying remaining keyring keys
      }
    }
    throw primaryErr;
  }
}

export function tryDecryptWithCandidateKeys(
  payload: string,
  candidateKeys: Buffer[],
  aad?: string
): string | null {
  const targetKid = extractCiphertextKeyId(payload);
  if (targetKid) {
    for (const key of candidateKeys) {
      if (computeKeyId(key) === targetKid) {
        try {
          return decryptWithKey(payload, key, aad);
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  for (const key of candidateKeys) {
    try {
      return decryptWithKey(payload, key, aad);
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * Generates a fresh 256-bit AES key, writes & fsyncs it to `master.key.next` BEFORE
 * re-encrypting DB rows, and returns atomic commit / rollback finalizers.
 */
export function prepareKeyRotation(): {
  currentKey: Buffer;
  nextKey: Buffer;
  nextKid: string;
  stagePath: string;
  commitNextKey: () => void;
  rollbackStage: () => void;
} {
  if (process.env.BANK_ENCRYPTION_KEY) {
    throw badRequest('Cannot rotate key managed via BANK_ENCRYPTION_KEY environment variable.');
  }
  const currentKey = Buffer.from(getMasterKey());
  const nextKey = crypto.randomBytes(32);
  const nextKid = computeKeyId(nextKey);
  const keyPath = getMasterKeyPath();
  const stagePath = getNextKeyPath(keyPath);

  // Stage and fsync .next key BEFORE touching database rows
  atomicWriteFileSync(stagePath, serializeKeyPayload(nextKey), 0o600);

  return {
    currentKey,
    nextKey,
    nextKid,
    stagePath,
    commitNextKey: () => {
      writeKeyFile(keyPath, nextKey, { backupPrev: true });
      if (fs.existsSync(stagePath)) {
        try {
          fs.unlinkSync(stagePath);
        } catch {
          // ignore cleanup
        }
      }
      cachedKey = Buffer.from(nextKey);
      cachedKeyPath = keyPath;
    },
    rollbackStage: () => {
      if (fs.existsSync(stagePath)) {
        try {
          fs.unlinkSync(stagePath);
        } catch {
          // ignore cleanup
        }
      }
    },
  };
}

/**
 * Reconciles a leftover `master.key.next` after a crash during key rotation.
 * If DB ciphertexts match `nextKey`, promotes `master.key.next` -> `master.key` atomically.
 * Otherwise drops the unused `.next` stage file so active `master.key` stays authoritative.
 */
export function reconcilePendingKeyRotation(
  sampleCiphertexts: Array<{ payload: string; aad?: string }>
): 'none' | 'promoted_next' | 'discarded_stale_next' {
  if (process.env.BANK_ENCRYPTION_KEY) return 'none';
  const keyPath = getMasterKeyPath();
  const nextPath = getNextKeyPath(keyPath);
  if (!fs.existsSync(nextPath)) return 'none';

  const nextParsed = parseKeyPayload(fs.readFileSync(nextPath, 'utf8'), {
    allowUnsealFailure: true,
  });
  if (!nextParsed) {
    return 'none';
  }

  const nextKey = nextParsed.key;
  const nextKid = computeKeyId(nextKey);
  const currentParsed = fs.existsSync(keyPath)
    ? parseKeyPayload(fs.readFileSync(keyPath, 'utf8'), { allowUnsealFailure: true })
    : null;
  const currentKid = currentParsed ? computeKeyId(currentParsed.key) : null;

  let shouldPromote = false;
  for (const sample of sampleCiphertexts) {
    const sampleKid = extractCiphertextKeyId(sample.payload);
    if (sampleKid === nextKid) {
      shouldPromote = true;
      break;
    }
    if (sampleKid && sampleKid === currentKid) {
      shouldPromote = false;
      break;
    }
    try {
      decryptWithKey(sample.payload, nextKey, sample.aad);
      shouldPromote = true;
      break;
    } catch {
      // not encrypted with nextKey
    }
  }

  if (shouldPromote) {
    writeKeyFile(keyPath, nextKey, { backupPrev: true });
    try {
      fs.unlinkSync(nextPath);
    } catch {
      // ignore
    }
    cachedKey = Buffer.from(nextKey);
    cachedKeyPath = keyPath;
    return 'promoted_next';
  }

  try {
    fs.unlinkSync(nextPath);
  } catch {
    // ignore
  }
  return 'discarded_stale_next';
}

export function exportPortableRecoveryBundle(
  passphrase: string,
  keyPath = getMasterKeyPath()
): { bundle: PortableRecoveryBundle; bundleJson: string; activeKid: string; keyCount: number } {
  const trimmed = passphrase.trim();
  if (trimmed.length < 10) {
    throw badRequest('Recovery passphrase must be at least 10 characters.');
  }

  const active = getMasterKey();
  const activeKid = computeKeyId(active);
  const ring = getKnownKeyring(keyPath);
  ring.set(activeKid, active);

  const hexKeys: Record<string, string> = {};
  for (const [kid, buf] of ring.entries()) {
    hexKeys[kid] = buf.toString('hex');
  }

  const exportedAt = new Date().toISOString();
  const plaintext = JSON.stringify({
    v: 1,
    activeKid,
    exportedAt,
    keys: hexKeys,
  });

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const wrappingKey = crypto.scryptSync(trimmed, salt, 32, { N: 16384, r: 8, p: 1 });
  const cipher = crypto.createCipheriv('aes-256-gcm', wrappingKey, iv);
  cipher.setAAD(Buffer.from(RECOVERY_BUNDLE_AAD, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  const bundle: PortableRecoveryBundle = {
    format: 'lekhyra-recovery-key',
    v: 1,
    kdf: 'scrypt',
    activeKid,
    keyCount: Object.keys(hexKeys).length,
    exportedAt,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };

  return {
    bundle,
    bundleJson: JSON.stringify(bundle, null, 2),
    activeKid,
    keyCount: bundle.keyCount,
  };
}

export function importPortableRecoveryBundle(
  bundleJson: string,
  passphrase: string,
  keyPath = getMasterKeyPath()
): { importedCount: number; activeKid: string; importedKids: string[] } {
  const trimmed = passphrase.trim();
  if (!trimmed) {
    throw badRequest('Recovery passphrase is required.');
  }

  let parsed: Partial<PortableRecoveryBundle>;
  try {
    parsed = JSON.parse(bundleJson) as Partial<PortableRecoveryBundle>;
  } catch {
    throw badRequest('Recovery key file is not valid JSON.');
  }

  if (
    parsed.format !== 'lekhyra-recovery-key' ||
    parsed.v !== 1 ||
    parsed.kdf !== 'scrypt' ||
    typeof parsed.salt !== 'string' ||
    typeof parsed.iv !== 'string' ||
    typeof parsed.tag !== 'string' ||
    typeof parsed.ciphertext !== 'string'
  ) {
    throw badRequest('Unsupported or corrupted recovery key file format.');
  }

  let decryptedJson: string;
  try {
    const salt = Buffer.from(parsed.salt, 'base64');
    const iv = Buffer.from(parsed.iv, 'base64');
    const tag = Buffer.from(parsed.tag, 'base64');
    const ciphertext = Buffer.from(parsed.ciphertext, 'base64');
    const wrappingKey = crypto.scryptSync(trimmed, salt, 32, { N: 16384, r: 8, p: 1 });
    const decipher = crypto.createDecipheriv('aes-256-gcm', wrappingKey, iv);
    decipher.setAAD(Buffer.from(RECOVERY_BUNDLE_AAD, 'utf8'));
    decipher.setAuthTag(tag);
    decryptedJson = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw badRequest('Incorrect recovery passphrase or corrupted recovery key bundle.');
  }

  const inner = JSON.parse(decryptedJson) as {
    activeKid: string;
    keys: Record<string, string>;
  };
  const importedEntries: Array<{ kid: string; key: Buffer }> = [];
  for (const [kid, hex] of Object.entries(inner.keys || {})) {
    if (typeof hex !== 'string' || !/^[0-9a-fA-F]{64}$/.test(hex)) continue;
    const keyBuf = Buffer.from(hex, 'hex');
    if (computeKeyId(keyBuf) !== kid) continue;
    importedEntries.push({ kid, key: keyBuf });
  }

  if (importedEntries.length === 0) {
    throw badRequest('Recovery bundle did not contain any valid encryption keys.');
  }

  const activeEntry =
    importedEntries.find((e) => e.kid === inner.activeKid) ??
    importedEntries[importedEntries.length - 1];
  const merged = mergeExternalKeysIntoKeyring(
    importedEntries.map((e) => ({ key: e.key })),
    activeEntry.key,
    keyPath
  );

  return {
    importedCount: importedEntries.length,
    activeKid: merged.activeKid,
    importedKids: importedEntries.map((e) => e.kid),
  };
}

export function exportPrintableRecoveryCode(): {
  recoveryCode: string;
  activeKid: string;
} {
  const key = getMasterKey();
  const activeKid = computeKeyId(key);
  const hex = key.toString('hex').toUpperCase();
  const grouped = hex.match(/.{1,4}/g)?.join('-') ?? hex;
  return {
    recoveryCode: `LEK1-${activeKid.toUpperCase()}-${grouped}`,
    activeKid,
  };
}

export function importPrintableRecoveryCode(
  rawCode: string,
  keyPath = getMasterKeyPath()
): { activeKid: string } {
  const cleaned = rawCode.trim().replace(/^LEK1-/i, '');
  const parts = cleaned.split('-');
  let expectedKid: string | null = null;
  let hex = cleaned.replace(/[^0-9a-fA-F]/g, '');

  if (parts.length > 1 && /^[0-9a-fA-F]{12}$/.test(parts[0])) {
    expectedKid = parts[0].toLowerCase();
    hex = parts
      .slice(1)
      .join('')
      .replace(/[^0-9a-fA-F]/g, '');
  }

  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw badRequest('Invalid printable recovery code format (expected 64-character hex key).');
  }
  const keyBuf = Buffer.from(hex, 'hex');
  const computedKid = computeKeyId(keyBuf);
  if (expectedKid && expectedKid !== computedKid) {
    throw badRequest('Recovery code key ID checksum mismatch. Check for typos.');
  }

  const merged = mergeExternalKeysIntoKeyring([{ key: keyBuf }], keyBuf, keyPath);
  return { activeKid: merged.activeKid };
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

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
