import React from 'react';
import { ArrowCounterClockwise, FolderOpen } from '@phosphor-icons/react';
import type { AppSettingsDTO, BackupVerificationDTO } from '../../shared/types';
import { fmtBytes } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Input, Label } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

export interface ManualPathPromptState {
  mode: 'persistent' | 'persistent_and_backup' | 'custom_snapshot' | 'restore_file';
  title: string;
  label: string;
  value: string;
}

interface Props {
  settings: AppSettingsDTO;
  busy: boolean;
  restoreCandidate: BackupVerificationDTO | null;
  onCloseRestore: () => void;
  onConfirmRestore: () => Promise<void>;
  askFolderOpen: boolean;
  onAskFolderChange: (open: boolean) => void;
  onKeepDefaultAndBackup: () => Promise<void>;
  onChoosePersistentDir: () => Promise<void>;
  manualPathPrompt: ManualPathPromptState | null;
  onManualPathPromptChange: React.Dispatch<React.SetStateAction<ManualPathPromptState | null>>;
  onSubmitManualPath: (mode: ManualPathPromptState['mode'], val: string) => Promise<void>;
}

export const BackupDialogs: React.FC<Props> = ({
  settings,
  busy,
  restoreCandidate,
  onCloseRestore,
  onConfirmRestore,
  askFolderOpen,
  onAskFolderChange,
  onKeepDefaultAndBackup,
  onChoosePersistentDir,
  manualPathPrompt,
  onManualPathPromptChange,
  onSubmitManualPath,
}) => (
  <>
    {/* Restore Verification Dialog */}
    <Dialog
      open={Boolean(restoreCandidate)}
      onOpenChange={(open) => {
        if (!open) onCloseRestore();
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
        onClose={onCloseRestore}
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
                        ['My Businesses', 'businesses'],
                        ['Clients', 'clients'],
                        ['Invoices', 'invoices'],
                        ['Payments', 'payments'],
                        ['TDS Ledger Entries', 'tdsTransactions'],
                        ['Bank Accounts', 'bankAccounts'],
                        ['Local Users', 'users'],
                      ] as const
                    ).map(([label, key]) => (
                      <TableRow key={key}>
                        <TableHead scope="row" className="font-medium normal-case tracking-normal">
                          {label}
                        </TableHead>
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
                1. Save an automatic <code className="font-mono">pre-restore</code> safety copy of
                your current live database.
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
            <Button variant="outline" onClick={onCloseRestore}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!restoreCandidate.valid || busy}
              onClick={() => void onConfirmRestore()}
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
      onOpenChange={onAskFolderChange}
      labelledBy="ask-folder-title"
      maxWidthClassName="max-w-lg"
    >
      <DialogHeader
        titleId="ask-folder-title"
        title="Where would you like to save your backups?"
        onClose={() => onAskFolderChange(false)}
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
        <Button variant="outline" onClick={() => void onKeepDefaultAndBackup()}>
          Keep Default &amp; Backup Now
        </Button>
        <Button variant="primary" onClick={() => void onChoosePersistentDir()}>
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
          <span>Choose Folder (e.g. OneDrive) &amp; Backup</span>
        </Button>
      </DialogFooter>
    </Dialog>

    {/* Manual Folder / File Path Dialog (browser mode fallback) */}
    <Dialog
      open={Boolean(manualPathPrompt)}
      onOpenChange={(open) => {
        if (!open) onManualPathPromptChange(null);
      }}
      labelledBy="manual-path-title"
      maxWidthClassName="max-w-lg"
    >
      <DialogHeader
        titleId="manual-path-title"
        title={manualPathPrompt?.title || 'Enter Path'}
        onClose={() => onManualPathPromptChange(null)}
      />
      {manualPathPrompt && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const val = manualPathPrompt.value.trim();
            if (!val) return;
            const mode = manualPathPrompt.mode;
            onManualPathPromptChange(null);
            await onSubmitManualPath(mode, val);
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
                  onManualPathPromptChange((prev) =>
                    prev ? { ...prev, value: e.target.value } : null
                  )
                }
                required
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => onManualPathPromptChange(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Continue
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  </>
);
