import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  FolderOpen,
  FolderSync,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askFolderOpen, setAskFolderOpen] = useState(false);

  // Guided restore verification state
  const [verifying, setVerifying] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<BackupVerificationDTO | null>(null);

  const load = async () => {
    setLoadError(null);
    try {
      const res = await apiRequest<{
        backups: BackupEntryDTO[];
        status: BackupStatusDTO;
        paths: DataPathsDTO;
        integrity: { ok: boolean; details: string[] };
      }>('/backups');
      setBackups(res.backups);
      setStatus(res.status);
      setPaths(res.paths);
      setIntegrity(res.integrity);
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

  const handleChoosePersistentDir = async (andBackupImmediately = false) => {
    try {
      let chosen: string | null = null;
      if (window.desktopApp) {
        chosen = await window.desktopApp.chooseDirectory(
          'Choose Backup Folder (e.g. OneDrive, Google Drive, or USB)'
        );
      } else {
        chosen = window.prompt('Enter full local folder path for backups:', settings.backupDirectory);
      }
      if (!chosen) return;
      const res = await apiRequest<{ settings: AppSettingsDTO }>('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          backupDirectory: chosen,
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
      let chosen: string | null = null;
      if (window.desktopApp) {
        chosen = await window.desktopApp.chooseDirectory('Save One-Time Backup Snapshot to Folder');
      } else {
        chosen = window.prompt('Enter destination folder path:');
      }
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
      if (window.desktopApp) {
        targetPath = (await window.desktopApp.chooseBackupFile()) ?? undefined;
      } else {
        targetPath = window.prompt('Enter full path to backup .db file:') ?? undefined;
      }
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
          `bharatledger-backup-${new Date().toISOString().slice(0, 10)}.db`
        );
        notify({ type: 'success', title: 'SQLite Snapshot Downloaded' });
      }
    } catch (err: any) {
      notify({ type: 'error', title: 'Export Failed', description: err.message });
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
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Backup, Auto-Backup &amp; Recovery
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Save verified SQLite hot backups to a local drive, USB, or OneDrive/Google Drive synced folder
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void handleCheckIntegrity()}>
            <ShieldCheck className="h-4 w-4" /> Check DB Integrity
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handleSaveToCustomFolder()}
                disabled={busy}
              >
                <FolderSync className="h-4 w-4" /> Backup to Folder...
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleBackupClick}
                disabled={busy}
              >
                <HardDriveDownload className="h-4 w-4" /> {busy ? 'Backing up...' : 'Backup Now'}
              </button>
            </>
          )}
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error flex items-center justify-between gap-3">
          <span>
            <strong>Failed to load backup status:</strong> {loadError}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {/* Prominent Last Successful Backup & Folder Health Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div
          className={`rounded-xl border p-4 flex items-start gap-3 ${
            lastBackup
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-amber-50/80 border-amber-200'
          }`}
        >
          {lastBackup ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <Clock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Last Successful Backup
            </div>
            {lastBackup ? (
              <>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {formatTimeAgo(lastBackup.createdAt)} &bull;{' '}
                  {lastBackup.createdAt.slice(0, 19).replace('T', ' ')} (
                  {lastBackup.isAutomatic ? 'Automatic' : 'Manual'})
                </div>
                <div className="font-mono text-[11px] text-slate-600 truncate mt-0.5">
                  {lastBackup.filePath} ({fmtBytes(lastBackup.sizeBytes)})
                </div>
              </>
            ) : (
              <div className="text-xs text-amber-900 mt-1">
                No backup snapshot found yet. Click <strong>Backup Now</strong> to create your
                first verified SQLite snapshot.
              </div>
            )}
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 flex items-start gap-3 ${
            status && !status.directoryAccessible
              ? 'bg-red-50 border-red-300'
              : 'bg-white border-slate-200'
          }`}
        >
          {status && !status.directoryAccessible ? (
            <AlertTriangle className="h-5 w-5 text-red-700 shrink-0 mt-0.5" />
          ) : (
            <FolderSync className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Backup Folder Health
              </div>
              <span
                className={`badge ${
                  status && !status.directoryAccessible
                    ? 'badge-red'
                    : settings.backupFolderConfigured
                      ? 'badge-green'
                      : 'badge-amber'
                }`}
              >
                {status && !status.directoryAccessible
                  ? 'Folder Unavailable'
                  : settings.backupFolderConfigured
                    ? 'Accessible & Configured'
                    : 'Default Local Folder'}
              </span>
            </div>
            {status && !status.directoryAccessible ? (
              <div className="text-xs text-red-900 mt-1">
                <div>
                  <strong>Configured folder is unreachable or not writable:</strong>{' '}
                  <code className="font-mono">{status.backupDirectory}</code>
                </div>
                {status.directoryError && (
                  <div className="text-[11px] text-red-700 mt-0.5">{status.directoryError}</div>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    className="btn btn-sm mt-2"
                    onClick={() => void handleChoosePersistentDir(false)}
                  >
                    Select Available Backup Folder...
                  </button>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-600 mt-1">
                Auto-backup:{' '}
                <strong>
                  {settings.autoBackupEnabled
                    ? `Enabled (${settings.autoBackupFrequency}, keep ${settings.maxBackupsToKeep})`
                    : 'Disabled'}
                </strong>
                <div className="font-mono text-[11px] text-slate-500 truncate mt-0.5">
                  {settings.backupDirectory}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Backup Destination & Key Sync Controls */}
      <div className="card border-blue-200 bg-blue-50/40 mb-0">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">
                Configured Destination Directory
              </div>
              <div className="font-mono text-xs text-slate-900 truncate mt-0.5">
                {settings.backupDirectory}
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void openInExplorer(settings.backupDirectory)}
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleChoosePersistentDir(false)}
                >
                  Change Backup Folder (OneDrive / Custom)...
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2.5 gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-800">
                Include Encrypted Bank Master Key (
                <code className="font-mono">BharatLedger-Keys/master.key.bak</code>)
              </div>
              <div className="text-[11px] text-slate-500">
                Required if restoring backups onto another computer so saved bank accounts decrypt cleanly.
              </div>
            </div>
            <input
              type="checkbox"
              className="h-4 w-4"
              disabled={!isAdmin}
              checked={settings.includeKeyInBackup}
              onChange={(e) => void handleToggleIncludeKey(e.target.checked)}
            />
          </div>
        </div>
      </div>

      {/* Local Paths & Disaster Recovery */}
      <div className="grid-2">
        <div className="card mb-0">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2">
              <Database className="h-4 w-4 text-blue-700" /> Local Storage Paths
            </h2>
            {integrity?.ok ? (
              <span className="badge badge-green">PRAGMA integrity_check = OK</span>
            ) : (
              <span className="badge badge-red">Integrity Issue</span>
            )}
          </div>
          {paths && (
            <div className="space-y-2 text-xs">
              {(
                [
                  ['Data Directory', paths.dataDir],
                  ['SQLite Database', paths.databasePath],
                  ['Local Backups Folder', paths.backupsDir],
                  ['AES Bank Master Key', paths.keyPath],
                ] as const
              ).map(([label, p]) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 last:border-0"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-700">{label}</div>
                    <div className="font-mono text-[11px] text-slate-500 truncate">{p}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void openInExplorer(p)}
                    title="Open location"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card mb-0">
          <div className="card-header">
            <h2 className="card-title">Snapshot Export &amp; Guided Restore</h2>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            Before replacing live data, restores verify SQLite integrity and display a side-by-side
            record comparison, then save a <code className="font-mono">pre-restore</code> snapshot automatically.
          </p>
          {isAdmin ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button type="button" className="btn" onClick={() => void handleExportDb()}>
                <Database className="h-4 w-4" /> Export SQLite (.db)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startRestoreFlow(undefined)}
                disabled={busy || verifying}
              >
                <RotateCcw className="h-4 w-4" />{' '}
                {verifying ? 'Verifying...' : 'Verify & Restore from File...'}
              </button>
            </div>
          ) : (
            <div className="alert alert-warning mb-0">
              Administrator role is required to export or restore full database backups.
            </div>
          )}
        </div>
      </div>

      {/* Backups Table */}
      <div className="card mb-0">
        <div className="card-header">
          <h2 className="card-title">Available Backups ({backups.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Backup File</th>
                <th>Type</th>
                <th>Created At</th>
                <th className="num">Size</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-8 text-slate-400">
                    No backups created yet. Click &quot;Backup Now&quot; to create your first snapshot.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.filePath}>
                    <td className="font-mono text-xs font-medium">{b.fileName}</td>
                    <td>
                      <span
                        className={`badge ${
                          b.fileName.startsWith('pre-restore-')
                            ? 'badge-amber'
                            : b.isAutomatic
                              ? 'badge-blue'
                              : 'badge-gray'
                        }`}
                      >
                        {b.fileName.startsWith('pre-restore-')
                          ? 'Pre-Restore Safety'
                          : b.isAutomatic
                            ? 'Automatic'
                            : 'Manual'}
                      </span>
                    </td>
                    <td className="text-xs text-slate-600">
                      {b.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="num text-xs">{fmtBytes(b.sizeBytes)}</td>
                    <td className="num">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void openInExplorer(b.filePath)}
                          title="Open file location"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void startRestoreFlow(b.filePath)}
                            disabled={busy || verifying}
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Verify &amp; Restore
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Guided Restore Verification Modal */}
      {restoreCandidate && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-2xl">
            <div className="card-header">
              <div>
                <h3 className="card-title text-lg">Verify Backup Before Restoring</h3>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                  {restoreCandidate.filePath}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setRestoreCandidate(null)}
              >
                Cancel
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid-3">
                <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                  <div className="text-slate-500 font-semibold">SQLite Integrity</div>
                  <div className="mt-1">
                    <span
                      className={`badge ${restoreCandidate.integrityOk ? 'badge-green' : 'badge-red'}`}
                    >
                      {restoreCandidate.integrityOk ? 'PASSED (ok)' : 'FAILED'}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                  <div className="text-slate-500 font-semibold">File Size &amp; Timestamp</div>
                  <div className="font-semibold text-slate-800 mt-1">
                    {fmtBytes(restoreCandidate.sizeBytes)} &bull;{' '}
                    {restoreCandidate.modifiedAt.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                  <div className="text-slate-500 font-semibold">Paired AES Bank Key</div>
                  <div className="mt-1">
                    <span
                      className={`badge ${restoreCandidate.hasPairedKey ? 'badge-green' : 'badge-amber'}`}
                    >
                      {restoreCandidate.hasPairedKey ? 'Found (master.key.bak)' : 'Not Paired'}
                    </span>
                  </div>
                </div>
              </div>

              {!restoreCandidate.valid && (
                <div className="alert alert-error mb-0">
                  <strong>Backup cannot be restored:</strong>{' '}
                  {restoreCandidate.missingTables.length > 0
                    ? `Missing tables: ${restoreCandidate.missingTables.join(', ')}`
                    : restoreCandidate.integrityDetails.join(', ')}
                </div>
              )}

              {restoreCandidate.backupSummary && (
                <div>
                  <div className="font-semibold text-slate-700 mb-1.5">
                    What Will Be Replaced (Backup vs. Current Live Database)
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Entity</th>
                          <th className="num">Current Live DB</th>
                          <th className="num">Backup Snapshot</th>
                        </tr>
                      </thead>
                      <tbody>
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
                          <tr key={key}>
                            <td>{label}</td>
                            <td className="num">{restoreCandidate.currentSummary[key]}</td>
                            <td className="num font-semibold text-blue-700">
                              {restoreCandidate.backupSummary![key]}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950 space-y-1">
                <div className="font-semibold">Explicit Restore Steps:</div>
                <div>1. Save an automatic <code className="font-mono">pre-restore</code> safety copy of your current live database.</div>
                <div>2. Close the live SQLite connection and replace it with the verified backup file.</div>
                <div>
                  3.{' '}
                  {restoreCandidate.hasPairedKey
                    ? 'Restore the paired AES bank master key and reopen the workspace.'
                    : 'Keep your existing local AES bank master key and reopen the workspace.'}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRestoreCandidate(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!restoreCandidate.valid || busy}
                  onClick={() => void confirmRestore()}
                >
                  <RotateCcw className="h-4 w-4" />{' '}
                  {busy ? 'Restoring...' : 'Confirm & Restore Database'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Ask Backup Destination Modal */}
      {askFolderOpen && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-lg">
            <div className="card-header">
              <h3 className="card-title">Where would you like to save your backups?</h3>
              <button type="button" className="btn btn-sm" onClick={() => setAskFolderOpen(false)}>
                Close
              </button>
            </div>
            <p className="text-xs text-slate-600 mb-3">
              Select a folder inside your OneDrive, Google Drive, or external drive to automatically
              back up your database and encryption key — or continue using the default local folder.
            </p>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 mb-4">
              <strong>Current Default:</strong>{' '}
              <code className="font-mono">{settings.backupDirectory}</code>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn"
                onClick={() => void handleKeepDefaultAndBackup()}
              >
                Keep Default &amp; Backup Now
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleChoosePersistentDir(true)}
              >
                <FolderOpen className="h-4 w-4" /> Choose Folder (e.g. OneDrive) &amp; Backup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
