# Lekhyra

> **Offline-first Indian GST, TDS & Banking Invoicing Desktop App**  
> Created by [Sanjyot Agureddy](https://github.com/sanjyotagureddy)

> **Important Statutory Notice:** **Lekhyra is NOT accredited, certified, or approved by GSTN, CBIC, CBDT, Income Tax Department, TRACES, ICAI, or any statutory/tax authority.** All tax calculations, GST splits, TDS amounts, reports, and PDFs are for internal bookkeeping and drafting only. Consult a **Chartered Accountant (CA)** or qualified tax/legal authority before filing returns or relying on outputs for statutory compliance.

## Key Features

- **Exact Integer-Paise Engine:** Deterministic GST (CGST/SGST/IGST), inclusive/exclusive pricing, rounding modes, and TDS rules (`194J`, `194C`, Form 16A reconciliation).
- **Multi-Business Isolation:** Separate business profiles, invoice sequences, bank accounts, and fail-closed per-business role permissions (`admin`, `accountant`, `viewer`).
- **Local Privacy & Bank Encryption:** Runs 100% locally on SQLite with AES-256-GCM encrypted bank accounts sealed via Windows DPAPI (`safeStorage`) and master key rotation.
- **Professional Vector PDFs:** 4 selectable light & Printer-Friendly (B&W) invoice layouts with Indian Rupees in words, Tenant & Client PAN/GSTIN, UPI QR codes, Authorized Signatory / Stamp boxes, and Tenant Ed25519 digital signature notices.
- **Disaster Recovery:** Hot `VACUUM INTO` backups, integrity checks (`PRAGMA integrity_check`), pre-restore safety snapshots, and optional custom sync folders (e.g., OneDrive).
- **Manual Update Checks:** Lekhyra never checks GitHub Releases automatically. An update check occurs only when you select **Check for Updates** in Settings & Users; if a newer release is found, a small update banner appears until dismissed.

## Licensing (Open-Source + Commercial)

Lekhyra is **dual-licensed** by **Sanjyot Agureddy**:

- **Open Source:** GNU Affero General Public License v3.0 or later ([LICENSE](./LICENSE)) — free for personal, freelancer, and open-source use with attribution preserved.
- **Commercial License:** Required for proprietary/closed-source embedding, white-labeling, commercial resale without full source disclosure, or proprietary SaaS hosting ([COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md)).

## Architecture Overview

- **`electron/`** — Desktop shell (`main.ts`, `preload.cts`) managing loopback API, Windows DPAPI (`safeStorage`) master-key sealing, and native file/folder dialogs.
- **`server/`** — Offline Express 5 API (`server/routes/`) backed by built-in `node:sqlite`, exact integer-paise GST/TDS calculator (`server/engine/`), Ed25519 signing & vector PDFKit rendering (`server/services/`).
- **`shared/`** — Isomorphic types, GST state codes, INR number-to-words formatter, and legal/compliance notices.
- **`src/`** — React 19 + Tailwind CSS + Phosphor Icons frontend with collapsible navigation, live invoice calculations, and accessible modals.

## Development & Build

```bash
pnpm install
pnpm run dev:web       # Web mode: API (3001) + Vite HMR (5173)
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
pnpm run electron:start
```

Windows packaging:

```bash
pnpm run dist:win:portable
pnpm run dist:win:nsis
pnpm run release:checksums   # writes release/SHA256SUMS.txt
pnpm run dist:win:release    # builds NSIS + Portable installers + SHA256SUMS.txt
```

## SQLite Runtime (`node:sqlite`) & Fallback Plan

Lekhyra uses Node.js 22+'s built-in `node:sqlite` (`DatabaseSync`) so Windows desktop builds require zero native C++ addon compilation (`node-gyp`) across Electron upgrades. Because `node:sqlite` carries `Experimental` status in Node 22+, all database construction and transaction primitives are isolated inside `server/db/database.ts` (`openDatabase`, `withTransaction`). If a future Node/Electron runtime ever introduces breaking `node:sqlite` behavior, the fallback plan is to swap `DatabaseSync` in `server/db/database.ts` for `better-sqlite3` (which shares the synchronous `.prepare(sql).get/all/run` and `.exec(sql)` surface) without changing services or route handlers.

## Release Signing, Auto-Updates, Checksums & Reproducible Builds

- **Why Windows SmartScreen blocks unsigned installers:** GitHub Release downloads carry Windows Mark-of-the-Web; unsigned `.exe` installers trigger Windows Defender SmartScreen warnings (and self-signed certificates do not satisfy SmartScreen on other machines).
- **Automated Signed GitHub Releases (`.github/workflows/release.yml`):** Pushing a `v*` tag builds, tests, packages `Lekhyra-Setup-<version>.exe`, `.blockmap`, `latest.yml`, `Lekhyra-Portable-<version>.exe`, and `SHA256SUMS.txt`, refreshes `.blockmap` & `latest.yml` post-signing, and verifies signatures with `Get-AuthenticodeSignature`. Configure **one** of these in GitHub Repository Secrets/Variables:
  - **Option A — SignPath Foundation (Free for Open-Source Software):** Repository Variable `SIGNPATH_ORGANIZATION_ID` (plus optional `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`, `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`) and Secret `SIGNPATH_API_TOKEN`. _(Code signing policy: [SECURITY.md](./SECURITY.md#code-signing-policy); free code signing provided by SignPath.io, certificate by SignPath Foundation.)_
  - **Option B — Microsoft Azure Trusted Signing:** `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_SIGNING_ENDPOINT`, `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`, `AZURE_SIGNING_PUBLISHER`.
  - **Option C — Authenticode `.pfx` Certificate:** `WIN_CSC_LINK` (base64 or path to `.pfx`) and `WIN_CSC_KEY_PASSWORD`.
- **In-App Self-Updating (`electron-updater`):** In installed desktop builds (NSIS `Setup.exe`), clicking **Check for Updates** in Settings -> About checks `latest.yml` on GitHub Releases with zero background polling, then downloads with progress in-app and provides **Restart & Install** (`autoUpdater.quitAndInstall`). Signed builds enforce Authenticode publisher verification (`verifyUpdateCodeSignature: true`). Portable `.exe` builds and browser/web mode fall back to direct download links because portable executables cannot overwrite themselves in-place.
- **Published SHA-256 Checksums:** `scripts/build-release.mjs` / `pnpm run release:checksums` generates `release/SHA256SUMS.txt` alongside release assets (`Get-FileHash <artifact> -Algorithm SHA256` on Windows).
- **Reproducible Build Notes:** Builds pin `engines.node >= 22`, exact `electron` version in `package.json`, and `pnpm install --frozen-lockfile`. Run `pnpm run format:check && pnpm run typecheck && pnpm run lint && pnpm test && pnpm run test:ui && pnpm run build` prior to packaging.

## Invoice Numbering & Financial Year Sequencing

- **GST Rule 46(b) Validation:** Issued invoice numbers (including configured `<prefix>-<FY>-<seq>` patterns and manual numbers) are validated server- and client-side to remain within 16 characters using only `A–Z`, `0–9`, `-`, and `/`.
- **Monotonic Counter Across Financial Years:** `next_invoice_seq` advances continuously across financial years by design (`<PREFIX>-<FY>-<SEQ>`) rather than auto-resetting on April 1, while skipping any colliding invoice number. Administrators who prefer restarting from `0001` at the start of a new financial year can reset `Next Invoice Seq` in **My Businesses -> Edit Business**.

## Keyboard Shortcuts

- `Ctrl+K` / `Cmd+K` or `/` (outside text inputs): jump to Invoices and focus the search bar
- `N` or `Alt+N` (outside text inputs): open the New Invoice builder

Optional demo dataset for development/evaluation only:

```bash
SEED_DEMO=1 pnpm run dev
```

## Legal & Shipping Documentation

- [LICENSE](./LICENSE) — GNU AGPL-3.0-or-later License
- [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md) — Commercial & Dual-Licensing Terms
- [DISCLAIMER.md](./DISCLAIMER.md) — Statutory & Non-Accreditation Notice (Consult a CA)
- [TERMS.md](./TERMS.md) — Terms & Conditions of Use
- [PRIVACY.md](./PRIVACY.md) — Privacy & Offline Local Data Handling Notice
- [SECURITY.md](./SECURITY.md) — Local Security Architecture & Threat Model
- [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) — Open-Source Attributions
- [CHANGELOG.md](./CHANGELOG.md) — Release History
