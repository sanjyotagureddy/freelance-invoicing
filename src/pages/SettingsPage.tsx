import React, { useEffect, useState } from 'react';
import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startRegistration,
} from '@simplewebauthn/browser';
import {
  ArrowsClockwise,
  Buildings,
  Check,
  Clock,
  Fingerprint,
  FolderOpen,
  HardDrive,
  Info,
  Key,
  MagnifyingGlass,
  PencilSimple,
  Power,
  ShieldCheck,
  SignOut,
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
  type UserAccessScope,
  type UserDTO,
  type UserRole,
  type UserTenantAssignmentDTO,
} from '../../shared/types';
import { apiRequest } from '../api';
import { LegalModal } from '../components/LegalModal';
import {
  TenantAssignmentPicker,
  type AssignedTenantItem,
} from '../components/TenantAssignmentPicker';
import { useToast } from '../lib/toast';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../components/ui/dialog';
import { Input, Label, Select, Switch } from '../components/ui/input';
import {
  PaginationBar,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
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
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(15);
  const [auditSearch, setAuditSearch] = useState('');
  const [adminLoadError, setAdminLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Add user modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('accountant');
  const [newAccessScope, setNewAccessScope] = useState<UserAccessScope>('SELECTED');
  const [mustChangePw, setMustChangePw] = useState(true);
  const [newUserAssigned, setNewUserAssigned] = useState<AssignedTenantItem[]>([]);

  // Password reset & user management modals
  const [resetUser, setResetUser] = useState<UserDTO | null>(null);
  const [resetPass, setResetPass] = useState('');
  const [resetMustChange, setResetMustChange] = useState(true);

  const [editUser, setEditUser] = useState<UserDTO | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('accountant');
  const [editAccessScope, setEditAccessScope] = useState<UserAccessScope>('SELECTED');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editMustChangePw, setEditMustChangePw] = useState(false);
  const [editUserAssigned, setEditUserAssigned] = useState<AssignedTenantItem[]>([]);

  const [accessUser, setAccessUser] = useState<UserDTO | null>(null);
  const [accessModalScope, setAccessModalScope] = useState<UserAccessScope>('SELECTED');
  const [accessAssigned, setAccessAssigned] = useState<AssignedTenantItem[]>([]);
  const [loadingAccess, setLoadingAccess] = useState(false);

  const [deleteUser, setDeleteUser] = useState<UserDTO | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');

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

  const buildAuditQuery = (page: number, pageSize: number, search: string) => {
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    if (search.trim()) qs.set('search', search.trim());
    return `/audit-logs?${qs.toString()}`;
  };

  const loadAuditLogs = async (
    nextPage = auditPage,
    nextPageSize = auditPageSize,
    nextSearch = auditSearch
  ) => {
    if (!isAdmin) return;
    try {
      const res = await apiRequest<{
        logs: AuditRow[];
        total: number;
        page: number;
        pageSize: number;
      }>(buildAuditQuery(nextPage, nextPageSize, nextSearch));
      setAuditLogs(res.logs);
      setAuditTotal(res.total);
      setAuditPage(res.page);
    } catch (err: any) {
      notify({
        type: 'error',
        title: 'Failed to Load Audit Trail',
        description: err?.message || 'Unable to load audit logs',
      });
    }
  };

  const loadAdminData = async () => {
    if (!isAdmin) return;
    setAdminLoadError(null);
    const [uRes, aRes] = await Promise.allSettled([
      apiRequest<{ users: UserDTO[] }>('/users'),
      apiRequest<{ logs: AuditRow[]; total: number; page: number }>(
        buildAuditQuery(auditPage, auditPageSize, auditSearch)
      ),
    ]);
    const failures: string[] = [];
    if (uRes.status === 'fulfilled') {
      setUsers(uRes.value.users);
    } else {
      failures.push(`Users (${uRes.reason?.message || 'failed'})`);
    }
    if (aRes.status === 'fulfilled') {
      setAuditLogs(aRes.value.logs);
      setAuditTotal(aRes.value.total);
      setAuditPage(aRes.value.page);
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
      const createdRes = await apiRequest<{ user: UserDTO }>('/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername,
          fullName: newFullName,
          password: newPassword,
          role: newRole,
          accessScope: newRole === 'admin' ? 'ALL' : newAccessScope,
          mustChangePassword: mustChangePw,
        }),
      });
      if (newRole !== 'admin' && newAccessScope === 'SELECTED' && newUserAssigned.length > 0) {
        await apiRequest(`/users/${createdRes.user.id}/access`, {
          method: 'PUT',
          body: JSON.stringify({
            accessScope: 'SELECTED',
            assignments: newUserAssigned.map((a) => ({
              businessId: a.businessId,
              role: a.role,
            })),
          }),
        });
      }
      notify({ type: 'success', title: 'User Created', description: newUsername });
      setUserModalOpen(false);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setNewAccessScope('SELECTED');
      setMustChangePw(true);
      setNewUserAssigned([]);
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
        body: JSON.stringify({
          newPassword: resetPass,
          mustChangePassword: resetMustChange,
        }),
      });
      notify({
        type: 'success',
        title: 'Password Updated',
        description: `${resetUser.username} (active sessions cleared)`,
      });
      setResetUser(null);
      setResetPass('');
      await loadAdminData();
    } catch (err: any) {
      notify({ type: 'error', title: 'Reset Failed', description: err.message });
    }
  };

  const openEditUserModal = async (u: UserDTO) => {
    setEditUser(u);
    setEditFullName(u.fullName);
    setEditRole(u.role);
    setEditAccessScope(u.role === 'admin' ? 'ALL' : u.accessScope);
    setEditIsActive(u.isActive);
    setEditMustChangePw(u.mustChangePassword);
    setEditUserAssigned([]);
    try {
      const res = await apiRequest<{
        accessScope?: UserAccessScope;
        assignments: UserTenantAssignmentDTO[];
      }>(`/users/${u.id}/access`);
      if (res.accessScope && u.role !== 'admin') {
        setEditAccessScope(res.accessScope);
      }
      setEditUserAssigned(
        res.assignments
          .filter((a) => a.role === 'viewer' || a.role === 'accountant')
          .map((a) => ({
            businessId: a.businessId,
            businessName: a.businessName,
            role: a.role as 'viewer' | 'accountant',
          }))
      );
    } catch {
      // fallback cleanly if assignments fail to load
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    try {
      const resolvedScope: UserAccessScope = editRole === 'admin' ? 'ALL' : editAccessScope;
      await apiRequest(`/users/${editUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: editFullName,
          role: editRole,
          accessScope: resolvedScope,
          isActive: editIsActive,
          mustChangePassword: editMustChangePw,
        }),
      });
      if (editRole !== 'admin') {
        await apiRequest(`/users/${editUser.id}/access`, {
          method: 'PUT',
          body: JSON.stringify({
            accessScope: resolvedScope,
            assignments:
              resolvedScope === 'SELECTED'
                ? editUserAssigned.map((a) => ({ businessId: a.businessId, role: a.role }))
                : [],
          }),
        });
      }
      notify({
        type: 'success',
        title: 'User Updated',
        description: `${editUser.username} (${editRole})`,
      });
      setEditUser(null);
      await loadAdminData();
    } catch (err: any) {
      notify({ type: 'error', title: 'Update Failed', description: err.message });
    }
  };

  const openUserAccessModal = async (u: UserDTO) => {
    setAccessUser(u);
    setAccessModalScope(u.role === 'admin' ? 'ALL' : u.accessScope);
    setAccessAssigned([]);
    setLoadingAccess(true);
    try {
      const res = await apiRequest<{
        accessScope?: UserAccessScope;
        assignments: UserTenantAssignmentDTO[];
      }>(`/users/${u.id}/access`);
      if (res.accessScope) {
        setAccessModalScope(res.accessScope);
      }
      setAccessAssigned(
        res.assignments
          .filter((a) => a.role === 'viewer' || a.role === 'accountant')
          .map((a) => ({
            businessId: a.businessId,
            businessName: a.businessName,
            role: a.role as 'viewer' | 'accountant',
          }))
      );
    } catch (err: any) {
      notify({ type: 'error', title: 'Load Access Failed', description: err.message });
      setAccessUser(null);
    } finally {
      setLoadingAccess(false);
    }
  };

  const handleSaveUserAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessUser) return;
    try {
      const assignments =
        accessModalScope === 'SELECTED'
          ? accessAssigned.map((a) => ({ businessId: a.businessId, role: a.role }))
          : [];
      await apiRequest(`/users/${accessUser.id}/access`, {
        method: 'PUT',
        body: JSON.stringify({
          accessScope: accessModalScope,
          assignments,
        }),
      });
      notify({
        type: 'success',
        title: 'Tenant Access Saved',
        description:
          accessModalScope === 'ALL'
            ? `${accessUser.username} granted access to all current and future tenants.`
            : `${accessUser.username} assigned to ${assignments.length} business(es).`,
      });
      setAccessUser(null);
      await loadAdminData();
    } catch (err: any) {
      notify({ type: 'error', title: 'Save Failed', description: err.message });
    }
  };

  const handleRevokeSessions = async (u: UserDTO) => {
    try {
      const res = await apiRequest<{ revokedCount: number }>(
        `/users/${u.id}/revoke-sessions`,
        { method: 'POST' }
      );
      notify({
        type: 'info',
        title: 'Sessions Revoked',
        description: `Cleared ${res.revokedCount} active session(s) for ${u.username}.`,
      });
      await loadAdminData();
    } catch (err: any) {
      notify({ type: 'error', title: 'Revoke Failed', description: err.message });
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteUser) return;
    try {
      await apiRequest(`/users/${deleteUser.id}`, { method: 'DELETE' });
      notify({
        type: 'success',
        title: 'User Deleted',
        description: `${deleteUser.username} was removed.`,
      });
      setDeleteUser(null);
      await loadAdminData();
    } catch (err: any) {
      notify({ type: 'error', title: 'Delete Failed', description: err.message });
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
                      <span className="text-xs font-normal text-[var(--text-secondary)]">v1.0.1</span>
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

      {subTab === 'users' && isAdmin && (() => {
        const filteredUsers = users.filter((u) => {
          if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
          if (userStatusFilter === 'active' && !u.isActive) return false;
          if (userStatusFilter === 'disabled' && u.isActive) return false;
          if (userSearch.trim()) {
            const q = userSearch.trim().toLowerCase();
            return (
              u.username.toLowerCase().includes(q) ||
              u.fullName.toLowerCase().includes(q)
            );
          }
          return true;
        });
        const adminCount = users.filter((u) => u.role === 'admin' && u.isActive).length;
        const operatorCount = users.filter((u) => u.role !== 'admin' && u.isActive).length;
        const disabledCount = users.filter((u) => !u.isActive).length;

        return (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Total Accounts
              </div>
              <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {users.length}
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Active Admins
              </div>
              <div className="text-xl font-bold text-[var(--accent-primary)] mt-0.5 tabular-nums">
                {adminCount}
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Accountants / Viewers
              </div>
              <div className="text-xl font-bold text-[var(--status-success)] mt-0.5 tabular-nums">
                {operatorCount}
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Disabled
              </div>
              <div className="text-xl font-bold text-[var(--text-secondary)] mt-0.5 tabular-nums">
                {disabledCount}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex-row flex-wrap justify-between items-center gap-3 pb-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShieldCheck
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    weight="duotone"
                    aria-hidden="true"
                  />
                  <span>Local Operator &amp; Admin Accounts ({filteredUsers.length})</span>
                </CardTitle>
                <CardDescription>
                  Manage roles, tenant access assignments, passwords, active sessions, and account status
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <MagnifyingGlass
                    className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Search users"
                    className="pl-8 h-8 w-44 text-xs"
                    placeholder="Search user..."
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                  />
                </div>
                <Select
                  aria-label="Filter users by role"
                  className="h-8 py-1 w-32 text-xs"
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value as 'all' | UserRole)}
                >
                  <option value="all">All Roles</option>
                  <option value="admin">Admins</option>
                  <option value="accountant">Accountants</option>
                  <option value="viewer">Viewers</option>
                </Select>
                <Select
                  aria-label="Filter users by status"
                  className="h-8 py-1 w-28 text-xs"
                  value={userStatusFilter}
                  onChange={(e) =>
                    setUserStatusFilter(e.target.value as 'all' | 'active' | 'disabled')
                  }
                >
                  <option value="all">All Status</option>
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </Select>
                <Button variant="primary" size="sm" onClick={() => setUserModalOpen(true)}>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>Add User</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Access &amp; Security</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last Login</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {filteredUsers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-xs text-[var(--text-muted)]">
                        No user accounts match the current search or filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredUsers.map((u) => {
                      const isSelf = u.id === currentUser.id;
                      const isLastActiveAdmin =
                        u.role === 'admin' && u.isActive && adminCount <= 1;
                      return (
                        <TableRow key={u.id}>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {u.fullName}
                              </span>
                              {isSelf && <Badge variant="info">You</Badge>}
                            </div>
                            <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                              @{u.username}
                            </div>
                          </TableCell>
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
                            <div className="flex flex-wrap items-center gap-1.5">
                              {u.role === 'admin' || u.accessScope === 'ALL' ? (
                                <Badge variant="neutral">All Tenants</Badge>
                              ) : (
                                <Badge variant={(u.businessCount ?? 0) > 0 ? 'info' : 'amber'}>
                                  {(u.businessCount ?? 0) > 0
                                    ? `${u.businessCount} Tenant(s)`
                                    : 'No Tenants Assigned'}
                                </Badge>
                              )}
                              {(u.passkeyCount ?? 0) > 0 && (
                                <Badge variant="success">{u.passkeyCount} Passkey</Badge>
                              )}
                              {u.mustChangePassword && (
                                <Badge variant="amber">Pw Change Due</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={u.isActive ? 'success' : 'danger'}>
                              {u.isActive ? 'Active' : 'Disabled'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs tabular-nums text-[var(--text-secondary)]">
                            {u.lastLoginAt
                              ? u.lastLoginAt.slice(0, 16).replace('T', ' ')
                              : 'Never'}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void openEditUserModal(u)}
                                title="Edit full name, role & account settings"
                              >
                                <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Edit</span>
                              </Button>
                              {u.role !== 'admin' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void openUserAccessModal(u)}
                                  title="Configure per-business access"
                                >
                                  <Buildings className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Tenants</span>
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setResetUser(u);
                                  setResetPass('');
                                  setResetMustChange(true);
                                }}
                                title="Reset password"
                              >
                                <Key className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Password</span>
                              </Button>
                              <span
                                className="h-5 w-px bg-[var(--border-default)] mx-0.5"
                                aria-hidden="true"
                              />
                              <Button
                                size="sm"
                                variant="outline"
                                className="w-8 px-0"
                                onClick={() => void handleRevokeSessions(u)}
                                aria-label={`Sign out active sessions for ${u.username}`}
                                title="Revoke active sessions (force sign-out)"
                              >
                                <SignOut className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="w-8 px-0"
                                disabled={isLastActiveAdmin}
                                onClick={() => void handleToggleUser(u)}
                                aria-label={
                                  u.isActive
                                    ? `Deactivate ${u.username}`
                                    : `Activate ${u.username}`
                                }
                                title={
                                  isLastActiveAdmin
                                    ? 'Cannot deactivate the last active admin'
                                    : u.isActive
                                      ? 'Deactivate user'
                                      : 'Activate user'
                                }
                              >
                                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                className="w-8 px-0"
                                disabled={isSelf || isLastActiveAdmin}
                                onClick={() => setDeleteUser(u)}
                                aria-label={`Delete ${u.username}`}
                                title={
                                  isSelf
                                    ? 'Cannot delete your own account'
                                    : isLastActiveAdmin
                                      ? 'Cannot delete the last active admin'
                                      : `Delete ${u.username}`
                                }
                              >
                                <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
        );
      })()}

      {subTab === 'audit' && isAdmin && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Clock
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  weight="duotone"
                  aria-hidden="true"
                />
                <span>System &amp; Tax Audit Trail ({auditTotal})</span>
              </CardTitle>
              <CardDescription>Immutable log of authentication, backups, bank reveals, and overrides</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <MagnifyingGlass
                  className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Search audit trail"
                  className="pl-8 h-8 w-52 text-xs"
                  placeholder="Filter user, action, or details..."
                  value={auditSearch}
                  onChange={(e) => {
                    const nextQ = e.target.value;
                    setAuditSearch(nextQ);
                    void loadAuditLogs(1, auditPageSize, nextQ);
                  }}
                />
              </div>
              <Button size="sm" variant="outline" onClick={() => void loadAuditLogs()}>
                <ArrowsClockwise className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Refresh</span>
              </Button>
            </div>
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
                {auditLogs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-8 text-xs text-[var(--text-muted)]">
                      No matching audit entries found.
                    </TableCell>
                  </TableRow>
                ) : (
                  auditLogs.map((log) => (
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
                  ))
                )}
              </TableBody>
            </Table>
            <PaginationBar
              page={auditPage}
              totalItems={auditTotal}
              pageSize={auditPageSize}
              onPageChange={(next) => void loadAuditLogs(next, auditPageSize, auditSearch)}
              onPageSizeChange={(nextSize) => {
                setAuditPageSize(nextSize);
                void loadAuditLogs(1, nextSize, auditSearch);
              }}
            />
          </CardContent>
        </Card>
      )}

      {/* Add User Dialog */}
      <Dialog
        open={userModalOpen}
        onOpenChange={setUserModalOpen}
        labelledBy="add-user-title"
        maxWidthClassName="max-w-lg"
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
            <TenantAssignmentPicker
              userRole={newRole}
              accessScope={newAccessScope}
              onAccessScopeChange={setNewAccessScope}
              assigned={newUserAssigned}
              onAssignedChange={setNewUserAssigned}
              defaultGrantRole={newRole === 'viewer' ? 'viewer' : 'accountant'}
            />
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
          <DialogBody className="space-y-3">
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
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={resetMustChange}
                onChange={(e) => setResetMustChange(e.target.checked)}
                className="rounded border-[var(--border-strong)]"
              />
              <span>Require user to change password on next sign-in</span>
            </label>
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

      {/* Edit User Dialog */}
      <Dialog
        open={Boolean(editUser)}
        onOpenChange={(open) => {
          if (!open) setEditUser(null);
        }}
        labelledBy="edit-user-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="edit-user-title"
          title={editUser ? `Edit User: @${editUser.username}` : 'Edit User'}
          onClose={() => setEditUser(null)}
        />
        <form onSubmit={handleSaveEditUser}>
          <DialogBody className="space-y-3.5">
            <div>
              <Label htmlFor="eu-name">Full Name *</Label>
              <Input
                id="eu-name"
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="eu-role">Global Role</Label>
              <Select
                id="eu-role"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
              >
                <option value="accountant">Accountant (Invoices, Tax &amp; Banking)</option>
                <option value="viewer">Viewer (Read-Only Reports)</option>
                <option value="admin">Administrator (Full Access to All Tenants)</option>
              </Select>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 px-3 py-2.5">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Account Active
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Disabled users cannot sign in and lose active sessions
                </div>
              </div>
              <Switch
                aria-label="Account active"
                checked={editIsActive}
                onCheckedChange={setEditIsActive}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={editMustChangePw}
                onChange={(e) => setEditMustChangePw(e.target.checked)}
                className="rounded border-[var(--border-strong)]"
              />
              <span>Require password change on next sign-in</span>
            </label>
            <TenantAssignmentPicker
              userRole={editRole}
              accessScope={editAccessScope}
              onAccessScopeChange={setEditAccessScope}
              assigned={editUserAssigned}
              onAssignedChange={setEditUserAssigned}
              defaultGrantRole={editRole === 'viewer' ? 'viewer' : 'accountant'}
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUser(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Per-User Tenant Access Dialog */}
      <Dialog
        open={Boolean(accessUser)}
        onOpenChange={(open) => {
          if (!open) setAccessUser(null);
        }}
        labelledBy="user-access-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="user-access-title"
          title={accessUser ? `Tenant Access: @${accessUser.username}` : 'Tenant Access'}
          subtitle="Assign which business entities this operator can view or manage"
          onClose={() => setAccessUser(null)}
        />
        <form onSubmit={handleSaveUserAccess}>
          <DialogBody className="space-y-3">
            {loadingAccess ? (
              <div className="py-6 text-center text-xs text-[var(--text-secondary)]">
                Loading business assignments...
              </div>
            ) : (
              <TenantAssignmentPicker
                userRole={accessUser?.role ?? 'accountant'}
                accessScope={accessModalScope}
                onAccessScopeChange={setAccessModalScope}
                assigned={accessAssigned}
                onAssignedChange={setAccessAssigned}
                defaultGrantRole={accessUser?.role === 'viewer' ? 'viewer' : 'accountant'}
              />
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccessUser(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={loadingAccess}>
              Save Tenant Access
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Delete User Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteUser)}
        onOpenChange={(open) => {
          if (!open) setDeleteUser(null);
        }}
        labelledBy="delete-user-title"
        maxWidthClassName="max-w-sm"
      >
        <DialogHeader
          titleId="delete-user-title"
          title={deleteUser ? `Delete User @${deleteUser.username}?` : 'Delete User'}
          onClose={() => setDeleteUser(null)}
        />
        <DialogBody className="text-xs text-[var(--text-secondary)] space-y-2">
          <p>
            This permanently deletes <strong>{deleteUser?.fullName}</strong> (
            <code className="font-mono">@{deleteUser?.username}</code>), revokes their sessions and
            biometric credentials, and removes their tenant assignments. Audit trail entries remain
            intact.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => setDeleteUser(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void handleConfirmDeleteUser()}>
            <Trash className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Delete User</span>
          </Button>
        </DialogFooter>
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
