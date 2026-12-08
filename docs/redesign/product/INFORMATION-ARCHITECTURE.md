# Lekhyra v2.0 Information Architecture

**Status:** Approved  
**Date:** 2026-12-08

## Navigation model

The authenticated application uses a responsive application shell with stable
URLs. Navigation is grouped by user intent rather than by backend module.

## Workspace

| Destination            | Proposed route | Purpose                                               |
| ---------------------- | -------------- | ----------------------------------------------------- |
| Overview               | `/overview`    | Receivables-led daily financial overview              |
| Invoices               | `/invoices`    | Drafts, issued invoices, credit/debit notes           |
| Payments & Receivables | `/receivables` | Outstanding, overdue, collections and payment history |
| Clients                | `/clients`     | Client directory and client detail                    |

## Finance

| Destination      | Proposed route | Purpose                                                   |
| ---------------- | -------------- | --------------------------------------------------------- |
| Reports          | `/reports`     | Revenue, invoice, collection, receivables and tax reports |
| Tax & Compliance | `/tax`         | Landing page for GST and TDS                              |
| GST              | `/tax/gst`     | GST configuration, rates and period records               |
| TDS              | `/tax/tds`     | TDS ledger, certificates and reconciliation               |
| Banking          | `/banking`     | Bank accounts and payment instructions                    |

GST and TDS remain separate routes, services, tables and calculation logic.

## Manage

| Destination         | Proposed route | Purpose                                                |
| ------------------- | -------------- | ------------------------------------------------------ |
| Businesses          | `/businesses`  | Business profiles and access                           |
| Services & Items    | `/services`    | Reusable services and expenses                         |
| Settings & Security | `/settings`    | Account, users, application and security preferences   |
| Backup & Recovery   | `/backup`      | Backup state, create, verify, restore and key recovery |

## Support

| Destination | Proposed route | Purpose                                       |
| ----------- | -------------- | --------------------------------------------- |
| Help        | `/support`     | User documentation entry and common workflows |
| About       | `/about`       | Version, legal documents and statutory notice |

Legal dialogs may remain overlays when opened from a route; they must also be
reachable through `/about`.

## Detail and workflow routes

| Workflow                   | Proposed route                            |
| -------------------------- | ----------------------------------------- |
| New invoice                | `/invoices/new`                           |
| Invoice detail             | `/invoices/:invoiceId`                    |
| Edit draft                 | `/invoices/:invoiceId/edit`               |
| Revise invoice             | `/invoices/:invoiceId/revise`             |
| Record payment             | `/receivables/payments/new?invoiceId=:id` |
| Payment history            | `/receivables/payments`                   |
| Payment detail/allocations | `/receivables/payments/:paymentId`        |
| Client detail              | `/clients/:clientId`                      |
| Client statement           | `/clients/:clientId/statement`            |
| New client                 | `/clients/new`                            |
| Business detail            | `/businesses/:businessId`                 |
| Service detail/edit        | `/services/:serviceId`                    |
| Quote list/detail          | `/quotes` and `/quotes/:quoteId`          |
| Recurring schedules        | `/recurring`                              |

Query parameters may represent filters, date periods, search and list sorting.
Filter changes should be shareable and back/forward-safe.

## Global shell

Authenticated layout:

- Sidebar navigation
- Business selector
- Global Create menu
- Theme selector
- Lock and profile menu
- Banner region for backup/update warnings
- Main content
- Persistent statutory footer

Public/setup layouts:

- Login
- First-run setup
- Restore
- Forced password change
- Workspace lock
- Backend unavailable
- 403 access denied
- 404 not found

## Existing-to-new mapping

| Current destination/state  | Target destination                                               |
| -------------------------- | ---------------------------------------------------------------- |
| Dashboard tab              | `/overview`                                                      |
| Invoice tax list tab       | `/invoices`                                                      |
| Quotes subtab              | `/quotes`                                                        |
| Recurring subtab           | `/recurring`                                                     |
| Invoice builder state      | `/invoices/new` or `/invoices/:id/edit`                          |
| Invoice detail modal       | `/invoices/:id`                                                  |
| Payment modal from invoice | `/receivables/payments/new?invoiceId=:id`                        |
| GST tab                    | `/tax/gst`                                                       |
| TDS tab                    | `/tax/tds`                                                       |
| Bank Accounts tab          | `/banking`                                                       |
| Clients & Services tab     | Split to `/clients` and `/services`                              |
| Invoice Templates subtab   | Business detail/template route under `/businesses/:id/templates` |
| My Businesses tab          | `/businesses`                                                    |
| Reports & Exports tab      | `/reports`                                                       |
| Backup & Data tab          | `/backup`                                                        |
| Settings & Users tab       | `/settings`                                                      |
| Theme control              | Persistent shell control                                         |
| Workspace lock             | Shell action leading to lock layout                              |
| Legal buttons/modal        | `/about` and retain lightweight modal shortcut                   |
| Seal verifier              | `/support/verify-seal`                                           |

## Obsolete or duplicate destinations

- The combined **Clients & Services** destination is retired after its two
  destinations are migrated.
- Dashboard TDS reconciliation actions are retained as one Needs Attention
  link, not repeated as multiple cards.
- Payment entry should have one canonical route; invoice-row and receivables
  actions open it with invoices preselected where applicable.
- Technical business identity and invoice numbering leave the dashboard and
  move to business detail/settings.
- The current active-tab state is retired after route compatibility migration.

## Role-aware navigation

### Admin

Sees:

- All product routes
- Business management
- User/access management
- Settings administration
- Backup and restore

### Accountant

Sees:

- Assigned/all-scope business workflows
- Invoice, client, receivable, tax, banking and report routes
- Own account and application preferences permitted by existing policy

Does not see or cannot activate:

- User administration
- Business deletion/creation unless supported by policy
- Backup/restore administration

### Viewer

Sees:

- Read-only dashboard, invoice, client, receivable, report and tax data for
  assigned businesses

Cannot activate:

- Create/edit/issue/cancel/reverse/restore mutations

Server authorization remains mandatory even when navigation is hidden.

## Route conventions

- Plural nouns for collections: `/invoices`, `/clients`, `/businesses`.
- Numeric identifiers for persisted records.
- Creation uses `/new`.
- Edit/operation routes use action suffixes only when a distinct full page is
  needed; otherwise use modal state on the route.
- Search, page, sort, period and status use query parameters.
- Route changes reset page-scoped state unless query parameters explicitly
  preserve it.
- A business context is global to the authenticated shell and never inferred
  from UI-only state.
- Refresh, direct entry and back/forward must resolve consistently.

## Phase 1 approval requested

- Navigation groups and labels
- Proposed route taxonomy
- Split of Clients & Services and invoice subfeatures
- Role-aware visibility behavior

## Approval

Navigation groups, route taxonomy, the Clients/Services split and role-aware
visibility were approved on 2026-12-08.
