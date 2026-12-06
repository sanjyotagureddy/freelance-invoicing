export type LegalDocId = 'disclaimer' | 'terms' | 'privacy' | 'licenses';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export interface LegalDocumentSpec {
  id: LegalDocId;
  tabLabel: string;
  title: string;
  subtitle: string;
  sections: LegalSection[];
}

export const LEGAL_DOCUMENTS: Record<LegalDocId, LegalDocumentSpec> = {
  disclaimer: {
    id: 'disclaimer',
    tabLabel: 'Tax & Non-Accreditation',
    title: 'Statutory & Non-Accreditation Notice',
    subtitle:
      'Important compliance boundaries — consult a Chartered Accountant (CA) or tax authority',
    sections: [
      {
        heading: 'Not an Accredited or Government-Certified Tax App',
        paragraphs: [
          'Lekhyra is an independent, offline bookkeeping and invoicing application. It is NOT accredited, certified, registered, audited, or approved by GSTN, CBIC, CBDT, the Income Tax Department of India, TRACES, ICAI, NPCI, RBI, or any government or statutory tax authority.',
          'Lekhyra does not connect to government Invoice Registration Portals (IRP), issue signed e-Invoice IRNs, generate e-Way bills, or file GSTR-1/3B or TDS returns.',
        ],
      },
      {
        heading: 'Consult a Chartered Accountant (CA) or Legal Tax Authority',
        paragraphs: [
          'All CGST/SGST/IGST splits, place-of-supply rules, TDS deductions (such as Sections 194J and 194C), Form 16A reconciliation figures, and invoice drafts are calculated solely from user-configured rules.',
          'Software output does NOT constitute accounting, tax, or legal advice. Always review and verify tax rates, SAC/HSN classifications, reverse-charge or composition applicability, e-Invoicing thresholds, and statutory filings with a practicing Chartered Accountant (CA) or qualified tax/legal authority.',
        ],
      },
    ],
  },
  terms: {
    id: 'terms',
    tabLabel: 'Terms & Conditions',
    title: 'Terms & Conditions of Use',
    subtitle: 'Effective December 7, 2026 · Lekhyra v1.0.3',
    sections: [
      {
        heading: '1. Dual License & Permitted Use',
        paragraphs: [
          'Lekhyra is dual-licensed by Sanjyot Agureddy (Copyright 2026) under the GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later) for open-source compliance, with Commercial Licenses available for proprietary/closed-source embedding, white-labeling, or SaaS hosting.',
          'All author attribution and copyright notices must be preserved. Bundled open-source components remain governed by their respective licenses. By installing or using Lekhyra, you agree to use the software at your own risk for lawful internal invoicing and bookkeeping.',
        ],
      },
      {
        heading: '2. User Responsibility for Statutory Accuracy & Backups',
        paragraphs: [
          'You are solely responsible for validating business registrations, GSTIN/PAN inputs, tax effective dates, client details, invoice numbering compliance, and statutory e-Invoice/e-Way mandates.',
          'You are responsible for workstation security, local password hygiene, and verifying independent backups before updates or restores.',
        ],
      },
      {
        heading: '3. Disclaimer of Warranties & Limitation of Liability',
        paragraphs: [
          'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TAX COMPLIANCE, OR NON-INFRINGEMENT.',
          'IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR TAX PENALTIES, INTEREST, MISSED FILINGS, DATA LOSS, OR ANY DIRECT OR CONSEQUENTIAL DAMAGES ARISING FROM USE OF THIS SOFTWARE.',
        ],
      },
    ],
  },
  privacy: {
    id: 'privacy',
    tabLabel: 'Privacy & Local Data',
    title: 'Privacy & Local Data Handling Notice',
    subtitle: '100% offline SQLite workstation storage · Zero telemetry',
    sections: [
      {
        heading: 'Zero Telemetry & No External Servers',
        paragraphs: [
          'Lekhyra transmits no analytics, usage metrics, crash reports, or customer/invoice records to external servers. In desktop mode, the local API binds strictly to loopback (127.0.0.1).',
        ],
      },
      {
        heading: 'Encryption & Backup Custody',
        paragraphs: [
          'Account passwords are salted and hashed using Node crypto scrypt. Bank account numbers are encrypted using AES-256-GCM; on Windows desktop, the master key is sealed via Windows DPAPI (Electron safeStorage).',
          'If you enable "Include Encrypted Bank Master Key" in backups, an unwrapped key copy (master.key.bak) is written beside your snapshots for cross-PC recovery. Keep backup folders encrypted or access-restricted.',
        ],
      },
    ],
  },
  licenses: {
    id: 'licenses',
    tabLabel: 'Licenses & Notices',
    title: 'Dual License (AGPL-3.0 / Commercial) & Third-Party Notices',
    subtitle:
      'AGPL-3.0-or-later + Commercial Licensing & runtime attributions (full files in installed legal/ directory)',
    sections: [
      {
        heading: 'GNU AGPL-3.0-or-later — Open-Source License',
        paragraphs: [
          'Copyright (c) 2026 Sanjyot Agureddy (https://github.com/sanjyotagureddy). Free to use, inspect, modify, and redistribute under the GNU Affero General Public License v3.0 or later, provided all author credits and copyright notices remain intact and any modified, redistributed, or network-hosted derivative publishes complete corresponding source code.',
        ],
      },
      {
        heading: 'Commercial License & Trademark Policy',
        paragraphs: [
          'Proprietary embedding, white-labeling, commercial OEM resale without full source disclosure, or closed-source hosted SaaS deployments require a separate paid Commercial License from Sanjyot Agureddy (see COMMERCIAL_LICENSE.md). Neither AGPL-3.0 nor open-source use grants rights to the Lekhyra name or logo marks.',
        ],
      },
      {
        heading: 'Third-Party Components',
        paragraphs: [
          'Built with Electron (MIT / Chromium notices), Node.js (MIT), React (MIT), Express (MIT), PDFKit (MIT), qrcode (MIT), Phosphor Icons (MIT), Zod (MIT), and Tailwind CSS (MIT). Full NOTICE and LICENSE documents ship with the application package.',
        ],
      },
    ],
  },
};
