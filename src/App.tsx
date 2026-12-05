import React, { useCallback, useEffect, useState } from 'react';
import {
  Bank,
  Buildings,
  CaretLeft,
  CaretRight,
  ChartBar,
  FileText,
  FolderOpen,
  GearSix,
  HardDrive,
  House,
  Moon,
  Percent,
  PlusCircle,
  Receipt,
  ShieldCheck,
  SignOut,
  Sun,
  Users,
} from '@phosphor-icons/react';
import type { LegalDocId } from '../shared/legal';
import {
  APP_NAME,
  STATUTORY_DISCLAIMER,
  type AppSettingsDTO,
  type BankAccountPublic,
  type Business,
  type Client,
  type GstConfiguration,
  type GstRate,
  type InvoiceTemplate,
  type ServiceItem,
  type TdsConfiguration,
  type TdsRule,
  type UserDTO,
  type UpdateCheckResultDTO,
} from '../shared/types';
import {
  apiRequest,
  getAuthToken,
  setAuthToken,
  setPdfPreviewHandler,
  setUnauthorizedHandler,
} from './api';
import { BankingTab } from './components/BankingTab';
import { GstTab } from './components/GstTab';
import { InvoiceDetailModal } from './components/InvoiceDetailModal';
import { InvoicesTab } from './components/InvoicesTab';
import { LegalModal } from './components/LegalModal';
import { PdfPreviewModal, type PdfPreviewItem } from './components/PdfPreviewModal';
import { ReportsTab } from './components/ReportsTab';
import { SetupTab } from './components/SetupTab';
import { TdsTab } from './components/TdsTab';
import { Alert } from './components/ui/alert';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { Input, Label } from './components/ui/input';
import { useTheme } from './lib/theme';
import { ToastProvider, useToast } from './lib/toast';
import { BackupPage } from './pages/BackupPage';
import { BusinessesPage } from './pages/BusinessesPage';
import { DashboardPage } from './pages/DashboardPage';
import { FirstRunSetupPage } from './pages/FirstRunSetupPage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';

type TabId =
  | 'dashboard'
  | 'invoices'
  | 'gst'
  | 'tds'
  | 'banking'
  | 'setup'
  | 'businesses'
  | 'reports'
  | 'backup'
  | 'settings';

interface NavGroup {
  label: string;
  items: Array<{
    id: TabId;
    label: string;
    icon: React.ComponentType<{ className?: string; weight?: 'regular' | 'duotone' }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operations',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: House },
      { id: 'invoices', label: 'Invoices & Engine', icon: FileText },
    ],
  },
  {
    label: 'Compliance & Treasury',
    items: [
      { id: 'gst', label: 'GST Config & Rates', icon: Percent },
      { id: 'tds', label: 'TDS & Form 16A', icon: Receipt },
      { id: 'banking', label: 'Bank Accounts', icon: Bank },
      { id: 'setup', label: 'Clients & Services', icon: Users },
      { id: 'reports', label: 'Reports & Exports', icon: ChartBar },
    ],
  },
  {
    label: 'Administration',
    items: [
      { id: 'businesses', label: 'Businesses (Tenants)', icon: Buildings },
      { id: 'backup', label: 'Backup & Data', icon: HardDrive },
      { id: 'settings', label: 'Settings & Users', icon: GearSix },
    ],
  },
];

function AppShell() {
  const { notify } = useToast();
  const { theme, toggleTheme } = useTheme();
  const [user, setUser] = useState<UserDTO | null>(null);
  const [booting, setBooting] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [hasExistingBusinesses, setHasExistingBusinesses] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [forceCurrentPw, setForceCurrentPw] = useState('');
  const [forceNewPw, setForceNewPw] = useState('');
  const [forceConfirmPw, setForceConfirmPw] = useState('');
  const [forcePwError, setForcePwError] = useState<string | null>(null);
  const [forcePwBusy, setForcePwBusy] = useState(false);

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<number | null>(null);
  const [settings, setSettings] = useState<AppSettingsDTO | null>(null);
  const [backupBannerDismissed, setBackupBannerDismissed] = useState(false);
  const [updateBanner, setUpdateBanner] = useState<UpdateCheckResultDTO | null>(() => {
    try {
      const saved = window.localStorage.getItem('lekhyra_update_available');
      if (!saved) return null;
      const parsed = JSON.parse(saved) as UpdateCheckResultDTO;
      return parsed.status === 'update_available' ? parsed : null;
    } catch {
      return null;
    }
  });

  // Scoped state for selected business
  const [gstConfig, setGstConfig] = useState<GstConfiguration | null>(null);
  const [gstRates, setGstRates] = useState<GstRate[]>([]);
  const [tdsConfig, setTdsConfig] = useState<TdsConfiguration | null>(null);
  const [tdsRules, setTdsRules] = useState<TdsRule[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountPublic[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [templates, setTemplates] = useState<InvoiceTemplate[]>([]);

  const [detailInvoiceId, setDetailInvoiceId] = useState<number | null>(null);
  const [invoiceRefreshKey, setInvoiceRefreshKey] = useState(0);
  const [reviseRequest, setReviseRequest] = useState<{ invoiceId: number; nonce: number } | null>(
    null
  );
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);
  const [pdfPreview, setPdfPreview] = useState<PdfPreviewItem | null>(null);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('lekhyra_sidebar_collapsed');
      if (saved !== null) return saved === '1';
      return window.innerWidth < 1120;
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('lekhyra_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const handleUpdateResult = (event: Event) => {
      const detail = (event as CustomEvent<UpdateCheckResultDTO | null>).detail;
      setUpdateBanner(detail?.status === 'update_available' ? detail : null);
    };
    window.addEventListener('lekhyra-update-result', handleUpdateResult);
    return () => window.removeEventListener('lekhyra-update-result', handleUpdateResult);
  }, []);

  const loadWorkspace = useCallback(async () => {
    const [bRes, sRes] = await Promise.allSettled([
      apiRequest<{ businesses: Business[] }>('/businesses'),
      apiRequest<{ settings: AppSettingsDTO }>('/settings'),
    ]);
    const failures: string[] = [];
    if (bRes.status === 'fulfilled') {
      setBusinesses(bRes.value.businesses);
      if (bRes.value.businesses.length > 0) {
        setSelectedBusinessId((prev) => {
          if (prev && bRes.value.businesses.some((b) => b.id === prev && b.is_active === 1)) {
            return prev;
          }
          const def = bRes.value.businesses.find((b) => b.is_default === 1 && b.is_active === 1);
          const firstActive = bRes.value.businesses.find((b) => b.is_active === 1);
          return def?.id ?? firstActive?.id ?? bRes.value.businesses[0].id;
        });
      }
    } else {
      failures.push(`Businesses (${bRes.reason?.message || 'failed'})`);
    }
    if (sRes.status === 'fulfilled') {
      setSettings(sRes.value.settings);
    } else {
      failures.push(`App Settings (${sRes.reason?.message || 'failed'})`);
    }
    setLoadErrors(failures);
  }, []);

  const loadBusinessContext = useCallback(
    async (bizId: number) => {
      const results = await Promise.allSettled([
        apiRequest<{ config: GstConfiguration | null }>(`/businesses/${bizId}/gst-config`),
        apiRequest<{ rates: GstRate[] }>(`/businesses/${bizId}/gst-rates`),
        apiRequest<{ config: TdsConfiguration | null }>(`/businesses/${bizId}/tds-config`),
        apiRequest<{ rules: TdsRule[] }>(`/businesses/${bizId}/tds-rules`),
        apiRequest<{ bankAccounts: BankAccountPublic[] }>(`/businesses/${bizId}/bank-accounts`),
        apiRequest<{ clients: Client[] }>(`/businesses/${bizId}/clients`),
        apiRequest<{ services: ServiceItem[] }>(`/businesses/${bizId}/services`),
        apiRequest<{ templates: InvoiceTemplate[] }>(`/businesses/${bizId}/templates`),
      ]);
      const [gc, gr, tc, tr, ba, cl, sv, tp] = results;
      const failures: string[] = [];

      if (gc.status === 'fulfilled') setGstConfig(gc.value.config);
      else failures.push(`GST Config (${gc.reason?.message || 'failed'})`);

      if (gr.status === 'fulfilled') setGstRates(gr.value.rates);
      else failures.push(`GST Rates (${gr.reason?.message || 'failed'})`);

      if (tc.status === 'fulfilled') setTdsConfig(tc.value.config);
      else failures.push(`TDS Config (${tc.reason?.message || 'failed'})`);

      if (tr.status === 'fulfilled') setTdsRules(tr.value.rules);
      else failures.push(`TDS Rules (${tr.reason?.message || 'failed'})`);

      if (ba.status === 'fulfilled') setBankAccounts(ba.value.bankAccounts);
      else failures.push(`Bank Accounts (${ba.reason?.message || 'failed'})`);

      if (cl.status === 'fulfilled') setClients(cl.value.clients);
      else failures.push(`Clients (${cl.reason?.message || 'failed'})`);

      if (sv.status === 'fulfilled') setServices(sv.value.services);
      else failures.push(`Services (${sv.reason?.message || 'failed'})`);

      if (tp.status === 'fulfilled') setTemplates(tp.value.templates);
      else failures.push(`Invoice Templates (${tp.reason?.message || 'failed'})`);

      setLoadErrors(failures);
      if (failures.length > 0) {
        notify({
          type: 'error',
          title: 'Partial Load Error',
          description: failures.join('; '),
        });
      }
    },
    [notify]
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setSettings(null);
    });
    setPdfPreviewHandler((next) => {
      setPdfPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return next;
      });
    });
    return () => {
      setUnauthorizedHandler(null);
      setPdfPreviewHandler(null);
    };
  }, []);

  const checkBootStatus = useCallback(async () => {
    setBooting(true);
    setBackendError(null);
    try {
      const status = await apiRequest<{ needsSetup: boolean; hasBusinesses: boolean }>(
        '/auth/setup-status'
      );
      setNeedsSetup(status.needsSetup);
      setHasExistingBusinesses(status.hasBusinesses);
      if (status.needsSetup) return;
      if (!getAuthToken()) return;
      try {
        const res = await apiRequest<{ user: UserDTO | null }>('/auth/session');
        if (res.user) {
          setUser(res.user);
          await loadWorkspace();
        }
      } catch {
        setAuthToken(null);
      }
    } catch (err) {
      setBackendError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the local backend API on port 3001.'
      );
    } finally {
      setBooting(false);
    }
  }, [loadWorkspace]);

  useEffect(() => {
    void checkBootStatus();
  }, [checkBootStatus]);

  useEffect(() => {
    if (user && selectedBusinessId) {
      void loadBusinessContext(selectedBusinessId);
    }
  }, [user, selectedBusinessId, loadBusinessContext]);

  const handleLogin = async (loggedIn: UserDTO) => {
    setUser(loggedIn);
    await loadWorkspace();
    setActiveTab('dashboard');
    notify({ type: 'success', title: `Welcome, ${loggedIn.fullName}` });
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setSettings(null);
  };

  const handleSwitchBusiness = async (bizId: number) => {
    setSelectedBusinessId(bizId);
    const b = businesses.find((x) => x.id === bizId);
    if (b) {
      notify({ type: 'info', title: 'Active Business Switched', description: b.name });
    }
  };

  const handleForcePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForcePwError(null);
    if (forceNewPw.length < 10) {
      setForcePwError('New password must be at least 10 characters.');
      return;
    }
    if (forceNewPw !== forceConfirmPw) {
      setForcePwError('New passwords do not match.');
      return;
    }
    setForcePwBusy(true);
    try {
      const res = await apiRequest<{ user: UserDTO }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: forceCurrentPw,
          newPassword: forceNewPw,
        }),
      });
      setUser(res.user);
      setForceCurrentPw('');
      setForceNewPw('');
      setForceConfirmPw('');
      notify({ type: 'success', title: 'Password Updated' });
    } catch (err) {
      setForcePwError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setForcePwBusy(false);
    }
  };

  const handleLoadSampleData = async () => {
    setLoadingDemo(true);
    try {
      await apiRequest('/demo/load', { method: 'POST' });
      await loadWorkspace();
      notify({
        type: 'success',
        title: 'Sample Data Loaded',
        description: 'Demo businesses, clients, GST rates, and TDS presets are ready.',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Unable to Load Sample Data',
        description: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setLoadingDemo(false);
    }
  };

  if (booting) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-[var(--text-secondary)] text-sm">
        <img src="/logo.png" alt={APP_NAME} className="h-12 w-12 rounded-xl shadow" />
        <span>Initializing local SQLite workspace...</span>
      </div>
    );
  }

  if (backendError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-canvas)]">
        <Card className="w-full max-w-md shadow-xl">
          <CardHeader>
            <CardTitle>Backend API Not Reachable</CardTitle>
            <CardDescription>
              The browser UI could not connect to the local {APP_NAME} backend API.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs text-[var(--text-secondary)]">
            <Alert variant="danger">{backendError}</Alert>
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-3 space-y-1.5">
              <div>
                If running Vite dev on port <code className="font-mono">5173</code>, make sure the
                backend server is also running:
              </div>
              <pre className="font-mono text-[var(--text-primary)] bg-[var(--bg-surface)] rounded p-2 border border-[var(--border-default)]">
                pnpm run dev:web
              </pre>
            </div>
            <Button variant="primary" className="w-full" onClick={() => void checkBootStatus()}>
              Retry Connection
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (needsSetup) {
    return (
      <FirstRunSetupPage
        hasExistingBusinesses={hasExistingBusinesses}
        onComplete={(u) => {
          setNeedsSetup(false);
          void handleLogin(u);
        }}
      />
    );
  }

  if (!user || !settings) {
    return <LoginPage onLogin={(u) => void handleLogin(u)} />;
  }

  if (user.mustChangePassword) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6">
        <Card className="w-full max-w-md shadow-xl">
          <CardHeader>
            <CardTitle>Password Change Required</CardTitle>
            <CardDescription>
              Your administrator requires a personal password before accessing the ledger.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleForcePasswordSubmit} className="space-y-4">
              {forcePwError && <Alert variant="danger">{forcePwError}</Alert>}
              <div>
                <Label htmlFor="fp-cur">Current / Temporary Password</Label>
                <Input
                  id="fp-cur"
                  type="password"
                  value={forceCurrentPw}
                  onChange={(e) => setForceCurrentPw(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="fp-new">New Password (min 10 characters)</Label>
                <Input
                  id="fp-new"
                  type="password"
                  minLength={10}
                  value={forceNewPw}
                  onChange={(e) => setForceNewPw(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="fp-cfm">Confirm New Password</Label>
                <Input
                  id="fp-cfm"
                  type="password"
                  minLength={10}
                  value={forceConfirmPw}
                  onChange={(e) => setForceConfirmPw(e.target.value)}
                  required
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => void handleLogout()}>
                  Sign Out
                </Button>
                <Button type="submit" variant="primary" disabled={forcePwBusy}>
                  {forcePwBusy ? 'Updating...' : 'Save Password & Continue'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const activeBusiness = businesses.find((b) => b.id === selectedBusinessId) || null;

  return (
    <div className="h-screen flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Skip-to-content accessibility anchor */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-lg focus:bg-[var(--accent-primary)] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Left Navigation Sidebar */}
      <aside
        className={`${
          sidebarCollapsed ? 'w-[68px]' : 'w-64'
        } bg-[var(--sidebar-bg)] text-slate-100 border-r border-[var(--sidebar-border)] flex flex-col shrink-0 transition-[width] duration-150 motion-reduce:transition-none`}
      >
        <div
          className={`px-3 py-3.5 border-b border-[var(--sidebar-border)] flex items-center ${
            sidebarCollapsed ? 'justify-center flex-col gap-2' : 'justify-between gap-2'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="rounded-xl bg-white/10 p-1 ring-1 ring-white/15 shrink-0">
              <img src="/logo.png" alt={APP_NAME} className="h-8 w-8 rounded-lg block" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-bold text-base tracking-tight leading-tight text-white">
                  {APP_NAME}
                </div>
                <div className="text-[11px] text-indigo-300 truncate">GST, TDS &amp; Banking Suite</div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 shrink-0"
          >
            {sidebarCollapsed ? (
              <CaretRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <CaretLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav aria-label="Primary Sidebar Navigation" className="flex-1 p-2.5 space-y-4 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              {!sidebarCollapsed && (
                <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={sidebarCollapsed ? item.label : undefined}
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center ${
                      sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2'
                    } rounded-lg text-[13px] font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                      active
                        ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <Icon
                      className="h-4 w-4 shrink-0"
                      weight={active ? 'duotone' : 'regular'}
                      aria-hidden="true"
                    />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-2.5 border-t border-[var(--sidebar-border)] space-y-2">
          {!sidebarCollapsed && (
            <div className="rounded-xl bg-slate-800/70 border border-slate-700/60 p-2.5 text-xs">
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-semibold text-white truncate">{user.fullName}</span>
                <span className="px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-200 text-[10px] font-semibold uppercase">
                  {user.role}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">@{user.username}</div>
            </div>
          )}
          <button
            type="button"
            title={sidebarCollapsed ? `Sign Out (@${user.username})` : undefined}
            aria-label="Sign Out"
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2 py-2' : 'gap-2 px-3 py-2'
            } rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
            onClick={() => void handleLogout()}
          >
            <SignOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <header className="h-14 bg-[var(--bg-surface)] border-b border-[var(--border-default)] px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <label
              htmlFor="active-business-select"
              className="text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap"
            >
              Active Business:
            </label>
            <select
              id="active-business-select"
              aria-label="Active Business Entity"
              className="border border-[var(--border-default)] rounded-lg px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface)] min-w-[230px] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              value={selectedBusinessId ?? ''}
              onChange={(e) => void handleSwitchBusiness(Number(e.target.value))}
            >
              {businesses
                .filter((b) => b.is_active === 1)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.state_name})
                  </option>
                ))}
            </select>
            <Button size="sm" variant="outline" onClick={() => setActiveTab('businesses')}>
              Manage Tenants
            </Button>
          </div>

          <div className="flex items-center gap-2.5">
            <Badge variant="success" className="hidden sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" weight="duotone" aria-hidden="true" />
              <span>Offline-First &bull; SQLite</span>
            </Badge>

            {activeTab !== 'invoices' && (
              <Button size="sm" variant="primary" onClick={() => setActiveTab('invoices')}>
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Invoice</span>
              </Button>
            )}

            <Button
              size="icon"
              variant="outline"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
              )}
            </Button>
          </div>
        </header>

        {updateBanner && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800/70 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
            <span>
              <strong className="text-amber-700 dark:text-amber-300">Update Available:</strong>{' '}
              Lekhyra v{updateBanner.latestVersion} is available. You are currently running v
              {updateBanner.currentVersion}.
            </span>
            <div className="flex items-center gap-2">
              {updateBanner.downloadUrl && (
                <a
                  href={updateBanner.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded-md border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-2.5 py-1.5 text-xs font-semibold text-white hover:brightness-95"
                >
                  Download Update
                </a>
              )}
              <Button size="sm" variant="outline" onClick={() => setActiveTab('settings')}>
                View Details
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setUpdateBanner(null);
                  try {
                    window.localStorage.removeItem('lekhyra_update_available');
                  } catch {
                    // ignore storage errors
                  }
                }}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {/* Backup Folder Reminder Banner */}
        {user.role === 'admin' && !settings.backupFolderConfigured && !backupBannerDismissed && (
          <div className="bg-[var(--accent-primary-soft)] border-b border-indigo-200 dark:border-indigo-800/70 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
            <span>
              <strong className="text-[var(--accent-primary)]">Auto-Backup Setup:</strong> Choose a
              backup folder (such as your <strong>OneDrive</strong> folder or USB drive) to keep
              your local SQLite database and bank encryption key backed up automatically.
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={async () => {
                  try {
                    if (!window.desktopApp) {
                      setActiveTab('backup');
                      notify({
                        type: 'info',
                        title: 'Open Backup & Data',
                        description: 'Enter your local or OneDrive folder path on the Backup page.',
                      });
                      return;
                    }
                    const chosen = await window.desktopApp.chooseDirectory(
                      'Choose Auto-Backup Folder (OneDrive / Local / USB)'
                    );
                    if (chosen) {
                      const res = await apiRequest<{ settings: AppSettingsDTO }>('/settings', {
                        method: 'PUT',
                        body: JSON.stringify({
                          backupDirectory: chosen,
                          backupFolderConfigured: true,
                        }),
                      });
                      setSettings(res.settings);
                      notify({
                        type: 'success',
                        title: 'Backup Folder Saved',
                        description: res.settings.backupDirectory,
                      });
                    }
                  } catch (err: any) {
                    notify({
                      type: 'error',
                      title: 'Folder Setup Failed',
                      description: err?.message || 'Unable to save backup folder',
                    });
                  }
                }}
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Choose Backup Folder...</span>
              </Button>
              <Button size="sm" variant="outline" onClick={() => setBackupBannerDismissed(true)}>
                Later
              </Button>
            </div>
          </div>
        )}

        {/* Scrollable Workspace Body */}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto p-6 space-y-5 focus:outline-none">
          {loadErrors.length > 0 && (
            <Alert
              variant="danger"
              title="Some workspace data failed to load"
              onRetry={() => {
                void loadWorkspace();
                if (selectedBusinessId) void loadBusinessContext(selectedBusinessId);
              }}
              action={
                <Button size="sm" variant="ghost" onClick={() => setLoadErrors([])}>
                  Dismiss
                </Button>
              }
            >
              {loadErrors.join('; ')}
            </Alert>
          )}

          {activeTab === 'dashboard' && activeBusiness && (
            <DashboardPage
              business={activeBusiness}
              gstConfig={gstConfig}
              onNavigate={(tab) => setActiveTab(tab as TabId)}
              onOpenInvoice={(id) => setDetailInvoiceId(id)}
            />
          )}

          {activeTab !== 'businesses' &&
            activeTab !== 'backup' &&
            activeTab !== 'settings' &&
            !activeBusiness && (
              <Card className="max-w-xl mx-auto mt-8">
                <CardHeader>
                  <CardTitle>No Accessible Business Profile</CardTitle>
                  <CardDescription>
                    {businesses.length === 0
                      ? 'Your ledger does not have any business entities yet. Create your own business profile or load optional sample data.'
                      : 'You do not currently have access to any configured business profiles. Ask an administrator to assign access.'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-3">
                  {user.role === 'admin' && (
                    <Button variant="primary" onClick={() => setActiveTab('businesses')}>
                      <Buildings className="h-4 w-4" aria-hidden="true" />
                      <span>Create Business Profile</span>
                    </Button>
                  )}
                  {user.role === 'admin' && businesses.length === 0 && (
                    <Button
                      variant="outline"
                      disabled={loadingDemo}
                      onClick={() => void handleLoadSampleData()}
                    >
                      <span>{loadingDemo ? 'Loading Sample Data...' : 'Load Sample Data'}</span>
                    </Button>
                  )}
                </CardContent>
              </Card>
            )}

          {activeTab === 'invoices' && selectedBusinessId && (
            <InvoicesTab
              businessId={selectedBusinessId}
              businessName={activeBusiness?.name}
              clients={clients}
              services={services}
              gstRates={gstRates}
              tdsRules={tdsRules}
              bankAccounts={bankAccounts}
              templates={templates}
              onRefresh={() => void loadBusinessContext(selectedBusinessId)}
              onOpenInvoice={(id) => setDetailInvoiceId(id)}
              refreshTrigger={invoiceRefreshKey}
              reviseRequest={reviseRequest}
            />
          )}

          {activeTab === 'gst' && selectedBusinessId && (
            <GstTab
              businessId={selectedBusinessId}
              gstConfig={gstConfig}
              gstRates={gstRates}
              onRefresh={() => void loadBusinessContext(selectedBusinessId)}
            />
          )}

          {activeTab === 'tds' && selectedBusinessId && (
            <TdsTab
              businessId={selectedBusinessId}
              tdsConfig={tdsConfig}
              tdsRules={tdsRules}
              clients={clients}
              onRefresh={() => void loadBusinessContext(selectedBusinessId)}
            />
          )}

          {activeTab === 'banking' && selectedBusinessId && (
            <BankingTab
              businessId={selectedBusinessId}
              bankAccounts={bankAccounts}
              onRefresh={() => void loadBusinessContext(selectedBusinessId)}
            />
          )}

          {activeTab === 'setup' && selectedBusinessId && (
            <SetupTab
              businessId={selectedBusinessId}
              clients={clients}
              services={services}
              templates={templates}
              gstRates={gstRates}
              tdsRules={tdsRules}
              bankAccounts={bankAccounts}
              onRefresh={() => void loadBusinessContext(selectedBusinessId)}
            />
          )}

          {activeTab === 'businesses' && (
            <BusinessesPage
              currentUser={user}
              businesses={businesses}
              activeBusiness={activeBusiness}
              onSelectBusiness={(id) => setSelectedBusinessId(id)}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onRefresh={loadWorkspace}
              onServicesUpdated={
                selectedBusinessId
                  ? () => loadBusinessContext(selectedBusinessId)
                  : undefined
              }
            />
          )}

          {activeTab === 'reports' && selectedBusinessId && (
            <ReportsTab businessId={selectedBusinessId} clients={clients} />
          )}

          {activeTab === 'backup' && (
            <BackupPage
              currentUser={user}
              settings={settings}
              onSettingsUpdated={setSettings}
              onDataRestored={async () => {
                await loadWorkspace();
                if (selectedBusinessId) {
                  await loadBusinessContext(selectedBusinessId);
                }
              }}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              currentUser={user}
              settings={settings}
              onSettingsUpdated={setSettings}
            />
          )}
        </main>

        <footer className="bg-[var(--bg-surface)] border-t border-[var(--border-default)] px-6 py-2 text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="min-w-0">{STATUTORY_DISCLAIMER}</span>
          <div className="flex items-center gap-3 shrink-0 font-medium">
            <button
              type="button"
              onClick={() => setLegalDoc('disclaimer')}
              className="hover:text-[var(--accent-primary)] underline underline-offset-2"
            >
              CA / Tax Notice
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              className="hover:text-[var(--accent-primary)] underline underline-offset-2"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              className="hover:text-[var(--accent-primary)] underline underline-offset-2"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('licenses')}
              className="hover:text-[var(--accent-primary)] underline underline-offset-2"
            >
              Licenses
            </button>
          </div>
        </footer>
      </div>

      <LegalModal
        open={Boolean(legalDoc)}
        initialDoc={legalDoc ?? 'disclaimer'}
        onOpenChange={(open) => {
          if (!open) setLegalDoc(null);
        }}
      />

      <PdfPreviewModal
        item={pdfPreview}
        onClose={() => {
          setPdfPreview((prev) => {
            if (prev) URL.revokeObjectURL(prev.url);
            return null;
          });
        }}
      />

      {selectedBusinessId && (
        <InvoiceDetailModal
          businessId={selectedBusinessId}
          invoiceId={detailInvoiceId}
          templates={templates}
          onClose={() => setDetailInvoiceId(null)}
          onUpdated={() => {
            setInvoiceRefreshKey((k) => k + 1);
            void loadWorkspace();
          }}
          onModifyInvoice={(id) => {
            setDetailInvoiceId(null);
            setActiveTab('invoices');
            setReviseRequest({ invoiceId: id, nonce: Date.now() });
          }}
        />
      )}
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}

export default App;
