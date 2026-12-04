import React, { useEffect, useState } from 'react';
import { FolderOpen, History, KeyRound, Power, Save, Shield, UserPlus } from 'lucide-react';
import type { AppSettingsDTO, UserDTO, UserRole } from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from '../lib/toast';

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
      const chosen = window.prompt('Enter backup folder path:', draft.backupDirectory);
      if (chosen) {
        setDraft((prev) => ({
          ...prev,
          backupDirectory: chosen,
          backupFolderConfigured: true,
        }));
      }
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Settings, Users &amp; Security
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure auto-backup schedule, manage local operator accounts, and inspect audit logs
          </p>
        </div>
      </div>

      {adminLoadError && (
        <div className="alert alert-error flex items-center justify-between gap-3">
          <span>{adminLoadError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void loadAdminData()}>
            Retry
          </button>
        </div>
      )}

      {!isAdmin && (
        <div className="alert alert-warning">
          Signed in as <strong>{currentUser.role.toUpperCase()}</strong>. Settings and user
          management require Administrator privileges.
        </div>
      )}

      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          className={`btn btn-sm ${subTab === 'backup' ? 'btn-primary' : ''}`}
          onClick={() => setSubTab('backup')}
        >
          Auto-Backup Preferences
        </button>
        {isAdmin && (
          <>
            <button
              type="button"
              className={`btn btn-sm ${subTab === 'users' ? 'btn-primary' : ''}`}
              onClick={() => setSubTab('users')}
            >
              Users &amp; Roles
            </button>
            <button
              type="button"
              className={`btn btn-sm ${subTab === 'audit' ? 'btn-primary' : ''}`}
              onClick={() => setSubTab('audit')}
            >
              Security &amp; Audit Trail
            </button>
          </>
        )}
      </div>

      {subTab === 'backup' && (
        <form onSubmit={handleSaveSettings} className="card max-w-2xl mb-0 space-y-4">
          <div className="card-header mb-0">
            <h2 className="card-title">Automatic Backup Configuration</h2>
          </div>

          <div className="field">
            <label>Backup Storage Directory</label>
            <div className="flex gap-2">
              <input
                className="flex-1 font-mono text-xs"
                disabled={!isAdmin}
                value={draft.backupDirectory}
                onChange={(e) => setDraft({ ...draft, backupDirectory: e.target.value })}
              />
              {isAdmin && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleBrowseBackupDir()}
                >
                  <FolderOpen className="h-4 w-4" /> Browse
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between border border-slate-200 rounded-lg p-3">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Enable Automatic Local Backups
              </div>
              <div className="text-xs text-slate-500">
                Creates verified SQLite snapshots automatically on schedule
              </div>
            </div>
            <input
              type="checkbox"
              className="h-4 w-4"
              disabled={!isAdmin}
              checked={draft.autoBackupEnabled}
              onChange={(e) => setDraft({ ...draft, autoBackupEnabled: e.target.checked })}
            />
          </div>

          <div className="flex items-center justify-between border border-slate-200 rounded-lg p-3">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Include Encrypted Bank Master Key
              </div>
              <div className="text-xs text-slate-500">
                Copies <code className="font-mono">master.key.bak</code> for cross-PC disaster recovery
              </div>
            </div>
            <input
              type="checkbox"
              className="h-4 w-4"
              disabled={!isAdmin}
              checked={draft.includeKeyInBackup}
              onChange={(e) => setDraft({ ...draft, includeKeyInBackup: e.target.checked })}
            />
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Auto-Backup Frequency</label>
              <select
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
              </select>
            </div>
            <div className="field">
              <label>Automatic Backups Retention Count</label>
              <input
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
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          )}
        </form>
      )}

      {subTab === 'users' && isAdmin && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <div className="text-sm font-semibold flex items-center gap-2 text-slate-800">
              <Shield className="h-4 w-4 text-blue-700" /> Local Operator &amp; Admin Accounts
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setUserModalOpen(true)}
            >
              <UserPlus className="h-4 w-4" /> Add Local User
            </button>
          </div>

          <div className="card p-0 overflow-hidden mb-0">
            <div className="table-wrap border-0">
              <table>
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Full Name</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last Login</th>
                    <th className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="font-mono text-xs font-semibold">{u.username}</td>
                      <td>{u.fullName}</td>
                      <td>
                        <span
                          className={`badge ${
                            u.role === 'admin'
                              ? 'badge-blue'
                              : u.role === 'accountant'
                                ? 'badge-green'
                                : 'badge-gray'
                          }`}
                        >
                          {u.role.toUpperCase()}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${u.isActive ? 'badge-green' : 'badge-red'}`}>
                          {u.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="text-xs text-slate-500">
                        {u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}
                      </td>
                      <td className="num">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              setResetUser(u);
                              setResetPass('');
                            }}
                          >
                            <KeyRound className="h-3.5 w-3.5" /> Reset Password
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void handleToggleUser(u)}
                            title={u.isActive ? 'Deactivate user' : 'Activate user'}
                          >
                            <Power className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'audit' && isAdmin && (
        <div className="card mb-0">
          <div className="card-header">
            <h2 className="card-title flex items-center gap-2">
              <History className="h-4 w-4 text-blue-700" /> System &amp; Tax Audit Trail
            </h2>
            <button type="button" className="btn btn-sm" onClick={() => void loadAdminData()}>
              Refresh
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>User</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Reason / Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="text-xs text-slate-500 whitespace-nowrap">
                      {log.created_at.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="text-xs font-semibold">{log.changed_by}</td>
                    <td>
                      <span className="badge badge-blue">{log.action}</span>
                    </td>
                    <td className="text-xs">
                      {log.entity_type}
                      {log.entity_id ? ` #${log.entity_id}` : ''}
                    </td>
                    <td className="text-[11px] font-mono text-slate-600 max-w-md truncate">
                      {log.reason || log.new_values_json || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add User Modal */}
      {userModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md">
            <div className="card-header">
              <h3 className="card-title">Create Local User Account</h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setUserModalOpen(false)}
              >
                Close
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="space-y-3">
              <div className="field">
                <label>Username *</label>
                <input
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Full Name *</label>
                <input
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Password (min 6 chars) *</label>
                <input
                  type="password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                >
                  <option value="accountant">Accountant (Invoices, Tax &amp; Banking)</option>
                  <option value="viewer">Viewer (Read-Only Reports)</option>
                  <option value="admin">Administrator (Full Control)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn" onClick={() => setUserModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetUser && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-sm">
            <div className="card-header">
              <h3 className="card-title">Reset Password: {resetUser.username}</h3>
              <button type="button" className="btn btn-sm" onClick={() => setResetUser(null)}>
                Close
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="space-y-3">
              <div className="field">
                <label>New Password (min 6 chars) *</label>
                <input
                  type="password"
                  minLength={6}
                  value={resetPass}
                  onChange={(e) => setResetPass(e.target.value)}
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn" onClick={() => setResetUser(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
