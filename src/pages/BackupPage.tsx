import React, { useEffect, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowsClockwise,
  CheckCircle,
  Clock,
  Database,
  DownloadSimple,
  FolderOpen,
  ShieldCheck,
  Warning,
} from '@phosphor-icons/react';
import type {
  AppSettingsDTO,
  BackupEntryDTO,
  BackupStatusDTO,
  BackupVerificationDTO,
  DataPathsDTO,
  UserDTO,
} from '../../shared/types';
import { apiRequest, downloadAuthenticatedFile } from '../api';
import { useToast } from '../lib/toast';
import { fmtBytes } from '../utils/format';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../components/ui/dialog';
import { Input, Label, Switch } from '../components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';

interface Props {
  currentUser: UserDTO;
  settings: AppSettingsDTO;
  onSettingsUpdated: (next: AppSettingsDTO) => void;
  onDataRestored: () => Promise<void>;
}

function formatTimeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day(s) ago`;
}

export const BackupPage: React.FC<Props> = ({
  currentUser,
  settings,
  onSettingsUpdated,
  onDataRestored,
}) => {
  const { notify } = useToast();
  const isAdmin = currentUser.role === 'admin';
  const [backups, setBackups] = useState<BackupEntryDTO[]>([]);
  const [status, setStatus] = useState<BackupStatusDTO | null>(null);
  const [paths, setPaths] = useState<DataPathsDTO | null>(null);
  const [integrity, setIntegrity] = useState<{ ok: boolean; details: string[] } | null>(null);
  const [keyProtected, setKeyProtected] = useState<boolean>(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askFolderOpen, setAskFolderOpen] = useState(false);

  // Guided restore verification state
  const [verifying, setVerifying] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<BackupVerificationDTO | null>(null);

  // Browser fallback modal (when window.desktopApp native dialog isn't present)
  const [manualPathPrompt, setManualPathPrompt] = useState<{
    mode: 'persistent' | 'persistent_and_backup' | 'custom_snapshot' | 'restore_file';
    title: string;
    label: string;
    value: string;
  } | null>(null);

  const load = async () => {
    setLoadError(null);
    try {
      const res = await apiRequest<{
        backups: BackupEntryDTO[];
        status: BackupStatusDTO;
        paths: DataPathsDTO;
        integrity: { ok: boolean; details: string[] };
        keyProtected?: boolean;
      }>('/backups');
      setBackups(res.backups);
      setStatus(res.status);
      setPaths(res.paths);
      setIntegrity(res.integrity);
      setKeyProtected(Boolean(res.keyProtected));
    } catch (err: any) {
      const msg = err?.message || 'Unable to load backup information';
      setLoadError(msg);
      notify({ type: 'error', title: 'Failed to Load Backups', description: msg });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const runBackupNow = async (targetDir?: string) => {
    setBusy(true);
    try {
      const res = await apiRequest<{ backup: BackupEntryDTO }>('/backups/create', {
        method: 'POST',
        body: JSON.stringify(targetDir ? { targetDir } : {}),
      });
      notify({
        type: 'success',
        title: 'Backup Verified & Saved',
        description: `${res.backup.filePath} (${fmtBytes(res.backup.sizeBytes)})`,
      });
      await load();
    } catch (err: any) {
      notify({ type: 'error', title: 'Backup Failed', description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleBackupClick = () => {
    if (isAdmin && !settings.backupFolderConfigured) {
      setAskFolderOpen(true);
      return;
    }
    void runBackupNow();
  };

  const applyPersistentDir = async (chosen: string, andBackupImmediately = false) => {
    const res = await apiRequest<{ settings: AppSettingsDTO }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({
        backupDirectory: chosen.trim(),
        backupFolderConfigured: true,
      }),
    });
    onSettingsUpdated(res.settings);
    setAskFolderOpen(false);
    notify({
      type: 'success',
      title: 'Backup Folder Updated',
      description: res.settings.backupDirectory,
    });
    await load();
    if (andBackupImmediately) {
      await runBackupNow();
    }
  };

  const handleChoosePersistentDir = async (andBackupImmediately = false) => {
    try {
      if (!window.desktopApp) {
        setManualPathPrompt({
          mode: andBackupImmediately ? 'persistent_and_backup' : 'persistent',
          title: 'Set Auto-Backup Folder Path',
          label: 'Enter full local folder path (e.g. C:\\Users\\...\\OneDrive\\LekhyraBackups)',
          value: settings.backupDirectory,
        });
        return;
      }
      const chosen = await window.desktopApp.chooseDirectory(
        'Choose Backup Folder (e.g. OneDrive, Google Drive, or USB)'
      );
      if (!chosen) return;
      await applyPersistentDir(chosen, andBackupImmediately);
    } catch (err: any) {
      notify({ type: 'error', title: 'Folder Update Failed', description: err.message });
    }
  };

  const handleKeepDefaultAndBackup = async () => {
    try {
      const res = await apiRequest<{ settings: AppSettingsDTO }>('/settings', {
        method: 'PUT',
        body: JSON.stringify({ backupFolderConfigured: true }),
      });
      onSettingsUpdated(res.settings);
      setAskFolderOpen(false);
      await runBackupNow();
    } catch (err: any) {
      notify({ type: 'error', title: 'Error', description: err.message });
    }
  };

  const handleSaveToCustomFolder = async () => {
    try {
      if (!window.desktopApp) {
        setManualPathPrompt({
          mode: 'custom_snapshot',
          title: 'Save One-Time Backup Snapshot',
          label: 'Enter full destination folder path',
          value: settings.backupDirectory,
        });
        return;
      }
      const chosen = await window.desktopApp.chooseDirectory(
        'Save One-Time Backup Snapshot to Folder'
      );
      if (!chosen) return;
      await runBackupNow(chosen);
    } catch (err: any) {
      notify({ type: 'error', title: 'Backup Failed', description: err.message });
    }
  };

  const handleToggleIncludeKey = async (checked: boolean) => {
    try {
      const res = await apiRequest<{ settings: AppSettingsDTO }>('/settings', {
        method: 'PUT',
        body: JSON.stringify({ includeKeyInBackup: checked }),
      });
      onSettingsUpdated(res.settings);
      notify({
        type: 'info',
        title: checked
          ? 'Bank AES master.key backup enabled'
          : 'Only SQLite database (.db) will be backed up',
      });
    } catch (err: any) {
      notify({ type: 'error', title: 'Update Failed', description: err.message });
    }
  };

  const handleCheckIntegrity = async () => {
    try {
      const res = await apiRequest<{ integrity: { ok: boolean; details: string[] } }>(
        '/backups/integrity'
      );
      setIntegrity(res.integrity);
      notify({
        type: res.integrity.ok ? 'success' : 'error',
        title: res.integrity.ok ? 'SQLite Integrity OK' : 'Database Integrity Issue',
        description: res.integrity.details.join(', '),
      });
    } catch (err: any) {
      notify({ type: 'error', title: 'Check Failed', description: err.message });
    }
  };

  // Step 1 of Guided Restore: Pick & Verify backup file
  const startRestoreFlow = async (filePath?: string) => {
    let targetPath = filePath;
    if (!targetPath) {
      if (!window.desktopApp) {
        setManualPathPrompt({
          mode: 'restore_file',
          title: 'Verify Backup File',
          label: 'Enter full path to backup .db file',
          value: '',
        });
        return;
      }
      targetPath = (await window.desktopApp.chooseBackupFile()) ?? undefined;
    }
    if (!targetPath) return;

    setVerifying(true);
    try {
      const res = await apiRequest<{ verification: BackupVerificationDTO }>('/backups/verify', {
        method: 'POST',
        body: JSON.stringify({ filePath: targetPath }),
      });
      setRestoreCandidate(res.verification);
    } catch (err: any) {
      notify({ type: 'error', title: 'Backup Verification Failed', description: err.message });
    } finally {
      setVerifying(false);
    }
  };

  // Step 2 of Guided Restore: Execute verified restore
  const confirmRestore = async () => {
    if (!restoreCandidate || !restoreCandidate.valid) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ restoredFrom: string }>('/backups/restore', {
        method: 'POST',
        body: JSON.stringify({ filePath: restoreCandidate.filePath }),
      });
      setRestoreCandidate(null);
      notify({
        type: 'success',
        title: 'Database Restored Successfully',
        description: res.restoredFrom,
      });
      await onDataRestored();
      await load();
    } catch (err: any) {
      notify({ type: 'error', title: 'Restore Failed', description: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleExportDb = async () => {
    try {
      if (window.desktopApp) {
        const dest = await window.desktopApp.saveDatabaseDialog();
        if (!dest) return;
        const saved = await window.desktopApp.exportDatabaseToPath(dest, currentUser.username);
        notify({ type: 'success', title: 'SQLite Snapshot Exported', description: saved });
      } else {
        await downloadAuthenticatedFile(
          '/backups/export-db',
          `lekhyra-backup-${new Date().toISOString().slice(0, 10)}.db`
        );
        notify({ type: 'success', title: 'SQLite Snapshot Downloaded' });
      }
    } catch (err: any) {
      notify({ type: 'error', title: 'Export Failed', description: err.message });
    }
  };

  const handleRotateMasterKey = async () => {
    setRotatingKey(true);
    try {
      const res = await apiRequest<{ ok: boolean; rotatedAccounts: number }>(
        '/backups/rotate-key',
        { method: 'POST' }
      );
      notify({
        type: 'success',
        title: 'Master Key Rotated',
        description: `Re-encrypted ${res.rotatedAccounts} bank account record(s) with a fresh 256-bit key.`,
      });
      await load();
    } catch (err: any) {
      notify({ type: 'error', title: 'Key Rotation Failed', description: err.message });
    } finally {
      setRotatingKey(false);
    }
  };

  const openInExplorer = async (p: string) => {
    if (window.desktopApp) {
      const errMsg = await window.desktopApp.openPath(p);
      if (errMsg) {
        notify({ type: 'error', title: 'Unable to Open Folder', description: errMsg });
      }
    } else {
      notify({ type: 'info', title: 'Local Path', description: p });
    }
  };

  const lastBackup = status?.lastBackup ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Backup, Auto-Backup &amp; Recovery
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Save verified SQLite hot backups to a local drive, USB, or OneDrive/Google Drive synced folder
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <ArrowsClockwise className="h-4 w-4" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleCheckIntegrity()}>
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Check DB Integrity</span>
          </Button>
          {isAdmin && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleSaveToCustomFolder()}
                disabled={busy}
              >
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
                <span>Backup to Folder...</span>
              </Button>
              <Button size="sm" variant="primary" onClick={handleBackupClick} disabled={busy}>
                <DownloadSimple className="h-4 w-4" aria-hidden="true" />
                <span>{busy ? 'Backing up...' : 'Backup Now'}</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {loadError && (
        <Alert variant="danger" title="Failed to Load Backup Status" onRetry={() => void load()}>
          {loadError}
        </Alert>
      )}

      {/* Prominent Last Successful Backup & Folder Health */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card
          className={`p-4 flex items-start gap-3.5 ${
            lastBackup
              ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)]/50'
              : 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/60'
          }`}
        >
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
              lastBackup
                ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                : 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
            }`}
          >
            {lastBackup ? (
              <CheckCircle className="h-5 w-5" weight="duotone" aria-hidden="true" />
            ) : (
              <Clock className="h-5 w-5" weight="duotone" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Last Successful Backup
            </div>
            {lastBackup ? (
              <>
                <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {formatTimeAgo(lastBackup.createdAt)} &bull;{' '}
                  {lastBackup.createdAt.slice(0, 19).replace('T', ' ')} (
                  {lastBackup.isAutomatic ? 'Automatic' : 'Manual'})
                </div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                  {lastBackup.filePath} ({fmtBytes(lastBackup.sizeBytes)})
                </div>
              </>
            ) : (
              <div className="text-xs text-[var(--status-warning)] mt-1">
                No backup snapshot found yet. Click <strong>Backup Now</strong> to create your
                first verified SQLite snapshot.
              </div>
            )}
          </div>
        </Card>

        <Card
          className={`p-4 flex items-start gap-3.5 ${
            status && !status.directoryAccessible
              ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/50'
              : ''
          }`}
        >
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
              status && !status.directoryAccessible
                ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
            }`}
          >
            {status && !status.directoryAccessible ? (
              <Warning className="h-5 w-5" weight="duotone" aria-hidden="true" />
            ) : (
              <FolderOpen className="h-5 w-5" weight="duotone" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Backup Folder Health
              </div>
              <Badge
                variant={
                  status && !status.directoryAccessible
                    ? 'danger'
                    : settings.backupFolderConfigured
                      ? 'success'
                      : 'amber'
                }
              >
                {status && !status.directoryAccessible
                  ? 'Folder Unavailable'
                  : settings.backupFolderConfigured
                    ? 'Accessible & Configured'
                    : 'Default Local Folder'}
              </Badge>
            </div>
            {status && !status.directoryAccessible ? (
              <div className="text-xs text-[var(--status-danger)] mt-1 space-y-1.5">
                <div>
                  <strong>Configured folder is unreachable or not writable:</strong>{' '}
                  <code className="font-mono">{status.backupDirectory}</code>
                </div>
                {status.directoryError && (
                  <div className="text-[11px] opacity-90">{status.directoryError}</div>
                )}
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleChoosePersistentDir(false)}
                  >
                    Select Available Backup Folder...
                  </Button>
                )}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                Auto-backup:{' '}
                <strong className="text-[var(--text-primary)]">
                  {settings.autoBackupEnabled
                    ? `Enabled (${settings.autoBackupFrequency}, keep ${settings.maxBackupsToKeep})`
                    : 'Disabled'}
                </strong>
                <div className="font-mono text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                  {settings.backupDirectory}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Backup Destination & Key Sync Controls */}
      <Card className="border-indigo-200 dark:border-indigo-900/70 bg-[var(--accent-primary-soft)]/40 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
              Configured Destination Directory
            </div>
            <div className="font-mono text-xs text-[var(--text-primary)] truncate mt-0.5">
              {settings.backupDirectory}
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void openInExplorer(settings.backupDirectory)}
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open</span>
            </Button>
            {isAdmin && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => void handleChoosePersistentDir(false)}
              >
                Change Backup Folder (OneDrive / Custom)...
              </Button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 gap-4">
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Include Encrypted Bank Master Key (
              <code className="font-mono">Lekhyra-Keys/master.key.bak</code>)
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Required if restoring backups onto another computer so saved bank accounts decrypt cleanly.
            </div>
          </div>
          <Switch
            aria-label="Include Encrypted Bank Master Key in Backups"
            disabled={!isAdmin}
            checked={settings.includeKeyInBackup}
            onCheckedChange={(checked) => void handleToggleIncludeKey(checked)}
          />
        </div>
        {settings.includeKeyInBackup && (
          <Alert variant="warning" title="Key Backup Enabled">
            An unwrapped copy of <code className="font-mono">master.key.bak</code> is written beside
            your backups so another PC can decrypt bank accounts. Keep your backup folder inside an
            encrypted or access-controlled location.
          </Alert>
        )}
      </Card>

      {/* Local Paths & Guided Disaster Recovery */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Database
                className="h-4 w-4 text-[var(--accent-primary)]"
                weight="duotone"
                aria-hidden="true"
              />
              <span>Local Storage Paths</span>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={keyProtected ? 'success' : 'amber'}>
                {keyProtected ? 'OS Keychain Sealed' : 'Raw Key File'}
              </Badge>
              <Badge variant={integrity?.ok ? 'success' : 'danger'}>
                {integrity?.ok ? 'PRAGMA integrity_check = OK' : 'Integrity Issue'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {paths &&
              (
                [
                  ['Data Directory', paths.dataDir],
                  ['SQLite Database', paths.databasePath],
                  ['Local Backups Folder', paths.backupsDir],
                  ['AES Bank Master Key', paths.keyPath],
                ] as const
              ).map(([label, p]) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--text-primary)]">{label}</div>
                    <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
                      {p}
                    </div>
                  </div>
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={() => void openInExplorer(p)}
                    aria-label={`Open ${label}`}
                    title="Open location"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Snapshot Export &amp; Guided Restore</CardTitle>
            <CardDescription>
              Verifies SQLite integrity and displays a side-by-side record summary before replacing data, saving a{' '}
              <code className="font-mono">pre-restore</code> safety copy automatically.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isAdmin ? (
              <div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Button variant="outline" onClick={() => void handleExportDb()}>
                    <Database className="h-4 w-4" aria-hidden="true" />
                    <span>Export SQLite (.db)</span>
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void startRestoreFlow(undefined)}
                    disabled={busy || verifying}
                  >
                    <ArrowCounterClockwise className="h-4 w-4" aria-hidden="true" />
                    <span>{verifying ? 'Verifying...' : 'Verify & Restore from File...'}</span>
                  </Button>
                </div>
                <div className="pt-3 mt-3 border-t border-[var(--border-default)]">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={rotatingKey}
                    onClick={() => void handleRotateMasterKey()}
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{rotatingKey ? 'Rotating Key...' : 'Rotate Bank Master Key'}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <Alert variant="warning">
                Administrator role is required to export or restore full database backups.
              </Alert>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Backups Table */}
      <Card>
        <CardHeader>
          <CardTitle>Available Backups ({backups.length})</CardTitle>
          <CardDescription>Verified SQLite hot backups saved in your destination folder</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Backup File</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Created At</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {backups.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-[var(--text-muted)]">
                    No backups created yet. Click &quot;Backup Now&quot; to create your first snapshot.
                  </TableCell>
                </TableRow>
              ) : (
                backups.map((b) => (
                  <TableRow key={b.filePath}>
                    <TableCell className="font-mono text-xs font-medium">{b.fileName}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          b.fileName.startsWith('pre-restore-')
                            ? 'amber'
                            : b.isAutomatic
                              ? 'info'
                              : 'neutral'
                        }
                      >
                        {b.fileName.startsWith('pre-restore-')
                          ? 'Pre-Restore Safety'
                          : b.isAutomatic
                            ? 'Automatic'
                            : 'Manual'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-[var(--text-secondary)]">
                      {b.createdAt.slice(0, 19).replace('T', ' ')}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {fmtBytes(b.sizeBytes)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openInExplorer(b.filePath)}
                          aria-label={`Open ${b.fileName}`}
                          title="Open file location"
                        >
                          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        {isAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void startRestoreFlow(b.filePath)}
                            disabled={busy || verifying}
                          >
                            <ArrowCounterClockwise className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Verify &amp; Restore</span>
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Guided Restore Verification Dialog */}
      <Dialog
        open={Boolean(restoreCandidate)}
        onOpenChange={(open) => {
          if (!open) setRestoreCandidate(null);
        }}
        labelledBy="restore-modal-title"
        maxWidthClassName="max-w-2xl"
      >
        <DialogHeader
          titleId="restore-modal-title"
          title="Verify Backup Before Restoring"
          subtitle={
            restoreCandidate ? (
              <span className="font-mono">{restoreCandidate.filePath}</span>
            ) : undefined
          }
          onClose={() => setRestoreCandidate(null)}
        />
        {restoreCandidate && (
          <>
            <DialogBody className="text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-[var(--border-default)] p-3 bg-[var(--bg-surface-muted)]/50">
                  <div className="text-[var(--text-secondary)] font-semibold">SQLite Integrity</div>
                  <div className="mt-1.5">
                    <Badge variant={restoreCandidate.integrityOk ? 'success' : 'danger'}>
                      {restoreCandidate.integrityOk ? 'PASSED (ok)' : 'FAILED'}
                    </Badge>
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-default)] p-3 bg-[var(--bg-surface-muted)]/50">
                  <div className="text-[var(--text-secondary)] font-semibold">
                    File Size &amp; Timestamp
                  </div>
                  <div className="font-semibold text-[var(--text-primary)] mt-1.5 tabular-nums">
                    {fmtBytes(restoreCandidate.sizeBytes)} &bull;{' '}
                    {restoreCandidate.modifiedAt.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-default)] p-3 bg-[var(--bg-surface-muted)]/50">
                  <div className="text-[var(--text-secondary)] font-semibold">
                    Paired AES Bank Key
                  </div>
                  <div className="mt-1.5">
                    <Badge variant={restoreCandidate.hasPairedKey ? 'success' : 'amber'}>
                      {restoreCandidate.hasPairedKey ? 'Found (master.key.bak)' : 'Not Paired'}
                    </Badge>
                  </div>
                </div>
              </div>

              {!restoreCandidate.valid && (
                <Alert variant="danger" title="Backup Cannot Be Restored">
                  {restoreCandidate.missingTables.length > 0
                    ? `Missing tables: ${restoreCandidate.missingTables.join(', ')}`
                    : restoreCandidate.integrityDetails.join(', ')}
                </Alert>
              )}

              {restoreCandidate.backupSummary && (
                <div className="space-y-2">
                  <div className="font-semibold text-[var(--text-primary)]">
                    What Will Be Replaced (Backup vs. Current Live Database)
                  </div>
                  <Table>
                    <TableHeader>
                      <tr>
                        <TableHead>Entity</TableHead>
                        <TableHead className="text-right">Current Live DB</TableHead>
                        <TableHead className="text-right">Backup Snapshot</TableHead>
                      </tr>
                    </TableHeader>
                    <TableBody>
                      {(
                        [
                          ['Businesses (Tenants)', 'businesses'],
                          ['Clients', 'clients'],
                          ['Invoices', 'invoices'],
                          ['Payments', 'payments'],
                          ['TDS Ledger Entries', 'tdsTransactions'],
                          ['Bank Accounts', 'bankAccounts'],
                          ['Local Users', 'users'],
                        ] as const
                      ).map(([label, key]) => (
                        <TableRow key={key}>
                          <TableCell>{label}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {restoreCandidate.currentSummary[key]}
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-semibold text-[var(--accent-primary)]">
                            {restoreCandidate.backupSummary![key]}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <Alert variant="warning" title="Explicit Restore Steps">
                <div>
                  1. Save an automatic <code className="font-mono">pre-restore</code> safety copy of your current live database.
                </div>
                <div>
                  2. Close the live SQLite connection and replace it with the verified backup file.
                </div>
                <div>
                  3.{' '}
                  {restoreCandidate.hasPairedKey
                    ? 'Restore the paired AES bank master key and reopen the workspace.'
                    : 'Keep your existing local AES bank master key and reopen the workspace.'}
                </div>
              </Alert>
            </DialogBody>

            <DialogFooter>
              <Button variant="outline" onClick={() => setRestoreCandidate(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!restoreCandidate.valid || busy}
                onClick={() => void confirmRestore()}
              >
                <ArrowCounterClockwise className="h-4 w-4" aria-hidden="true" />
                <span>{busy ? 'Restoring...' : 'Confirm & Restore Database'}</span>
              </Button>
            </DialogFooter>
          </>
        )}
      </Dialog>

      {/* Ask Backup Destination Dialog */}
      <Dialog
        open={askFolderOpen}
        onOpenChange={setAskFolderOpen}
        labelledBy="ask-folder-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="ask-folder-title"
          title="Where would you like to save your backups?"
          onClose={() => setAskFolderOpen(false)}
        />
        <DialogBody className="text-xs">
          <p className="text-[var(--text-secondary)]">
            Select a folder inside your OneDrive, Google Drive, or external drive to automatically
            back up your database and encryption key — or continue using the default local folder.
          </p>
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 p-3 text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Current Default:</strong>{' '}
            <code className="font-mono break-all">{settings.backupDirectory}</code>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => void handleKeepDefaultAndBackup()}>
            Keep Default &amp; Backup Now
          </Button>
          <Button variant="primary" onClick={() => void handleChoosePersistentDir(true)}>
            <FolderOpen className="h-4 w-4" aria-hidden="true" />
            <span>Choose Folder (e.g. OneDrive) &amp; Backup</span>
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Manual Folder / File Path Dialog (browser mode fallback) */}
      <Dialog
        open={Boolean(manualPathPrompt)}
        onOpenChange={(open) => {
          if (!open) setManualPathPrompt(null);
        }}
        labelledBy="manual-path-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="manual-path-title"
          title={manualPathPrompt?.title || 'Enter Path'}
          onClose={() => setManualPathPrompt(null)}
        />
        {manualPathPrompt && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const val = manualPathPrompt.value.trim();
              if (!val) return;
              const mode = manualPathPrompt.mode;
              setManualPathPrompt(null);
              try {
                if (mode === 'persistent') await applyPersistentDir(val, false);
                else if (mode === 'persistent_and_backup') await applyPersistentDir(val, true);
                else if (mode === 'custom_snapshot') await runBackupNow(val);
                else if (mode === 'restore_file') await startRestoreFlow(val);
              } catch (err: any) {
                notify({ type: 'error', title: 'Operation Failed', description: err.message });
              }
            }}
          >
            <DialogBody>
              <div>
                <Label htmlFor="manual-path-input">{manualPathPrompt.label}</Label>
                <Input
                  id="manual-path-input"
                  autoFocus
                  className="font-mono text-xs"
                  value={manualPathPrompt.value}
                  onChange={(e) =>
                    setManualPathPrompt((prev) =>
                      prev ? { ...prev, value: e.target.value } : null
                    )
                  }
                  required
                />
              </div>
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={() => setManualPathPrompt(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Continue
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>
    </div>
  );
};
