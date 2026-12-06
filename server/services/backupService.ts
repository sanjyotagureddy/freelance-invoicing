import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  BackupEntryDTO,
  BackupStatusDTO,
  BackupVerificationDTO,
  DatabaseRecordSummaryDTO,
  DataPathsDTO,
  DecryptionCheckDTO,
  MonthlyArchiveResultDTO,
  RecoveryKeyExportDTO,
  RestoreBackupResultDTO,
} from '../../shared/types.js';
import {
  CURRENT_SCHEMA_VERSION,
  getSchemaUserVersion,
  logAudit,
  openDatabase,
  withTransaction,
} from '../db/database.js';
import {
  atomicWriteFileSync,
  decryptWithKey,
  encryptWithKey,
  exportKeyringForBackup,
  exportPortableRecoveryBundle,
  exportPrintableRecoveryCode,
  extractCiphertextKeyId,
  getKnownKeyring,
  importPortableRecoveryBundle,
  importPrintableRecoveryCode,
  mergeExternalKeysIntoKeyring,
  parseKeyPayload,
  prepareKeyRotation,
  resetMasterKeyCache,
  tryDecryptWithCandidateKeys,
} from '../utils/crypto.js';
import { AppError, badRequest, forbidden, getErrorMessage, notFound } from '../utils/errors.js';
import { getAppSettings } from './settingsService.js';

export interface DbContext {
  db: DatabaseSync;
  paths: DataPathsDTO;
}

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const INTEGRITY_CACHE_TTL_MS = 5 * 60 * 1000;

const approvedNativeDirectories = new Set<string>();
const approvedNativeFiles = new Set<string>();
const integrityCache = new Map<
  string,
  { ok: boolean; details: string[]; checkedAt: string; expiresAtMs: number }
>();

function normalizeForPathCompare(p: string): string {
  const resolved = path.resolve(p);
  let real = resolved;
  if (fs.existsSync(resolved)) {
    try {
      real = fs.realpathSync(resolved);
    } catch {
      real = resolved;
    }
  }
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

function isInsideRoot(targetPath: string, rootPath: string): boolean {
  const target = normalizeForPathCompare(targetPath);
  const root = normalizeForPathCompare(rootPath);
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function registerApprovedBackupDirectory(dirPath: string): void {
  if (typeof dirPath === 'string' && dirPath.trim()) {
    approvedNativeDirectories.add(path.resolve(dirPath.trim()));
  }
}

export function registerApprovedBackupFile(filePath: string): void {
  if (typeof filePath === 'string' && filePath.trim()) {
    approvedNativeFiles.add(path.resolve(filePath.trim()));
  }
}

export function getApprovedBackupRoots(ctx: DbContext): string[] {
  const roots = new Set<string>([path.resolve(ctx.paths.backupsDir), ...approvedNativeDirectories]);
  try {
    const configured = getConfiguredBackupPath(ctx);
    if (configured) roots.add(path.resolve(configured));
  } catch {
    // ignore if settings table unavailable
  }
  return Array.from(roots);
}

export function assertAllowedBackupDir(ctx: DbContext, dirPath: string): string {
  if (typeof dirPath !== 'string' || !dirPath.trim() || dirPath.includes('\0')) {
    throw badRequest('Invalid backup directory path.');
  }
  const resolved = path.resolve(dirPath.trim());
  const roots = getApprovedBackupRoots(ctx);
  if (roots.some((root) => isInsideRoot(resolved, root))) {
    return resolved;
  }
  throw forbidden(
    'Target backup directory must be inside your configured backup folder or chosen via the native folder dialog.'
  );
}

export function assertAllowedBackupFile(ctx: DbContext, filePath: string): string {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\0')) {
    throw badRequest('Invalid backup file path.');
  }
  const resolved = path.resolve(filePath.trim());
  const ext = path.extname(resolved).toLowerCase();
  if (ext !== '.db' && ext !== '.sqlite') {
    throw badRequest('Backup file must be a .db or .sqlite SQLite database.');
  }
  const normalizedTarget = normalizeForPathCompare(resolved);
  for (const approvedFile of approvedNativeFiles) {
    if (normalizeForPathCompare(approvedFile) === normalizedTarget) {
      return resolved;
    }
  }
  const roots = getApprovedBackupRoots(ctx);
  if (roots.some((root) => isInsideRoot(resolved, root))) {
    return resolved;
  }
  throw forbidden(
    'Backup file must reside inside an approved backup directory or be selected through the native file dialog.'
  );
}

export function invalidateIntegrityCache(dbPath?: string): void {
  if (dbPath) {
    integrityCache.delete(dbPath);
    return;
  }
  integrityCache.clear();
}

function formatStamp(d = new Date()): string {
  return d.toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function buildUniqueDbPath(dir: string, stem: string): { fileName: string; destPath: string } {
  let fileName = `${stem}.db`;
  let destPath = path.join(dir, fileName);
  let seq = 1;
  while (fs.existsSync(destPath)) {
    seq += 1;
    fileName = `${stem}-${seq}.db`;
    destPath = path.join(dir, fileName);
  }
  return { fileName, destPath };
}

function toMonthKey(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

function assertValidMonthKey(month: string): string {
  const trimmed = month.trim();
  if (!MONTH_KEY_RE.test(trimmed)) {
    throw badRequest('Invalid archive month format. Expected YYYY-MM.');
  }
  return trimmed;
}

interface PairedBackupKeyFile {
  v: 1;
  backupFileName: string;
  createdAt: string;
  activeKid: string;
  keys: Record<string, string>;
}

function getBackupBaseName(backupFilePath: string): string {
  return path.basename(backupFilePath, path.extname(backupFilePath));
}

export function getPairedKeyFilePath(backupFilePath: string): string {
  const backupDir = path.dirname(backupFilePath);
  return path.join(backupDir, 'Lekhyra-Keys', `${getBackupBaseName(backupFilePath)}.key.json`);
}

function resolvePairedBackupKey(backupFilePath: string): string | null {
  const backupDir = path.dirname(backupFilePath);
  const baseName = getBackupBaseName(backupFilePath);
  const searchDirs = Array.from(
    new Set([backupDir, path.resolve(backupDir, '..'), path.resolve(backupDir, '..', '..')])
  );

  // 1. Prefer exact per-backup key file (so key rotations never overwrite earlier backups' keys)
  for (const dir of searchDirs) {
    for (const folder of ['Lekhyra-Keys', 'BharatLedger-Keys']) {
      for (const candidateName of [`${baseName}.key.json`, `${baseName}.key.bak`]) {
        const candidate = path.join(dir, folder, candidateName);
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  // 2. Fallback to legacy folder-wide master.key.bak
  for (const dir of searchDirs) {
    for (const folder of ['Lekhyra-Keys', 'BharatLedger-Keys']) {
      const candidate = path.join(dir, folder, 'master.key.bak');
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function extractKeysFromPairedFile(pairedPath: string): {
  activeKey: Buffer | null;
  allKeys: Buffer[];
} {
  if (!fs.existsSync(pairedPath)) {
    return { activeKey: null, allKeys: [] };
  }
  const raw = fs.readFileSync(pairedPath, 'utf8').trim();
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Partial<PairedBackupKeyFile>;
      const allKeys: Buffer[] = [];
      let activeKey: Buffer | null = null;
      for (const [kid, payload] of Object.entries(parsed.keys || {})) {
        if (typeof payload !== 'string') continue;
        const decoded = parseKeyPayload(payload, { allowUnsealFailure: true });
        if (decoded) {
          allKeys.push(decoded.key);
          if (kid === parsed.activeKid) {
            activeKey = decoded.key;
          }
        }
      }
      if (!activeKey && allKeys.length > 0) {
        activeKey = allKeys[allKeys.length - 1];
      }
      return { activeKey, allKeys };
    } catch {
      return { activeKey: null, allKeys: [] };
    }
  }

  const single = parseKeyPayload(raw, { allowUnsealFailure: true });
  return single
    ? { activeKey: single.key, allKeys: [single.key] }
    : { activeKey: null, allKeys: [] };
}

function mirrorMasterKeyIfEnabled(ctx: DbContext, backupFilePath: string): void {
  const settings = getAppSettings(ctx.db, ctx.paths);
  if (
    settings.includeKeyInBackup &&
    (fs.existsSync(ctx.paths.keyPath) || process.env.BANK_ENCRYPTION_KEY)
  ) {
    const destKeyPath = getPairedKeyFilePath(backupFilePath);
    const snapshot = exportKeyringForBackup(ctx.paths.keyPath);
    const payload: PairedBackupKeyFile = {
      v: 1,
      backupFileName: path.basename(backupFilePath),
      createdAt: new Date().toISOString(),
      activeKid: snapshot.activeKid,
      keys: snapshot.keys,
    };
    atomicWriteFileSync(destKeyPath, JSON.stringify(payload, null, 2), 0o600);
  }
}

export function checkEncryptedColumnsReadable(
  db: DatabaseSync,
  keyPath = undefined as string | undefined,
  extraKeys: Buffer[] = []
): DecryptionCheckDTO {
  const ringKeys = Array.from(getKnownKeyring(keyPath).values());
  const candidates = [...extraKeys, ...ringKeys];
  const warnings: string[] = [];
  const keyIdsNeeded = new Set<string>();

  const bankRow = db
    .prepare('SELECT id, account_number_encrypted FROM bank_accounts LIMIT 1')
    .get() as { id: number; account_number_encrypted: string } | undefined;
  const checkedBankAccounts = Boolean(bankRow?.account_number_encrypted);
  if (bankRow?.account_number_encrypted) {
    const kid = extractCiphertextKeyId(bankRow.account_number_encrypted);
    if (kid) keyIdsNeeded.add(kid);
    const decrypted = tryDecryptWithCandidateKeys(
      bankRow.account_number_encrypted,
      candidates,
      `bank_accounts:${bankRow.id}`
    );
    if (decrypted === null) {
      warnings.push(
        `Bank account #${bankRow.id} could not be decrypted with the available keys${kid ? ` (requires key ${kid})` : ''}.`
      );
    }
  }

  const bizRow = db
    .prepare(
      'SELECT id, signing_private_key_encrypted FROM businesses WHERE signing_private_key_encrypted IS NOT NULL LIMIT 1'
    )
    .get() as { id: number; signing_private_key_encrypted: string } | undefined;
  const checkedSigningKeys = Boolean(bizRow?.signing_private_key_encrypted);
  if (bizRow?.signing_private_key_encrypted) {
    const kid = extractCiphertextKeyId(bizRow.signing_private_key_encrypted);
    if (kid) keyIdsNeeded.add(kid);
    const decrypted = tryDecryptWithCandidateKeys(
      bizRow.signing_private_key_encrypted,
      candidates,
      `businesses:${bizRow.id}:signing`
    );
    if (decrypted === null) {
      warnings.push(
        `Signing key for business #${bizRow.id} could not be decrypted with the available keys${kid ? ` (requires key ${kid})` : ''}.`
      );
    }
  }

  return {
    ok: warnings.length === 0,
    checkedBankAccounts,
    checkedSigningKeys,
    warnings,
    keyIdsNeeded: Array.from(keyIdsNeeded),
  };
}

function moveFileSafe(srcPath: string, destDir: string): string {
  fs.mkdirSync(destDir, { recursive: true });
  const ext = path.extname(srcPath);
  const base = path.basename(srcPath, ext);
  let destPath = path.join(destDir, `${base}${ext}`);
  if (fs.existsSync(destPath)) {
    destPath = path.join(destDir, `${base}-${Date.now()}${ext}`);
  }
  try {
    fs.renameSync(srcPath, destPath);
  } catch (err: unknown) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: string }).code === 'EXDEV'
    ) {
      fs.copyFileSync(srcPath, destPath);
      fs.unlinkSync(srcPath);
    } else {
      throw err;
    }
  }
  return destPath;
}

function collectBackupsFromDir(
  dir: string,
  seenPaths: Set<string>,
  opts?: { monthKey?: string; isArchived?: boolean }
): BackupEntryDTO[] {
  if (!fs.existsSync(dir)) return [];
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const found: BackupEntryDTO[] = [];
  for (const name of names) {
    if (!name.endsWith('.db') && !name.endsWith('.sqlite')) continue;
    const fullPath = path.join(dir, name);
    const resolved = path.resolve(fullPath);
    if (seenPaths.has(resolved)) continue;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      seenPaths.add(resolved);
      const createdAt = stat.mtime.toISOString();
      found.push({
        fileName: name,
        filePath: fullPath,
        sizeBytes: stat.size,
        createdAt,
        isAutomatic: name.startsWith('auto-'),
        monthKey: opts?.monthKey ?? createdAt.slice(0, 7),
        isArchived: Boolean(opts?.isArchived),
      });
    } catch {
      // ignore inaccessible entry
    }
  }
  return found;
}

function escapeSqlLiteral(val: string): string {
  return val.replace(/'/g, "''");
}

function getConfiguredBackupPath(ctx: DbContext): string {
  const settings = getAppSettings(ctx.db, ctx.paths);
  return settings.backupDirectory?.trim() || ctx.paths.backupsDir;
}

function probeDirectoryWritable(dir: string): { accessible: boolean; error: string | null } {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const stat = fs.statSync(dir);
    if (!stat.isDirectory()) {
      return { accessible: false, error: 'Configured backup path is not a directory.' };
    }
    const probeFile = path.join(dir, `.lekhyra-write-test-${process.pid}`);
    fs.writeFileSync(probeFile, 'ok');
    fs.unlinkSync(probeFile);
    return { accessible: true, error: null };
  } catch (err: unknown) {
    return {
      accessible: false,
      error: getErrorMessage(err, 'Backup directory is unavailable or not writable.'),
    };
  }
}

function getBackupDir(ctx: DbContext): string {
  const dir = getConfiguredBackupPath(ctx);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function checkDatabaseIntegrity(db: DatabaseSync): { ok: boolean; details: string[] } {
  const rows = db.prepare('PRAGMA integrity_check').all() as Array<{ integrity_check: string }>;
  const details = rows.map((r) => r.integrity_check);
  const ok = details.length === 1 && details[0].toLowerCase() === 'ok';
  return { ok, details };
}

export function getCachedDatabaseIntegrity(
  ctx: DbContext,
  options: { forceRefresh?: boolean } = {}
): { ok: boolean; details: string[]; checkedAt: string; cached: boolean } {
  const cacheKey = ctx.paths.databasePath;
  const nowMs = Date.now();
  if (!options.forceRefresh && cacheKey !== ':memory:') {
    const cached = integrityCache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowMs) {
      return {
        ok: cached.ok,
        details: cached.details,
        checkedAt: cached.checkedAt,
        cached: true,
      };
    }
  }

  const fresh = checkDatabaseIntegrity(ctx.db);
  const checkedAt = new Date(nowMs).toISOString();
  if (cacheKey !== ':memory:') {
    integrityCache.set(cacheKey, {
      ok: fresh.ok,
      details: fresh.details,
      checkedAt,
      expiresAtMs: nowMs + INTEGRITY_CACHE_TTL_MS,
    });
  }
  return { ...fresh, checkedAt, cached: false };
}

export function listBackups(ctx: DbContext): BackupEntryDTO[] {
  const configuredDir = getConfiguredBackupPath(ctx);
  const dirs = Array.from(new Set([configuredDir, ctx.paths.backupsDir]));
  const entries: BackupEntryDTO[] = [];
  const seenPaths = new Set<string>();

  for (const dir of dirs) {
    entries.push(...collectBackupsFromDir(dir, seenPaths, { isArchived: false }));

    const archiveRoot = path.join(dir, 'archive');
    if (!fs.existsSync(archiveRoot)) continue;
    let monthDirs: fs.Dirent[];
    try {
      monthDirs = fs.readdirSync(archiveRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dirent of monthDirs) {
      if (!dirent.isDirectory() || !MONTH_KEY_RE.test(dirent.name)) continue;
      entries.push(
        ...collectBackupsFromDir(path.join(archiveRoot, dirent.name), seenPaths, {
          monthKey: dirent.name,
          isArchived: true,
        })
      );
    }
  }

  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getBackupStatus(ctx: DbContext): BackupStatusDTO {
  const backupDirectory = getConfiguredBackupPath(ctx);
  const probe =
    ctx.paths.databasePath === ':memory:'
      ? { accessible: true, error: null }
      : probeDirectoryWritable(backupDirectory);
  const all = listBackups(ctx);
  const nonSafety = all.filter((b) => !b.fileName.startsWith('pre-restore-'));
  return {
    backupDirectory,
    directoryAccessible: probe.accessible,
    directoryError: probe.error,
    lastBackup: nonSafety[0] || all[0] || null,
    lastAutoBackup: nonSafety.find((b) => b.isAutomatic) || null,
  };
}

function readRecordSummary(db: DatabaseSync): DatabaseRecordSummaryDTO {
  const count = (table: string) =>
    (db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt;
  return {
    businesses: count('businesses'),
    clients: count('clients'),
    invoices: count('invoices'),
    payments: count('payments'),
    tdsTransactions: count('tds_transactions'),
    bankAccounts: count('bank_accounts'),
    users: count('users'),
  };
}

const REQUIRED_BACKUP_TABLES = [
  'businesses',
  'users',
  'gst_configurations',
  'tds_rules',
  'bank_accounts',
  'invoices',
  'clients',
  'payments',
  'tds_transactions',
];

export function verifyBackupFile(ctx: DbContext, backupFilePath: string): BackupVerificationDTO {
  if (!fs.existsSync(backupFilePath)) {
    throw notFound('Selected backup file does not exist.');
  }
  const stat = fs.statSync(backupFilePath);
  if (!stat.isFile()) {
    throw badRequest('Selected backup path is not a file.');
  }

  const currentSummary = readRecordSummary(ctx.db);
  const pairedKeyPath = resolvePairedBackupKey(backupFilePath);
  const hasPairedKey = pairedKeyPath !== null;
  const pairedKeys = pairedKeyPath ? extractKeysFromPairedFile(pairedKeyPath).allKeys : [];

  const probe = new DatabaseSync(backupFilePath, { readOnly: true });
  try {
    const schemaVersion = getSchemaUserVersion(probe);
    const schemaCompatible = schemaVersion <= CURRENT_SCHEMA_VERSION;
    const integrity = checkDatabaseIntegrity(probe);
    const tables = probe
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tables.map((t) => t.name));
    const missingTables = REQUIRED_BACKUP_TABLES.filter((t) => !tableSet.has(t));
    const valid = integrity.ok && missingTables.length === 0 && schemaCompatible;
    const integrityDetails = schemaCompatible
      ? integrity.details
      : [
          ...integrity.details,
          `Backup schema version v${schemaVersion} is newer than this app (supports up to v${CURRENT_SCHEMA_VERSION}).`,
        ];
    const backupSummary = missingTables.length === 0 ? readRecordSummary(probe) : null;
    const decryptionCheck: DecryptionCheckDTO =
      missingTables.length === 0
        ? checkEncryptedColumnsReadable(probe, ctx.paths.keyPath, pairedKeys)
        : {
            ok: false,
            checkedBankAccounts: false,
            checkedSigningKeys: false,
            warnings: ['Backup schema is incomplete; encrypted columns were not tested.'],
            keyIdsNeeded: [],
          };

    return {
      valid,
      integrityOk: integrity.ok,
      integrityDetails,
      missingTables,
      schemaVersion,
      schemaCompatible,
      hasPairedKey,
      pairedKeyFileName: pairedKeyPath ? path.basename(pairedKeyPath) : null,
      decryptionCheck,
      fileName: path.basename(backupFilePath),
      filePath: backupFilePath,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      backupSummary,
      currentSummary,
    };
  } finally {
    probe.close();
  }
}

function pruneAutomaticBackups(dir: string, maxKeep: number): void {
  const keepCount = Math.max(1, maxKeep);
  const autos = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('auto-') && (f.endsWith('.db') || f.endsWith('.sqlite')))
    .map((f) => {
      const p = path.join(dir, f);
      return { path: p, mtime: fs.statSync(p).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  for (const stale of autos.slice(keepCount)) {
    try {
      fs.unlinkSync(stale.path);
    } catch {
      // ignore cleanup failure
    }
    const staleKey = getPairedKeyFilePath(stale.path);
    if (fs.existsSync(staleKey)) {
      try {
        fs.unlinkSync(staleKey);
      } catch {
        // ignore key cleanup failure
      }
    }
  }
}

export function createBackup(
  ctx: DbContext,
  isAutomatic: boolean,
  actorUsername: string,
  targetDirOverride?: string
): BackupEntryDTO {
  if (ctx.paths.databasePath === ':memory:') {
    throw badRequest('Cannot create file backup of an in-memory database.');
  }

  const settings = getAppSettings(ctx.db, ctx.paths);
  const dir = targetDirOverride?.trim() || getBackupDir(ctx);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const prefix = isAutomatic ? 'auto' : 'manual';
  const { fileName, destPath } = buildUniqueDbPath(dir, `${prefix}-lekhyra-${formatStamp()}`);

  // Hot consistent snapshot using SQLite VACUUM INTO
  ctx.db.exec(`VACUUM INTO '${escapeSqlLiteral(destPath)}'`);
  const stat = fs.statSync(destPath);

  // Mirror per-backup encryption key alongside external backup when enabled
  mirrorMasterKeyIfEnabled(ctx, destPath);

  if (isAutomatic && !targetDirOverride) {
    pruneAutomaticBackups(dir, settings.maxBackupsToKeep);
  }

  logAudit(ctx.db, {
    businessId: null,
    entityType: 'backup',
    entityId: 0,
    action: 'BACKUP_CREATED',
    changedBy: actorUsername,
    newValues: { isAutomatic, destPath, sizeBytes: stat.size },
  });

  const createdAt = stat.mtime.toISOString();
  return {
    fileName,
    filePath: destPath,
    sizeBytes: stat.size,
    createdAt,
    isAutomatic,
    monthKey: createdAt.slice(0, 7),
    isArchived: false,
  };
}

export interface ArchiveBackupsOptions {
  mode?: 'move_older_months' | 'move_month' | 'create_snapshot' | 'move_file';
  month?: string;
  filePath?: string;
}

export function archiveBackupsByMonth(
  ctx: DbContext,
  actorUsername: string,
  options: ArchiveBackupsOptions = {}
): MonthlyArchiveResultDTO {
  const mode = options.mode ?? 'move_older_months';
  const currentMonth = toMonthKey(new Date());
  const configuredDir = getBackupDir(ctx);
  const archiveRoot = path.join(configuredDir, 'archive');

  if (mode === 'create_snapshot') {
    if (ctx.paths.databasePath === ':memory:') {
      throw badRequest('Cannot create file backup of an in-memory database.');
    }
    const targetMonth = options.month ? assertValidMonthKey(options.month) : currentMonth;
    const monthDir = path.join(archiveRoot, targetMonth);
    fs.mkdirSync(monthDir, { recursive: true });
    const { fileName, destPath } = buildUniqueDbPath(
      monthDir,
      `archive-lekhyra-${targetMonth}-${formatStamp()}`
    );

    ctx.db.exec(`VACUUM INTO '${escapeSqlLiteral(destPath)}'`);
    const stat = fs.statSync(destPath);
    mirrorMasterKeyIfEnabled(ctx, destPath);

    const createdAt = stat.mtime.toISOString();
    const createdSnapshot: BackupEntryDTO = {
      fileName,
      filePath: destPath,
      sizeBytes: stat.size,
      createdAt,
      isAutomatic: false,
      monthKey: targetMonth,
      isArchived: true,
    };

    logAudit(ctx.db, {
      businessId: null,
      entityType: 'backup',
      entityId: 0,
      action: 'BACKUP_ARCHIVED_MONTH',
      changedBy: actorUsername,
      newValues: { mode, month: targetMonth, destPath },
    });

    return { archivedCount: 1, monthKeys: [targetMonth], createdSnapshot };
  }

  const unarchived = listBackups(ctx).filter((b) => !b.isArchived);
  let targets: BackupEntryDTO[];
  let overrideMonth: string | null = null;

  if (mode === 'move_file') {
    if (!options.filePath?.trim()) {
      throw badRequest('filePath is required when mode is move_file.');
    }
    const resolvedTarget = path.resolve(options.filePath);
    const match = unarchived.find((b) => path.resolve(b.filePath) === resolvedTarget);
    if (!match) {
      throw badRequest(
        'Selected backup is either missing, already archived, or outside backup storage.'
      );
    }
    if (options.month) {
      overrideMonth = assertValidMonthKey(options.month);
    }
    targets = [match];
  } else if (mode === 'move_month') {
    const targetMonth = assertValidMonthKey(options.month || '');
    targets = unarchived.filter(
      (b) =>
        !b.fileName.startsWith('pre-restore-') &&
        (b.monthKey || b.createdAt.slice(0, 7)) === targetMonth
    );
  } else {
    targets = unarchived.filter(
      (b) =>
        !b.fileName.startsWith('pre-restore-') &&
        (b.monthKey || b.createdAt.slice(0, 7)) < currentMonth
    );
  }

  const touchedMonths = new Set<string>();
  let archivedCount = 0;

  for (const entry of targets) {
    const monthKey = overrideMonth ?? entry.monthKey ?? entry.createdAt.slice(0, 7);
    const monthDir = path.join(archiveRoot, monthKey);
    const movedDbPath = moveFileSafe(entry.filePath, monthDir);
    const srcKeyPath = getPairedKeyFilePath(entry.filePath);
    if (fs.existsSync(srcKeyPath)) {
      const destKeyPath = getPairedKeyFilePath(movedDbPath);
      fs.mkdirSync(path.dirname(destKeyPath), { recursive: true });
      fs.copyFileSync(srcKeyPath, destKeyPath);
      try {
        fs.unlinkSync(srcKeyPath);
      } catch {
        // ignore source key cleanup failure
      }
    } else {
      mirrorMasterKeyIfEnabled(ctx, movedDbPath);
    }
    touchedMonths.add(monthKey);
    archivedCount++;
  }

  const monthKeys = Array.from(touchedMonths).sort().reverse();
  if (archivedCount > 0) {
    logAudit(ctx.db, {
      businessId: null,
      entityType: 'backup',
      entityId: 0,
      action: 'BACKUP_ARCHIVED_MONTH',
      changedBy: actorUsername,
      newValues: { mode, archivedCount, monthKeys },
    });
  }

  return { archivedCount, monthKeys, createdSnapshot: null };
}

export function ensureAutoBackupIfDue(
  ctx: DbContext,
  actorUsername: string,
  trigger: 'login' | 'close' = 'login'
): BackupEntryDTO | null {
  if (ctx.paths.databasePath === ':memory:') return null;
  const settings = getAppSettings(ctx.db, ctx.paths);
  if (!settings.autoBackupEnabled) return null;

  if (trigger === 'close') {
    if (settings.autoBackupFrequency !== 'on_close') return null;
    return createBackup(ctx, true, actorUsername);
  }

  if (settings.autoBackupFrequency === 'on_close') {
    return null;
  }

  const latest = listBackups(ctx).find((b) => b.isAutomatic && !b.isArchived);
  if (latest) {
    const ageHours = (Date.now() - new Date(latest.createdAt).getTime()) / (1000 * 60 * 60);
    if (settings.autoBackupFrequency === 'daily' && ageHours < 20) {
      return null;
    }
    if (settings.autoBackupFrequency === 'weekly' && ageHours < 24 * 6) {
      return null;
    }
  }

  return createBackup(ctx, true, actorUsername);
}

const scheduledBackupHandles = new Map<string, NodeJS.Timeout>();

export function scheduleAutoBackupCheck(ctx: DbContext, actorUsername: string): void {
  if (ctx.paths.databasePath === ':memory:') return;
  const key = ctx.paths.databasePath;
  if (scheduledBackupHandles.has(key)) return;

  const timer = setTimeout(() => {
    scheduledBackupHandles.delete(key);
    try {
      ensureAutoBackupIfDue(ctx, actorUsername, 'login');
    } catch {
      // Do not fail or crash if configured backup folder is temporarily unavailable
    }
  }, 1500);
  timer.unref();
  scheduledBackupHandles.set(key, timer);
}

export function restoreBackup(
  ctx: DbContext,
  backupFilePath: string,
  actorUsername: string
): RestoreBackupResultDTO {
  if (ctx.paths.databasePath === ':memory:') {
    throw badRequest('Cannot restore file backup into an in-memory database.');
  }
  if (!fs.existsSync(backupFilePath)) {
    throw notFound('Selected backup file does not exist.');
  }

  // 1. Verify schema compatibility, integrity & required tables before touching live DB
  const verification = verifyBackupFile(ctx, backupFilePath);
  if (!verification.schemaCompatible) {
    throw new AppError(
      `Backup database schema v${verification.schemaVersion} is newer than this version of Lekhyra (supports up to v${CURRENT_SCHEMA_VERSION}). Update the app before restoring this backup.`,
      400,
      'SCHEMA_VERSION_TOO_NEW'
    );
  }
  if (!verification.integrityOk) {
    throw badRequest(`Backup failed integrity check: ${verification.integrityDetails.join(', ')}`);
  }
  if (verification.missingTables.length > 0) {
    throw badRequest(
      `Invalid Lekhyra backup: missing required table(s): ${verification.missingTables.join(', ')}.`
    );
  }

  // 2. Save pre-restore safety snapshot & capture live audit trail to carry forward across restore
  if (!fs.existsSync(ctx.paths.backupsDir)) {
    fs.mkdirSync(ctx.paths.backupsDir, { recursive: true });
  }
  const safetyPath = path.join(ctx.paths.backupsDir, `pre-restore-${formatStamp()}.db`);
  ctx.db.exec(`VACUUM INTO '${escapeSqlLiteral(safetyPath)}'`);

  const preRestoreAuditRows = ctx.db
    .prepare(
      `SELECT business_id, entity_type, entity_id, action, changed_by, reason,
              old_values_json, new_values_json, entry_hash, created_at
       FROM audit_logs
       ORDER BY id ASC`
    )
    .all() as Array<{
    business_id: number | null;
    entity_type: string;
    entity_id: number;
    action: string;
    changed_by: string;
    reason: string | null;
    old_values_json: string | null;
    new_values_json: string | null;
    entry_hash: string | null;
    created_at: string;
  }>;

  // 3. Stage restore copy safely, swap with rollback protection, run migrations, and invalidate sessions
  const dbPath = ctx.paths.databasePath;
  const stagedPath = `${dbPath}.restore.${process.pid}.tmp`;
  const rollbackPath = `${dbPath}.rollback.${process.pid}.tmp`;
  fs.copyFileSync(backupFilePath, stagedPath);

  ctx.db.close();
  try {
    if (fs.existsSync(dbPath)) {
      if (fs.existsSync(rollbackPath)) fs.unlinkSync(rollbackPath);
      fs.renameSync(dbPath, rollbackPath);
    }

    for (const suffix of ['-wal', '-shm']) {
      const sidecar = `${dbPath}${suffix}`;
      if (fs.existsSync(sidecar)) {
        fs.unlinkSync(sidecar);
      }
    }

    fs.renameSync(stagedPath, dbPath);

    const pairedKey = resolvePairedBackupKey(backupFilePath);
    if (pairedKey) {
      if (fs.existsSync(ctx.paths.keyPath)) {
        fs.copyFileSync(
          ctx.paths.keyPath,
          path.join(ctx.paths.backupsDir, `pre-restore-master-${formatStamp()}.key.bak`)
        );
      }
      const extracted = extractKeysFromPairedFile(pairedKey);
      if (extracted.allKeys.length > 0) {
        mergeExternalKeysIntoKeyring(
          extracted.allKeys.map((k) => ({ key: k })),
          extracted.activeKey ?? undefined,
          ctx.paths.keyPath
        );
      } else {
        fs.mkdirSync(path.dirname(ctx.paths.keyPath), { recursive: true });
        fs.copyFileSync(pairedKey, ctx.paths.keyPath);
        resetMasterKeyCache();
      }
    }

    // Runs versioned migrations on the restored DB & rejects any newer schema
    ctx.db = openDatabase(dbPath);
    ctx.db.prepare('DELETE FROM sessions').run();

    if (fs.existsSync(rollbackPath)) {
      fs.unlinkSync(rollbackPath);
    }
  } catch (err) {
    if (fs.existsSync(stagedPath)) {
      try {
        fs.unlinkSync(stagedPath);
      } catch {
        // ignore staged file cleanup
      }
    }
    if (fs.existsSync(rollbackPath)) {
      try {
        if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
        fs.renameSync(rollbackPath, dbPath);
      } catch {
        // ignore rollback restore failure
      }
    }
    try {
      ctx.db = openDatabase(dbPath);
    } catch {
      // ignore reopen fallback failure
    }
    throw err;
  }

  invalidateIntegrityCache(dbPath);

  // Carry forward audit entries recorded after the backup snapshot into the restored DB's chain
  const restoredAuditRows = ctx.db
    .prepare(
      `SELECT entity_type, entity_id, action, changed_by, reason, old_values_json, new_values_json, entry_hash, created_at
       FROM audit_logs
       ORDER BY id ASC`
    )
    .all() as Array<{
    entity_type: string;
    entity_id: number;
    action: string;
    changed_by: string;
    reason: string | null;
    old_values_json: string | null;
    new_values_json: string | null;
    entry_hash: string | null;
    created_at: string;
  }>;
  const restoredHashes = new Set(
    restoredAuditRows.map((r) => r.entry_hash).filter((h): h is string => Boolean(h))
  );
  const sigKey = (r: {
    entity_type: string;
    entity_id: number;
    action: string;
    changed_by: string;
    reason: string | null;
    old_values_json: string | null;
    new_values_json: string | null;
    created_at: string;
  }) =>
    JSON.stringify([
      r.entity_type,
      r.entity_id,
      r.action,
      r.changed_by,
      r.reason,
      r.old_values_json,
      r.new_values_json,
      r.created_at,
    ]);
  const restoredSigCounts = new Map<string, number>();
  for (const r of restoredAuditRows) {
    const k = sigKey(r);
    restoredSigCounts.set(k, (restoredSigCounts.get(k) || 0) + 1);
  }
  const restoredBizIds = new Set(
    (ctx.db.prepare('SELECT id FROM businesses').all() as Array<{ id: number }>).map((b) => b.id)
  );
  for (const preRow of preRestoreAuditRows) {
    if (preRow.entry_hash && restoredHashes.has(preRow.entry_hash)) {
      continue;
    }
    const k = sigKey(preRow);
    const remainingMatchCount = restoredSigCounts.get(k) || 0;
    if (remainingMatchCount > 0) {
      restoredSigCounts.set(k, remainingMatchCount - 1);
      continue;
    }
    logAudit(
      ctx.db,
      {
        businessId:
          preRow.business_id !== null && restoredBizIds.has(preRow.business_id)
            ? preRow.business_id
            : null,
        entityType: preRow.entity_type,
        entityId: preRow.entity_id,
        action: preRow.action,
        changedBy: preRow.changed_by,
        reason: preRow.reason,
      },
      {
        createdAtOverride: preRow.created_at,
        rawOldValuesJson: preRow.old_values_json,
        rawNewValuesJson: preRow.new_values_json,
      }
    );
  }

  const decryptionCheck = checkEncryptedColumnsReadable(ctx.db, ctx.paths.keyPath);
  const warning = decryptionCheck.ok
    ? null
    : `${decryptionCheck.warnings.join(' ')} Bank details remain preserved; import the matching Recovery Key to unlock them.`;

  logAudit(ctx.db, {
    businessId: null,
    entityType: 'backup',
    entityId: 0,
    action: 'BACKUP_RESTORED',
    changedBy: actorUsername,
    newValues: {
      backupFilePath,
      safetyPath,
      decryptionOk: decryptionCheck.ok,
      sessionsInvalidated: true,
    },
  });

  return { restoredFrom: backupFilePath, decryptionCheck, warning, sessionsInvalidated: true };
}

export function exportDatabaseSnapshot(
  ctx: DbContext,
  destPath: string,
  actorUsername: string
): string {
  if (ctx.paths.databasePath === ':memory:') {
    throw badRequest('Cannot export an in-memory database.');
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath)) {
    fs.unlinkSync(destPath);
  }
  ctx.db.exec(`VACUUM INTO '${escapeSqlLiteral(destPath)}'`);
  logAudit(ctx.db, {
    businessId: null,
    entityType: 'backup',
    entityId: 0,
    action: 'DATABASE_EXPORTED',
    changedBy: actorUsername,
    newValues: { destPath },
  });
  return destPath;
}

export function rotateMasterKey(
  ctx: DbContext,
  actorUsername: string
): { rotatedAccounts: number; rotatedSigningKeys: number; activeKid: string } {
  // Phase A: Generate & fsync master.key.next BEFORE mutating DB
  const { currentKey, nextKey, nextKid, commitNextKey, rollbackStage } = prepareKeyRotation();

  try {
    const rows = ctx.db
      .prepare('SELECT id, account_number_encrypted FROM bank_accounts')
      .all() as Array<{ id: number; account_number_encrypted: string }>;

    const ring = getKnownKeyring(ctx.paths.keyPath);
    const candidates = [currentKey, ...Array.from(ring.values())];

    const reencrypted = rows.map((row) => {
      const aad = `bank_accounts:${row.id}`;
      const plaintext = tryDecryptWithCandidateKeys(row.account_number_encrypted, candidates, aad);
      if (plaintext === null) {
        return {
          id: row.id,
          ciphertext: encryptWithKey(
            decryptWithKey(row.account_number_encrypted, currentKey, aad),
            nextKey,
            aad
          ),
        };
      }
      return {
        id: row.id,
        ciphertext: encryptWithKey(plaintext, nextKey, aad),
      };
    });

    const signingRows = ctx.db
      .prepare(
        'SELECT id, signing_private_key_encrypted FROM businesses WHERE signing_private_key_encrypted IS NOT NULL'
      )
      .all() as Array<{ id: number; signing_private_key_encrypted: string }>;

    const reencryptedSigningKeys = signingRows.map((row) => {
      const aad = `businesses:${row.id}:signing`;
      const plaintext = tryDecryptWithCandidateKeys(
        row.signing_private_key_encrypted,
        candidates,
        aad
      );
      if (plaintext === null) {
        return {
          id: row.id,
          ciphertext: encryptWithKey(
            decryptWithKey(row.signing_private_key_encrypted, currentKey, aad),
            nextKey,
            aad
          ),
        };
      }
      return {
        id: row.id,
        ciphertext: encryptWithKey(plaintext, nextKey, aad),
      };
    });

    // Phase B: Atomically commit DB rows inside SQLite transaction
    withTransaction(ctx.db, () => {
      const stmt = ctx.db.prepare(
        'UPDATE bank_accounts SET account_number_encrypted = ? WHERE id = ?'
      );
      for (const item of reencrypted) {
        stmt.run(item.ciphertext, item.id);
      }
      const sigStmt = ctx.db.prepare(
        'UPDATE businesses SET signing_private_key_encrypted = ? WHERE id = ?'
      );
      for (const item of reencryptedSigningKeys) {
        sigStmt.run(item.ciphertext, item.id);
      }
    });

    // Phase C: Promote staged master.key.next -> master.key (and backup .prev)
    commitNextKey();

    logAudit(ctx.db, {
      businessId: null,
      entityType: 'security',
      entityId: 0,
      action: 'BANK_KEY_ROTATED',
      changedBy: actorUsername,
      newValues: {
        activeKid: nextKid,
        rotatedAccounts: reencrypted.length,
        rotatedSigningKeys: reencryptedSigningKeys.length,
      },
    });

    return {
      rotatedAccounts: reencrypted.length,
      rotatedSigningKeys: reencryptedSigningKeys.length,
      activeKid: nextKid,
    };
  } catch (err) {
    rollbackStage();
    throw err;
  }
}

export function exportRecoveryKeyForAdmin(
  ctx: DbContext,
  passphrase: string,
  actorUsername: string
): RecoveryKeyExportDTO {
  const result = exportPortableRecoveryBundle(passphrase, ctx.paths.keyPath);
  const stamp = formatStamp().slice(0, 10);
  const fileName = `lekhyra-recovery-${result.activeKid}-${stamp}.lekhyra-key`;

  logAudit(ctx.db, {
    businessId: null,
    entityType: 'security',
    entityId: 0,
    action: 'RECOVERY_KEY_EXPORTED',
    changedBy: actorUsername,
    newValues: { activeKid: result.activeKid, keyCount: result.keyCount },
  });

  return {
    fileName,
    recoveryBundleJson: result.bundleJson,
    activeKid: result.activeKid,
    keyCount: result.keyCount,
  };
}

export function getPrintableRecoveryCodeForAdmin(
  ctx: DbContext,
  actorUsername: string
): { recoveryCode: string; activeKid: string } {
  const result = exportPrintableRecoveryCode();
  logAudit(ctx.db, {
    businessId: null,
    entityType: 'security',
    entityId: 0,
    action: 'RECOVERY_CODE_VIEWED',
    changedBy: actorUsername,
    newValues: { activeKid: result.activeKid },
  });
  return result;
}

export function importRecoveryKeyForAdmin(
  ctx: DbContext,
  input: { bundleJson?: string; passphrase?: string; recoveryCode?: string },
  actorUsername: string
): { activeKid: string; importedCount: number; decryptionCheck: DecryptionCheckDTO } {
  let activeKid: string;
  let importedCount: number;

  if (input.bundleJson?.trim()) {
    const imported = importPortableRecoveryBundle(
      input.bundleJson,
      input.passphrase || '',
      ctx.paths.keyPath
    );
    activeKid = imported.activeKid;
    importedCount = imported.importedCount;
  } else if (input.recoveryCode?.trim()) {
    const imported = importPrintableRecoveryCode(input.recoveryCode, ctx.paths.keyPath);
    activeKid = imported.activeKid;
    importedCount = 1;
  } else {
    throw badRequest(
      'Provide either a recovery key file + passphrase or a printable recovery code.'
    );
  }

  const decryptionCheck = checkEncryptedColumnsReadable(ctx.db, ctx.paths.keyPath);

  logAudit(ctx.db, {
    businessId: null,
    entityType: 'security',
    entityId: 0,
    action: 'RECOVERY_KEY_IMPORTED',
    changedBy: actorUsername,
    newValues: { activeKid, importedCount, decryptionOk: decryptionCheck.ok },
  });

  return { activeKid, importedCount, decryptionCheck };
}
