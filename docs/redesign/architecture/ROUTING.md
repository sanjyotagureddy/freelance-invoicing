# Application Routing and Shell Contract

**Status:** Phase 3 implemented  
**Date:** 2026-12-08

## Client router

React Router DOM is used for browser history and direct entry. Route ownership
is centralized in `src/lib/routes.ts`; page code must not introduce independent
`window.location` navigation.

| Destination                              | Route                  |
| ---------------------------------------- | ---------------------- |
| Overview                                 | `/overview`            |
| Invoices                                 | `/invoices`            |
| New invoice                              | `/invoices/new`        |
| Invoice detail                           | `/invoices/:invoiceId` |
| GST                                      | `/tax/gst`             |
| TDS                                      | `/tax/tds`             |
| Banking                                  | `/banking`             |
| Clients and services compatibility route | `/catalog`             |
| Businesses                               | `/businesses`          |
| Reports                                  | `/reports`             |
| Backup                                   | `/backup`              |
| Settings                                 | `/settings`            |
| Design-system showcase                   | `/design-system`       |

Legacy `/dashboard`, `/gst`, `/tds`, `/setup` and `/clients-services` paths
resolve to the compatible current destination during migration.

## Route-to-page migration matrix (v1.0.3 → v2.0)

| Current `TabId` / Component          | Current Path(s) (`src/lib/routes.ts`)                                | v2.0 Canonical Route                                | v2.0 Target Page & Scope                                               | Compatibility Redirects                                                              |
| ------------------------------------ | -------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `dashboard` / `DashboardPage`        | `/`, `/dashboard`, `/overview`                                       | `/overview`                                         | Overview (`pages/01-shell-and-overview.md`)                            | `/` → `/overview`, `/dashboard` → `/overview`                                        |
| `invoices` / `InvoicesTab`           | `/invoices`                                                          | `/invoices`                                         | Invoice List (`pages/02-invoice-workflow.md`)                          | —                                                                                    |
| `invoices` / `InvoicesTab` (builder) | `/invoices/new`                                                      | `/invoices/new`                                     | Invoice Builder (`pages/02-invoice-workflow.md`)                       | —                                                                                    |
| `invoices` / `InvoiceDetailModal`    | `/invoices/:invoiceId`, `/invoices/:invoiceId/edit`                  | `/invoices/:invoiceId`, `/invoices/:invoiceId/edit` | Invoice Detail & Edit (`pages/02-invoice-workflow.md`)                 | Preserve `:invoiceId` deep links                                                     |
| `invoices` / `QuotesSection`         | Nested in `InvoicesTab`                                              | `/quotes`                                           | First-class Quotes route (Phase 6, `pages/04`)                         | —                                                                                    |
| `invoices` / `RecurringSection`      | Nested in `InvoicesTab`                                              | `/recurring`                                        | First-class Recurring Schedules route (Phase 6, `pages/04`)            | —                                                                                    |
| `receivables` / `ReceivablesPage`    | `/receivables`, `/receivables/payments`, `/receivables/payments/new` | `/receivables`, `/payments`, `/payments/new`        | Receivables & Payments (`pages/03-clients-receivables-payments.md`)    | `/receivables/payments` → `/payments`, `/receivables/payments/new` → `/payments/new` |
| `setup` / `ClientsSection`           | `/setup`, `/clients-services`, `/catalog`                            | `/clients`                                          | Client Directory (`pages/03-clients-receivables-payments.md`)          | `/setup` → `/clients`, `/clients-services` → `/clients`, `/catalog` → `/clients`     |
| `setup` / `ClientDetailPage`         | `/clients/:clientId`, `/catalog/clients/:clientId`                   | `/clients/:clientId`                                | Client Detail & Statement (`pages/03-clients-receivables-payments.md`) | `/catalog/clients/:clientId` → `/clients/:clientId`                                  |
| `setup` / `ServicesSection`          | Nested in `SetupTab` (`/catalog`)                                    | `/services`                                         | Services & Items Catalog (`pages/05-management-and-support.md`)        | —                                                                                    |
| `setup` / `TemplatesSection`         | Nested in `SetupTab` (`/catalog`)                                    | `/templates` (or `/invoices/templates`)             | PDF Template Gallery (Phase 11, `engineering/08`)                      | —                                                                                    |
| `reports` / `ReportsTab`             | `/reports`                                                           | `/reports`                                          | Reports (`pages/04-finance-reports-tax-banking.md`)                    | —                                                                                    |
| `gst` / `GstTab`                     | `/gst`, `/tax/gst`                                                   | `/tax/gst` (under `/tax` landing)                   | Tax & Compliance — GST (`pages/04-finance-reports-tax-banking.md`)     | `/gst` → `/tax/gst`                                                                  |
| `tds` / `TdsTab`                     | `/tds`, `/tax/tds`                                                   | `/tax/tds` (under `/tax` landing)                   | Tax & Compliance — TDS (`pages/04-finance-reports-tax-banking.md`)     | `/tds` → `/tax/tds`                                                                  |
| `banking` / `BankingTab`             | `/banking`                                                           | `/banking`                                          | Banking Management (`pages/04-finance-reports-tax-banking.md`)         | —                                                                                    |
| `businesses` / `BusinessesPage`      | `/businesses`, `/businesses/:businessId`                             | `/businesses`, `/businesses/:businessId`            | Businesses & Access (`pages/05-management-and-support.md`)             | Preserve `:businessId` deep links                                                    |
| `settings` / `SettingsPage`          | `/settings`                                                          | `/settings`                                         | Settings & Security (`pages/05-management-and-support.md`)             | —                                                                                    |
| `backup` / `BackupPage`              | `/backup`                                                            | `/backup`                                           | Backup & Recovery (`pages/05-management-and-support.md`, admin-only)   | —                                                                                    |
| `DesignSystemPage`                   | `/design-system`                                                     | `/design-system`                                    | Internal diagnostic route (outside nav)                                | —                                                                                    |

## Refresh and deep-link behavior

- The selected business ID is stored locally and restored only if the signed-in
  user can still access that active business.
- Refreshing `/invoices/:id` reopens the correct invoice detail in the restored
  business context.
- Browser back/forward follows route history without reloading the application.
- Unknown paths display a Page Not Found action.
- `/design-system` is an internal diagnostic route and remains outside
  end-user navigation.

## Route guards

Authentication remains controlled by the existing boot/session sequence.

- Unauthenticated users see login/setup instead of protected content.
- Admin-only backup navigation is hidden from non-admin users.
- A non-admin direct visit to `/backup` displays Access Denied and does not
  mount the backup page.
- Write controls remain unavailable to viewers where they are globally scoped.
- Server-side tenant access and role middleware remain the security boundary
  for every API request.

Client route guards improve UX; they do not replace server authorization.

## Shell responsibilities

`AuthenticatedLayout` now owns:

- Viewport-constrained application frame
- Skip-to-content anchor
- Desktop/collapsed/mobile sidebar behavior
- Main shell composition

`AppShell` remains the integration boundary for authentication, business
context, global actions, updates and page transition state. Page-specific data
and route migration continue in later phases.

## Navigation behavior

- The sidebar is expanded or collapsed on desktop.
- Smaller widths use an off-canvas navigation drawer and backdrop.
- User profile and sign-out actions are grouped in a profile menu.
- Business switching is global and persisted locally.
- Breadcrumbs identify the active destination.
- A global Create action starts the invoice workflow for permitted roles.

## Validation evidence

Phase 3 browser verification covered:

- `/overview` → `/invoices` sidebar navigation
- Browser Back and Forward
- Refreshing `/invoices`
- Refreshing `/invoices/2` with invoice detail retained
- Selected business retained across detail refresh
- Mobile navigation opens, routes and closes
- Viewer direct navigation to `/backup` displays Access Denied
- Unknown route displays Page Not Found

Automated route mapping tests cover stable, legacy, invoice-detail and invalid
path behavior.
