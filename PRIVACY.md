# Privacy & Local Data Handling Notice

**Software:** Lekhyra (`v1.0.3`)  
**Author:** Sanjyot Agureddy (https://github.com/sanjyotagureddy)

## 1. Offline-First, Local-First Architecture

Lekhyra runs entirely on your local computer:

- **Zero Telemetry & Zero Analytics:** Lekhyra does not collect usage telemetry, crash analytics, advertisements, or behavioral metrics.
- **No Cloud Storage:** Your businesses, client lists, invoices, TDS records, bank account numbers, audit logs, and passwords are never transmitted to servers operated by the author.
- **Local Network Loopback Only:** When running as a desktop app, the local API binds exclusively to loopback (`127.0.0.1`) on your machine.
- **Manual Update Checks Only:** Lekhyra does not make automatic background internet calls to check for updates. The app contacts GitHub Releases only after you explicitly select **Settings & Users -> App Updates -> Check for Updates**. That check may send the app version and standard network metadata to GitHub, but it does not upload your local business or accounting data.

## 2. Where Your Data Lives

- **Database:** Local SQLite database (`*.db`) stored in your application data directory (`%APPDATA%\Lekhyra\data\` on Windows or configured `DATA_DIR`).
- **Passwords:** Local user account passwords are salted and hashed using `crypto.scryptSync`. Plaintext passwords are never persisted.
- **Sensitive Bank Details:** Bank account numbers are encrypted at rest with AES-256-GCM. When running inside Electron on Windows, the 256-bit master encryption key is wrapped using the OS keychain (`safeStorage` / Windows DPAPI).

## 3. Backups & Cross-Machine Portability

- Automatic and manual snapshots are stored only in the local folder you configure (for example, a local drive, USB device, or your own OneDrive/Google Drive folder).
- **Important:** If you enable _"Include Encrypted Bank Master Key"_ (`master.key.bak`), an unwrapped key copy is placed beside backups so you can restore bank data on another PC. Only enable this if your backup destination is encrypted or strictly access-controlled.

## 4. Your Control Over Data

Because all records remain locally under your Windows user profile, you retain full ownership and can export (`.db` / `.csv`), back up, restore, or permanently delete your files at any time.
