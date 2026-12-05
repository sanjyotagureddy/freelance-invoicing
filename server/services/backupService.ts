import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  BackupEntryDTO,
  BackupStatusDTO,
  BackupVerificationDTO,
  DatabaseRecordSummaryDTO,
  DataPathsDTO,
} from '../../shared/types.js';
import { logAudit, openDatabase, withTransaction } from '../db/database.js';
import {
  decryptWithKey,
  encryptWithKey,
  prepareKeyRotation,
  resetMasterKeyCache,
} from '../utils/crypto.js';
import { getAppSettings } from './settingsService.js';

export interface DbContext {
  db: DatabaseSync;
  paths: DataPathsDTO;
}

function formatStamp(d = new Date()): string {
  return d.toISOString().replace(/[:.]/g, '-').slice(0, 19);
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
  } catch (err: any) {
    return {
      accessible: false,
      error: err?.message || 'Backup directory is unavailable or not writable.',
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

export function listBackups(ctx: DbContext): BackupEntryDTO[] {
  const configuredDir = getConfiguredBackupPath(ctx);
  const dirs = Array.from(new Set([configuredDir, ctx.paths.backupsDir]));
  const entries: BackupEntryDTO[] = [];

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith('.db') && !name.endsWith('.sqlite')) continue;
      const fullPath = path.join(dir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        entries.push({
          fileName: name,
          filePath: fullPath,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
          isAutomatic: name.startsWith('auto-'),
        });
      } catch {
        // ignore inaccessible entry
      }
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
    throw new Error('Selected backup file does not exist.');
  }
  const stat = fs.statSync(backupFilePath);
  if (!stat.isFile()) {
    throw new Error('Selected backup path is not a file.');
  }

  const currentSummary = readRecordSummary(ctx.db);
  const backupDir = path.dirname(backupFilePath);
  const hasPairedKey =
    fs.existsSync(path.join(backupDir, 'Lekhyra-Keys', 'master.key.bak')) ||
    fs.existsSync(path.join(backupDir, 'BharatLedger-Keys', 'master.key.bak'));

  const probe = new DatabaseSync(backupFilePath, { readOnly: true });
  try {
    const integrity = checkDatabaseIntegrity(probe);
    const tables = probe
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tables.map((t) => t.name));
    const missingTables = REQUIRED_BACKUP_TABLES.filter((t) => !tableSet.has(t));
    const valid = integrity.ok && missingTables.length === 0;
    const backupSummary = missingTables.length === 0 ? readRecordSummary(probe) : null;

    return {
      valid,
      integrityOk: integrity.ok,
      integrityDetails: integrity.details,
      missingTables,
      hasPairedKey,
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
  }
}

export function createBackup(
  ctx: DbContext,
  isAutomatic: boolean,
  actorUsername: string,
  targetDirOverride?: string
): BackupEntryDTO {
  if (ctx.paths.databasePath === ':memory:') {
    throw new Error('Cannot create file backup of an in-memory database.');
  }

  const settings = getAppSettings(ctx.db, ctx.paths);
  const dir = targetDirOverride?.trim() || getBackupDir(ctx);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const prefix = isAutomatic ? 'auto' : 'manual';
  const fileName = `${prefix}-lekhyra-${formatStamp()}.db`;
  const destPath = path.join(dir, fileName);

  // Hot consistent snapshot using SQLite VACUUM INTO
  ctx.db.exec(`VACUUM INTO '${escapeSqlLiteral(destPath)}'`);
  const stat = fs.statSync(destPath);

  // Mirror local bank encryption key alongside external backup when enabled
  if (settings.includeKeyInBackup && fs.existsSync(ctx.paths.keyPath)) {
    const keysDir = path.join(dir, 'Lekhyra-Keys');
    fs.mkdirSync(keysDir, { recursive: true });
    fs.copyFileSync(ctx.paths.keyPath, path.join(keysDir, 'master.key.bak'));
  }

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

  return {
    fileName,
    filePath: destPath,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
    isAutomatic,
  };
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

  const latest = listBackups(ctx).find((b) => b.isAutomatic);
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

export function restoreBackup(
  ctx: DbContext,
  backupFilePath: string,
  actorUsername: string
): { restoredFrom: string } {
  if (ctx.paths.databasePath === ':memory:') {
    throw new Error('Cannot restore file backup into an in-memory database.');
  }
  if (!fs.existsSync(backupFilePath)) {
    throw new Error('Selected backup file does not exist.');
  }

  // 1. Verify integrity & required schema before touching live DB
  const verification = verifyBackupFile(ctx, backupFilePath);
  if (!verification.integrityOk) {
    throw new Error(`Backup failed integrity check: ${verification.integrityDetails.join(', ')}`);
  }
  if (verification.missingTables.length > 0) {
    throw new Error(
      `Invalid Lekhyra backup: missing required table(s): ${verification.missingTables.join(', ')}.`
    );
  }

  // 2. Save pre-restore safety snapshot
  if (!fs.existsSync(ctx.paths.backupsDir)) {
    fs.mkdirSync(ctx.paths.backupsDir, { recursive: true });
  }
  const safetyPath = path.join(ctx.paths.backupsDir, `pre-restore-${formatStamp()}.db`);
  ctx.db.exec(`VACUUM INTO '${escapeSqlLiteral(safetyPath)}'`);

  // 3. Close live DB, clean sidecars, copy backup file, restore key if present, reopen
  const dbPath = ctx.paths.databasePath;
  ctx.db.close();

  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.unlinkSync(sidecar);
    }
  }

  fs.copyFileSync(backupFilePath, dbPath);

  const backupDir = path.dirname(backupFilePath);
  const newPairedKey = path.join(backupDir, 'Lekhyra-Keys', 'master.key.bak');
  const legacyPairedKey = path.join(backupDir, 'BharatLedger-Keys', 'master.key.bak');
  const pairedKey = fs.existsSync(newPairedKey) ? newPairedKey : legacyPairedKey;
  if (fs.existsSync(pairedKey)) {
    if (fs.existsSync(ctx.paths.keyPath)) {
      fs.copyFileSync(
        ctx.paths.keyPath,
        path.join(ctx.paths.backupsDir, `pre-restore-master-${formatStamp()}.key.bak`)
      );
    }
    fs.mkdirSync(path.dirname(ctx.paths.keyPath), { recursive: true });
    fs.copyFileSync(pairedKey, ctx.paths.keyPath);
    resetMasterKeyCache();
  }

  ctx.db = openDatabase(dbPath);

  logAudit(ctx.db, {
    businessId: null,
    entityType: 'backup',
    entityId: 0,
    action: 'BACKUP_RESTORED',
    changedBy: actorUsername,
    newValues: { backupFilePath, safetyPath },
  });

  return { restoredFrom: backupFilePath };
}

export function exportDatabaseSnapshot(
  ctx: DbContext,
  destPath: string,
  actorUsername: string
): string {
  if (ctx.paths.databasePath === ':memory:') {
    throw new Error('Cannot export an in-memory database.');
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
): { rotatedAccounts: number } {
  const { currentKey, nextKey, commitNextKey } = prepareKeyRotation();
  const rows = ctx.db
    .prepare('SELECT id, account_number_encrypted FROM bank_accounts')
    .all() as Array<{ id: number; account_number_encrypted: string }>;

  const reencrypted = rows.map((row) => ({
    id: row.id,
    ciphertext: encryptWithKey(decryptWithKey(row.account_number_encrypted, currentKey), nextKey),
  }));

  const signingRows = ctx.db
    .prepare(
      'SELECT id, signing_private_key_encrypted FROM businesses WHERE signing_private_key_encrypted IS NOT NULL'
    )
    .all() as Array<{ id: number; signing_private_key_encrypted: string }>;

  const reencryptedSigningKeys = signingRows.map((row) => ({
    id: row.id,
    ciphertext: encryptWithKey(
      decryptWithKey(row.signing_private_key_encrypted, currentKey),
      nextKey
    ),
  }));

  withTransaction(ctx.db, () => {
    const stmt = ctx.db.prepare('UPDATE bank_accounts SET account_number_encrypted = ? WHERE id = ?');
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

  commitNextKey();

  logAudit(ctx.db, {
    businessId: null,
    entityType: 'security',
    entityId: 0,
    action: 'BANK_KEY_ROTATED',
    changedBy: actorUsername,
    newValues: {
      rotatedAccounts: reencrypted.length,
      rotatedSigningKeys: reencryptedSigningKeys.length,
    },
  });

  return { rotatedAccounts: reencrypted.length };
}
