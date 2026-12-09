# Page Specifications 01 — Application Shell and Overview

**Routes:** `/overview` and authenticated shell  
**Primary job:** Understand the business position and move directly to the next useful action.

## Experience intent

The shell must make Lekhyra feel like one coherent desktop application, not a set of unrelated tabs. Navigation remains predictable while page content changes. The active business must always be obvious because financial numbers are business-scoped.

Overview is a working screen, not a marketing dashboard. A user should identify unpaid money, overdue accounts and the next action without interpreting a wall of charts.

## Authenticated shell

### Desktop layout

Use a stable left navigation rail containing:

- Lekhyra brand mark and product name.
- Business selector with active business name.
- Grouped navigation.
- Global Create action.
- Profile, lock and sign-out actions.
- A small system-status area for important backup/update warnings only.

The content area uses a consistent maximum width and page gutter. Page headers align to the same baseline. Do not let each page invent its own sidebar spacing, title treatment or action alignment.

### Navigation structure

**Workspace:** Overview, Invoices, Payments & Receivables, Clients.  
**Finance:** Reports, Tax & Compliance (GST and TDS), Banking, Quotes, Recurring.  
**Manage:** Businesses, Services & Items, Settings & Security, Backup & Recovery.  
**Support:** Help, About.

Only show destinations the role can access. Hiding a link is a usability decision, not an authorization control; the server still enforces access.

### Global Create menu

Provide shortcuts for Invoice, Client, Payment, Quote and Recurring Schedule. Each opens the canonical route or focused workflow. If Payment is launched without an invoice selected, ask for the client first; never silently select an arbitrary invoice. Block creation if the active business is missing or inaccessible.

## Business selector behavior

On switching business:

1. Confirm the user has access.
2. Persist the new selection.
3. Clear business-scoped query caches and transient selections.
4. Cancel or ignore in-flight responses for the previous business.
5. Reload the current route if valid; otherwise navigate to Overview.
6. Never render previous-business values under the new business label.

A brief loading state is preferable to displaying the wrong financial data.

## Overview hierarchy

### Header

Title: Overview. Supporting context: active business and reporting period. Controls: This month, Last month, This quarter, This financial year and Custom. Primary action: Create Invoice. Secondary actions: Record Payment and View Reports.

### Primary KPIs

1. **Outstanding** — unpaid balance at the selected as-of date. This is a balance, not period revenue.
2. **Collected** — payments received in the selected period, net of valid reversals according to the ledger's documented basis.
3. **Invoiced** — invoice value issued in the selected period, excluding drafts and cancelled documents unless explicitly stated otherwise.

Each card includes a short calculation label and period/as-of context. Do not mix lifetime balances with period totals without labeling them. A card is clickable only if its destination reproduces the same scope and filters.

### Collections trend

Show a six-month collections trend using the same definition as the Collected KPI. Include month labels and values, a text/table equivalent, a meaningful no-data state and no forecast unless forecast data is modeled.

### Needs Attention

This is the highest-priority section below KPIs. Prioritize:

- Overdue invoice with amount and days overdue.
- Invoice due soon.
- Client with multiple overdue invoices.
- TDS certificate/reconciliation awaiting action.
- Backup failure or recovery warning, only when genuinely actionable.

Each row includes reason, amount/date where relevant and one primary next action. Do not duplicate the same invoice in multiple cards. Use a bounded list with View All.

### Recent activity

Show recent invoices and recent payments as separate compact lists. Each row answers who, what, when, how much and current status. Keep low-level audit events out of this area.

## First-use state

Do not show three large zero cards and an empty chart to a new user. Explain that the workspace is ready and show a short checklist: business profile, optional first client, optional first service and first invoice. Make Create First Invoice the strongest action. Do not block a non-GST business on GST configuration.

## Loading and error behavior

Load sections independently. A failed chart must not blank KPI cards. A failed attention query must not hide recent invoices.

- Initial load: skeletons with stable geometry; no false zero totals.
- Partial failure: retain successful sections and retry only the failed section.
- Backend unavailable: explain that the local service is unavailable and offer retry.
- No business access: show a selection/access state, not an empty dashboard.

## Responsive behavior

- Wide desktop: full sidebar and three KPI cards in one row.
- Laptop: compact sidebar; KPI row may wrap to two columns.
- Tablet: drawer navigation, two-column KPI layout and stacked sections.
- Mobile: one-column KPIs, compact attention rows and safe charts. Keep Create Invoice reachable without scrolling through decoration.

## Acceptance criteria

- Every navigation item has one canonical destination.
- Direct entry, refresh, back and forward work.
- Active business is visible and correct.
- Business switching never leaks previous-business data.
- Every KPI has a documented calculation and matching click-through.
- Every attention row has a real action.
- Partial section failure does not blank the page.
- Keyboard users can navigate the shell and identify the active route.
- No horizontal overflow at 320 CSS pixels or 200% zoom.
