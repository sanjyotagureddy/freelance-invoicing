import React, { useMemo, useState } from 'react';
import {
  Buildings,
  Key,
  MagnifyingGlass,
  PencilSimple,
  Power,
  ShieldCheck,
  SignOut,
  Trash,
  UserPlus,
} from '@phosphor-icons/react';
import type {
  UserAccessScope,
  UserDTO,
  UserRole,
  UserTenantAssignmentDTO,
} from '../../../shared/types';
import { apiRequest } from '../../api';
import {
  TenantAssignmentPicker,
  type AssignedTenantItem,
} from '../../components/TenantAssignmentPicker';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../../components/ui/dialog';
import { Input, Label, Select, Switch } from '../../components/ui/input';
import {
  PaginationBar,
  SortableTableHead,
  sortTableRows,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { useToast } from '../../lib/toast';

interface UsersManagementSectionProps {
  currentUser: UserDTO;
  users: UserDTO[];
  onReload: () => Promise<void>;
}

export const UsersManagementSection: React.FC<UsersManagementSectionProps> = ({
  currentUser,
  users,
  onReload,
}) => {
  const { notify } = useToast();

  // Filters, sorting, pagination
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [sortBy, setSortBy] = useState<'username' | 'role' | 'lastLoginAt'>('username');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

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
      await onReload();
    } catch (err: any) {
      notify({ type: 'error', title: 'Creation Failed', description: err.message });
    }
  };

  const handleToggleUser = async (u: UserDTO) => {
    const nextActive = !u.isActive;
    try {
      await apiRequest(`/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: nextActive }),
      });
      notify({
        type: 'info',
        title: nextActive ? 'User Activated' : 'User Deactivated',
        description: u.username,
        action: {
          label: 'Undo',
          onClick: async () => {
            await apiRequest(`/users/${u.id}`, {
              method: 'PUT',
              body: JSON.stringify({ isActive: !nextActive }),
            });
            await onReload();
          },
        },
      });
      await onReload();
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
      await onReload();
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
      await onReload();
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
      await onReload();
    } catch (err: any) {
      notify({ type: 'error', title: 'Save Failed', description: err.message });
    }
  };

  const handleRevokeSessions = async (u: UserDTO) => {
    try {
      const res = await apiRequest<{ revokedCount: number }>(`/users/${u.id}/revoke-sessions`, {
        method: 'POST',
      });
      notify({
        type: 'info',
        title: 'Sessions Revoked',
        description: `Cleared ${res.revokedCount} active session(s) for ${u.username}.`,
      });
      await onReload();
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
      await onReload();
    } catch (err: any) {
      notify({ type: 'error', title: 'Delete Failed', description: err.message });
    }
  };

  const toggleSort = (key: 'username' | 'role' | 'lastLoginAt') => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const filteredUsers = useMemo(() => {
    const filtered = users.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (userStatusFilter === 'active' && !u.isActive) return false;
      if (userStatusFilter === 'disabled' && u.isActive) return false;
      if (userSearch.trim()) {
        const q = userSearch.trim().toLowerCase();
        return u.username.toLowerCase().includes(q) || u.fullName.toLowerCase().includes(q);
      }
      return true;
    });
    return sortTableRows(filtered, sortBy, sortDir, (u, key) => u[key] ?? '');
  }, [users, userRoleFilter, userStatusFilter, userSearch, sortBy, sortDir]);

  const pagedUsers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, page, pageSize]);

  const adminCount = users.filter((u) => u.role === 'admin' && u.isActive).length;
  const operatorCount = users.filter((u) => u.role !== 'admin' && u.isActive).length;
  const disabledCount = users.filter((u) => !u.isActive).length;

  return (
    <>
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Total Accounts
            </div>
            <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
              {users.length}
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Active Admins
            </div>
            <div className="text-xl font-bold text-[var(--accent-primary)] mt-0.5 tabular-nums">
              {adminCount}
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Accountants / Viewers
            </div>
            <div className="text-xl font-bold text-[var(--status-success)] mt-0.5 tabular-nums">
              {operatorCount}
            </div>
          </Card>
          <Card className="p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
                Manage roles, tenant access assignments, passwords, active sessions, and account
                status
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
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Select
                aria-label="Filter users by role"
                className="h-8 py-1 w-32 text-xs"
                value={userRoleFilter}
                onChange={(e) => {
                  setUserRoleFilter(e.target.value as 'all' | UserRole);
                  setPage(1);
                }}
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
                onChange={(e) => {
                  setUserStatusFilter(e.target.value as 'all' | 'active' | 'disabled');
                  setPage(1);
                }}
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
                  <SortableTableHead
                    label="User"
                    active={sortBy === 'username'}
                    direction={sortDir}
                    onClick={() => toggleSort('username')}
                  />
                  <SortableTableHead
                    label="Role"
                    active={sortBy === 'role'}
                    direction={sortDir}
                    onClick={() => toggleSort('role')}
                  />
                  <TableHead>Access &amp; Security</TableHead>
                  <TableHead>Status</TableHead>
                  <SortableTableHead
                    label="Last Login"
                    active={sortBy === 'lastLoginAt'}
                    direction={sortDir}
                    onClick={() => toggleSort('lastLoginAt')}
                  />
                  <TableHead className="text-right">Actions</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {pagedUsers.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center py-8 text-xs text-[var(--text-muted)]"
                    >
                      No user accounts match the current search or filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  pagedUsers.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    const isLastActiveAdmin = u.role === 'admin' && u.isActive && adminCount <= 1;
                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {u.fullName}
                            </span>
                            {isSelf && <Badge variant="info">You</Badge>}
                          </div>
                          <div className="font-mono text-xs text-[var(--text-secondary)]">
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
                            {u.mustChangePassword && <Badge variant="amber">Pw Change Due</Badge>}
                          </div>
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
                                u.isActive ? `Deactivate ${u.username}` : `Activate ${u.username}`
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
            {filteredUsers.length > pageSize && (
              <PaginationBar
                page={page}
                totalItems={filteredUsers.length}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={(n) => {
                  setPageSize(n);
                  setPage(1);
                }}
              />
            )}
          </CardContent>
        </Card>
      </div>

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
                <div className="text-xs text-[var(--text-secondary)]">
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
    </>
  );
};
