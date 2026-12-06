# Changelog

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
