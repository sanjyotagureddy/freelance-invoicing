import React from 'react';
import {
  Bank,
  Buildings,
  CaretLeft,
  CaretRight,
  ChartBar,
  FileText,
  GearSix,
  HardDrive,
  House,
  Percent,
  Receipt,
  SignOut,
  Users,
} from '@phosphor-icons/react';
import { APP_NAME, type UserDTO } from '../../shared/types';

export type TabId =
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
      { id: 'invoices', label: 'Invoices', icon: FileText },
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
      { id: 'businesses', label: 'My Businesses', icon: Buildings },
      { id: 'backup', label: 'Backup & Data', icon: HardDrive },
      { id: 'settings', label: 'Settings & Users', icon: GearSix },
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
}: {
  user: UserDTO;
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onLogout: () => void;
}) {
  return (
    <aside
      className={`${
        sidebarCollapsed ? 'w-[68px]' : 'w-64'
      } bg-[var(--sidebar-bg)] text-[var(--sidebar-text)] border-r border-[var(--sidebar-border)] flex flex-col shrink-0 transition-[width] duration-150 motion-reduce:transition-none`}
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
              <div className="text-xs text-[var(--sidebar-text)] truncate">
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
          className="p-1.5 rounded-lg text-[var(--sidebar-text)] hover:text-white hover:bg-[var(--sidebar-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] shrink-0"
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
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectTab(item.id)}
                  className={`w-full flex items-center ${
                    sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2'
                  } rounded-lg text-[13px] font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                    active
                      ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                      : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-white'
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
          <div className="rounded-xl bg-[var(--sidebar-card)] border border-[var(--sidebar-card-border)] p-2.5 text-xs">
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-semibold text-white truncate">{user.fullName}</span>
              <span className="px-1.5 py-0.5 rounded bg-white/15 text-white text-xs font-semibold uppercase">
                {user.role}
              </span>
            </div>
            <div className="text-xs text-[var(--sidebar-text-muted)] mt-0.5">@{user.username}</div>
          </div>
        )}
        <button
          type="button"
          title={sidebarCollapsed ? `Sign Out (@${user.username})` : undefined}
          aria-label="Sign Out"
          className={`w-full flex items-center ${
            sidebarCollapsed ? 'justify-center px-2 py-2' : 'gap-2 px-3 py-2'
          } rounded-lg text-xs font-medium text-[var(--sidebar-text)] hover:text-white hover:bg-[var(--sidebar-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]`}
          onClick={onLogout}
        >
          <SignOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!sidebarCollapsed && <span>Sign Out</span>}
        </button>
      </div>
    </aside>
  );
}
