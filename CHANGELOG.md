# Changelog

## [1.0.4] - 2026-12-09

### Financial & Tax Correctness

- **Credit Notes & Balances:** Issuing, revising, or cancelling a Credit Note now recomputes the original invoice's `remaining_balance_paise` and status; added Credit Note guards blocking cumulative notes >100%, notes dated before the original invoice, mismatched place of supply, and cancelling original invoices with active Credit Notes.
- **Credit Note TDS & Dashboard Netting:** Credit Notes now inherit/gate TDS applicability from the original invoice (preventing TDS on below-threshold notes) and net properly in Dashboard TDS Pending queries.
- **Reverse Charge (RCM):** Excluded GST from payable invoice totals (`gross_invoice_amount_paise` and `net_payable_paise`) while continuing to disclose GST amounts on RCM invoices.

### Experience, Accessibility & Architecture

- **Shell, Overview & Navigation:** Added Global Create menu, stale business-switch request cancellation, Command Palette (`/` or `Ctrl+K`) with keyboard shortcuts (`N`, `P`, `C`, `G → O/I/R`), 6-month collections trend (Chart/Table), Recent Payments, and first-use checklist.
- **Invoices & Catalogs:** Added Invoice Saved Views (`All`, `Drafts`, `Awaiting Payment`, `Overdue`, `Partially Paid`, `Paid`, `Cancelled`), filter-aware KPIs, Summary & Review modal with section jumps, list-first + modal create/edit for Clients, Services, Banking, GST, and TDS, plus bundled `SFS-2026-27-0001` sample PDFs for template previews.
- **Visual System & Backend:** Fixed WCAG contrast tokens across all 5 themes, added `AnimatedNumber` count-up/down transitions and tactile button/tab/dialog animations, added server-side invoice pagination (`GET /businesses/:businessId/invoices`), and added safe API timing telemetry.

## [1.0.3] - 2026-12-09

### UI Redesign & Brand System

- **60–30–10 Brand Colour System:** Introduced five cohesive 60–30–10 themes (`Forest`, `Ocean`, `Plum`, `Sand`, `Graphite`), updated navigation, surfaces, typography, design-system showcase, and shared UI primitives.
- **Dashboard & Overview:** Redesigned the overview around live receivables, period-scoped billing KPIs, clickable status filters, dynamic Needs Attention actions, and SQLite server-side summary aggregation.
- **Payments & Receivables Workspace:** Added dedicated Payments & Receivables screen with multi-invoice payment allocation, unapplied advance credits, payment reversals, follow-up tracking, aging report PDF/CSV, client statements, and individual payment receipt PDFs.
- **Revamped PDF Suite:** Unified invoices, credit/debit notes, quotes, payment receipts, aging reports, client statements, and tax/ledger report PDFs with the 60–30–10 brand colour system, business monogram badges, status pills, weighted report columns, KPI summary cards, and running `Page X of Y` footers.

## [1.0.2] - 2026-12-07

### Security & Authentication

- **Auth Hardening:** Added per-username and per-IP login throttling (`5` failed attempts / `15 min`), constant-timing dummy `scrypt` check for unknown/deactivated users with uniform `401` responses, `.max()` length bounds on auth schemas, audit `changed_by`/`reason` truncation, SHA-256 hashed 7-day sliding session tokens with startup and daily cleanup, revocation of other sessions on `changeOwnPassword`, automatic passkey removal on admin password reset or deactivation, and uniform non-enumerating + rate-limited WebAuthn endpoints.
- **Desktop & WebAuthn Isolation:** Pinned Electron `ipcMain` senders, external navigation, `shell.openPath` targets, and `@electron/fuses`; switched Electron and Vite dev servers to dual-stack `localhost` (`127.0.0.1` + `::1`) with server-pinned WebAuthn `rpID`/`origin`, deduplicated WebAuthn routes, and prevented credential ID overwrites with plain `INSERT`.
- **Encryption & Dependencies:** Added crash-safe master key rotation (`.next` staging), row-bound AES-GCM AAD, key derivation hardening, DPAPI backup key snapshots, portable passphrase recovery bundles / printable `LEK1-` recovery codes, and upgraded `zod` to `^4.6.7`.

### Invoicing, Ledger & Integrity Seals

- **Payment & Cancellation Controls:** Enforced transaction-level overpayment guards, ledger-preserving payment reversals (`is_reversed`), cancellation reason validation, blocking cancellation while active cash receipts exist, and displaying recorded **Payment Receipts Log** tables on partially paid and paid invoice PDFs.
- **GST Compliance & Revisions:** Enforced GST Rule 46(b) 16-character invoice number bounds, added chronological invoice date warnings, and labeled in-place invoice edits explicitly as internal revisions.
- **Self-Signed Integrity Seals:** Expanded signed invoice payloads (`v2`) to include bank remittance details, due dates, billing periods, notes, and full GST/TDS breakdowns; embedded portable `LEKHYRA_SEAL_V1` proofs into PDFs alongside `.lekhyra-seal.json` exports, standalone verification dialog + CLI (`node scripts/verify-seal.mjs`), `signed_by_user` tracking, and clarified self-signed software seal wording.

### Database, Audit & Backups

- **Versioned Migrations & Backups:** Added ordered `PRAGMA user_version` migrations (`v1`–`v8`) with automatic `VACUUM INTO` pre-migration snapshots, rollback-safe database restore, future-schema rejection, approved backup root validation, cached integrity checks, and off-request scheduled auto-backups.
- **Tamper-Evident Audit Trail & Soft-Delete:** Added SQLite append-only `BEFORE UPDATE`/`BEFORE DELETE` triggers and a SHA-256 hash chain on `audit_logs` carried forward across restores, escaped `LIKE` search wildcards (`%`, `_`, `\`), and replaced hard business deletion with soft-delete archiving, forced archive export, typed confirmation, and statutory retention guidance.
- **Backup Browser UX:** Added an interactive local folder and backup file selector dialog (`DirectoryPickerDialog`) and working **Open** folder action for local browser mode alongside Electron native dialogs.

## [1.0.1] - 2026-12-06

### Invoicing & Drafts

- Added draft invoice creation and editing, with drafts excluded from reports and revenue summaries.
- Added invoice preview for unsaved drafts and expense sub-items for reimbursable costs.
- Improved invoice line-item organization with separate service and expense sections.
- Added clearer invoice status accents, overflow actions, and compact tenant card layouts.

### Backups & Tenant Management

- Added monthly backup archiving and archived database restore support.
- Added full tenant client and bank account edit, enable/disable, and delete controls.
- Improved tenant assignment for all or selected users and added scalable user search and pagination.
- Added user edit/delete, session revocation, and paginated audit trail support.

## [1.0.0] - 2026-12-05

### Security & Setup

- Rebranded application to **Lekhyra** with author attribution (`Sanjyot Agureddy` — `@sanjyotagureddy`).
- Added first-run administrator onboarding (`min 10` character passwords), removed all default credentials, and made sample data seeding opt-in (`SEED_DEMO=1` or on-demand button).
- Enforced fail-closed per-business access control for non-admin accounts with one-time upgrade migration.
- Sealed the AES-256-GCM bank master key via Electron `safeStorage` (Windows DPAPI), defaulted `include_key_in_backup` to `0`, and added atomic master key rotation.
- Fixed GST rate selection to validate `is_active` and effective date bounds (`valid_from` / `valid_to`).

### Invoicing, Tax & Desktop Experience

- Integer-paise GST (`CGST/SGST/IGST`) & TDS (`194J`, `194C`, custom base, thresholds) computation engine with debounced live breakdown preview in the invoice builder.
- Multi-business tenant isolation, tenant deletion safeguards, Form 16A tracking, 7 CSV/ledger reports, and 3 customizable vector PDF invoice templates (`Executive Band`, `Classic Ledger`, `Minimal Slate`) with UPI QR codes, Billing Duration/Months selector, PAN, Signatory & Indian currency words.
- Automated & manual hot SQLite backups (`VACUUM INTO`) with integrity verification and guided restore.
- Added Terms & Conditions, Statutory Non-Accreditation Disclaimer, Privacy Notice, Security Policy, and Third-Party Notices.
