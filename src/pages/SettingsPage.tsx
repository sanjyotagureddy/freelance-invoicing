import React, { useEffect, useState } from 'react';
import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startRegistration,
} from '@simplewebauthn/browser';
import {
  ArrowsClockwise,
  Check,
  Clock,
  Fingerprint,
  FolderOpen,
  HardDrive,
  Info,
  Key,
  Power,
  ShieldCheck,
  Trash,
  UserPlus,
  Users,
} from '@phosphor-icons/react';
import type { LegalDocId } from '../../shared/legal';
import {
  APP_AUTHOR,
  APP_AUTHOR_GITHUB_HANDLE,
  APP_AUTHOR_GITHUB_URL,
  APP_NAME,
  APP_TAGLINE,
  type AppSettingsDTO,
  type UpdateCheckResultDTO,
  type UserDTO,
  type UserRole,
} from '../../shared/types';
import { apiRequest } from '../api';
import { LegalModal } from '../components/LegalModal';
import { useToast } from '../lib/toast';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../components/ui/dialog';
import { Input, Label, Select, Switch } from '../components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { TabsList } from '../components/ui/tabs';

interface AuditRow {
  id: number;
  business_id: number | null;
  entity_type: string;
  entity_id: number;
  action: string;
  changed_by: string;
  reason: string | null;
  new_values_json: string | null;
  created_at: string;
}

interface Props {
  currentUser: UserDTO;
  settings: AppSettingsDTO;
  onSettingsUpdated: (next: AppSettingsDTO) => void;
}

export const SettingsPage: React.FC<Props> = ({
  currentUser,
  settings,
  onSettingsUpdated,
}) => {
  const { notify } = useToast();
  const isAdmin = currentUser.role === 'admin';
  const [subTab, setSubTab] = useState<'backup' | 'biometrics' | 'users' | 'audit' | 'about'>('backup');
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);

  // WebAuthn biometric passkeys state
  const [hwSupported, setHwSupported] = useState(false);
  const [passkeys, setPasskeys] = useState<
    Array<{ id: string; deviceName: string; createdAt: string; lastUsedAt: string | null }>
  >([]);
  const [deviceLabel, setDeviceLabel] = useState('This Device Fingerprint');
  const [enrollingPasskey, setEnrollingPasskey] = useState(false);

  const [draft, setDraft] = useState<AppSettingsDTO>(settings);
  const [users, setUsers] = useState<UserDTO[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [adminLoadError, setAdminLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Add user modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('accountant');
  const [mustChangePw, setMustChangePw] = useState(true);

  // Password reset modal
  const [resetUser, setResetUser] = useState<UserDTO | null>(null);
  const [resetPass, setResetPass] = useState('');

  // On-demand release/update checker
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResultDTO | null>(null);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const res = await apiRequest<{ update: UpdateCheckResultDTO }>('/updates/check');
      setUpdateResult(res.update);
      try {
        if (res.update.status === 'update_available') {
          window.localStorage.setItem('lekhyra_update_available', JSON.stringify(res.update));
        } else {
          window.localStorage.removeItem('lekhyra_update_available');
        }
        window.dispatchEvent(
          new CustomEvent('lekhyra-update-result', {
            detail: res.update.status === 'update_available' ? res.update : null,
          })
        );
      } catch {
        // Update checks still work when browser storage is unavailable.
      }
    } catch (err: any) {
      notify({
        type: 'error',
        title: 'Update Check Failed',
        description: err?.message || 'Unable to check releases.',
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const loadAdminData = async () => {
    if (!isAdmin) return;
    setAdminLoadError(null);
    const [uRes, aRes] = await Promise.allSettled([
      apiRequest<{ users: UserDTO[] }>('/users'),
      apiRequest<{ logs: AuditRow[] }>('/audit-logs'),
    ]);
    const failures: string[] = [];
    if (uRes.status === 'fulfilled') {
      setUsers(uRes.value.users);
    } else {
      failures.push(`Users (${uRes.reason?.message || 'failed'})`);
    }
    if (aRes.status === 'fulfilled') {
      setAuditLogs(aRes.value.logs);
    } else {
      failures.push(`Audit Logs (${aRes.reason?.message || 'failed'})`);
    }
    if (failures.length > 0) {
      const msg = `Partial load failure: ${failures.join('; ')}`;
      setAdminLoadError(msg);
      notify({ type: 'error', title: 'Admin Data Load Issue', description: msg });
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, [isAdmin]);

  const loadBiometrics = async () => {
    try {
      if (browserSupportsWebAuthn()) {
        setHwSupported(await platformAuthenticatorIsAvailable());
      } else {
        setHwSupported(false);
      }
      const res = await apiRequest<{
        credentials: Array<{
          id: string;
          deviceName: string;
          createdAt: string;
          lastUsedAt: string | null;
        }>;
      }>('/auth/webauthn/credentials');
      setPasskeys(res.credentials);
    } catch {
      // Ignore quietly when biometrics endpoint unavailable
    }
  };

  useEffect(() => {
    void loadBiometrics();
  }, [currentUser.id]);

  const handleEnrollPasskey = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnrollingPasskey(true);
    try {
      const optRes = await apiRequest<{ challengeId: string; options: any }>(
        '/auth/webauthn/register/options',
        { method: 'POST', body: JSON.stringify({}) }
      );
      const regResp = await startRegistration({ optionsJSON: optRes.options });
      await apiRequest('/auth/webauthn/register/verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: optRes.challengeId,
          response: regResp,
          deviceName: deviceLabel.trim() || 'Biometric Device',
        }),
      });
      notify({
        type: 'success',
        title: 'Biometric Device Registered',
        description: `Fingerprint / biometric sign-in enabled for @${currentUser.username}.`,
      });
      await loadBiometrics();
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        notify({
          type: 'info',
          title: 'Biometric Prompt Cancelled',
          description: 'No credential was saved.',
        });
      } else {
        notify({
          type: 'error',
          title: 'Biometric Enrollment Failed',
          description: err?.message || 'Unable to register biometric device.',
        });
      }
    } finally {
      setEnrollingPasskey(false);
    }
  };

  const handleRemovePasskey = async (id: string) => {
    try {
      await apiRequest(`/auth/webauthn/credentials/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      notify({ type: 'info', title: 'Biometric Credential Removed' });
      await loadBiometrics();
    } catch (err: any) {
      notify({ type: 'error', title: 'Remove Failed', description: err.message });
    }
  };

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
        notify({
          type: 'info',
          title: 'Type Folder Path Directly',
          description: 'Paste the full local or OneDrive folder path into the box and click Save Configuration.',
        });
      }
    } catch (err: any) {
      notify({
        type: 'error',
        title: 'Folder Selection Failed',
        description: err?.message || 'Unable to select directory',
      });
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername,
          fullName: newFullName,
          password: newPassword,
          role: newRole,
          mustChangePassword: mustChangePw,
        }),
      });
      notify({ type: 'success', title: 'User Created', description: newUsername });
      setUserModalOpen(false);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setMustChangePw(true);
      await loadAdminData();
    } catch (err: any) {
      notify({ type: 'error', title: 'Creation Failed', description: err.message });
    }
  };

  const handleToggleUser = async (u: UserDTO) => {
    try {
      await apiRequest(`/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      notify({
        type: 'info',
        title: u.isActive ? 'User Deactivated' : 'User Activated',
        description: u.username,
      });
      await loadAdminData();
    } catch (err: any) {
      notify({ type: 'error', title: 'Update Failed', description: err.message });
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    try {
      await apiRequest(`/users/${resetUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({ newPassword: resetPass }),
      });
      notify({ type: 'success', title: 'Password Updated', description: resetUser.username });
      setResetUser(null);
      setResetPass('');
    } catch (err: any) {
      notify({ type: 'error', title: 'Reset Failed', description: err.message });
    }
  };

  const tabItems = [
    {
      id: 'backup' as const,
      label: 'Auto-Backup Preferences',
      icon: <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      id: 'biometrics' as const,
      label: 'Fingerprint & Biometrics',
      icon: <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />,
      badge: passkeys.length,
    },
    ...(isAdmin
      ? [
          {
            id: 'users' as const,
            label: 'Users & Roles',
            icon: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: users.length,
          },
          {
            id: 'audit' as const,
            label: 'Security & Audit Trail',
            icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: auditLogs.length,
          },
        ]
      : []),
    {
      id: 'about' as const,
      label: 'About & Legal',
      icon: <Info className="h-3.5 w-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          Settings, Users &amp; Security
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          Configure auto-backup schedule, manage local operator accounts, and inspect audit logs
        </p>
      </div>

      {adminLoadError && (
        <Alert variant="danger" title="Admin Data Load Issue" onRetry={() => void loadAdminData()}>
          {adminLoadError}
        </Alert>
      )}

      {!isAdmin && (
        <Alert variant="warning">
          Signed in as <strong>{currentUser.role.toUpperCase()}</strong>. Settings and user
          management require Administrator privileges.
        </Alert>
      )}

      <TabsList
        ariaLabel="Settings Categories"
        value={subTab}
        onChange={setSubTab}
        items={tabItems}
      />

      {subTab === 'backup' && (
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
                    Copies <code className="font-mono">master.key.bak</code> for cross-PC disaster recovery
                  </div>
                </div>
                <Switch
                  aria-label="Include Encrypted Bank Master Key"
                  disabled={!isAdmin}
                  checked={draft.includeKeyInBackup}
                  onCheckedChange={(checked) =>
                    setDraft({ ...draft, includeKeyInBackup: checked })
                  }
                />
              </div>

              {draft.includeKeyInBackup && (
                <Alert variant="warning">
                  Including <code className="font-mono">master.key.bak</code> stores the key needed
                  to decrypt bank accounts in your backup folder. Keep that folder private and
                  encrypted.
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
        </Card>
      )}

      {subTab === 'biometrics' && (
        <div className="space-y-4 max-w-2xl">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Fingerprint
                      className="h-5 w-5 text-[var(--accent-primary)]"
                      weight="duotone"
                      aria-hidden="true"
                    />
                    <span>Fingerprint &amp; Biometric Sign-In (WebAuthn Passkeys)</span>
                  </CardTitle>
                  <CardDescription>
                    Unlock Lekhyra using Windows Hello Fingerprint/PIN, macOS Touch ID, or device
                    biometrics for @{currentUser.username}
                  </CardDescription>
                </div>
                <Badge variant={hwSupported ? 'success' : 'neutral'}>
                  {hwSupported ? 'Supported on This Device' : 'Not Available in This Window'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {!hwSupported ? (
                <Alert variant="info" title="Biometric Hardware / Browser Support">
                  Platform biometrics (Windows Hello Fingerprint / Touch ID) are not exposed in this
                  runtime window. Open Lekhyra on{' '}
                  <code className="font-mono">localhost</code> in Chrome, Edge, or Safari on a
                  device with Windows Hello or Touch ID configured to enroll and sign in with your
                  fingerprint.
                </Alert>
              ) : (
                <form onSubmit={handleEnrollPasskey} className="flex flex-wrap items-end gap-3">
                  <div className="flex-1 min-w-[220px]">
                    <Label htmlFor="passkey-device-name">Device Name</Label>
                    <Input
                      id="passkey-device-name"
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      placeholder="e.g. ThinkPad Fingerprint / Mac Touch ID"
                      required
                    />
                  </div>
                  <Button type="submit" variant="primary" disabled={enrollingPasskey}>
                    <Fingerprint className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {enrollingPasskey
                        ? 'Waiting for Biometric...'
                        : 'Enroll Fingerprint / Biometric'}
                    </span>
                  </Button>
                </form>
              )}

              <div className="space-y-2 pt-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Enrolled Devices ({passkeys.length})
                </div>
                {passkeys.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    No biometric devices registered for this user yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                    {passkeys.map((pk) => (
                      <div
                        key={pk.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">
                            {pk.deviceName}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            Registered {pk.createdAt.slice(0, 10)}
                            {pk.lastUsedAt
                              ? ` • Last used ${pk.lastUsedAt.slice(0, 19).replace('T', ' ')}`
                              : ' • Never used yet'}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void handleRemovePasskey(pk.id)}
                        >
                          <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'about' && (
        <div className="space-y-4 max-w-2xl">
          <Card>
            <CardHeader>
              <CardTitle>About {APP_NAME}</CardTitle>
              <CardDescription>{APP_TAGLINE}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <img src="/logo.png" alt={APP_NAME} className="h-12 w-12 rounded-xl shadow-sm" />
                  <div>
                    <div className="text-base font-bold text-[var(--text-primary)]">
                      {APP_NAME}{' '}
                      <span className="text-xs font-normal text-[var(--text-secondary)]">v1.0.0</span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Offline SQLite · AES-256-GCM Bank Encryption
                    </div>
                  </div>
                </div>
                <div className="text-xs text-[var(--text-secondary)] sm:text-right space-y-0.5">
                  <div>
                    Created by <strong className="text-[var(--text-primary)]">{APP_AUTHOR}</strong>
                  </div>
                  <div>
                    <a
                      href={APP_AUTHOR_GITHUB_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--accent-primary)] hover:underline underline-offset-2 font-medium"
                    >
                      github.com/{APP_AUTHOR_GITHUB_HANDLE}
                    </a>
                  </div>
                </div>
              </div>

              <Alert variant="warning" title="Non-Accredited Tax & Invoicing Software">
                <strong>{APP_NAME} is NOT an accredited or government-certified tax application</strong>{' '}
                (not approved by GSTN, CBIC, CBDT, TRACES, or ICAI). Invoice calculations, GST splits,
                and TDS figures are for internal bookkeeping only — always consult a practicing{' '}
                <strong>Chartered Accountant (CA)</strong> or qualified legal/tax authority before
                statutory reliance or return filing.
              </Alert>

              <div className="space-y-2 pt-2 border-t border-[var(--border-default)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      App Updates (GitHub Releases)
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      Checks only when you click — Lekhyra makes zero automatic background calls
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={checkingUpdate}
                    onClick={() => void handleCheckUpdates()}
                  >
                    <ArrowsClockwise
                      className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{checkingUpdate ? 'Checking...' : 'Check for Updates'}</span>
                  </Button>
                </div>

                {updateResult && (
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge
                        variant={
                          updateResult.status === 'update_available'
                            ? 'amber'
                            : updateResult.status === 'up_to_date'
                              ? 'success'
                              : updateResult.status === 'no_releases_yet'
                                ? 'info'
                                : 'neutral'
                        }
                      >
                        {updateResult.status === 'update_available'
                          ? `Update Available: v${updateResult.latestVersion}`
                          : updateResult.status === 'up_to_date'
                            ? `Up to Date (v${updateResult.currentVersion})`
                            : updateResult.status === 'no_releases_yet'
                              ? `v${updateResult.currentVersion} · No Releases Yet`
                              : updateResult.status === 'offline'
                                ? 'Offline / Feed Unreachable'
                                : 'Check Failed'}
                      </Badge>
                      <div className="flex items-center gap-2">
                        {updateResult.downloadUrl && (
                          <a
                            href={updateResult.downloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-[var(--accent-primary)] hover:underline underline-offset-2"
                          >
                            Download Release &rarr;
                          </a>
                        )}
                        <a
                          href={updateResult.releaseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                        >
                          Releases Page
                        </a>
                      </div>
                    </div>
                    <p className="text-[var(--text-secondary)]">{updateResult.message}</p>
                    {updateResult.releaseNotes && (
                      <p className="text-[11px] text-[var(--text-muted)] whitespace-pre-wrap border-t border-[var(--border-default)] pt-1.5">
                        {updateResult.releaseNotes}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Legal, Compliance &amp; License Documents
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setLegalDoc('disclaimer')}>
                    Non-Accreditation &amp; CA Notice
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setLegalDoc('terms')}>
                    Terms &amp; Conditions
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setLegalDoc('privacy')}>
                    Privacy &amp; Local Data
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setLegalDoc('licenses')}>
                    AGPL-3.0, Commercial &amp; Third-Party Licenses
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'users' && isAdmin && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div className="text-sm font-semibold flex items-center gap-2 text-[var(--text-primary)]">
              <ShieldCheck
                className="h-4 w-4 text-[var(--accent-primary)]"
                weight="duotone"
                aria-hidden="true"
              />
              <span>Local Operator &amp; Admin Accounts</span>
            </div>
            <Button variant="primary" size="sm" onClick={() => setUserModalOpen(true)}>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>Add Local User</span>
            </Button>
          </div>

          <Table>
            <TableHeader>
              <tr>
                <TableHead>Username</TableHead>
                <TableHead>Full Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last Login</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-mono text-xs font-semibold">{u.username}</TableCell>
                  <TableCell>{u.fullName}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        u.role === 'admin'
                          ? 'info'
                          : u.role === 'accountant'
                            ? 'success'
                            : 'neutral'
                      }
                    >
                      {u.role.toUpperCase()}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={u.isActive ? 'success' : 'danger'}>
                      {u.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs tabular-nums text-[var(--text-secondary)]">
                    {u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setResetUser(u);
                          setResetPass('');
                        }}
                      >
                        <Key className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reset Password</span>
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => void handleToggleUser(u)}
                        aria-label={u.isActive ? `Deactivate ${u.username}` : `Activate ${u.username}`}
                        title={u.isActive ? 'Deactivate user' : 'Activate user'}
                      >
                        <Power className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {subTab === 'audit' && isAdmin && (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Clock
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  weight="duotone"
                  aria-hidden="true"
                />
                <span>System &amp; Tax Audit Trail</span>
              </CardTitle>
              <CardDescription>Immutable log of authentication, backups, bank reveals, and overrides</CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadAdminData()}>
              Refresh
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Reason / Details</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {auditLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                      {log.created_at.slice(0, 19).replace('T', ' ')}
                    </TableCell>
                    <TableCell className="text-xs font-semibold">{log.changed_by}</TableCell>
                    <TableCell>
                      <Badge variant="info">{log.action}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      {log.entity_type}
                      {log.entity_id ? ` #${log.entity_id}` : ''}
                    </TableCell>
                    <TableCell className="text-[11px] font-mono text-[var(--text-secondary)] max-w-md truncate">
                      {log.reason || log.new_values_json || '-'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Add User Dialog */}
      <Dialog
        open={userModalOpen}
        onOpenChange={setUserModalOpen}
        labelledBy="add-user-title"
        maxWidthClassName="max-w-md"
      >
        <DialogHeader
          titleId="add-user-title"
          title="Create Local User Account"
          onClose={() => setUserModalOpen(false)}
        />
        <form onSubmit={handleCreateUser}>
          <DialogBody className="space-y-3.5">
            <div>
              <Label htmlFor="nu-user">Username *</Label>
              <Input
                id="nu-user"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="nu-name">Full Name *</Label>
              <Input
                id="nu-name"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="nu-pass">Password (min 10 chars) *</Label>
              <Input
                id="nu-pass"
                type="password"
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="nu-role">Role</Label>
              <Select
                id="nu-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
              >
                <option value="accountant">Accountant (Invoices, Tax &amp; Banking)</option>
                <option value="viewer">Viewer (Read-Only Reports)</option>
                <option value="admin">Administrator (Full Control)</option>
              </Select>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={mustChangePw}
                onChange={(e) => setMustChangePw(e.target.checked)}
                className="rounded border-[var(--border-strong)]"
              />
              <span>Require user to change password on first sign-in</span>
            </label>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUserModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Account
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog
        open={Boolean(resetUser)}
        onOpenChange={(open) => {
          if (!open) setResetUser(null);
        }}
        labelledBy="reset-pw-title"
        maxWidthClassName="max-w-sm"
      >
        <DialogHeader
          titleId="reset-pw-title"
          title={resetUser ? `Reset Password: ${resetUser.username}` : 'Reset Password'}
          onClose={() => setResetUser(null)}
        />
        <form onSubmit={handleResetPassword}>
          <DialogBody>
            <div>
              <Label htmlFor="rp-pass">New Password (min 10 chars) *</Label>
              <Input
                id="rp-pass"
                type="password"
                minLength={10}
                value={resetPass}
                onChange={(e) => setResetPass(e.target.value)}
                required
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetUser(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Update Password
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
      <LegalModal
        open={Boolean(legalDoc)}
        initialDoc={legalDoc ?? 'disclaimer'}
        onOpenChange={(open) => {
          if (!open) setLegalDoc(null);
        }}
      />
    </div>
  );
};
