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
