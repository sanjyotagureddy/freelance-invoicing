import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Database,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Plus,
} from '@phosphor-icons/react';
import type { FsBrowseResponseDTO, FsQuickLocationDTO } from '../../shared/types';
import { apiRequest } from '../api';
import { fmtBytes } from '../utils/format';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Input } from './ui/input';

export interface DirectoryPickerDialogProps {
  open: boolean;
  mode: 'directory' | 'file';
  title: string;
  initialPath?: string;
  confirmLabel?: string;
  onOpenChange: (open: boolean) => void;
  onSelect: (chosenPath: string) => void | Promise<void>;
}

const DRIVES_ROOT_TOKEN = '__DRIVES__';

function QuickLocationIcon({ kind }: { kind: FsQuickLocationDTO['kind'] }) {
  if (kind === 'drive') return <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (kind === 'backups') return <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  return <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export const DirectoryPickerDialog: React.FC<DirectoryPickerDialogProps> = ({
  open,
  mode,
  title,
  initialPath,
  confirmLabel,
  onOpenChange,
  onSelect,
}) => {
  const [data, setData] = useState<FsBrowseResponseDTO | null>(null);
  const [pathInput, setPathInput] = useState('');
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const loadPath = useCallback(
    async (targetPath?: string, allowFallback = false) => {
      setLoading(true);
      setError(null);
      setSelectedFilePath(null);
      setNewFolderOpen(false);
      setNewFolderName('');
      try {
        const params = new URLSearchParams({ mode });
        if (targetPath && targetPath.trim()) {
          params.set('path', targetPath.trim());
        }
        const res = await apiRequest<FsBrowseResponseDTO>(
          `/backups/fs/browse?${params.toString()}`
        );
        setData(res);
        setPathInput(res.isDrivesRoot ? '' : res.currentPath);
      } catch (err: any) {
        if (allowFallback && targetPath) {
          try {
            const fallback = await apiRequest<FsBrowseResponseDTO>(
              `/backups/fs/browse?mode=${encodeURIComponent(mode)}`
            );
            setData(fallback);
            setPathInput(fallback.isDrivesRoot ? '' : fallback.currentPath);
            return;
          } catch (fallbackErr: any) {
            setError(fallbackErr?.message || 'Unable to list local folders');
            return;
          }
        }
        setError(err?.message || 'Unable to open folder');
      } finally {
        setLoading(false);
      }
    },
    [mode]
  );

  useEffect(() => {
    if (!open) return;
    void loadPath(initialPath, true);
  }, [open, initialPath, loadPath]);

  const handleCreateFolder = async () => {
    if (!data || data.isDrivesRoot) return;
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setCreatingFolder(true);
    setError(null);
    try {
      const res = await apiRequest<{ createdPath: string }>('/backups/fs/mkdir', {
        method: 'POST',
        body: JSON.stringify({
          parentPath: data.currentPath,
          folderName: trimmed,
        }),
      });
      await loadPath(res.createdPath, false);
    } catch (err: any) {
      setError(err?.message || 'Unable to create folder');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleConfirm = async (explicitFilePath?: string) => {
    if (!data) return;
    const targetPath =
      mode === 'file'
        ? explicitFilePath || selectedFilePath
        : data.isDrivesRoot
          ? null
          : data.currentPath;
    if (!targetPath) return;

    setConfirming(true);
    setError(null);
    try {
      const res = await apiRequest<{ approvedPath: string }>('/backups/fs/approve', {
        method: 'POST',
        body: JSON.stringify({
          kind: mode,
          targetPath,
        }),
      });
      onOpenChange(false);
      await onSelect(res.approvedPath);
    } catch (err: any) {
      setError(err?.message || 'Unable to select path');
    } finally {
      setConfirming(false);
    }
  };

  const canConfirm =
    !loading &&
    !confirming &&
    Boolean(data) &&
    (mode === 'directory' ? !data?.isDrivesRoot : Boolean(selectedFilePath));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      labelledBy="dir-picker-title"
      maxWidthClassName="max-w-3xl"
    >
      <DialogHeader
        titleId="dir-picker-title"
        title={title}
        subtitle={
          mode === 'directory'
            ? 'Browse folders on this computer or create a new backup subfolder'
            : 'Browse to select a Lekhyra .db or .sqlite backup file'
        }
        onClose={() => onOpenChange(false)}
      />

      <DialogBody className="space-y-3">
        {/* Path navigation bar */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || !data?.parentPath}
            onClick={() => data?.parentPath && void loadPath(data.parentPath)}
            title="Go to parent folder"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Up</span>
          </Button>
          <Input
            aria-label="Current folder path"
            className="flex-1 min-w-[200px] font-mono text-xs"
            placeholder={
              data?.isDrivesRoot ? 'Select a drive below or paste a folder path...' : 'Folder path'
            }
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void loadPath(pathInput || DRIVES_ROOT_TOKEN);
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || !pathInput.trim()}
            onClick={() => void loadPath(pathInput)}
          >
            Go
          </Button>
          {mode === 'directory' && data && !data.isDrivesRoot && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => setNewFolderOpen((v) => !v)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Folder</span>
            </Button>
          )}
        </div>

        {/* Inline New Folder input */}
        {newFolderOpen && data && !data.isDrivesRoot && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 p-2.5">
            <Input
              aria-label="New folder name"
              autoFocus
              className="flex-1 min-w-[180px] text-xs"
              placeholder="New folder name (e.g. LekhyraBackups)"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleCreateFolder();
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={creatingFolder || !newFolderName.trim()}
              onClick={() => void handleCreateFolder()}
            >
              {creatingFolder ? 'Creating...' : 'Create'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setNewFolderOpen(false);
                setNewFolderName('');
              }}
            >
              Cancel
            </Button>
          </div>
        )}

        {error && <Alert variant="danger">{error}</Alert>}

        <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-3">
          {/* Quick Locations */}
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-2 space-y-1 max-h-72 overflow-y-auto">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Quick Locations
            </div>
            {(data?.quickLocations ?? []).map((loc) => {
              const active =
                data &&
                !data.isDrivesRoot &&
                data.currentPath.toLowerCase() === loc.path.toLowerCase();
              return (
                <button
                  key={`${loc.label}-${loc.path}`}
                  type="button"
                  onClick={() => void loadPath(loc.path)}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                  }`}
                  title={loc.path}
                >
                  <QuickLocationIcon kind={loc.kind} />
                  <span className="truncate">{loc.label}</span>
                </button>
              );
            })}
          </div>

          {/* Directory & File Listing */}
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] max-h-72 overflow-y-auto divide-y divide-[var(--border-default)]">
            {loading ? (
              <div className="p-6 text-center text-xs text-[var(--text-secondary)]">
                Loading folders...
              </div>
            ) : !data || data.entries.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--text-secondary)]">
                {mode === 'file'
                  ? 'No subfolders or .db / .sqlite backup files in this folder.'
                  : 'No subfolders inside this directory.'}
              </div>
            ) : (
              data.entries.map((entry) => {
                const isDir = entry.kind === 'directory';
                const isSelected = !isDir && selectedFilePath === entry.path;
                return (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => {
                      if (isDir) {
                        void loadPath(entry.path);
                      } else {
                        setSelectedFilePath(entry.path);
                      }
                    }}
                    onDoubleClick={() => {
                      if (!isDir) {
                        void handleConfirm(entry.path);
                      }
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                        : 'hover:bg-[var(--bg-surface-muted)]/60 text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isDir ? (
                        <FolderOpen
                          className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                          weight="duotone"
                          aria-hidden="true"
                        />
                      ) : (
                        <FileText
                          className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{entry.name}</span>
                    </div>
                    {!isDir && typeof entry.sizeBytes === 'number' && (
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0 tabular-nums">
                        {fmtBytes(entry.sizeBytes)}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Current selection summary */}
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 px-3 py-2 text-xs text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            {mode === 'directory' ? 'Selected Folder: ' : 'Selected Backup File: '}
          </span>
          <span className="font-mono break-all">
            {mode === 'directory'
              ? data?.isDrivesRoot
                ? 'Choose a drive or folder above'
                : data?.currentPath || '...'
              : selectedFilePath || 'Click a .db or .sqlite file above'}
          </span>
        </div>
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!canConfirm}
          onClick={() => void handleConfirm()}
        >
          <Check className="h-4 w-4" aria-hidden="true" />
          <span>
            {confirming
              ? 'Selecting...'
              : confirmLabel || (mode === 'directory' ? 'Use This Folder' : 'Select Backup File')}
          </span>
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
