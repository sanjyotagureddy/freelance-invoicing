import React, { useEffect, useMemo, useState } from 'react';
import {
  Buildings,
  Check,
  GlobeHemisphereEast,
  LockKey,
  MagnifyingGlass,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import type {
  BusinessSearchHitDTO,
  UserAccessScope,
  UserRole,
} from '../../shared/types';
import { apiRequest } from '../api';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input, Label, Select } from './ui/input';

export interface AssignedTenantItem {
  businessId: number;
  businessName: string;
  role: 'viewer' | 'accountant';
}

interface TenantAssignmentPickerProps {
  userRole: UserRole;
  accessScope: UserAccessScope;
  onAccessScopeChange: (scope: UserAccessScope) => void;
  assigned: AssignedTenantItem[];
  onAssignedChange: (next: AssignedTenantItem[]) => void;
  defaultGrantRole?: 'viewer' | 'accountant';
  disabled?: boolean;
}

export const TenantAssignmentPicker: React.FC<TenantAssignmentPickerProps> = ({
  userRole,
  accessScope,
  onAccessScopeChange,
  assigned,
  onAssignedChange,
  defaultGrantRole = 'accountant',
  disabled = false,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<BusinessSearchHitDTO[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (userRole === 'admin' || accessScope !== 'SELECTED') return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      const q = encodeURIComponent(searchTerm.trim());
      void apiRequest<{ businesses: BusinessSearchHitDTO[]; total: number }>(
        `/businesses/search?q=${q}&limit=20`
      )
        .then((res) => {
          if (!cancelled) {
            setResults(res.businesses);
            setTotalMatches(res.total);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setTotalMatches(0);
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userRole, accessScope, searchTerm]);

  const assignedMap = useMemo(() => {
    const map = new Map<number, AssignedTenantItem>();
    for (const item of assigned) {
      map.set(item.businessId, item);
    }
    return map;
  }, [assigned]);

  const grantRole = userRole === 'viewer' ? 'viewer' : defaultGrantRole;

  if (userRole === 'admin') {
    return (
      <div className="text-[11px] text-[var(--text-secondary)] rounded-lg bg-[var(--bg-surface-muted)]/60 px-3 py-2.5 border border-[var(--border-default)]">
        Administrators automatically have full access to all current and future business tenants.
      </div>
    );
  }

  const handleAssign = (biz: BusinessSearchHitDTO, role: 'viewer' | 'accountant') => {
    const existing = assignedMap.get(biz.id);
    if (existing) {
      onAssignedChange(
        assigned.map((item) =>
          item.businessId === biz.id ? { ...item, role } : item
        )
      );
      return;
    }
    onAssignedChange([
      ...assigned,
      { businessId: biz.id, businessName: biz.name, role },
    ]);
  };

  const handleRoleUpdate = (businessId: number, role: 'viewer' | 'accountant') => {
    onAssignedChange(
      assigned.map((item) =>
        item.businessId === businessId ? { ...item, role } : item
      )
    );
  };

  const handleRemove = (businessId: number) => {
    onAssignedChange(assigned.filter((item) => item.businessId !== businessId));
  };

  return (
    <div className="space-y-3 pt-2 border-t border-[var(--border-default)]">
      <div className="space-y-1.5">
        <Label className="mb-0 text-xs font-semibold text-[var(--text-primary)]">
          Tenant Access Scope
        </Label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAccessScopeChange('SELECTED')}
            className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
              accessScope === 'SELECTED'
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/50 text-[var(--text-primary)]'
                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <LockKey
              className={`h-4 w-4 shrink-0 mt-0.5 ${
                accessScope === 'SELECTED'
                  ? 'text-[var(--accent-primary)]'
                  : 'text-[var(--text-muted)]'
              }`}
              weight="duotone"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold leading-tight">Selected Tenants</div>
              <div className="text-[10px] text-[var(--text-muted)] leading-snug mt-0.5">
                Restrict to chosen entities
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onAccessScopeChange('ALL')}
            className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
              accessScope === 'ALL'
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/50 text-[var(--text-primary)]'
                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <GlobeHemisphereEast
              className={`h-4 w-4 shrink-0 mt-0.5 ${
                accessScope === 'ALL'
                  ? 'text-[var(--accent-primary)]'
                  : 'text-[var(--text-muted)]'
              }`}
              weight="duotone"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold leading-tight">All Tenants</div>
              <div className="text-[10px] text-[var(--text-muted)] leading-snug mt-0.5">
                Current &amp; future entities
              </div>
            </div>
          </button>
        </div>
      </div>

      {accessScope === 'ALL' ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-[11px] text-emerald-900">
          This user has <strong className="uppercase">{userRole}</strong> access across{' '}
          <strong>all existing and newly created businesses</strong> without needing per-tenant
          assignments.
        </div>
      ) : (
        <div className="space-y-3">
          {/* Search-to-add box */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Find &amp; Add Tenant Business
              </span>
              <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                {searching
                  ? 'Searching...'
                  : `Showing ${results.length} of ${totalMatches.toLocaleString('en-IN')}`}
              </span>
            </div>
            <div className="relative">
              <MagnifyingGlass
                className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                aria-label="Search tenant businesses by name, PAN, or state"
                className="pl-8 h-8 text-xs"
                placeholder="Search by business name, legal name, PAN, or state..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                disabled={disabled}
              />
            </div>

            {results.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-default)] px-3 py-3 text-center text-[11px] text-[var(--text-muted)]">
                {searching
                  ? 'Searching active business entities...'
                  : searchTerm.trim()
                    ? 'No matching business entities found.'
                    : 'No active business entities available.'}
              </div>
            ) : (
              <div className="max-h-36 overflow-y-auto divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {results.map((biz) => {
                  const existing = assignedMap.get(biz.id);
                  return (
                    <div
                      key={biz.id}
                      className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {biz.name}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] truncate">
                          {biz.state_name}
                          {biz.pan ? ` • PAN ${biz.pan}` : ''}
                        </div>
                      </div>
                      {existing ? (
                        <Badge variant="success" className="shrink-0 text-[10px]">
                          <Check className="h-3 w-3 mr-0.5" aria-hidden="true" />
                          {existing.role === 'accountant' ? 'Accountant' : 'Viewer'}
                        </Badge>
                      ) : (
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant={grantRole === 'viewer' ? 'secondary' : 'outline'}
                            className="h-6 px-2 text-[10px]"
                            onClick={() => handleAssign(biz, 'viewer')}
                            disabled={disabled}
                          >
                            <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>Viewer</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={grantRole === 'accountant' ? 'secondary' : 'outline'}
                            className="h-6 px-2 text-[10px]"
                            onClick={() => handleAssign(biz, 'accountant')}
                            disabled={disabled}
                          >
                            <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>Accountant</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Assigned tenants list */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                <Buildings className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>Assigned Tenants ({assigned.length})</span>
              </div>
              {assigned.length > 0 && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onAssignedChange([])}
                  className="text-[11px] font-medium text-rose-600 hover:underline disabled:opacity-50"
                >
                  Clear All
                </button>
              )}
            </div>

            {assigned.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-default)] px-3 py-2.5 text-[11px] text-[var(--text-muted)]">
                No tenants assigned yet. Add entities from search results above.
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {assigned.map((item) => (
                  <div
                    key={item.businessId}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {item.businessName}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Select
                        aria-label={`Tenant role for ${item.businessName}`}
                        className="w-32 h-7 py-0.5 text-xs"
                        value={item.role}
                        disabled={disabled}
                        onChange={(e) =>
                          handleRoleUpdate(
                            item.businessId,
                            e.target.value as 'viewer' | 'accountant'
                          )
                        }
                      >
                        <option value="viewer">Viewer</option>
                        <option value="accountant">Accountant</option>
                      </Select>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-[var(--text-muted)] hover:text-rose-600"
                        onClick={() => handleRemove(item.businessId)}
                        disabled={disabled}
                        title={`Remove ${item.businessName}`}
                        aria-label={`Remove ${item.businessName}`}
                      >
                        <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
