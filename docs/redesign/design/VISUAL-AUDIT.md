# Existing UI Visual and UX Audit

**Status:** Phase 0 complete  
**Audited:** 2026-12-08  
**Visual baseline:** v1.0.2 structure using the approved Soft Sage light theme

## Evidence set

Screenshots are stored in `docs/redesign/design/assets/`.

| Surface                | Evidence                              |
| ---------------------- | ------------------------------------- |
| Login                  | `login-sage-1440.png`                 |
| Dashboard              | `dashboard-sage-1440.png`             |
| Invoices               | `invoices-sage-1440.png`              |
| GST                    | `gst-sage-1440.png`                   |
| TDS                    | `tds-sage-1440.png`                   |
| Banking                | `banking-sage-1440.png`               |
| Clients and services   | `clients-services-sage-1440.png`      |
| Reports                | `reports-sage-1440.png`               |
| Businesses             | `businesses-sage-1440.png`            |
| Backup                 | `backup-sage-1440.png`                |
| Settings               | `settings-sage-1440.png`              |
| Invoice detail dialog  | `invoice-detail-dialog-sage-1440.png` |
| Payment dialog         | `payment-dialog-sage-1440.png`        |
| Smaller desktop layout | `dashboard-sage-1024.png`             |

The screenshots use synthetic demo data only.

The main application uses a 24px page inset (`p-6`), with 20px standard card
padding, 12px card radius and 4px-base spacing. Typography uses Manrope with
system fallbacks; financial content uses tabular numerals. The design
system phase should retain these as baselines and formalize line-height tokens.

## Measured shell dimensions

| Element                  | 1440px viewport |     1024px viewport |
| ------------------------ | --------------: | ------------------: |
| Expanded sidebar         |           256px |               256px |
| Collapsed sidebar        |            68px |                68px |
| Main workspace at 1024px |             N/A |               768px |
| Header at 1024px         |             N/A | 89px after wrapping |
| Invoice detail dialog    |     896 × 630px |                 N/A |
| Payment dialog           |     512 × 449px |                 N/A |

The redesign must use viewport-constrained shell sizing. A `w-0`, `min-w-0`
flex workspace and `max-w-[100vw]` application frame are required to prevent
wide content from expanding the entire body beyond the Electron window.

## Current control dimensions

- Compact action buttons: 32px high
- Default shared input/select baseline: 40px
- Sidebar navigation item: approximately 40px
- Standard table row: approximately 48px
- Standard card padding: 20px
- Card radius: 12px
- Standard dialog radius: 16px

These values already match the proposed Phase 2 dimensions closely. The next
phase should normalize exceptions rather than change the dimensions again.

## Findings, priority and response

### P0 — Header overflow at smaller desktop widths

The old shell allowed header controls and the main workspace to expand the body
past the viewport. New Invoice could visually overlap the theme control target.

**Baseline response:** the application frame is viewport-constrained and the
header wraps. This must receive a regression test during Phase 3.

### P1 — Navigation and page state are not addressable

The sidebar changes an `activeTab` state. Refreshing loses the current page and
detail dialogs do not have URLs.

**Redesign response:** introduce stable routes before migrating feature pages.

### P1 — App shell owns too many unrelated states

`App.tsx` owns authentication, lock state, setup state, business context,
navigation, PDF/legal dialogs, update banners, keyboard shortcuts and page
selection.

**Redesign response:** split authenticated, public and setup layouts, while
moving page-owned state below the router.

### P1 — Excessively dense invoice surface

The invoice screen combines:

- Tax invoice list
- Quotes and proformas
- Recurring schedules
- Invoice builder
- Payment dialog
- PDF preview
- Revision and duplication modes

The table also includes substantial secondary GST/TDS detail.

**Redesign response:** separate invoices, quotes, recurring invoices, payments
and receivables into focused routes while keeping secondary data available in
details.

### P1 — Clients and services are combined under setup

This placement hides durable customer and catalog features behind technical
setup terminology.

**Redesign response:** provide first-class client and service/item destinations.

### P1 — Dashboard contains duplicate and technical information

The dashboard repeats TDS actions, exposes PAN/GSTIN details and uses several
charts where a smaller actionable summary would be more effective.

**Redesign response:** make outstanding receivables the primary KPI and move
identity/technical settings to business configuration.

### P2 — Inconsistent loading and empty behavior

Several screens provide their own loading messages or show static zero values
before data is available. Shared skeletons and retry states are inconsistent.

**Redesign response:** standardize page, section, table and form loading/error
components.

### P2 — Shared token adoption is partial

The application already uses semantic CSS variables, but page code still
contains one-off color, width, spacing and shadow values.

**Redesign response:** migrate page by page to documented shared components and
tokens; do not rewrite domain behavior in the same change.

### P2 — Invoice detail and payment are modal-only

The 896px invoice dialog and 512px payment dialog work at 1440px, but their
state is temporary and cannot be deep-linked.

**Redesign response:** retain small confirmations as dialogs, but move invoice
detail and full payment workflow to addressable pages.

### P2 — Missing statement and receivables destinations

Payments are available from invoice rows, but there is no consolidated
receivables, client statement or payment-history page.

**Redesign response:** add receivables after the existing one-invoice payment
model is preserved and tested.

## Loading, error, empty and success states

| Pattern                                 | Current state                                   |
| --------------------------------------- | ----------------------------------------------- |
| Backend unavailable                     | Explicit retry card                             |
| Workspace partial load                  | Explicit error alert with retry                 |
| Dashboard no invoices                   | Useful first-use empty state                    |
| Invoice list no records                 | Implemented                                     |
| Forms with failed saves                 | Inline/notification errors; preserve most state |
| Payment success                         | Toast and refreshed invoice state               |
| Backup/restore                          | Detailed status and confirmation flows          |
| Uniform skeletons                       | Missing                                         |
| Standard no-results state across tables | Inconsistent                                    |

## Theme and accessibility findings

- The approved visual direction is light-only.
- Supported themes are Soft Sage, Soft Sky and Soft Peach.
- Legacy dark/local-storage values migrate to Soft Sage.
- Focus states are present on shared controls and primary dialogs.
- Icon-only controls generally expose accessible labels.
- Dialogs use modal semantics and support Escape handling.
- Contrast must be measured after all pages adopt the final semantic tokens.
- No dark-theme screenshots are required because dark mode is explicitly out
  of scope.

## Phase 0 visual conclusion

The shell and existing shared primitives are a suitable migration base, but the
information architecture and routing are the primary UX blockers. The visual
redesign should preserve current domain pages while moving from tabs and
modal-only detail state to focused routes.
