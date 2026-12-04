import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  FileBarChart2,
  FileSpreadsheet,
  HardDrive,
  Landmark,
  LayoutDashboard,
  LogOut,
  Percent,
  ReceiptIndianRupee,
  Settings,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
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

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'invoices', label: 'Invoices & Engine', icon: FileSpreadsheet },
  { id: 'gst', label: 'GST Config & Rates', icon: Percent },
  { id: 'tds', label: 'TDS & Form 16A', icon: ReceiptIndianRupee },
  { id: 'banking', label: 'Bank Accounts', icon: Landmark },
  { id: 'setup', label: 'Clients & Services', icon: Settings2 },
  { id: 'businesses', label: 'Businesses (Tenants)', icon: Building2 },
  { id: 'reports', label: 'Reports & Exports', icon: FileBarChart2 },
  { id: 'backup', label: 'Backup & Data', icon: HardDrive },
  { id: 'settings', label: 'Settings & Users', icon: Settings },
];

function AppShell() {
  const { notify } = useToast();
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

  const loadBusinessContext = useCallback(async (bizId: number) => {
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
  }, [notify]);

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
      <div className="h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        Initializing local SQLite workspace...
      </div>
    );
  }

  if (!user || !settings) {
    return <LoginPage onLogin={(u) => void handleLogin(u)} />;
  }

  const activeBusiness = businesses.find((b) => b.id === selectedBusinessId) || null;

  return (
    <div className="h-screen flex overflow-hidden bg-slate-50">
      {/* Left Sidebar */}
      <aside className="w-60 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="p-4 border-b border-slate-800 flex items-center gap-3">
          <img
            src="/logo.png"
            alt="BharatLedger"
            className="h-9 w-9 rounded-lg shrink-0"
          />
          <div className="min-w-0">
            <div className="font-bold text-base tracking-tight leading-tight">BharatLedger</div>
            <div className="text-[11px] text-blue-300 truncate">GST, TDS &amp; Banking</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2.5">
          <div className="rounded-lg bg-slate-800/80 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="font-semibold truncate">{user.fullName}</span>
              <span className="px-1.5 py-0.5 rounded bg-blue-600/30 text-blue-200 text-[10px] font-semibold uppercase">
                {user.role}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">@{user.username}</div>
          </div>
          <button
            type="button"
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            onClick={() => void handleLogout()}
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
              Active Business:
            </span>
            <select
              aria-label="Active Business Entity"
              className="border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white min-w-[230px]"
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
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setActiveTab('businesses')}
            >
              Manage Tenants
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-semibold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" /> 100% Offline &bull; Local SQLite
            </div>
          </div>
        </header>

        {/* Backup Folder Reminder Banner */}
        {user.role === 'admin' && !settings.backupFolderConfigured && !backupBannerDismissed && (
          <div className="bg-blue-50 border-b border-blue-200 px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-950">
            <span>
              <strong>Auto-Backup Setup:</strong> Choose a backup folder (such as your{' '}
              <strong>OneDrive</strong> folder or USB drive) to keep your local SQLite database and
              bank encryption key backed up automatically.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  try {
                    let chosen: string | null = null;
                    if (window.desktopApp) {
                      chosen = await window.desktopApp.chooseDirectory(
                        'Choose Auto-Backup Folder (OneDrive / Local / USB)'
                      );
                    } else {
                      chosen = window.prompt('Enter backup folder path:', settings.backupDirectory);
                    }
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
                Choose Backup Folder...
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setBackupBannerDismissed(true)}
              >
                Later
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Workspace Body */}
        <main className="flex-1 overflow-y-auto p-6">
          {loadErrors.length > 0 && (
            <div className="alert alert-error flex flex-wrap items-center justify-between gap-3">
              <div>
                <strong>Some workspace data failed to load:</strong> {loadErrors.join('; ')}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    void loadWorkspace();
                    if (selectedBusinessId) void loadBusinessContext(selectedBusinessId);
                  }}
                >
                  Retry
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setLoadErrors([])}
                >
                  Dismiss
                </button>
              </div>
            </div>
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

        <footer className="bg-white border-t border-slate-200 px-6 py-2 text-[11px] text-slate-500 text-center shrink-0">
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
