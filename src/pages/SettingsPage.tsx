import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  FolderOpen,
  HardDrive,
  Key,
  Power,
  ShieldCheck,
  UserPlus,
  Users,
} from '@phosphor-icons/react';
import type { AppSettingsDTO, UserDTO, UserRole } from '../../shared/types';
import { apiRequest } from '../api';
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
  const [subTab, setSubTab] = useState<'backup' | 'users' | 'audit'>('backup');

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

  // Password reset modal
  const [resetUser, setResetUser] = useState<UserDTO | null>(null);
  const [resetPass, setResetPass] = useState('');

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
        }),
      });
      notify({ type: 'success', title: 'User Created', description: newUsername });
      setUserModalOpen(false);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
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
              <Label htmlFor="nu-pass">Password (min 6 chars) *</Label>
              <Input
                id="nu-pass"
                type="password"
                minLength={6}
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
              <Label htmlFor="rp-pass">New Password (min 6 chars) *</Label>
              <Input
                id="rp-pass"
                type="password"
                minLength={6}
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
    </div>
  );
};
