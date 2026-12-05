import React, { useCallback, useEffect, useState } from 'react';
import {
  Bank,
  Buildings,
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
import {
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
} from '../shared/types';
import { apiRequest, getAuthToken, setAuthToken, setUnauthorizedHandler } from './api';
import { BankingTab } from './components/BankingTab';
import { GstTab } from './components/GstTab';
import { InvoiceDetailModal } from './components/InvoiceDetailModal';
import { InvoicesTab } from './components/InvoicesTab';
import { ReportsTab } from './components/ReportsTab';
import { SetupTab } from './components/SetupTab';
import { TdsTab } from './components/TdsTab';
import { Alert } from './components/ui/alert';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { useTheme } from './lib/theme';
import { ToastProvider, useToast } from './lib/toast';
import { BackupPage } from './pages/BackupPage';
import { BusinessesPage } from './pages/BusinessesPage';
import { DashboardPage } from './pages/DashboardPage';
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
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<number | null>(null);
  const [settings, setSettings] = useState<AppSettingsDTO | null>(null);
  const [backupBannerDismissed, setBackupBannerDismissed] = useState(false);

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
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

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
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        if (!getAuthToken()) return;
        const res = await apiRequest<{ user: UserDTO | null }>('/auth/session');
        if (res.user) {
          setUser(res.user);
          await loadWorkspace();
        }
      } catch {
        setAuthToken(null);
      } finally {
        setBooting(false);
      }
    };
    void init();
  }, [loadWorkspace]);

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

  if (booting) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-[var(--text-secondary)] text-sm">
        <img src="/logo.png" alt="BharatLedger" className="h-12 w-12 rounded-xl shadow" />
        <span>Initializing local SQLite workspace...</span>
      </div>
    );
  }

  if (!user || !settings) {
    return <LoginPage onLogin={(u) => void handleLogin(u)} />;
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
      <aside className="w-64 bg-[var(--sidebar-bg)] text-slate-100 border-r border-[var(--sidebar-border)] flex flex-col shrink-0">
        <div className="px-4 py-4 border-b border-[var(--sidebar-border)] flex items-center gap-3">
          <div className="rounded-xl bg-white/10 p-1 ring-1 ring-white/15 shrink-0">
            <img src="/logo.png" alt="BharatLedger" className="h-8 w-8 rounded-lg block" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-base tracking-tight leading-tight text-white">
              BharatLedger
            </div>
            <div className="text-[11px] text-indigo-300 truncate">GST, TDS &amp; Banking Suite</div>
          </div>
        </div>

        <nav aria-label="Primary Sidebar Navigation" className="flex-1 p-3 space-y-4 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {group.label}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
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
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[var(--sidebar-border)] space-y-2.5">
          <div className="rounded-xl bg-slate-800/70 border border-slate-700/60 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-semibold text-white truncate">{user.fullName}</span>
              <span className="px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-200 text-[10px] font-semibold uppercase">
                {user.role}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">@{user.username}</div>
          </div>
          <button
            type="button"
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            onClick={() => void handleLogout()}
          >
            <SignOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign Out</span>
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
              <span>100% Offline &bull; SQLite</span>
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

          {activeTab === 'invoices' && selectedBusinessId && (
            <InvoicesTab
              businessId={selectedBusinessId}
              clients={clients}
              services={services}
              gstRates={gstRates}
              tdsRules={tdsRules}
              bankAccounts={bankAccounts}
              templates={templates}
              onRefresh={() => void loadBusinessContext(selectedBusinessId)}
              onOpenInvoice={(id) => setDetailInvoiceId(id)}
              refreshTrigger={invoiceRefreshKey}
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
              onRefresh={loadWorkspace}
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

        <footer className="bg-[var(--bg-surface)] border-t border-[var(--border-default)] px-6 py-2 text-[11px] text-[var(--text-secondary)] text-center shrink-0">
          {STATUTORY_DISCLAIMER}
        </footer>
      </div>

      {selectedBusinessId && (
        <InvoiceDetailModal
          businessId={selectedBusinessId}
          invoiceId={detailInvoiceId}
          onClose={() => setDetailInvoiceId(null)}
          onUpdated={() => {
            setInvoiceRefreshKey((k) => k + 1);
            void loadWorkspace();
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
