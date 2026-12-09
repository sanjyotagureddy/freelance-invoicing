import type { TabId } from '../components/AppSidebar';

const TAB_PATHS: Record<TabId, string> = {
  dashboard: '/overview',
  invoices: '/invoices',
  receivables: '/receivables',
  gst: '/tax/gst',
  tds: '/tax/tds',
  banking: '/banking',
  setup: '/catalog',
  businesses: '/businesses',
  reports: '/reports',
  backup: '/backup',
  settings: '/settings',
};

const LEGACY_PATHS: Record<string, TabId> = {
  '/': 'dashboard',
  '/dashboard': 'dashboard',
  '/overview': 'dashboard',
  '/invoices': 'invoices',
  '/invoices/new': 'invoices',
  '/quotes': 'invoices',
  '/recurring': 'invoices',
  '/receivables': 'receivables',
  '/receivables/payments': 'receivables',
  '/receivables/payments/new': 'receivables',
  '/gst': 'gst',
  '/tax/gst': 'gst',
  '/tds': 'tds',
  '/tax/tds': 'tds',
  '/banking': 'banking',
  '/setup': 'setup',
  '/clients-services': 'setup',
  '/catalog': 'setup',
  '/clients': 'setup',
  '/services': 'setup',
  '/businesses': 'businesses',
  '/reports': 'reports',
  '/backup': 'backup',
  '/settings': 'settings',
};

export function pathForTab(tab: TabId): string {
  return TAB_PATHS[tab];
}

export function tabForPath(pathname: string): TabId | null {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (/^\/invoices\/\d+(?:\/edit)?$/.test(normalized)) return 'invoices';
  if (/^\/(?:catalog\/)?clients\/\d+$/.test(normalized)) return 'setup';
  if (/^\/businesses\/\d+$/.test(normalized)) return 'businesses';
  return LEGACY_PATHS[normalized] ?? null;
}

export function clientIdFromPath(pathname: string): number | null {
  const match = pathname.match(/^\/(?:catalog\/)?clients\/(\d+)\/?$/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function invoiceIdFromPath(pathname: string): number | null {
  const match = pathname.match(/^\/invoices\/(\d+)(?:\/edit)?\/?$/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function isNewInvoicePath(pathname: string): boolean {
  return pathname === '/invoices/new' || pathname === '/invoices/new/';
}
