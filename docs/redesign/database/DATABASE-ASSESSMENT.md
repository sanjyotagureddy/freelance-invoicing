# Database and Persistence Assessment

**Status:** Phase 0 complete  
**Baseline schema:** v14

## Authoritative implementation

- Schema definition: `server/db/schema.ts`
- Versioned migration implementation: `server/db/database.ts`
- Schema version mechanism: `PRAGMA user_version`
- Backup and restore: `server/services/backupService.ts`
- Encryption/keyring: `server/utils/crypto.ts`

The application uses Node 22+ built-in synchronous SQLite through
`DatabaseSync`, with WAL mode and foreign keys enabled.

## Current schema shape

The persisted schema contains 28 application/support tables, 443 columns, 57
foreign-key clauses and 97 `CHECK` clauses, including:

- Access and identity: users, sessions, passkeys, user/business access
- Core catalog: businesses, clients, contacts, services, invoice templates
- Tax: GST configuration/rates, TDS configuration/rules/certificates/ledger
- Documents: invoices, invoice items, revisions, GST details, TDS details
- Collections: payments
- Productivity: quotes and recurring invoices
- Recovery/configuration: settings and migration tracking
- Audit: append-only audit logs

The schema also contains 24 named indexes and two triggers preventing updates
or deletion of audit log rows. The verified runtime for the audit was Node
v26.14.0 with SQLite 3.54.1.

The persisted table inventory is:

`app_settings`, `applied_migrations`, `audit_logs`, `bank_accounts`,
`businesses`, `client_contacts`, `clients`, `gst_configurations`, `gst_rates`,
`invoice_items`, `invoice_revisions`, `invoice_tax_details`,
`invoice_tds_details`, `invoice_templates`, `invoices`, `payments`, `quotes`,
`recurring_invoices`, `services`, `sessions`, `tds_certificates`,
`tds_configurations`, `tds_rules`, `tds_transactions`,
`user_business_access`, `users`, `webauthn_challenges`,
and `webauthn_credentials`.

## Financial representation

Amounts are stored as integer paise:

- Invoice line values
- GST components
- TDS amounts and credit receivable
- Gross and net totals
- Payments
- Invoice cash received and remaining balance

This representation is compatible with the existing tax and money engines and
should not be converted to floating-point or browser-side calculations during
the redesign.

## Payment model

The existing model supports:

- One payment record linked to one invoice
- Multiple partial payments per invoice
- Overpayment rejection
- Payment-method, date, reference, bank account and note capture
- Transactional invoice-balance updates
- Paid and partially-paid status transitions
- Reversal with actor, timestamp and reason
- Payment receipts
- Audit entries for payment and reversal actions

A payment cannot currently be allocated to multiple invoices, and unapplied
payments are not represented. These are product capabilities, not proven schema
defects. They require a product decision only if required by v2.0.

## Invoice invariants

Relevant invariants enforced in application/service logic include:

- Draft invoices must be issued before receiving payments.
- Cancelled invoices cannot receive or reverse payments.
- Issued invoice modifications create revision history.
- Cash already received cannot exceed a revised net payable amount.
- Draft-to-issued transition allocates a permanent invoice number.
- Payments update cash received and remaining balance in one transaction.
- Issued invoice calculations use the authoritative server tax engine.
- Signed invoices are invalidated when financially revised.

## Migration safeguards

The database opens with these safeguards:

1. Reject a schema newer than the running application supports.
2. Identify missing migrations by `PRAGMA user_version`.
3. Create a pre-migration `VACUUM INTO` snapshot.
4. Apply each pending migration inside `BEGIN IMMEDIATE`.
5. Roll back a failed migration.
6. Re-enable foreign keys after migrations that require them to be disabled.

Fourteen versioned migrations are present.

## Data locations and demo isolation

- Default web/development data: `${process.cwd()}/.data`
- Optional application override: `DATA_DIR` or `DB_PATH`
- Electron data: `${app.getPath('userData')}/data`
- Database: `freelance_invoicing.db`
- Backups: `${DATA_DIR}/backups`
- Active encryption keyring: data-directory `master.keyring.json` and related
  legacy `master.key`
- Optional paired backup key: `Lekhyra-Keys/<backup-name>.key.json`
- Demo data is created only through `SEED_DEMO=1` at startup or the explicit
  admin demo-load action and only seeds an empty business catalog.

Invoice PDFs and payment receipts are generated from persisted source records;
the application does not rely on a separate PDF datastore for correctness.

## Backup and restore safeguards

Backups use SQLite `VACUUM INTO` for a consistent hot snapshot. Restore:

1. Verifies integrity and required tables.
2. Rejects incompatible or newer schemas.
3. Creates a pre-restore safety snapshot.
4. Captures the current audit chain.
5. Stages the replacement database.
6. Retains a rollback file while replacing the live database.
7. Reopens and migrates the restored database.
8. Invalidates sessions.
9. Merges audit entries recorded after the backup where possible.
10. Performs an encrypted-column readability check.

Backup keys are paired by backup identity. Legacy key-ring folder names are
still recognized for compatibility.

## Redesign database recommendation

The current evidence supports **retaining the database and extending it
additively only where a target workflow proves a concrete gap**.

There is no Phase 0 evidence supporting a schema rewrite. In particular:

- The payment model already supports the core collection workflow.
- Financial values already use exact integer paise.
- Tenant isolation and role access are represented in the schema.
- Migration and restore controls already exist.
- Audit history is append-only.
- Encrypted data uses recoverable key versions.

Possible additive work should be evaluated, not assumed, for:

- Dedicated client statements or receivable follow-up state
- Multi-invoice payment allocations
- Unapplied payments
- Server-side dashboard date-range summaries
- Route-specific pagination and search indexes

## Approval gates for schema changes

Every proposed schema change must document:

1. The user or business requirement it solves.
2. Why existing tables and APIs are insufficient.
3. Source data and encryption impact.
4. Constraint compatibility with existing records.
5. Upgrade and rollback behavior.
6. Migration reconciliation queries.
7. Backup and post-migration restore evidence.
8. Separate retention or cleanup approval.

## Phase 0 result

The persisted synthetic v1.0.2-equivalent fixture was queried directly and
matched the authoritative schema version. Counts, columns, constraints,
foreign keys, indexes and triggers were inspected before the populated restore
exercise. No table or data-store rewrite is justified by the audit.
