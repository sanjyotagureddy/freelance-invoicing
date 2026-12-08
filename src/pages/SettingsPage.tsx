import React, { useEffect, useId, useState } from 'react';
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable } from '@simplewebauthn/browser';
import { Clock, Fingerprint, HardDrive, Info, Palette, Users } from '@phosphor-icons/react';
import type { LegalDocId } from '../../shared/legal';
import type { AppSettingsDTO, AuditChainStatusDTO, UserDTO } from '../../shared/types';
import { apiRequest } from '../api';
import { LegalModal } from '../components/LegalModal';
import { Alert } from '../components/ui/alert';
import { TabsList, TabsPanel } from '../components/ui/tabs';
import { useToast } from '../lib/toast';
import { AboutLegalSection } from './settings/AboutLegalSection';
import { AuditTrailSection, type AuditRow } from './settings/AuditTrailSection';
import { BackupPreferencesSection } from './settings/BackupPreferencesSection';
import { BiometricsSection, type PasskeyItem } from './settings/BiometricsSection';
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
    'display' | 'backup' | 'biometrics' | 'users' | 'audit' | 'about'
  >('display');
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
    if (!isAdmin) return;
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
    void loadAdminData();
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

  const tabItems = [
    {
      id: 'display' as const,
      label: 'Display Preferences',
      icon: <Palette className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      id: 'backup' as const,
      label: 'Auto-Backup Preferences',
      icon: <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      id: 'biometrics' as const,
      label: 'PIN, Auto-Lock & Biometrics',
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
        baseId={tabsId}
        ariaLabel="Settings Categories"
        value={subTab}
        onChange={setSubTab}
        items={tabItems}
      />

      {subTab === 'display' && (
        <TabsPanel baseId={tabsId} id="display">
          <DisplayPreferencesSection />
        </TabsPanel>
      )}

      {subTab === 'backup' && (
        <TabsPanel baseId={tabsId} id="backup">
          <BackupPreferencesSection
            isAdmin={isAdmin}
            settings={settings}
            onSettingsUpdated={onSettingsUpdated}
          />
        </TabsPanel>
      )}

      {subTab === 'biometrics' && (
        <TabsPanel baseId={tabsId} id="biometrics">
          <BiometricsSection
            currentUser={currentUser}
            hwSupported={hwSupported}
            passkeys={passkeys}
            onReload={loadBiometrics}
            settings={settings}
            onUserUpdated={onUserUpdated}
            onSettingsUpdated={onSettingsUpdated}
          />
        </TabsPanel>
      )}

      {subTab === 'about' && (
        <TabsPanel baseId={tabsId} id="about">
          <AboutLegalSection onOpenLegalDoc={setLegalDoc} />
        </TabsPanel>
      )}

      {subTab === 'users' && isAdmin && (
        <TabsPanel baseId={tabsId} id="users">
          <UsersManagementSection
            currentUser={currentUser}
            users={users}
            onReload={loadAdminData}
          />
        </TabsPanel>
      )}

      {subTab === 'audit' && isAdmin && (
        <TabsPanel baseId={tabsId} id="audit">
          <AuditTrailSection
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
        </TabsPanel>
      )}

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
