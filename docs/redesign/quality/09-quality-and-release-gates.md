# Quality, Usability and Release Gates

## Quality principle

The redesign is not complete when it looks right in one screenshot. It is complete when key journeys are correct, resilient, accessible and visually consistent across supported sizes.

## Test layers

### Unit tests

Cover GST/TDS calculations, integer-paise arithmetic and rounding, invoice balance/status derivation, multi-invoice allocation, payment reversal, idempotency fingerprint matching, recurring period generation, statement balance logic and permission/business-scope helpers.

### API/integration tests

Cover authenticated business scoping, cross-business references, server-enforced roles, invoice issue concurrency, payment allocation atomicity, concurrent over-allocation, same idempotency key with changed payload, PDF/export authorization, backup verification, restore rollback and migration compatibility.

### Component/page tests

Every major page covers initial loading, empty state, partial data failure, full failure/retry, validation, permission denied, long names/large currency values and keyboard interaction/focus.

### End-to-end journeys

1. First run to first saved invoice draft.
2. Create client/service inline and return to invoice form.
3. Review summary without opening PDF; save draft.
4. Open optional PDF preview from summary.
5. Issue invoice and open detail.
6. Record partial payment.
7. Record one payment allocated across multiple invoices for one client.
8. Reject allocation exceeding balance or leaving unallocated remainder.
9. Reverse/correct payment and verify balances.
10. Generate client statement and compare PDF/CSV with screen.
11. Review GST and TDS independently.
12. Create recurring schedule, run twice and verify idempotency.
13. Create backup, verify and restore into test workspace.
14. Switch businesses and verify no stale data appears.

## Accessibility

- Keyboard-only operation for critical workflows.
- Visible focus and logical order.
- Accessible names for icon-only buttons.
- Dialog focus trap/restoration.
- Labels and announced validation errors.
- 200% zoom.
- 320 CSS pixel reflow.
- Contrast for text, borders, controls and focus.
- Reduced-motion behavior.
- Screen-reader-friendly table headers and chart equivalents.

## Visual verification matrix

Capture and inspect 1440px desktop, 1024px laptop, 768px tablet, 390px mobile, 320px small mobile and 200% zoom.

Use realistic fixtures: long company/client names, 20+ line items, large amounts, partial payments, overdue states, no data and API failure. Do not test only idealized seed data.

## Performance

Measure time to usable Overview, invoice list latency at representative volumes, receivables latency/pagination, client detail/statement latency, report export, one-page/multi-page PDF generation, backup and restore duration.

Set budgets after baseline measurement rather than inventing arbitrary thresholds. Investigate regressions against baseline.

## Release gates

Release candidate is not ready until:

- Typecheck, lint, unit, integration and UI tests pass.
- Production build succeeds.
- Database migration and backup compatibility tests pass.
- Critical journeys pass end to end.
- No cross-business data access test succeeds.
- Invoice/payment totals reconcile exactly.
- PDF documents pass content/layout assertions.
- Accessibility checks pass for critical tasks.
- Visual matrix has been reviewed.
- Release notes and rollback procedure are written.
- Known limitations are disclosed.

## Product success measures

Use as usability test targets and calibrate with real task testing:

- Clean install to first saved draft: under 8 minutes.
- Find overdue receivable: under 15 seconds.
- Create repeat-client invoice: under 60 seconds after client selection.
- Record simple payment: under 30 seconds.
- Open known invoice: under 10 seconds.
- Critical keyboard-only tasks complete without mouse.
- Invoice/payment/statement reconciliation: 100%.
- Unauthorized business access: 100% rejected.
- Supported backup restore: exact record and financial reconciliation.

## Evidence and sign-off

For each phase attach test command/result, relevant screenshots, migration/query-plan evidence where relevant, known issues/decisions and reviewer sign-off. A tracker item is complete only when evidence exists.
