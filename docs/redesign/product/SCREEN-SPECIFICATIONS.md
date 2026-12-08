# Lekhyra v2.0 Screen Specifications

**Status:** Approved  
**Date:** 2026-12-08

All screens use the light-only pastel system, business context where relevant,
server-authoritative data and standard loading/error/empty behavior.

## Common screen requirements

- Page title and concise purpose text
- Stable route
- Business context for business-scoped screens
- Primary action at the right of the page header
- Shared filter/search pattern
- Loading skeleton for initial data
- Inline/section retry for partial failure
- Empty state with one useful next action
- Responsive table behavior or compact cards
- Keyboard-visible focus and announced field errors
- Role-aware actions; server authorization remains authoritative

## 1. Application shell and navigation

**Purpose:** Persistent navigation, business context and global actions.  
**Roles:** All authenticated roles with role-aware destinations.  
**Data:** Current user, businesses, selected business, settings, update/backup
state.  
**Actions:** Navigate, switch business, create, lock, sign out, change theme.  
**Errors:** 401 logout; 403 access denied; inaccessible business failure.  
**Responsive:** Expanded/collapsed desktop sidebar; compact navigation at
smaller widths.  
**Acceptance:** No viewport overflow; refresh/deep links work; business switch
never displays stale previous-business data.

## 2. Overview

**Purpose:** Actionable financial summary centered on receivables.  
**Data:** Period-bounded outstanding, invoiced, collected, drafts, TDS pending,
attention items and recent invoices.  
**Primary actions:** Create Invoice, Record Payment, Add Client, View Reports.  
**Empty:** First-use checklist and Create First Invoice.  
**Acceptance:** All totals reconcile; every KPI and attention item opens a real
filtered destination.

## 3. Invoice list

**Purpose:** Find and act on invoices.  
**Roles:** Viewer read; accountant mutate; admin full.  
**Filters:** Search, status, period, client, business where relevant.  
**Actions:** View, edit draft, issue, duplicate, PDF, pay, revise, cancel/note.  
**States:** Separate draft/issued/partial/paid/cancelled labels; URL filters.  
**Acceptance:** Server-authoritative pagination and row actions remain
status/permission-safe.

## 4. Invoice creation wizard

**Purpose:** Create or issue an invoice with reduced cognitive load.  
**Steps:** Client/dates, items, review/PDF.  
**Inline actions:** Create client or service.  
**Data:** Business, clients, services, rates, rules, templates, banks.  
**Validation:** Required parties, dates, positive items, rate/date rules,
invoice-number and tax override validation.  
**States:** Unsaved indicator, calculating, ready/stale, saving, retry.  
**Acceptance:** Failed save reports failure; draft and issue are distinct;
duplicate issue submissions are blocked.

## 5. Invoice detail

**Purpose:** Authoritative invoice record and lifecycle.  
**Sections:** Overview, parties, lines, tax/TDS, payment history, PDF,
revision/audit timeline.  
**Actions:** PDF, record payment, edit draft, revise, duplicate, cancel, sign,
create credit/debit note as permitted.  
**Acceptance:** Detail URL survives refresh; historical records are readable;
duplicated drafts do not inherit issued identity/payments.

## 6. Client directory

**Purpose:** Search, create and archive clients.  
**Data:** Identity, contact, tax treatment and financial summary.  
**Actions:** Create, view, edit, archive; filters/search.  
**Acceptance:** Archived clients remain available to historical invoices and
can be excluded from active creation defaults.

## 7. Client detail and statement

**Purpose:** Client relationship and reconciled account.  
**Sections:** Contact/tax, invoiced, collected, outstanding, invoices, payments
and statement.  
**Actions:** Edit, new invoice, statement export.  
**Acceptance:** Client totals equal underlying records and export matches the
on-screen statement.

## 8. Payments

**Purpose:** Record and review collections.  
**Route:** Payment history plus focused record-payment page/drawer.  
**Data:** Client, payment total, date, amount, method, bank, reference,
reversal status and one or more invoice allocations.  
**Validation:** Positive amount, remaining balance, allowed invoice status and
tenant ownership; allocations must equal the received total.  
**Acceptance:** Concurrent/duplicate requests cannot overpay; reversals preserve
history and update every affected invoice/client balance; payment detail lists
all active allocations.

## 9. Receivables

**Purpose:** Prioritize money owed and follow-up.  
**Primary metric:** Total outstanding.  
**Supporting views:** Overdue, due soon, invoice-wise, client-wise.  
**Actions:** Filter, open invoice, statement, record payment, export.  
**Acceptance:** Totals reconcile, overdue boundary is explicit, every row leads
to a valid action.

## 10. GST

**Purpose:** Configure and review GST separately from TDS.  
**Sections:** Effective configuration, rates, period summary, source invoices
and reports.  
**Validation:** Effective dates, state, GSTIN/rate and taxability constraints.  
**Acceptance:** Calculation basis and period appear; labels do not imply filing
or government approval.

## 11. TDS

**Purpose:** Review deduction, certificate and reconciliation state.  
**Sections:** Overview, rules/configuration, ledger, certificates/Form 16A.  
**Statuses:** Pending, partial, reconciled, disputed; certificate verification
statuses remain explicit.  
**Acceptance:** TDS totals and source invoices reconcile; no GST records are
silently merged into TDS logic.

## 12. Banking

**Purpose:** Manage receiving accounts and instructions.  
**Data:** Public masked account details, bank, IFSC, UPI, type and default.  
**Sensitive behavior:** Account reveal remains authenticated and server-side.  
**Acceptance:** Historical invoice/payment references remain valid after an
account is archived or disabled.

## 13. Reports

**Purpose:** Explain and export source-derived business data.  
**Reports:** Revenue, invoice, collection, receivables, GST, TDS,
client/business where supported.  
**Filters:** Standardized date and business selectors.  
**Acceptance:** Export and on-screen totals match source records; period and
calculation basis are displayed.

## 14. Businesses

**Purpose:** Manage profiles, business identity, tax defaults and access.  
**Actions:** Create, edit, activate/archive, assign users, select active
business.  
**Acceptance:** Switch refreshes every route; archive preserves history; user
access cannot cross business boundaries.

## 15. Services and items

**Purpose:** Maintain reusable service/expense catalog.  
**Data:** Description, kind, price, SAC/tax default, status.  
**Actions:** Search, create, edit, archive and select within invoice creation.  
**Acceptance:** Historical invoice values remain unchanged after catalog edits.

## 16. Settings and security

**Purpose:** Manage account, application and security preferences.  
**Sections:** Account, password/PIN/passkey, users/access, app preferences,
audit, legal/about.  
**Acceptance:** Sensitive values stay out of UI/logs; admin-only routes and
actions are clear; server restrictions remain intact.

## 17. Backup and recovery

**Purpose:** Explain and execute safe local recovery.  
**Sections:** Backup state, configuration, manual backup, verification, restore,
recovery key.  
**Actions:** Choose directory, create, verify, restore, export/import recovery
material.  
**Acceptance:** Consequences are explicit; replacement requires confirmation;
restored database, encrypted fields and PDFs are verified.

## 18. Login and first-run setup

**Purpose:** Secure access and shortest safe route to first invoice.  
**First run:** Start new or restore, account, recovery/backup, minimal business,
optional client, first invoice.  
**Login:** Password/passkey, recovery/error states, forced password change,
lock screen.  
**Acceptance:** Restored users do not repeat setup; interrupted onboarding
resumes; non-GST users are not blocked by irrelevant fields.

## Cross-screen empty/loading/error contract

| State             | Required behavior                                              |
| ----------------- | -------------------------------------------------------------- |
| Initial load      | Skeleton or meaningful progress; do not show false zero totals |
| Partial load      | Render unaffected sections and identify failed ones            |
| No records        | Explain why and provide the most useful create/import action   |
| Save failure      | Preserve form state and field errors; no success toast         |
| Access denied     | Explain lack of access without exposing record detail          |
| Offline backend   | Retry; do not degrade into a false successful state            |
| Operation success | Confirm actual persisted state and provide next action         |

## Phase 1 acceptance

## Approval

The audience, scope, navigation, screen inventory and current-to-target mapping
were approved on 2026-12-08. v2.0 includes multi-invoice payment allocation;
its additive schema remains subject to Phase 12 design and migration gates.
