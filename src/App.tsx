import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bank,
  Buildings,
  ChartBar,
  FileText,
  FolderOpen,
  GearSix,
  HandCoins,
  House,
  Keyboard,
  List,
  LockKey,
  MagnifyingGlass,
  Percent,
  PlusCircle,
  Receipt,
  ShieldCheck,
  Users,
} from '@phosphor-icons/react';
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom';
import {
  APP_NAME,
  type AppSettingsDTO,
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
import { AppLockScreen } from './components/AppLockScreen';
import { AppSidebar, type TabId } from './components/AppSidebar';
import { CommandPalette, type CommandPaletteItem } from './components/CommandPalette';
import { DirectoryPickerDialog } from './components/DirectoryPickerDialog';
import { ForcePasswordChangeScreen } from './components/ForcePasswordChangeScreen';
import { InvoiceDetailModal } from './components/InvoiceDetailModal';
import { KeyboardShortcutsDialog } from './components/KeyboardShortcutsDialog';
import { PdfPreviewModal, type PdfPreviewItem } from './components/PdfPreviewModal';
import { Alert } from './components/ui/alert';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Select } from './components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { ToastProvider, useToast } from './lib/toast';
import { useTheme } from './lib/theme';
import { useAppUpdater } from './lib/useAppUpdater';
import { useWorkspace } from './lib/useWorkspace';
import { DashboardPage } from './pages/DashboardPage';
import { FirstRunSetupPage } from './pages/FirstRunSetupPage';
import { LoginPage } from './pages/LoginPage';
import { AuthenticatedLayout } from './layouts/AuthenticatedLayout';
import { OnboardingChecklist } from './components/OnboardingChecklist';

const BankingTab = lazy(() =>
  import('./components/BankingTab').then((m) => ({ default: m.BankingTab }))
);
const GstTab = lazy(() => import('./components/GstTab').then((m) => ({ default: m.GstTab })));
const InvoicesTab = lazy(() =>
  import('./components/InvoicesTab').then((m) => ({ default: m.InvoicesTab }))
);
const ReportsTab = lazy(() =>
  import('./components/ReportsTab').then((m) => ({ default: m.ReportsTab }))
);
const SetupTab = lazy(() => import('./components/SetupTab').then((m) => ({ default: m.SetupTab })));
const TdsTab = lazy(() => import('./components/TdsTab').then((m) => ({ default: m.TdsTab })));
const BackupPage = lazy(() =>
  import('./pages/BackupPage').then((m) => ({ default: m.BackupPage }))
);
const BusinessesPage = lazy(() =>
  import('./pages/BusinessesPage').then((m) => ({ default: m.BusinessesPage }))
);
const ReceivablesPage = lazy(() =>
  import('./pages/ReceivablesPage').then((m) => ({ default: m.ReceivablesPage }))
);
const ClientDetailPage = lazy(() =>
  import('./pages/ClientDetailPage').then((m) => ({ default: m.ClientDetailPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const DesignSystemPage = lazy(() =>
  import('./pages/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage }))
);
import {
  clientIdFromPath,
  invoiceIdFromPath,
  isNewInvoicePath,
  pathForTab,
  tabForPath,
} from './lib/routes';

const LOCK_STORAGE_KEY = 'lekhyra_screen_locked';

function AppShell() {
  const { notify } = useToast();
  const { setPreferenceUserId } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<UserDTO | null>(null);
  const [booting, setBooting] = useState(true);
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(LOCK_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const setActiveTab = useCallback(
    (tab: TabId) => {
      navigate(pathForTab(tab));
    },
    [navigate]
  );
  const [backendError, setBackendError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [hasExistingBusinesses, setHasExistingBusinesses] = useState(false);
  const [requiresSetupCode, setRequiresSetupCode] = useState(false);
  useEffect(() => {
    setPreferenceUserId(user?.id ?? null);
  }, [setPreferenceUserId, user?.id]);
  const routeTab = tabForPath(location.pathname);
  const activeTab: TabId = routeTab ?? 'dashboard';
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [onboardingActive, setOnboardingActive] = useState(() => {
    try {
      return window.localStorage.getItem('lekhyra_onboarding_active') === '1';
    } catch {
      return false;
    }
  });

  const {
    businesses,
    selectedBusinessId,
    setSelectedBusinessId,
    settings,
    setSettings,
    gstConfig,
    gstRates,
    tdsConfig,
    tdsRules,
    bankAccounts,
    clients,
    services,
    templates,
    loadErrors,
    setLoadErrors,
    loadWorkspace,
    loadBusinessContext,
  } = useWorkspace();

  const { canSelfUpdate, nativeState, currentVersion, downloadUpdate, installUpdate } =
    useAppUpdater();
  const [backupBannerDismissed, setBackupBannerDismissed] = useState(false);
  const [bannerDirPickerOpen, setBannerDirPickerOpen] = useState(false);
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

  const [detailInvoiceId, setDetailInvoiceId] = useState<number | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const createMenuRef = useRef<HTMLDivElement | null>(null);
  const gChordTimerRef = useRef<number | null>(null);
  const [invoiceRefreshKey, setInvoiceRefreshKey] = useState(0);
  const [newInvoiceTrigger, setNewInvoiceTrigger] = useState(0);
  const [newQuoteTrigger, setNewQuoteTrigger] = useState(0);
  const [newRecurringTrigger, setNewRecurringTrigger] = useState(0);
  const [newPaymentTrigger, setNewPaymentTrigger] = useState(0);
  const [newClientTrigger, setNewClientTrigger] = useState(0);
  const [reviseRequest, setReviseRequest] = useState<{
    invoiceId: number;
    mode?: 'revise' | 'duplicate' | 'next_month' | 'credit_note';
    nonce: number;
  } | null>(null);
  const [pdfPreview, setPdfPreview] = useState<PdfPreviewItem | null>(null);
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

  const lockWorkspace = useCallback(() => {
    setIsLocked(true);
    try {
      window.sessionStorage.setItem(LOCK_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const unlockWorkspace = useCallback(() => {
    setIsLocked(false);
    try {
      window.sessionStorage.removeItem(LOCK_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setSettings(null);
      unlockWorkspace();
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
  }, [unlockWorkspace]);

  const checkBootStatus = useCallback(async () => {
    setBooting(true);
    setBackendError(null);
    try {
      const status = await apiRequest<{
        needsSetup: boolean;
        hasBusinesses: boolean;
        requiresSetupCode?: boolean;
      }>('/auth/setup-status');
      setNeedsSetup(status.needsSetup);
      setHasExistingBusinesses(status.hasBusinesses);
      setRequiresSetupCode(Boolean(status.requiresSetupCode));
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
        err instanceof Error ? err.message : 'Unable to reach the local backend API on port 3001.'
      );
    } finally {
      setBooting(false);
    }
  }, [loadWorkspace]);

  useEffect(() => {
    void checkBootStatus();
  }, [checkBootStatus]);

  useEffect(() => {
    if (!user || user.mustChangePassword || isLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTyping =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockWorkspace();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (isTyping) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      // Two-key "g then <key>" navigation chord
      if (gChordTimerRef.current !== null) {
        window.clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = null;
        const chordMap: Record<string, TabId> = {
          o: 'dashboard',
          i: 'invoices',
          r: 'receivables',
          c: 'setup',
          g: 'gst',
          t: 'tds',
          b: 'banking',
          p: 'reports',
          s: 'settings',
        };
        const targetTab = chordMap[e.key.toLowerCase()];
        if (targetTab) {
          e.preventDefault();
          setActiveTab(targetTab);
          return;
        }
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'g') {
        gChordTimerRef.current = window.setTimeout(() => {
          gChordTimerRef.current = null;
        }, 900);
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      if ((e.key === 'n' || e.key === 'N') && (e.altKey || (!e.ctrlKey && !e.metaKey))) {
        if (user.role !== 'viewer') {
          e.preventDefault();
          setActiveTab('invoices');
          setNewInvoiceTrigger((n) => n + 1);
        }
        return;
      }

      if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (user.role !== 'viewer') {
          e.preventDefault();
          setActiveTab('receivables');
          setNewPaymentTrigger((n) => n + 1);
        }
        return;
      }

      if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (user.role !== 'viewer') {
          e.preventDefault();
          setActiveTab('setup');
          setNewClientTrigger((n) => n + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (gChordTimerRef.current !== null) {
        window.clearTimeout(gChordTimerRef.current);
        gChordTimerRef.current = null;
      }
    };
  }, [user, isLocked, setActiveTab, lockWorkspace]);

  const autoLockMinutes = settings?.autoLockMinutes ?? 0;

  useEffect(() => {
    if (!user || user.mustChangePassword || isLocked || autoLockMinutes <= 0) return;
    const timeoutMs = autoLockMinutes * 60_000;
    let timer = window.setTimeout(lockWorkspace, timeoutMs);
    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(lockWorkspace, timeoutMs);
    };
    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    for (const evt of events) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }
    return () => {
      window.clearTimeout(timer);
      for (const evt of events) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [user, isLocked, autoLockMinutes, lockWorkspace]);

  useEffect(() => {
    if (!user || !selectedBusinessId) return;
    void loadBusinessContext(selectedBusinessId);
  }, [user, selectedBusinessId, loadBusinessContext]);

  useEffect(() => {
    if (selectedBusinessId) {
      try {
        window.localStorage.setItem('lekhyra_selected_business_id', String(selectedBusinessId));
      } catch {
        // ignore storage errors
      }
    }
  }, [selectedBusinessId]);

  useEffect(() => {
    const routeInvoiceId = invoiceIdFromPath(location.pathname);
    setDetailInvoiceId(routeInvoiceId);
    if (isNewInvoicePath(location.pathname)) {
      setNewInvoiceTrigger((value) => value + 1);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (user && location.pathname === '/') {
      navigate(pathForTab('dashboard'), { replace: true });
    }
  }, [user, location.pathname, navigate]);

  const handleLogin = async (loggedIn: UserDTO) => {
    unlockWorkspace();
    setUser(loggedIn);
    await loadWorkspace();
    if (!routeTab) navigate(pathForTab('dashboard'), { replace: true });
    notify({ type: 'success', title: `Welcome, ${loggedIn.fullName}` });
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    unlockWorkspace();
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

  const commandItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [];
    if (user && user.role !== 'viewer') {
      items.push(
        {
          id: 'new-invoice',
          group: 'Actions',
          label: 'New Invoice',
          description: 'Open the invoice builder for a new tax invoice',
          keywords: 'create bill invoice',
          shortcut: ['N'],
          icon: <PlusCircle className="h-4 w-4" aria-hidden="true" />,
          onSelect: () => {
            setActiveTab('invoices');
            setNewInvoiceTrigger((n) => n + 1);
          },
        },
        {
          id: 'record-payment',
          group: 'Actions',
          label: 'Record Payment',
          description: 'Record a client payment and allocate across invoices',
          keywords: 'receipt collect cash',
          shortcut: ['P'],
          icon: <HandCoins className="h-4 w-4" aria-hidden="true" />,
          onSelect: () => {
            setActiveTab('receivables');
            setNewPaymentTrigger((n) => n + 1);
          },
        },
        {
          id: 'new-client',
          group: 'Actions',
          label: 'New Client',
          description: 'Add a client with GSTIN, PAN, and TDS defaults',
          keywords: 'customer party add',
          shortcut: ['C'],
          icon: <Users className="h-4 w-4" aria-hidden="true" />,
          onSelect: () => {
            setActiveTab('setup');
            setNewClientTrigger((n) => n + 1);
          },
        }
      );
    }
    items.push(
      {
        id: 'shortcuts',
        group: 'Actions',
        label: 'Keyboard Shortcuts',
        description: 'View all keyboard shortcuts',
        keywords: 'help keys hotkeys',
        shortcut: ['?'],
        icon: <Keyboard className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setShortcutsOpen(true),
      },
      {
        id: 'lock',
        group: 'Actions',
        label: 'Lock Workspace',
        description: 'Lock the workspace screen',
        keywords: 'security pin',
        shortcut: ['Ctrl', 'Shift', 'L'],
        icon: <LockKey className="h-4 w-4" aria-hidden="true" />,
        onSelect: lockWorkspace,
      },
      {
        id: 'nav-overview',
        group: 'Navigation',
        label: 'Overview',
        description: 'KPIs, attention items, and recent activity',
        keywords: 'dashboard home',
        shortcut: ['G', 'O'],
        icon: <House className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('dashboard'),
      },
      {
        id: 'nav-invoices',
        group: 'Navigation',
        label: 'Invoices',
        description: 'Tax invoices, quotes, and recurring schedules',
        keywords: 'billing quotes recurring',
        shortcut: ['G', 'I'],
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('invoices'),
      },
      {
        id: 'nav-receivables',
        group: 'Navigation',
        label: 'Payments & Receivables',
        description: 'Overdue ageing, collections, and payment allocations',
        keywords: 'outstanding ageing due',
        shortcut: ['G', 'R'],
        icon: <HandCoins className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('receivables'),
      },
      {
        id: 'nav-clients',
        group: 'Navigation',
        label: 'Clients & Services',
        description: 'Client directory, services catalog, and templates',
        keywords: 'catalog customers items',
        shortcut: ['G', 'C'],
        icon: <Users className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('setup'),
      },
      {
        id: 'nav-gst',
        group: 'Navigation',
        label: 'GST',
        description: 'GST registration, defaults, and rate rules',
        keywords: 'tax sac igst cgst sgst',
        shortcut: ['G', 'G'],
        icon: <Percent className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('gst'),
      },
      {
        id: 'nav-tds',
        group: 'Navigation',
        label: 'TDS',
        description: 'TDS ledger, Form 16A certificates, and rules',
        keywords: '194j 194c tax',
        shortcut: ['G', 'T'],
        icon: <Receipt className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('tds'),
      },
      {
        id: 'nav-banking',
        group: 'Navigation',
        label: 'Banking',
        description: 'Encrypted business bank accounts',
        keywords: 'ifsc upi account',
        shortcut: ['G', 'B'],
        icon: <Bank className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('banking'),
      },
      {
        id: 'nav-reports',
        group: 'Navigation',
        label: 'Reports',
        description: 'Revenue, GSTR-1, TDS, and receivables exports',
        keywords: 'csv pdf export summary',
        shortcut: ['G', 'P'],
        icon: <ChartBar className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('reports'),
      },
      {
        id: 'nav-businesses',
        group: 'Navigation',
        label: 'Businesses',
        description: 'Manage business entities and access',
        keywords: 'tenant entity',
        icon: <Buildings className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('businesses'),
      },
      {
        id: 'nav-settings',
        group: 'Navigation',
        label: 'Settings & Security',
        description: 'Profile, password, PIN, theme, and density',
        keywords: 'preferences theme dark',
        shortcut: ['G', 'S'],
        icon: <GearSix className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('settings'),
      }
    );
    if (user?.role === 'admin') {
      items.push({
        id: 'nav-backup',
        group: 'Navigation',
        label: 'Backup & Recovery',
        description: 'Encrypted local backups and restore',
        keywords: 'restore key',
        icon: <FolderOpen className="h-4 w-4" aria-hidden="true" />,
        onSelect: () => setActiveTab('backup'),
      });
    }
    return items;
  }, [user, setActiveTab, lockWorkspace]);

  if (booting) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-[var(--text-secondary)] text-sm">
        <img src="/logo.svg" alt={APP_NAME} className="h-12 w-12 rounded-xl shadow" />
        <span>Opening your workspace...</span>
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
        requiresSetupCode={requiresSetupCode}
        onComplete={(u) => {
          setNeedsSetup(false);
          try {
            window.localStorage.setItem('lekhyra_onboarding_active', '1');
          } catch {
            // ignore storage errors
          }
          setOnboardingActive(true);
          void handleLogin(u).then(() => navigate('/businesses'));
        }}
        onRestored={(warning) => {
          setNeedsSetup(false);
          notify({
            type: warning ? 'info' : 'success',
            title: 'Backup Restored',
            description:
              warning ||
              'Your workspace is restored. Sign in with your existing administrator password.',
          });
        }}
      />
    );
  }

  if (!user || !settings) {
    return <LoginPage onLogin={(u) => void handleLogin(u)} />;
  }

  if (user.mustChangePassword) {
    return (
      <ForcePasswordChangeScreen
        onPasswordChanged={(updatedUser) => {
          setUser(updatedUser);
          notify({ type: 'success', title: 'Password Updated' });
        }}
        onLogout={() => void handleLogout()}
      />
    );
  }

  if (isLocked) {
    return (
      <AppLockScreen
        user={user}
        onUnlocked={(updatedUser) => {
          setUser(updatedUser);
          unlockWorkspace();
        }}
        onLogout={() => void handleLogout()}
      />
    );
  }

  const activeBusiness = businesses.find((b) => b.id === selectedBusinessId) || null;
  const openInvoice = (invoiceId: number) => navigate(`/invoices/${invoiceId}`);
  const closeInvoice = () => navigate(pathForTab('invoices'));
  const routeDenied = activeTab === 'backup' && user.role !== 'admin';
  const routeLabels: Record<TabId, string> = {
    dashboard: 'Overview',
    invoices: 'Invoices',
    receivables: 'Receivables',
    gst: 'GST',
    tds: 'TDS',
    banking: 'Banking',
    setup: 'Clients & Services',
    businesses: 'Businesses',
    reports: 'Reports',
    backup: 'Backup & Recovery',
    settings: 'Settings & Security',
  };

  return (
    <AuthenticatedLayout>
      {mobileNavOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-[var(--backdrop-scrim)] md:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <AppSidebar
        user={user}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        onLogout={() => void handleLogout()}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      {/* Main Workspace Area */}
      <div className="w-0 flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <header className="min-h-14 bg-[var(--bg-surface)] border-b border-[var(--border-default)] px-4 py-2 lg:px-6 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Button
              size="icon"
              variant="ghost"
              className="md:hidden"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
            >
              <List className="h-5 w-5" aria-hidden="true" />
            </Button>
            <label
              htmlFor="active-business-select"
              className="text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap"
            >
              Active Business:
            </label>
            <Select
              id="active-business-select"
              aria-label="Active Business Entity"
              className="w-full sm:w-[320px]"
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
            </Select>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => setActiveTab('businesses')}
            >
              Manage
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 ml-auto">
            <Badge variant="success" className="hidden sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" weight="duotone" aria-hidden="true" />
              <span>Works offline</span>
            </Badge>

            {user.role !== 'viewer' && (
              <div ref={createMenuRef} className="relative">
                <Button
                  size="sm"
                  variant="primary"
                  aria-haspopup="menu"
                  aria-expanded={createMenuOpen}
                  title="Quick create (Invoice, Client, Payment, Quote, Recurring)"
                  onClick={() => setCreateMenuOpen((prev) => !prev)}
                  onBlur={(e) => {
                    if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) {
                      setCreateMenuOpen(false);
                    }
                  }}
                >
                  <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Create</span>
                </Button>
                {createMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Global create actions"
                    className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] py-1.5 shadow-[var(--bl-shadow-md)] text-xs animate-dialog-in"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCreateMenuOpen(false);
                        navigate('/invoices/new');
                        setNewInvoiceTrigger((n) => n + 1);
                      }}
                    >
                      <span>New Invoice</span>
                      <kbd className="font-mono text-[10px] text-[var(--text-muted)]">N</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCreateMenuOpen(false);
                        setActiveTab('setup');
                        setNewClientTrigger((n) => n + 1);
                      }}
                    >
                      <span>New Client</span>
                      <kbd className="font-mono text-[10px] text-[var(--text-muted)]">C</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCreateMenuOpen(false);
                        setActiveTab('receivables');
                        setNewPaymentTrigger((n) => n + 1);
                      }}
                    >
                      <span>Record Payment</span>
                      <kbd className="font-mono text-[10px] text-[var(--text-muted)]">P</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCreateMenuOpen(false);
                        setActiveTab('invoices');
                        setNewQuoteTrigger((n) => n + 1);
                      }}
                    >
                      <span>New Quote / Proforma</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setCreateMenuOpen(false);
                        setActiveTab('invoices');
                        setNewRecurringTrigger((n) => n + 1);
                      }}
                    >
                      <span>New Recurring Schedule</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <Button
              size="sm"
              variant="outline"
              title="Command palette & search (/ or Ctrl+K)"
              aria-label="Open command palette"
              onClick={() => setCommandPaletteOpen(true)}
            >
              <MagnifyingGlass className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Search</span>
              <kbd className="hidden xl:inline rounded border border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-1 py-0.2 font-mono text-[10px] text-[var(--text-muted)]">
                /
              </kbd>
            </Button>

            <Button
              size="sm"
              variant="outline"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              onClick={() => setShortcutsOpen(true)}
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Shortcuts</span>
            </Button>

            <Button
              size="sm"
              variant="outline"
              title="Lock workspace (Ctrl+Shift+L)"
              aria-label="Lock workspace"
              onClick={lockWorkspace}
            >
              <LockKey className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Lock</span>
            </Button>
          </div>
        </header>

        {updateBanner && updateBanner.latestVersion !== currentVersion && (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
            <span>
              <strong className="text-amber-700">
                {nativeState?.phase === 'downloaded' ? 'Update Ready:' : 'Update Available:'}
              </strong>{' '}
              {nativeState?.phase === 'downloading'
                ? nativeState.message
                : nativeState?.phase === 'downloaded'
                  ? `Lekhyra v${updateBanner.latestVersion} is ready to install.`
                  : `Lekhyra v${updateBanner.latestVersion} is available. You are currently running v${currentVersion}.`}
            </span>
            <div className="flex items-center gap-2">
              {canSelfUpdate ? (
                nativeState?.phase === 'downloaded' ? (
                  <Button size="sm" onClick={() => void installUpdate()}>
                    Restart &amp; Install v{updateBanner.latestVersion}
                  </Button>
                ) : nativeState?.phase === 'downloading' ? (
                  <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-100/70 px-2.5 py-1 text-xs font-semibold tabular-nums">
                    Downloading {nativeState.progressPercent ?? 0}%
                  </span>
                ) : (
                  <Button size="sm" onClick={() => void downloadUpdate()}>
                    Download &amp; Install Update
                  </Button>
                )
              ) : (
                updateBanner.downloadUrl && (
                  <a
                    href={updateBanner.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center rounded-md border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-2.5 py-1.5 text-xs font-semibold text-white hover:brightness-95"
                  >
                    Download Update
                  </a>
                )
              )}
              <Button size="sm" variant="outline" onClick={() => setActiveTab('settings')}>
                View Details
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const prevBanner = updateBanner;
                  setUpdateBanner(null);
                  try {
                    window.localStorage.removeItem('lekhyra_update_available');
                  } catch {
                    // ignore storage errors
                  }
                  if (prevBanner) {
                    notify({
                      type: 'info',
                      title: 'Update notice dismissed',
                      action: {
                        label: 'Undo',
                        onClick: () => setUpdateBanner(prevBanner),
                      },
                    });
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
          <div className="bg-[var(--accent-primary-soft)] border-b border-[var(--accent-primary-border)] px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-primary)]">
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
                      setBannerDirPickerOpen(true);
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
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setBackupBannerDismissed(true);
                  notify({
                    type: 'info',
                    title: 'Backup reminder hidden',
                    action: {
                      label: 'Undo',
                      onClick: () => setBackupBannerDismissed(false),
                    },
                  });
                }}
              >
                Later
              </Button>
            </div>
          </div>
        )}

        {/* Scrollable Workspace Body */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto overflow-x-hidden space-y-4 px-4 py-4 focus:outline-none lg:px-5"
        >
          <Suspense
            fallback={
              <div className="p-6 text-sm text-[var(--text-muted)]">Loading workspace view...</div>
            }
          >
            {user.role === 'admin' && onboardingActive && (
              <OnboardingChecklist
                hasBusiness={Boolean(activeBusiness)}
                hasClient={clients.length > 0}
                backupConfigured={settings.backupFolderConfigured}
                onCreateBusiness={() => navigate('/businesses')}
                onAddClient={() => navigate('/catalog')}
                onCreateInvoice={() => navigate('/invoices/new')}
                onDismiss={() => {
                  setOnboardingActive(false);
                  try {
                    window.localStorage.removeItem('lekhyra_onboarding_active');
                  } catch {
                    // ignore storage errors
                  }
                }}
              />
            )}

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs">
              <House className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <span className="text-[var(--text-muted)]">Workspace</span>
              <span className="text-[var(--text-muted)]">/</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {routeTab ? routeLabels[routeTab] : 'Not Found'}
              </span>
            </nav>

            {routeDenied && (
              <Card className="mx-auto mt-8 max-w-lg">
                <CardHeader>
                  <CardTitle>Access Denied</CardTitle>
                  <CardDescription>
                    This destination requires administrator access. No protected data was loaded.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex gap-2">
                  <Button variant="primary" onClick={() => setActiveTab('dashboard')}>
                    Return to Overview
                  </Button>
                </CardContent>
              </Card>
            )}

            {!routeDenied && loadErrors.length > 0 && (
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

            {!routeTab && (
              <Card className="mx-auto mt-8 max-w-lg">
                <CardHeader>
                  <CardTitle>Page Not Found</CardTitle>
                  <CardDescription>
                    The requested destination does not exist in this version of Lekhyra.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button variant="primary" onClick={() => setActiveTab('dashboard')}>
                    Return to Overview
                  </Button>
                </CardContent>
              </Card>
            )}

            {!routeDenied && routeTab === 'dashboard' && activeBusiness && (
              <DashboardPage
                business={activeBusiness}
                gstConfig={gstConfig}
                onNavigate={(tab) => setActiveTab(tab as TabId)}
                onNavigatePath={(path) => navigate(path)}
                onOpenInvoice={openInvoice}
                backupConfigured={settings.backupFolderConfigured}
                userRole={user.role}
              />
            )}

            {!routeDenied &&
              activeTab !== 'businesses' &&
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

            {!routeDenied &&
              activeTab === 'invoices' &&
              selectedBusinessId &&
              (() => {
                const params = new URLSearchParams(location.search);
                const initialStatusFilter = params.get('status') || 'ALL';
                const initialFromDate = params.get('from') || '';
                const initialToDate = params.get('to') || '';
                return (
                  <InvoicesTab
                    businessId={selectedBusinessId}
                    businessName={activeBusiness?.name}
                    invoicePrefix={activeBusiness?.invoice_prefix}
                    nextInvoiceSeq={activeBusiness?.next_invoice_seq}
                    seqPadding={activeBusiness?.seq_padding}
                    clients={clients}
                    services={services}
                    gstRates={gstRates}
                    tdsRules={tdsRules}
                    bankAccounts={bankAccounts}
                    templates={templates}
                    onRefresh={() => void loadBusinessContext(selectedBusinessId)}
                    onOpenInvoice={openInvoice}
                    refreshTrigger={invoiceRefreshKey}
                    reviseRequest={reviseRequest}
                    newInvoiceTrigger={newInvoiceTrigger}
                    newQuoteTrigger={newQuoteTrigger}
                    newRecurringTrigger={newRecurringTrigger}
                    initialStatusFilter={initialStatusFilter}
                    initialFromDate={initialFromDate}
                    initialToDate={initialToDate}
                    initialSubTab={
                      location.pathname.startsWith('/quotes')
                        ? 'quotes'
                        : location.pathname.startsWith('/recurring')
                          ? 'recurring'
                          : 'invoices'
                    }
                    filterSyncKey={location.search}
                    readOnly={user.role === 'viewer'}
                    onNavigate={(path) => navigate(path)}
                  />
                );
              })()}

            {!routeDenied && activeTab === 'receivables' && activeBusiness && (
              <ReceivablesPage
                business={activeBusiness}
                clients={clients}
                bankAccounts={bankAccounts}
                canWrite={user.role !== 'viewer'}
                onOpenInvoice={openInvoice}
                openPaymentTrigger={newPaymentTrigger}
              />
            )}

            {!routeDenied && activeTab === 'gst' && selectedBusinessId && (
              <GstTab
                businessId={selectedBusinessId}
                gstConfig={gstConfig}
                gstRates={gstRates}
                onRefresh={() => void loadBusinessContext(selectedBusinessId)}
              />
            )}

            {!routeDenied && activeTab === 'tds' && selectedBusinessId && (
              <TdsTab
                businessId={selectedBusinessId}
                tdsConfig={tdsConfig}
                tdsRules={tdsRules}
                clients={clients}
                onRefresh={() => void loadBusinessContext(selectedBusinessId)}
              />
            )}

            {!routeDenied && activeTab === 'banking' && selectedBusinessId && (
              <BankingTab
                businessId={selectedBusinessId}
                bankAccounts={bankAccounts}
                onRefresh={() => void loadBusinessContext(selectedBusinessId)}
              />
            )}

            {!routeDenied &&
              activeTab === 'setup' &&
              selectedBusinessId &&
              (() => {
                const selectedClientId = clientIdFromPath(location.pathname);
                if (selectedClientId !== null) {
                  return (
                    <ClientDetailPage
                      businessId={selectedBusinessId}
                      clientId={selectedClientId}
                      onBack={() => navigate('/catalog')}
                      onOpenInvoice={openInvoice}
                    />
                  );
                }
                return (
                  <SetupTab
                    businessId={selectedBusinessId}
                    clients={clients}
                    services={services}
                    templates={templates}
                    gstRates={gstRates}
                    tdsRules={tdsRules}
                    bankAccounts={bankAccounts}
                    onRefresh={() => void loadBusinessContext(selectedBusinessId)}
                    onOpenClient={(id) => navigate(`/clients/${id}`)}
                    openClientTrigger={newClientTrigger}
                    initialSubTab={
                      location.pathname.startsWith('/services') ? 'services' : 'clients'
                    }
                    onNavigate={(path) => navigate(path)}
                  />
                );
              })()}

            {!routeDenied && activeTab === 'businesses' && (
              <BusinessesPage
                currentUser={user}
                businesses={businesses}
                activeBusiness={activeBusiness}
                onSelectBusiness={(id) => setSelectedBusinessId(id)}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onRefresh={loadWorkspace}
                onServicesUpdated={
                  selectedBusinessId ? () => loadBusinessContext(selectedBusinessId) : undefined
                }
              />
            )}

            {!routeDenied && activeTab === 'reports' && selectedBusinessId && (
              <ReportsTab businessId={selectedBusinessId} clients={clients} />
            )}

            {!routeDenied && activeTab === 'backup' && (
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

            {!routeDenied && activeTab === 'settings' && (
              <SettingsPage
                currentUser={user}
                settings={settings}
                onSettingsUpdated={setSettings}
                onUserUpdated={setUser}
              />
            )}
          </Suspense>
        </main>
      </div>

      <DirectoryPickerDialog
        open={bannerDirPickerOpen}
        mode="directory"
        title="Choose Auto-Backup Folder (OneDrive / Local / USB)"
        initialPath={settings.backupDirectory}
        onOpenChange={setBannerDirPickerOpen}
        onSelect={async (chosen) => {
          try {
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
          } catch (err: any) {
            notify({
              type: 'error',
              title: 'Folder Setup Failed',
              description: err?.message || 'Unable to save backup folder',
            });
          }
        }}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        items={commandItems}
      />

      <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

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
          onClose={closeInvoice}
          onUpdated={() => {
            setInvoiceRefreshKey((k) => k + 1);
            void loadWorkspace();
          }}
          onModifyInvoice={(id) => {
            setDetailInvoiceId(null);
            navigate(`/invoices/${id}/edit`);
            setReviseRequest({ invoiceId: id, mode: 'revise', nonce: Date.now() });
          }}
          onDuplicateInvoice={(id) => {
            setDetailInvoiceId(null);
            navigate(`/invoices/new?duplicate=${id}`);
            setReviseRequest({ invoiceId: id, mode: 'duplicate', nonce: Date.now() });
          }}
          onBillNextMonth={(id) => {
            setDetailInvoiceId(null);
            navigate(`/invoices/new?nextMonth=${id}`);
            setReviseRequest({ invoiceId: id, mode: 'next_month', nonce: Date.now() });
          }}
          onCreateCreditNote={(id) => {
            setDetailInvoiceId(null);
            navigate(`/invoices/new?creditNote=${id}`);
            setReviseRequest({ invoiceId: id, mode: 'credit_note', nonce: Date.now() });
          }}
        />
      )}
    </AuthenticatedLayout>
  );
}

export function App() {
  if (window.location.pathname === '/design-system') {
    return (
      <ToastProvider>
        <Suspense fallback={null}>
          <DesignSystemPage />
        </Suspense>
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </ToastProvider>
  );
}

export default App;
