# Existing System Inventory

**Status:** Phase 0 draft inventory  
**Baseline commit:** `466a87f67d258550583782e0fb905bb7df96a336`

## Runtime architecture

| Surface          | Technology                          | Entry point                     |
| ---------------- | ----------------------------------- | ------------------------------- |
| Desktop shell    | Electron 45                         | `electron/main.ts`              |
| Local API        | Express 5                           | `server/index.ts`               |
| Database         | Node built-in SQLite `DatabaseSync` | `server/db/database.ts`         |
| Frontend         | React 19, Vite, Tailwind            | `src/main.tsx`, `src/App.tsx`   |
| Financial engine | Integer-paise TypeScript            | `server/engine/calculator.ts`   |
| PDF generation   | PDFKit                              | `server/services/invoicePdf.ts` |

In Electron mode, the application:

1. Acquires the single-instance lock.
2. Sets the user data directory.
3. Registers the OS encryption protector.
4. Opens and migrates SQLite.
5. Starts a loopback Express server with a per-launch API secret.
6. Loads the local Vite build in a sandboxed BrowserWindow.
7. Performs auto-backup behavior at shutdown when due.

## Current application destinations

The frontend currently uses one `activeTab` value rather than URL routes.

| Current tab        | Primary implementation           | Major API groups                        |
| ------------------ | -------------------------------- | --------------------------------------- |
| Dashboard          | `src/pages/DashboardPage.tsx`    | `/businesses/:id/dashboard`             |
| Invoices           | `src/components/InvoicesTab.tsx` | invoices, payments, quotes, recurring   |
| GST Config & Rates | `src/components/GstTab.tsx`      | GST configuration and rates             |
| TDS & Form 16A     | `src/components/TdsTab.tsx`      | TDS config, rules, ledger, certificates |
| Bank Accounts      | `src/components/BankingTab.tsx`  | bank account CRUD and reveal            |
| Clients & Services | `src/components/SetupTab.tsx`    | clients, services, invoice templates    |
| My Businesses      | `src/pages/BusinessesPage.tsx`   | businesses and access assignments       |
| Reports & Exports  | `src/components/ReportsTab.tsx`  | seven report types and audit logs       |
| Backup & Data      | `src/pages/BackupPage.tsx`       | backup, restore, archive, recovery key  |
| Settings & Users   | `src/pages/SettingsPage.tsx`     | users, passkeys, settings, audit        |

Unauthenticated and security states are implemented separately:

- Login
- First-run setup
- Forced password change
- Workspace lock
- Backend unavailable
- No accessible business

Invoice detail, payment, PDF preview, legal information and backup operations
use dialogs rather than addressable routes.

## API inventory

There are 114 route declarations across eight server route modules:

- `platformRoutes.ts`: authentication, users, settings, backup and updates
- `businessRoutes.ts`: businesses, access and dashboard summaries
- `catalogRoutes.ts`: bank accounts, clients, services and templates
- `invoiceRoutes.ts`: invoices, payment, reversal, signing and PDF
- `taxRoutes.ts`: GST, TDS rules, ledger and certificates
- `workflowRoutes.ts`: quotes and recurring invoices
- `reportRoutes.ts`: reports and business audit logs
- `api.ts`: health and reference-data endpoints

Business routes are authenticated globally. Per-business access is enforced by
middleware, and non-GET/HEAD operations require an appropriate write role.
These controls must remain server-side after routing is redesigned.

## Component inventory

The frontend currently contains:

- 11 page-level files
- 36 primary or feature component files
- 10 invoice/setup subcomponents
- 9 shared UI component files

Existing shared UI primitives include buttons, inputs, cards, badges, alerts,
dialogs, tables, tabs, pagination and empty states. Missing common patterns
include a consistent page shell/header/section API, skeleton loaders, drawers,
notifications integrated as a documented component set, activity timelines and
standard financial/date controls.

## Data loading and coupling

`src/lib/useWorkspace.ts` eagerly loads eight business-context resources:

1. GST configuration
2. GST rates
3. TDS configuration
4. TDS rules
5. Bank accounts
6. Clients
7. Services
8. Invoice templates

`src/App.tsx` owns:

- Authentication and lock state
- Setup state
- Selected business
- Active tab
- Invoice detail and PDF dialogs
- Update and backup banners
- Global keyboard shortcuts
- All page rendering decisions

The redesign should split routing, workspace context and page-owned fetching
without changing server authorization or financial calculations.

## Identified duplication and migration risks

- Clients and services share the `SetupTab` even though the target information
  architecture requires first-class destinations.
- Invoice list, builder, quotes, recurring schedules and payment entry are
  contained in one large `InvoicesTab`.
- Payments currently have no dedicated history/receivables route.
- Page headers and spacing are implemented repeatedly.
- Global theme variants and semantic tokens coexist; the product must select a
  single approved default palette.
- Detail state is carried in React memory, so refresh and deep links do not
  preserve page state.
- A removed `BharatLedger` design specification still appears in compatibility
  paths and working-tree history; naming and visual decisions require explicit
  reconciliation.

## Roles and authorization matrix

| Role/context              | Read business data       | Modify business data                          | Administration                                            |
| ------------------------- | ------------------------ | --------------------------------------------- | --------------------------------------------------------- |
| Global admin              | All active businesses    | All active businesses                         | Full: businesses, users, access, settings, backup/restore |
| ALL-scope accountant      | All active businesses    | All active businesses assigned to global role | No global administration                                  |
| SELECTED-scope accountant | Assigned businesses only | Assigned businesses at accountant role        | No global administration                                  |
| Per-business viewer       | Assigned businesses only | Blocked on all business mutation routes       | No global administration                                  |

Additional rules:

- `requireAuth` is applied to all protected API routes.
- `/businesses/:businessId` checks tenant access before every scoped route.
- Non-GET/HEAD business requests fail for a `viewer`.
- Explicit admin middleware protects businesses, users, settings and
  backup/restore administration.
- A global admin receives effective admin access to every active business.
- A non-admin with `ALL` scope uses their global role for any business.
- A `SELECTED` non-admin user requires an explicit `user_business_access` row.

The redesigned UI must hide or disable unauthorized actions, but server
middleware remains the security boundary. URL manipulation must still fail
closed.

## Startup and upgrade invariants

- New databases are created at the current schema version.
- Existing databases are versioned with `PRAGMA user_version`.
- A pre-migration `VACUUM INTO` snapshot is created for supported upgrades.
- Each migration runs in an immediate transaction.
- A database with a newer schema version is rejected.
- Restore validates integrity, required tables and schema compatibility before
  replacing the live database.
- Restore stages a replacement and retains a rollback file until opening the
  migrated database succeeds.

## Remaining inventory tasks

- Capture screenshots for every remaining conditional form/state when it is
  changed by Phase 3+ implementation.
- Add automated route/permission matrices when routes replace tabs.
- Map every current workflow and dialog to a target route or retained overlay.
