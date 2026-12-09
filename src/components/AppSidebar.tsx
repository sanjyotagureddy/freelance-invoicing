import React from 'react';
import {
  Bank,
  Buildings,
  CaretLeft,
  CaretRight,
  ChartBar,
  FileText,
  GearSix,
  HandCoins,
  HardDrive,
  House,
  Percent,
  Receipt,
  SignOut,
  UserCircle,
  Users,
} from '@phosphor-icons/react';
import { APP_NAME, type UserDTO } from '../../shared/types';
import { UserAvatar } from './ui/user-avatar';

export type TabId =
  | 'dashboard'
  | 'invoices'
  | 'receivables'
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
    label: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Overview', icon: House },
      { id: 'invoices', label: 'Invoices', icon: FileText },
      { id: 'receivables', label: 'Payments & Receivables', icon: HandCoins },
      { id: 'setup', label: 'Clients & Services', icon: Users },
    ],
  },
  {
    label: 'Tax & Compliance',
    items: [
      { id: 'gst', label: 'GST', icon: Percent },
      { id: 'tds', label: 'TDS', icon: Receipt },
    ],
  },
  {
    label: 'Finance & Reports',
    items: [
      { id: 'banking', label: 'Banking', icon: Bank },
      { id: 'reports', label: 'Reports', icon: ChartBar },
    ],
  },
  {
    label: 'Manage',
    items: [
      { id: 'businesses', label: 'Businesses', icon: Buildings },
      { id: 'backup', label: 'Backup & Recovery', icon: HardDrive },
      { id: 'settings', label: 'Settings & Security', icon: GearSix },
    ],
  },
];

export function AppSidebar({
  user,
  activeTab,
  onSelectTab,
  sidebarCollapsed,
  onToggleSidebar,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: {
  user: UserDTO;
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex h-full w-64 flex-col border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] transition-[transform,width] duration-150 motion-reduce:transition-none md:static md:z-auto md:translate-x-0 ${
        mobileOpen ? 'translate-x-0' : '-translate-x-full'
      } ${sidebarCollapsed ? 'md:w-[68px]' : 'md:w-56 lg:w-64 xl:w-72'} md:flex shrink-0`}
    >
      <div
        className={`px-3 py-3.5 border-b border-[var(--sidebar-border)] flex items-center ${
          sidebarCollapsed ? 'justify-center flex-col gap-2' : 'justify-between gap-2'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="rounded-xl bg-white/95 p-1 ring-1 ring-[var(--sidebar-card-border)] shrink-0 shadow-sm">
            <img src="/logo.svg" alt={APP_NAME} className="h-8 w-8 rounded-lg block" />
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <div className="font-bold text-base tracking-tight leading-tight text-[var(--sidebar-heading)]">
                {APP_NAME}
              </div>
              <div className="text-xs text-[var(--sidebar-text-muted)] truncate">
                GST, TDS &amp; Banking Suite
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-expanded={!sidebarCollapsed}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-lg text-[var(--sidebar-text)] hover:text-[var(--sidebar-heading)] hover:bg-[var(--sidebar-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] shrink-0"
        >
          {sidebarCollapsed ? (
            <CaretRight className="h-4 w-4" aria-hidden="true" />
          ) : (
            <CaretLeft className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <nav
        aria-label="Primary Sidebar Navigation"
        className="flex-1 p-2.5 space-y-4 overflow-y-auto"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            {!sidebarCollapsed && (
              <div className="px-3 text-xs font-semibold uppercase tracking-wider text-[var(--sidebar-text-muted)]">
                {group.label}
              </div>
            )}
            {group.items.map((item) => {
              if (item.id === 'backup' && user.role !== 'admin') return null;
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    onSelectTab(item.id);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center ${
                    sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2'
                  } rounded-lg text-[13px] font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                    active
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-foreground)] shadow-sm'
                      : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-heading)]'
                  }`}
                >
                  <Icon
                    className="h-4 w-4 shrink-0"
                    weight={active ? 'duotone' : 'regular'}
                    aria-hidden="true"
                  />
                  {!sidebarCollapsed && (
                    <span className="truncate flex-1 text-left">{item.label}</span>
                  )}
                  {active && !sidebarCollapsed && (
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--brand-accent)' }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-[var(--sidebar-border)] p-2.5">
        <details className="group relative">
          <summary
            className={`flex w-full cursor-pointer list-none items-center rounded-xl border border-[var(--sidebar-card-border)] bg-[var(--sidebar-card)] text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
              sidebarCollapsed ? 'justify-center p-2' : 'gap-2.5 p-2.5'
            }`}
            aria-label={`Open profile menu for ${user.fullName}`}
          >
            <UserAvatar user={user} size="sm" />
            {!sidebarCollapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-[var(--sidebar-heading)]">
                  {user.fullName}
                </span>
                <span className="block truncate text-[var(--sidebar-text-muted)]">
                  @{user.username}
                </span>
              </span>
            )}
          </summary>
          <div
            className={`absolute bottom-[calc(100%+8px)] left-0 z-50 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 text-[var(--text-primary)] shadow-[var(--bl-shadow-md)] ${
              sidebarCollapsed ? 'w-52' : 'w-full'
            }`}
          >
            <div className="border-b border-[var(--border-default)] px-2 py-2">
              <div className="truncate text-xs font-semibold">{user.fullName}</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                @{user.username} · {user.role}
              </div>
            </div>
            <button
              type="button"
              aria-label="Profile & Picture"
              className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
              onClick={() => {
                onSelectTab('settings');
                onCloseMobile();
              }}
            >
              <UserCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Profile &amp; Picture</span>
            </button>
            <button
              type="button"
              aria-label="Sign Out"
              className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
              onClick={onLogout}
            >
              <SignOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </details>
      </div>
    </aside>
  );
}
