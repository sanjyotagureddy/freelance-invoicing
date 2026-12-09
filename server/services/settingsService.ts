import type { DatabaseSync } from 'node:sqlite';
import type { AppSettingsDTO, DataPathsDTO } from '../../shared/types.js';
import { ensureSystemDefaults, logAudit } from '../db/database.js';

export function getAppSettings(db: DatabaseSync, paths: DataPathsDTO): AppSettingsDTO {
  ensureSystemDefaults(db, paths);
  const row = db.prepare('SELECT * FROM app_settings WHERE id = 1').get() as Record<string, any>;
  return {
    backupDirectory: row.backup_directory,
    backupFolderConfigured: row.backup_folder_configured === 1,
    autoBackupEnabled: row.auto_backup_enabled === 1,
    autoBackupFrequency: row.auto_backup_frequency,
    maxBackupsToKeep: row.max_backups_to_keep,
    includeKeyInBackup: row.include_key_in_backup === 1,
    autoLockMinutes: Math.max(0, Number(row.auto_lock_minutes ?? 0)),
    updatedAt: row.updated_at,
  };
}

export function updateAppSettings(
  db: DatabaseSync,
  paths: DataPathsDTO,
  patch: Partial<AppSettingsDTO>,
  actorUsername: string
): AppSettingsDTO {
  const current = getAppSettings(db, paths);
  const rawAutoLock = patch.autoLockMinutes ?? current.autoLockMinutes ?? 0;
  const clampedAutoLock = Math.min(480, Math.max(0, Math.trunc(rawAutoLock)));
  const next: AppSettingsDTO = {
    backupDirectory: patch.backupDirectory?.trim() || current.backupDirectory,
    backupFolderConfigured:
      patch.backupFolderConfigured !== undefined
        ? patch.backupFolderConfigured
        : current.backupFolderConfigured,
    autoBackupEnabled:
      patch.autoBackupEnabled !== undefined ? patch.autoBackupEnabled : current.autoBackupEnabled,
    autoBackupFrequency: patch.autoBackupFrequency ?? current.autoBackupFrequency,
    maxBackupsToKeep: Math.min(
      100,
      Math.max(1, patch.maxBackupsToKeep ?? current.maxBackupsToKeep)
    ),
    includeKeyInBackup:
      patch.includeKeyInBackup !== undefined
        ? patch.includeKeyInBackup
        : current.includeKeyInBackup,
    autoLockMinutes: clampedAutoLock,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(
    `UPDATE app_settings
     SET backup_directory = ?, backup_folder_configured = ?, auto_backup_enabled = ?,
         auto_backup_frequency = ?, max_backups_to_keep = ?, include_key_in_backup = ?,
         auto_lock_minutes = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    next.backupDirectory,
    next.backupFolderConfigured ? 1 : 0,
    next.autoBackupEnabled ? 1 : 0,
    next.autoBackupFrequency,
    next.maxBackupsToKeep,
    next.includeKeyInBackup ? 1 : 0,
    next.autoLockMinutes ?? 0,
    next.updatedAt
  );

  logAudit(db, {
    businessId: null,
    entityType: 'app_settings',
    entityId: 1,
    action: 'SETTINGS_UPDATED',
    changedBy: actorUsername,
    oldValues: current,
    newValues: next,
  });

  return getAppSettings(db, paths);
}
