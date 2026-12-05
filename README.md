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
```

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
