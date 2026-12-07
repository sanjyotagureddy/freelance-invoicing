# Security Policy

## Local Security Architecture

Lekhyra is designed for single-workstation / small-office local operation:

- **No Hardcoded Credentials:** First-run launch requires configuring a custom administrator account (minimum 10-character password, `scrypt` hashed).
- **Fail-Closed Tenant Access:** Non-admin users can only access business entities explicitly assigned by an administrator.
- **Encrypted Bank Storage:** Bank account numbers are stored encrypted with AES-256-GCM. Under Electron on Windows, the master key is protected by OS DPAPI (`safeStorage`). Admins can rotate the master key at any time from Backup & Data.
- **Tamper-Evident Append-Only Audit Trail:** Logins, user changes, master key rotations, bank reveals, tax overrides, invoice changes, archival exports, and restores are written to `audit_logs` with SQLite `BEFORE UPDATE` / `BEFORE DELETE` append-only triggers, a SHA-256 hash chain verified by the admin audit viewer, `ON DELETE SET NULL` foreign keys, and log carry-forward across database restores. _(Note: like any local-first SQLite file, an OS administrator on the workstation can still copy or replace the `.db` file outside the application; keep full-disk encryption and offsite backups enabled.)_

## Security Boundaries & Operational Guidance

- Physical or OS-administrator access to a machine running Lekhyra can compromise unlocked user sessions or files in the Windows user profile. Use full-disk encryption (BitLocker) and strong Windows login credentials.
- Avoid leaving _Include Encrypted Bank Master Key_ enabled unless backups are stored in encrypted storage.

## Reporting a Vulnerability

If you discover a security vulnerability in Lekhyra, please open an issue or private report via the maintainer's GitHub repository (`https://github.com/sanjyotagureddy`).

## Code Signing Policy

- Official Windows release installers (`Lekhyra-Setup-<version>.exe`, `Lekhyra-Portable-<version>.exe`) are built strictly from tagged commits in the public GitHub repository (`sanjyotagureddy/freelance-invoicing`) via [`.github/workflows/release.yml`](.github/workflows/release.yml).
- **Author & Build Approver:** Sanjyot Agureddy (`@sanjyotagureddy`), repository maintainer.
- **Privacy Guarantee:** This program will not transfer any user, tax, financial, or telemetry information to other networked systems unless explicitly requested by the user (see [PRIVACY.md](./PRIVACY.md)).
- Free open-source code signing support target: SignPath.io / SignPath Foundation (when `SIGNPATH_ORGANIZATION_ID` & `SIGNPATH_API_TOKEN` are enabled in CI), or Authenticode `.pfx` / Azure Trusted Signing.
