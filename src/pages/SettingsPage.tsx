import React, { useEffect, useId, useState } from 'react';
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable } from '@simplewebauthn/browser';
import {
  Clock,
  Fingerprint,
  HardDrive,
  Info,
  Palette,
  UserCircle,
  Users,
} from '@phosphor-icons/react';
import type { LegalDocId } from '../../shared/legal';
import type { AppSettingsDTO, AuditChainStatusDTO, UserDTO } from '../../shared/types';
import { apiRequest } from '../api';
import { LegalModal } from '../components/LegalModal';
import { Alert } from '../components/ui/alert';
import { useToast } from '../lib/toast';
import { AboutLegalSection } from './settings/AboutLegalSection';
import { AuditTrailSection, type AuditRow } from './settings/AuditTrailSection';
import { BackupPreferencesSection } from './settings/BackupPreferencesSection';
import { BiometricsSection, type PasskeyItem } from './settings/BiometricsSection';
import { ProfileSection } from './settings/ProfileSection';
import { UsersManagementSection } from './settings/UsersManagementSection';
import { DisplayPreferencesSection } from './settings/DisplayPreferencesSection';

interface Props {
  currentUser: UserDTO;
  settings: AppSettingsDTO;
  onSettingsUpdated: (next: AppSettingsDTO) => void;
  onUserUpdated?: (next: UserDTO) => void;
}

export const SettingsPage: React.FC<Props> = ({
  currentUser,
  settings,
  onSettingsUpdated,
  onUserUpdated,
}) => {
  const { notify } = useToast();
  const tabsId = useId();
  const isAdmin = currentUser.role === 'admin';
  const [subTab, setSubTab] = useState<
    'profile' | 'display' | 'backup' | 'biometrics' | 'users' | 'audit' | 'about'
  >('profile');
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);

  const [hwSupported, setHwSupported] = useState(false);
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);

  const [users, setUsers] = useState<UserDTO[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(15);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditChainStatus, setAuditChainStatus] = useState<AuditChainStatusDTO | null>(null);
  const [adminLoadError, setAdminLoadError] = useState<string | null>(null);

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
    try {
      const res = await apiRequest<{
        logs: AuditRow[];
        total: number;
        page: number;
        pageSize: number;
        chainStatus?: AuditChainStatusDTO;
      }>(buildAuditQuery(nextPage, nextPageSize, nextSearch));
      setAuditLogs(res.logs);
      setAuditTotal(res.total);
      setAuditPage(res.page);
      setAuditChainStatus(res.chainStatus ?? null);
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
      apiRequest<{
        logs: AuditRow[];
        total: number;
        page: number;
        chainStatus?: AuditChainStatusDTO;
      }>(buildAuditQuery(auditPage, auditPageSize, auditSearch)),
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
      setAuditChainStatus(aRes.value.chainStatus ?? null);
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
    if (isAdmin) {
      void loadAdminData();
    } else {
      void loadAuditLogs();
    }
  }, [isAdmin]);

  const loadBiometrics = async () => {
    try {
      if (browserSupportsWebAuthn()) {
        setHwSupported(await platformAuthenticatorIsAvailable());
      } else {
        setHwSupported(false);
      }
      const res = await apiRequest<{ credentials: PasskeyItem[] }>('/auth/webauthn/credentials');
      setPasskeys(res.credentials);
    } catch {
      // Ignore quietly when biometrics endpoint unavailable
    }
  };

  useEffect(() => {
    void loadBiometrics();
  }, [currentUser.id]);

  const settingsGroups: Array<{
    group: string;
    items: Array<{
      id: typeof subTab;
      label: string;
      icon: React.ReactNode;
      badge?: number;
    }>;
  }> = [
    {
      group: 'Account',
      items: [
        {
          id: 'profile',
          label: 'Profile & Picture',
          icon: <UserCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
    {
      group: 'Preferences',
      items: [
        {
          id: 'display',
          label: 'Display & Theme',
          icon: <Palette className="h-4 w-4 shrink-0" aria-hidden="true" />,
        },
        {
          id: 'backup',
          label: 'Auto-Backup',
          icon: <HardDrive className="h-4 w-4 shrink-0" aria-hidden="true" />,
        },
      ],
    },
    {
      group: 'Security & Access',
      items: [
        {
          id: 'biometrics',
          label: 'PIN, Lock & Biometrics',
          icon: <Fingerprint className="h-4 w-4 shrink-0" aria-hidden="true" />,
          badge: passkeys.length,
        },
        ...(isAdmin
          ? [
              {
                id: 'users' as const,
                label: 'Users & Roles',
                icon: <Users className="h-4 w-4 shrink-0" aria-hidden="true" />,
                badge: users.length,
              },
            ]
          : []),
        {
          id: 'audit' as const,
          label: 'Audit Trail',
          icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
          badge: auditTotal || auditLogs.length,
        },
      ],
    },
    {
      group: 'System',
      items: [
        {
          id: 'about',
          label: 'About & Legal',
          icon: <Info className="h-4 w-4 shrink-0" aria-hidden="true" />,
        },
      ],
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <nav
          aria-label="Settings Categories"
          className="lg:col-span-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 space-y-4"
        >
          {settingsGroups.map((group) => (
            <div key={group.group} className="space-y-1">
              <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {group.group}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = subTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setSubTab(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                        active
                          ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {item.icon}
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="rounded-full bg-[var(--bg-surface-muted)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div id={tabsId} className="lg:col-span-9 min-w-0">
          <div key={subTab} className="animate-tab-in">
            {subTab === 'profile' && (
              <ProfileSection
                currentUser={currentUser}
                onUserUpdated={(next) => onUserUpdated?.(next)}
              />
            )}

            {subTab === 'display' && <DisplayPreferencesSection />}

            {subTab === 'backup' && (
              <BackupPreferencesSection
                isAdmin={isAdmin}
                settings={settings}
                onSettingsUpdated={onSettingsUpdated}
              />
            )}

            {subTab === 'biometrics' && (
              <BiometricsSection
                currentUser={currentUser}
                hwSupported={hwSupported}
                passkeys={passkeys}
                onReload={loadBiometrics}
                settings={settings}
                onUserUpdated={onUserUpdated}
                onSettingsUpdated={onSettingsUpdated}
              />
            )}

            {subTab === 'about' && <AboutLegalSection onOpenLegalDoc={setLegalDoc} />}

            {subTab === 'users' && isAdmin && (
              <UsersManagementSection
                currentUser={currentUser}
                users={users}
                onReload={loadAdminData}
              />
            )}

            {subTab === 'audit' && (
              <AuditTrailSection
                isAdmin={isAdmin}
                logs={auditLogs}
                total={auditTotal}
                page={auditPage}
                pageSize={auditPageSize}
                search={auditSearch}
                chainStatus={auditChainStatus}
                onSearchChange={(nextQ) => {
                  setAuditSearch(nextQ);
                  void loadAuditLogs(1, auditPageSize, nextQ);
                }}
                onPageChange={(next) => void loadAuditLogs(next, auditPageSize, auditSearch)}
                onPageSizeChange={(nextSize) => {
                  setAuditPageSize(nextSize);
                  void loadAuditLogs(1, nextSize, auditSearch);
                }}
                onRefresh={() => void loadAuditLogs()}
              />
            )}
          </div>
        </div>
      </div>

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
