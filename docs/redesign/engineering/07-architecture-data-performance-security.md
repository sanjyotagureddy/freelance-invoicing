# Architecture, Data, Performance and Security Specification

## Architectural guardrails

This is a product/experience redesign of a local-first application, not a mandate to replace the backend or move data to a hosted service.

Preserve the current local SQLite model and migration/backup guarantees unless a separately reviewed technical proposal proves a change is necessary. The UI may be reorganized while domain rules remain authoritative.

## Routing and page ownership

Use one canonical route registry and route components. A page must not independently parse `window.location` or invent a second navigation model.

Primary routes:

- `/overview`
- `/invoices`, `/invoices/new`, `/invoices/:invoiceId`, `/invoices/:invoiceId/edit`
- `/receivables`, `/receivables/payments`, `/receivables/payments/new`, `/receivables/payments/:paymentId`
- `/clients`, `/clients/new`, `/clients/:clientId`, `/clients/:clientId/statement`
- `/quotes`, `/quotes/:quoteId`, `/recurring`
- `/reports`, `/tax/gst`, `/tax/tds`, `/banking`
- `/businesses`, `/businesses/:businessId`, `/services`, `/settings`, `/backup`, `/about`

Use query parameters for search, period, status, client, sort and page state when they should survive refresh/back/forward. Keep legacy paths as explicit redirects during migration.

## API contracts

List endpoints support server-side page/pageSize or a documented cursor model, stable sort, validated search/filters and pagination metadata (`items`, `totalCount`, `page`, `pageSize`, `totalPages`) for offset pagination.

For very large or frequently changing lists, evaluate keyset/cursor pagination. Do not fetch every invoice/payment/client just to slice the first page in React.

Summary endpoints return server-calculated totals with explicit period and calculation basis. The browser does not recreate financial rules from raw collections.

Mutation endpoints return persisted authoritative results and stable identifiers. Failed operations are never represented as success.

## Financial invariants

- Monetary values remain integer paise in persisted/domain calculations.
- UI formatting converts paise for display without changing source precision.
- Tax calculations remain server-authoritative.
- Invoice totals, payment allocations, statements and reports reconcile to source records.
- Historical invoice/quote line snapshots are immutable with respect to future catalog edits.
- Payment and allocation writes are atomic.
- Reversal/correction is audited and does not erase history.
- No unapplied credit balance is introduced in v2.0.
- GST and TDS remain separate domains.

## Idempotency and concurrency

For retryable financial mutations:

- Require or generate an idempotency key at the operation boundary.
- Persist a canonical request fingerprint alongside the key.
- Same key + same payload returns the original result.
- Same key + different payload returns a conflict.
- Use database transactions and uniqueness/locking strategy to prevent duplicate invoice issue and over-allocation.
- UI disables duplicate submit while in flight, but correctness never relies on the UI.

Payment allocation re-checks invoice balances inside the transaction because a displayed balance may become stale before submit.

## SQLite performance

Current SQLite/WAL behavior is appropriate for a local-first single-workspace workload when queries are bounded and measured. Do not add indexes speculatively.

1. Capture representative data volumes and slow query traces.
2. Inspect query plans with EXPLAIN QUERY PLAN.
3. Add indexes for measured filter/sort patterns.
4. Verify write overhead and database size after adding indexes.
5. Keep report aggregation in SQL where possible.
6. Avoid loading all audit/payment/invoice rows for client-side filtering.
7. Profile synchronous database calls and PDF/backup/report generation.
8. Move expensive work to workers only when profiling demonstrates UI/event-loop blocking.

Candidate indexes to benchmark include business-scoped invoice due-date/status, payment client/date and payment date. These are candidates, not unconditional migrations.

## Background work

Recurring generation, backup, PDF and large report exports need observable execution behavior. Every operation exposes what is running, business/schedule/report scope, start time/outcome, safe failure reason, retry/recovery action and idempotency/replay behavior.

Do not trigger consequential recurring invoice issuance as a hidden side effect of loading the app shell.

## Security and tenant isolation

For every read/write route:

- Authenticate user.
- Resolve business from trusted server-side context.
- Verify user access to that business.
- Verify referenced clients, invoices, payments and bank accounts belong to the same business.
- Enforce role permissions on the server.
- Avoid revealing whether an inaccessible record exists.

Test direct API requests, not only hidden buttons. Include cross-business invoice reads, payment allocation, PDF download, exports, audit logs, backup access and sensitive bank reveal.

Never log passwords, tokens, full bank details or full invoice/payment payloads.

## Errors and observability

Use consistent categories: validation, authentication/authorization, conflict/stale financial state, not found, local backend unavailable, storage/backup/PDF failure and unexpected internal error.

Logs include correlation/request IDs, operation type, safe business scope identifier, duration and outcome. Do not include sensitive payloads. UI messages are actionable and do not expose stack traces or SQL.

## Acceptance criteria

- Primary routes are refresh-safe.
- Lists are bounded and paginated.
- Financial summaries are server-authoritative.
- Same idempotency key with changed payload is rejected.
- Payment allocation is atomic and concurrency-safe.
- Business isolation is tested at API level.
- Expensive operations are measured before being moved to workers.
- SQLite remains the default local store unless a separate architecture decision is approved.
