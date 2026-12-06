import React from 'react';
import { ArrowCounterClockwise, FolderOpen } from '@phosphor-icons/react';
import type { AppSettingsDTO, BackupVerificationDTO } from '../../shared/types';
import { fmtBytes } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { DirectoryPickerDialog } from './DirectoryPickerDialog';

export interface FsPickerPromptState {
  action: 'persistent' | 'persistent_and_backup' | 'custom_snapshot' | 'restore_file';
  mode: 'directory' | 'file';
  title: string;
  initialPath?: string;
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
  fsPickerPrompt: FsPickerPromptState | null;
  onFsPickerPromptChange: React.Dispatch<React.SetStateAction<FsPickerPromptState | null>>;
  onSubmitFsPicker: (action: FsPickerPromptState['action'], chosenPath: string) => Promise<void>;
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
  fsPickerPrompt,
  onFsPickerPromptChange,
  onSubmitFsPicker,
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
                    {restoreCandidate.hasPairedKey
                      ? `Found (${restoreCandidate.pairedKeyFileName || 'paired key'})`
                      : 'Not Paired'}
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

            {restoreCandidate.valid &&
              restoreCandidate.decryptionCheck &&
              !restoreCandidate.decryptionCheck.ok && (
                <Alert variant="warning" title="Encrypted Records Need Recovery Key After Restore">
                  <div>{restoreCandidate.decryptionCheck.warnings.join(' ')}</div>
                  <div className="mt-1">
                    You can still restore this SQLite database safely. Afterward, click{' '}
                    <strong>Import Recovery Key...</strong> to unlock bank account details and
                    business signing keys.
                  </div>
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
                  ? 'Import keys from the paired backup key file, preserve local keyring history, and run a decryption check.'
                  : 'Keep your existing local AES bank keyring and verify decryption after reopening.'}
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

    {/* Interactive Directory / Backup File Selector Dialog (browser mode) */}
    <DirectoryPickerDialog
      open={Boolean(fsPickerPrompt)}
      mode={fsPickerPrompt?.mode ?? 'directory'}
      title={fsPickerPrompt?.title || 'Select Backup Folder'}
      initialPath={fsPickerPrompt?.initialPath}
      onOpenChange={(open) => {
        if (!open) onFsPickerPromptChange(null);
      }}
      onSelect={async (chosenPath) => {
        const action = fsPickerPrompt?.action;
        onFsPickerPromptChange(null);
        if (action) {
          await onSubmitFsPicker(action, chosenPath);
        }
      }}
    />
  </>
);
