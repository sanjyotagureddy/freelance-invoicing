import React, { useEffect, useState } from 'react';
import { Check, FolderOpen } from '@phosphor-icons/react';
import type { AppSettingsDTO } from '../../../shared/types';
import { apiRequest } from '../../api';
import { DirectoryPickerDialog } from '../../components/DirectoryPickerDialog';
import { Alert } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Input, Label, Select, Switch } from '../../components/ui/input';
import { useToast } from '../../lib/toast';

interface BackupPreferencesSectionProps {
  isAdmin: boolean;
  settings: AppSettingsDTO;
  onSettingsUpdated: (next: AppSettingsDTO) => void;
}

export const BackupPreferencesSection: React.FC<BackupPreferencesSectionProps> = ({
  isAdmin,
  settings,
  onSettingsUpdated,
}) => {
  const { notify } = useToast();
  const [draft, setDraft] = useState<AppSettingsDTO>(settings);
  const [saving, setSaving] = useState(false);
  const [dirPickerOpen, setDirPickerOpen] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: AppSettingsDTO }>('/settings', {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      onSettingsUpdated(res.settings);
      notify({ type: 'success', title: 'Auto-Backup & App Settings Saved' });
    } catch (err: any) {
      notify({ type: 'error', title: 'Save Failed', description: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleBrowseBackupDir = async () => {
    try {
      if (window.desktopApp) {
        const chosen = await window.desktopApp.chooseDirectory('Select Automatic Backup Folder');
        if (chosen) {
          setDraft((prev) => ({
            ...prev,
            backupDirectory: chosen,
            backupFolderConfigured: true,
          }));
        }
      } else {
        setDirPickerOpen(true);
      }
    } catch (err: any) {
      notify({
        type: 'error',
        title: 'Folder Selection Failed',
        description: err?.message || 'Unable to select directory',
      });
    }
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Automatic Backup Configuration</CardTitle>
        <CardDescription>
          Schedule automated local SQLite &amp; encrypted master key backups
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div>
            <Label htmlFor="set-dir">Backup Storage Directory</Label>
            <div className="flex gap-2">
              <Input
                id="set-dir"
                className="flex-1 font-mono text-xs"
                disabled={!isAdmin}
                value={draft.backupDirectory}
                onChange={(e) => setDraft({ ...draft, backupDirectory: e.target.value })}
              />
              {isAdmin && (
                <Button variant="outline" onClick={() => void handleBrowseBackupDir()}>
                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Browse</span>
                </Button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-3.5">
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Enable Automatic Local Backups
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                Creates verified SQLite snapshots automatically on schedule
              </div>
            </div>
            <Switch
              aria-label="Enable Automatic Local Backups"
              disabled={!isAdmin}
              checked={draft.autoBackupEnabled}
              onCheckedChange={(checked) => setDraft({ ...draft, autoBackupEnabled: checked })}
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-3.5">
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Include Encrypted Bank Master Key
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                Copies <code className="font-mono">master.key.bak</code> for cross-PC disaster
                recovery
              </div>
            </div>
            <Switch
              aria-label="Include Encrypted Bank Master Key"
              disabled={!isAdmin}
              checked={draft.includeKeyInBackup}
              onCheckedChange={(checked) => setDraft({ ...draft, includeKeyInBackup: checked })}
            />
          </div>

          {draft.includeKeyInBackup && (
            <Alert variant="warning">
              Including <code className="font-mono">master.key.bak</code> stores the key needed to
              decrypt bank accounts in your backup folder. Keep that folder private and encrypted.
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <Label htmlFor="set-freq">Auto-Backup Frequency</Label>
              <Select
                id="set-freq"
                disabled={!isAdmin}
                value={draft.autoBackupFrequency}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    autoBackupFrequency: e.target.value as 'daily' | 'weekly' | 'on_close',
                  })
                }
              >
                <option value="daily">Daily (on login)</option>
                <option value="weekly">Weekly (on login)</option>
                <option value="on_close">Every Application Close</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="set-retain">Automatic Backups Retention Count</Label>
              <Input
                id="set-retain"
                type="number"
                min={1}
                max={100}
                disabled={!isAdmin}
                value={draft.maxBackupsToKeep}
                onChange={(e) =>
                  setDraft({ ...draft, maxBackupsToKeep: Number(e.target.value) || 10 })
                }
              />
            </div>
          </div>

          {isAdmin && (
            <Button type="submit" variant="primary" disabled={saving}>
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
            </Button>
          )}
        </form>
      </CardContent>
      <DirectoryPickerDialog
        open={dirPickerOpen}
        mode="directory"
        title="Select Automatic Backup Folder"
        initialPath={draft.backupDirectory}
        onOpenChange={setDirPickerOpen}
        onSelect={(chosen) => {
          setDraft((prev) => ({
            ...prev,
            backupDirectory: chosen,
            backupFolderConfigured: true,
          }));
        }}
      />
    </Card>
  );
};
