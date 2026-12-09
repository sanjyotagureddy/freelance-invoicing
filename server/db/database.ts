import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema.js';
import { findStateByCode } from '../../shared/indianStates.js';
import type { AuditChainStatusDTO, DataPathsDTO } from '../../shared/types.js';
import {
  getMasterKeyPath,
  hashSessionToken,
  reconcilePendingKeyRotation,
} from '../utils/crypto.js';
import { AppError, notFound } from '../utils/errors.js';

export const DEFAULT_PAYMENT_TERMS_EXECUTIVE = [
  '1. Payment is due on or before the due date via NEFT/RTGS/IMPS/UPI referencing the Invoice Number.',
  '2. Delayed payments beyond the due date may attract interest as mutually agreed.',
  '3. Where TDS applies, remit tax within statutory timelines and share Form 16A / TRACES credit.',
  '4. Report billing discrepancies within 7 business days. Subject to supplier local jurisdiction.',
].join('\n');

export const DEFAULT_PAYMENT_TERMS_CLASSIC = [
  'Certified that the particulars given above are true and correct.',
  '1. Payment is due on or before the due date via bank transfer referencing this Invoice Number.',
  '2. Where TDS applies, please remit within statutory timelines and share Form 16A credit.',
  '3. Subject to jurisdiction of the supplier registered office.',
].join('\n');

export const DEFAULT_PAYMENT_TERMS_MINIMAL = [
  '1. Payment due on or before the invoice due date referencing the Invoice Number.',
  '2. Please furnish Form 16A certificate if TDS has been deducted.',
  '3. Billing queries must be raised within 7 business days of receipt.',
].join('\n');

export function getDataPaths(dbPath?: string): DataPathsDTO {
  const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), '.data');
  const databasePath =
    dbPath || process.env.DB_PATH || path.resolve(dataDir, 'freelance_invoicing.db');
  const backupsDir = path.resolve(dataDir, 'backups');
  const keyPath = getMasterKeyPath();
  return { dataDir, databasePath, backupsDir, keyPath };
}

export interface VersionedMigration {
  version: number;
  name: string;
  disableForeignKeys?: boolean;
  up: (db: DatabaseSync) => void;
}

const MIGRATIONS: VersionedMigration[] = [
  {
    version: 1,
    name: 'core_schema_columns',
    up: (db) => {
      const cols = db.prepare('PRAGMA table_info(businesses)').all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has('invoice_prefix')) {
        db.exec("ALTER TABLE businesses ADD COLUMN invoice_prefix TEXT NOT NULL DEFAULT 'INV'");
      }
      if (!colNames.has('next_invoice_seq')) {
        db.exec('ALTER TABLE businesses ADD COLUMN next_invoice_seq INTEGER NOT NULL DEFAULT 1');
      }
      if (!colNames.has('seq_padding')) {
        db.exec('ALTER TABLE businesses ADD COLUMN seq_padding INTEGER NOT NULL DEFAULT 4');
      }
      if (!colNames.has('is_default')) {
        db.exec('ALTER TABLE businesses ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0');
      }
      if (!colNames.has('is_active')) {
        db.exec('ALTER TABLE businesses ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
      }
      if (!colNames.has('signatory_name')) {
        db.exec('ALTER TABLE businesses ADD COLUMN signatory_name TEXT');
      }
      if (!colNames.has('signature_image_data')) {
        db.exec('ALTER TABLE businesses ADD COLUMN signature_image_data TEXT');
      }
      if (!colNames.has('signing_public_key_pem')) {
        db.exec('ALTER TABLE businesses ADD COLUMN signing_public_key_pem TEXT');
      }
      if (!colNames.has('signing_private_key_encrypted')) {
        db.exec('ALTER TABLE businesses ADD COLUMN signing_private_key_encrypted TEXT');
      }
      if (!colNames.has('signing_key_fingerprint')) {
        db.exec('ALTER TABLE businesses ADD COLUMN signing_key_fingerprint TEXT');
      }

      const tmplCols = db.prepare('PRAGMA table_info(invoice_templates)').all() as Array<{
        name: string;
      }>;
      const tmplColNames = new Set(tmplCols.map((c) => c.name));
      if (!tmplColNames.has('show_amount_in_words')) {
        db.exec(
          'ALTER TABLE invoice_templates ADD COLUMN show_amount_in_words INTEGER NOT NULL DEFAULT 1'
        );
      }
      if (!tmplColNames.has('show_signature')) {
        db.exec(
          'ALTER TABLE invoice_templates ADD COLUMN show_signature INTEGER NOT NULL DEFAULT 1'
        );
      }
      if (!tmplColNames.has('show_qr_code')) {
        db.exec('ALTER TABLE invoice_templates ADD COLUMN show_qr_code INTEGER NOT NULL DEFAULT 1');
      }
      if (!tmplColNames.has('layout_style')) {
        db.exec(
          "ALTER TABLE invoice_templates ADD COLUMN layout_style TEXT NOT NULL DEFAULT 'EXECUTIVE_BAND'"
        );
      }

      const invCols = db.prepare('PRAGMA table_info(invoices)').all() as Array<{ name: string }>;
      const invColNames = new Set(invCols.map((c) => c.name));
      if (!invColNames.has('billing_period_from')) {
        db.exec('ALTER TABLE invoices ADD COLUMN billing_period_from TEXT');
      }
      if (!invColNames.has('billing_period_to')) {
        db.exec('ALTER TABLE invoices ADD COLUMN billing_period_to TEXT');
      }
      if (!invColNames.has('duration_months')) {
        db.exec('ALTER TABLE invoices ADD COLUMN duration_months INTEGER');
      }
      if (!invColNames.has('billing_period_label')) {
        db.exec('ALTER TABLE invoices ADD COLUMN billing_period_label TEXT');
      }
      if (!invColNames.has('digitally_signed')) {
        db.exec('ALTER TABLE invoices ADD COLUMN digitally_signed INTEGER NOT NULL DEFAULT 0');
      }
      if (!invColNames.has('signed_at')) {
        db.exec('ALTER TABLE invoices ADD COLUMN signed_at TEXT');
      }
      if (!invColNames.has('signed_by')) {
        db.exec('ALTER TABLE invoices ADD COLUMN signed_by TEXT');
      }
      if (!invColNames.has('signature_digest')) {
        db.exec('ALTER TABLE invoices ADD COLUMN signature_digest TEXT');
      }
      if (!invColNames.has('signature_value')) {
        db.exec('ALTER TABLE invoices ADD COLUMN signature_value TEXT');
      }
      if (!invColNames.has('signer_fingerprint')) {
        db.exec('ALTER TABLE invoices ADD COLUMN signer_fingerprint TEXT');
      }
      if (!invColNames.has('revision_number')) {
        db.exec('ALTER TABLE invoices ADD COLUMN revision_number INTEGER NOT NULL DEFAULT 0');
      }
      if (!invColNames.has('last_revision_reason')) {
        db.exec('ALTER TABLE invoices ADD COLUMN last_revision_reason TEXT');
      }
      if (!invColNames.has('last_revised_at')) {
        db.exec('ALTER TABLE invoices ADD COLUMN last_revised_at TEXT');
      }

      const itemCols = db.prepare('PRAGMA table_info(invoice_items)').all() as Array<{
        name: string;
      }>;
      const itemColNames = new Set(itemCols.map((c) => c.name));
      if (!itemColNames.has('item_date')) {
        db.exec('ALTER TABLE invoice_items ADD COLUMN item_date TEXT');
      }
      if (!itemColNames.has('sub_items_json')) {
        db.exec('ALTER TABLE invoice_items ADD COLUMN sub_items_json TEXT');
      }
      if (!itemColNames.has('item_kind')) {
        db.exec("ALTER TABLE invoice_items ADD COLUMN item_kind TEXT NOT NULL DEFAULT 'SERVICE'");
      }

      const serviceCols = db.prepare('PRAGMA table_info(services)').all() as Array<{
        name: string;
      }>;
      const serviceColNames = new Set(serviceCols.map((c) => c.name));
      if (!serviceColNames.has('item_kind')) {
        db.exec("ALTER TABLE services ADD COLUMN item_kind TEXT NOT NULL DEFAULT 'SERVICE'");
        db.exec(
          `UPDATE services SET item_kind = 'EXPENSE'
           WHERE lower(name) LIKE '%expense%'
              OR lower(name) LIKE '%travel%'
              OR lower(name) LIKE '%food%'
              OR lower(name) LIKE '%lodging%'
              OR lower(name) LIKE '%accommodation%'`
        );
      }

      const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
      const userColNames = new Set(userCols.map((c) => c.name));
      if (!userColNames.has('must_change_password')) {
        db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
      }
      if (!userColNames.has('access_scope')) {
        db.exec("ALTER TABLE users ADD COLUMN access_scope TEXT NOT NULL DEFAULT 'SELECTED'");
      }
    },
  },
  {
    version: 2,
    name: 'templates_printer_friendly_and_expense_defaults',
    disableForeignKeys: true,
    up: (db) => {
      // Rebuild invoice_templates if its CHECK constraint lacks PRINTER_FRIENDLY
      const tmplTableDef = db
        .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='invoice_templates'")
        .get() as { sql: string } | undefined;
      if (tmplTableDef && !tmplTableDef.sql.includes('PRINTER_FRIENDLY')) {
        db.exec(`
          CREATE TABLE invoice_templates_mig (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            business_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            layout_style TEXT NOT NULL DEFAULT 'EXECUTIVE_BAND' CHECK (layout_style IN ('EXECUTIVE_BAND', 'CLASSIC_LEDGER', 'MINIMAL_SLATE', 'PRINTER_FRIENDLY')),
            show_tax_section INTEGER NOT NULL DEFAULT 1 CHECK (show_tax_section IN (0, 1)),
            show_bank_section INTEGER NOT NULL DEFAULT 1 CHECK (show_bank_section IN (0, 1)),
            show_upi INTEGER NOT NULL DEFAULT 1 CHECK (show_upi IN (0, 1)),
            show_tds_section INTEGER NOT NULL DEFAULT 1 CHECK (show_tds_section IN (0, 1)),
            show_sac_code INTEGER NOT NULL DEFAULT 1 CHECK (show_sac_code IN (0, 1)),
            show_place_of_supply INTEGER NOT NULL DEFAULT 1 CHECK (show_place_of_supply IN (0, 1)),
            show_rounding_adjustment INTEGER NOT NULL DEFAULT 1 CHECK (show_rounding_adjustment IN (0, 1)),
            show_amount_in_words INTEGER NOT NULL DEFAULT 1 CHECK (show_amount_in_words IN (0, 1)),
            show_signature INTEGER NOT NULL DEFAULT 1 CHECK (show_signature IN (0, 1)),
            show_qr_code INTEGER NOT NULL DEFAULT 1 CHECK (show_qr_code IN (0, 1)),
            footer_notes TEXT,
            is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
          );
          INSERT INTO invoice_templates_mig (
            id, business_id, name, layout_style, show_tax_section, show_bank_section, show_upi,
            show_tds_section, show_sac_code, show_place_of_supply, show_rounding_adjustment,
            show_amount_in_words, show_signature, show_qr_code, footer_notes, is_default, created_at, updated_at
          )
          SELECT id, business_id, name, layout_style, show_tax_section, show_bank_section, show_upi,
            show_tds_section, show_sac_code, show_place_of_supply, show_rounding_adjustment,
            show_amount_in_words, show_signature, show_qr_code, footer_notes, is_default, created_at, updated_at
          FROM invoice_templates;
          DROP TABLE invoice_templates;
          ALTER TABLE invoice_templates_mig RENAME TO invoice_templates;
        `);
      }

      // Upgrade existing businesses so they get all 4 templates (including Printer-Friendly)
      const bizRows = db.prepare('SELECT id FROM businesses').all() as Array<{ id: number }>;
      for (const b of bizRows) {
        const existingTmpls = db
          .prepare(
            'SELECT id, name, layout_style, is_default FROM invoice_templates WHERE business_id = ?'
          )
          .all(b.id) as Array<{
          id: number;
          name: string;
          layout_style: string;
          is_default: number;
        }>;
        if (existingTmpls.length === 1 && existingTmpls[0].name === 'Standard Indian Tax Invoice') {
          db.prepare(
            "UPDATE invoice_templates SET name = 'Executive Clean', layout_style = 'EXECUTIVE_BAND' WHERE id = ?"
          ).run(existingTmpls[0].id);
        }
        const stylesPresent = new Set(existingTmpls.map((t) => t.layout_style));
        const hasDefault = existingTmpls.some((t) => t.is_default === 1);
        const insertTmpl = db.prepare(`
          INSERT INTO invoice_templates (
            business_id, name, layout_style, show_tax_section, show_bank_section, show_upi,
            show_tds_section, show_sac_code, show_place_of_supply, show_rounding_adjustment,
            show_amount_in_words, show_signature, show_qr_code, footer_notes, is_default
          ) VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, ?, ?)
        `);
        if (!stylesPresent.has('EXECUTIVE_BAND')) {
          insertTmpl.run(
            b.id,
            'Executive Clean',
            'EXECUTIVE_BAND',
            DEFAULT_PAYMENT_TERMS_EXECUTIVE,
            hasDefault ? 0 : 1
          );
        }
        if (!stylesPresent.has('CLASSIC_LEDGER')) {
          insertTmpl.run(
            b.id,
            'Classic Tax Ledger',
            'CLASSIC_LEDGER',
            DEFAULT_PAYMENT_TERMS_CLASSIC,
            0
          );
        }
        if (!stylesPresent.has('MINIMAL_SLATE')) {
          insertTmpl.run(
            b.id,
            'Minimal Studio Light',
            'MINIMAL_SLATE',
            DEFAULT_PAYMENT_TERMS_MINIMAL,
            0
          );
        }
        if (!stylesPresent.has('PRINTER_FRIENDLY')) {
          insertTmpl.run(
            b.id,
            'Printer-Friendly (B&W)',
            'PRINTER_FRIENDLY',
            DEFAULT_PAYMENT_TERMS_MINIMAL,
            0
          );
        }
      }

      // Default unpriced seeded expense presets to NON_GST (plain pass-through expenses)
      db.exec(
        `UPDATE services
         SET gst_taxability = 'NON_GST', gst_rate_id = NULL
         WHERE item_kind = 'EXPENSE'
           AND default_unit_price_paise = 0
           AND gst_taxability = 'TAXABLE'
           AND lower(name) IN (
             'travel & conveyance expense',
             'food & meal expense',
             'accommodation / lodging expense',
             'courier, printing & misc expense'
           )`
      );
    },
  },
  {
    version: 3,
    name: 'nullable_audit_logs_business_id',
    disableForeignKeys: true,
    up: (db) => {
      const auditCols = db.prepare('PRAGMA table_info(audit_logs)').all() as Array<{
        name: string;
        notnull: number;
      }>;
      if (auditCols.find((column) => column.name === 'business_id')?.notnull === 1) {
        db.exec(`
          CREATE TABLE audit_logs_nullable_migration (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            business_id INTEGER,
            entity_type TEXT NOT NULL,
            entity_id INTEGER NOT NULL,
            action TEXT NOT NULL,
            changed_by TEXT NOT NULL DEFAULT 'system',
            reason TEXT,
            old_values_json TEXT,
            new_values_json TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
          );
          INSERT INTO audit_logs_nullable_migration (
            id, business_id, entity_type, entity_id, action, changed_by, reason,
            old_values_json, new_values_json, created_at
          )
          SELECT id, business_id, entity_type, entity_id, action, changed_by, reason,
                 old_values_json, new_values_json, created_at
          FROM audit_logs;
          DROP TABLE audit_logs;
          ALTER TABLE audit_logs_nullable_migration RENAME TO audit_logs;
          CREATE INDEX IF NOT EXISTS idx_audit_logs_business_entity
            ON audit_logs(business_id, entity_type, entity_id, created_at);
        `);
      }
    },
  },
  {
    version: 4,
    name: 'backfill_presets_terms_access_and_invoice_seq',
    up: (db) => {
      const bizRows = db.prepare('SELECT id FROM businesses').all() as Array<{ id: number }>;

      const prebuiltServicesApplied = db
        .prepare("SELECT 1 FROM applied_migrations WHERE key = 'prebuilt_services_v1'")
        .get();
      if (!prebuiltServicesApplied) {
        for (const b of bizRows) {
          seedDefaultCatalogPresets(db, b.id);
        }
        db.prepare(
          "INSERT OR IGNORE INTO applied_migrations (key) VALUES ('prebuilt_services_v1')"
        ).run();
      }

      const termsUpgraded = db
        .prepare("SELECT 1 FROM applied_migrations WHERE key = 'invoice_payment_terms_v1'")
        .get();
      if (!termsUpgraded) {
        db.prepare('UPDATE invoice_templates SET footer_notes = ? WHERE footer_notes = ?').run(
          DEFAULT_PAYMENT_TERMS_EXECUTIVE,
          'Thank you for your business. Please remit payment by the due date.'
        );
        db.prepare('UPDATE invoice_templates SET footer_notes = ? WHERE footer_notes = ?').run(
          DEFAULT_PAYMENT_TERMS_CLASSIC,
          'Certified that the particulars given above are true and correct.'
        );
        db.prepare('UPDATE invoice_templates SET footer_notes = ? WHERE footer_notes = ?').run(
          DEFAULT_PAYMENT_TERMS_MINIMAL,
          'Thank you for your continued partnership.'
        );
        db.prepare(
          "INSERT OR IGNORE INTO applied_migrations (key) VALUES ('invoice_payment_terms_v1')"
        ).run();
      }

      const failClosedApplied = db
        .prepare("SELECT 1 FROM applied_migrations WHERE key = 'fail_closed_business_access_v1'")
        .get();
      if (!failClosedApplied) {
        const legacyUsers = db
          .prepare(
            `SELECT u.id, u.role FROM users u
             WHERE u.role != 'admin'
               AND NOT EXISTS (SELECT 1 FROM user_business_access uba WHERE uba.user_id = u.id)`
          )
          .all() as Array<{ id: number; role: string }>;
        const allBiz = db.prepare('SELECT id FROM businesses').all() as Array<{ id: number }>;
        if (legacyUsers.length > 0 && allBiz.length > 0) {
          const ins = db.prepare(
            'INSERT OR IGNORE INTO user_business_access (user_id, business_id, role) VALUES (?, ?, ?)'
          );
          for (const u of legacyUsers) {
            for (const b of allBiz) {
              ins.run(u.id, b.id, u.role);
            }
          }
        }
        db.prepare(
          "INSERT OR IGNORE INTO applied_migrations (key) VALUES ('fail_closed_business_access_v1')"
        ).run();
      }

      const seqHealed = db
        .prepare("SELECT 1 FROM applied_migrations WHERE key = 'heal_invoice_seq_v1'")
        .get();
      if (!seqHealed) {
        const businesses = db
          .prepare('SELECT id, invoice_prefix, next_invoice_seq FROM businesses')
          .all() as Array<{ id: number; invoice_prefix: string; next_invoice_seq: number }>;
        const invStmt = db.prepare('SELECT invoice_number FROM invoices WHERE business_id = ?');
        const updSeq = db.prepare('UPDATE businesses SET next_invoice_seq = ? WHERE id = ?');
        for (const biz of businesses) {
          const prefixUpper = (biz.invoice_prefix || 'INV').toUpperCase();
          const rows = invStmt.all(biz.id) as Array<{ invoice_number: string }>;
          let maxSeq = 0;
          for (const r of rows) {
            const num = String(r.invoice_number || '').trim();
            if (!num.toUpperCase().startsWith(`${prefixUpper}-`)) continue;
            const m = num.match(/-(\d+)$/);
            if (m) {
              const parsed = Number(m[1]);
              if (Number.isInteger(parsed) && parsed > maxSeq) maxSeq = parsed;
            }
          }
          if (maxSeq >= (biz.next_invoice_seq || 1)) {
            updSeq.run(maxSeq + 1, biz.id);
          }
        }
        db.prepare(
          "INSERT OR IGNORE INTO applied_migrations (key) VALUES ('heal_invoice_seq_v1')"
        ).run();
      }
    },
  },
  {
    version: 5,
    name: 'payment_reversal_columns',
    up: (db) => {
      const payCols = db.prepare('PRAGMA table_info(payments)').all() as Array<{ name: string }>;
      const payColNames = new Set(payCols.map((c) => c.name));
      if (!payColNames.has('is_reversed')) {
        db.exec(
          'ALTER TABLE payments ADD COLUMN is_reversed INTEGER NOT NULL DEFAULT 0 CHECK (is_reversed IN (0, 1))'
        );
      }
      if (!payColNames.has('reversed_at')) {
        db.exec('ALTER TABLE payments ADD COLUMN reversed_at TEXT');
      }
      if (!payColNames.has('reversed_by')) {
        db.exec('ALTER TABLE payments ADD COLUMN reversed_by TEXT');
      }
      if (!payColNames.has('reversal_reason')) {
        db.exec('ALTER TABLE payments ADD COLUMN reversal_reason TEXT');
      }
    },
  },
  {
    version: 6,
    name: 'audit_immutability_and_soft_delete',
    disableForeignKeys: true,
    up: (db) => {
      // 1. Add soft-delete columns to businesses
      const bizCols = db.prepare('PRAGMA table_info(businesses)').all() as Array<{ name: string }>;
      const bizColNames = new Set(bizCols.map((c) => c.name));
      if (!bizColNames.has('deleted_at')) {
        db.exec('ALTER TABLE businesses ADD COLUMN deleted_at TEXT');
      }
      if (!bizColNames.has('deleted_by')) {
        db.exec('ALTER TABLE businesses ADD COLUMN deleted_by TEXT');
      }

      // 2. Rebuild audit_logs with ON DELETE SET NULL, hash-chain columns, backfilled SHA-256 chain, and append-only triggers
      db.exec(`
        DROP TRIGGER IF EXISTS trg_audit_logs_no_update;
        DROP TRIGGER IF EXISTS trg_audit_logs_no_delete;
        CREATE TABLE audit_logs_immutable_migration (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          business_id INTEGER,
          entity_type TEXT NOT NULL,
          entity_id INTEGER NOT NULL,
          action TEXT NOT NULL,
          changed_by TEXT NOT NULL DEFAULT 'system',
          reason TEXT,
          old_values_json TEXT,
          new_values_json TEXT,
          prev_hash TEXT,
          entry_hash TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL
        );
        INSERT INTO audit_logs_immutable_migration (
          id, business_id, entity_type, entity_id, action, changed_by, reason,
          old_values_json, new_values_json, created_at
        )
        SELECT id, business_id, entity_type, entity_id, action, changed_by, reason,
               old_values_json, new_values_json, created_at
        FROM audit_logs
        ORDER BY id ASC;
        DROP TABLE audit_logs;
        ALTER TABLE audit_logs_immutable_migration RENAME TO audit_logs;
        CREATE INDEX IF NOT EXISTS idx_audit_logs_business_entity
          ON audit_logs(business_id, entity_type, entity_id, created_at);
      `);

      // Backfill deterministic hash chain before creating append-only triggers
      const existingRows = db
        .prepare(
          `SELECT id, business_id, entity_type, entity_id, action, changed_by, reason,
                  old_values_json, new_values_json, created_at
           FROM audit_logs
           ORDER BY id ASC`
        )
        .all() as Array<{
        id: number;
        business_id: number | null;
        entity_type: string;
        entity_id: number;
        action: string;
        changed_by: string;
        reason: string | null;
        old_values_json: string | null;
        new_values_json: string | null;
        created_at: string;
      }>;

      const updHashStmt = db.prepare(
        'UPDATE audit_logs SET prev_hash = ?, entry_hash = ? WHERE id = ?'
      );
      let prevHash = 'GENESIS';
      for (const row of existingRows) {
        const entryHash = computeAuditEntryHash({
          prevHash,
          businessId: row.business_id,
          entityType: row.entity_type,
          entityId: row.entity_id,
          action: row.action,
          changedBy: row.changed_by,
          reason: row.reason,
          oldValuesJson: row.old_values_json,
          newValuesJson: row.new_values_json,
          createdAt: row.created_at,
        });
        updHashStmt.run(prevHash, entryHash, row.id);
        prevHash = entryHash;
      }

      db.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
        BEFORE UPDATE ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'audit_logs is append-only: updates are forbidden');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
        BEFORE DELETE ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'audit_logs is append-only: deletes are forbidden');
        END;
      `);
    },
  },
  {
    version: 7,
    name: 'invoice_signed_by_user',
    up: (db) => {
      const invCols = db.prepare('PRAGMA table_info(invoices)').all() as Array<{ name: string }>;
      const invColNames = new Set(invCols.map((c) => c.name));
      if (!invColNames.has('signed_by_user')) {
        db.exec('ALTER TABLE invoices ADD COLUMN signed_by_user TEXT');
      }
    },
  },
  {
    version: 8,
    name: 'hashed_session_tokens_and_cleanup',
    up: (db) => {
      const nowIso = new Date().toISOString();
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
      const rows = db.prepare('SELECT token FROM sessions').all() as Array<{ token: string }>;
      const upd = db.prepare('UPDATE sessions SET token = ? WHERE token = ?');
      for (const r of rows) {
        if (typeof r.token === 'string' && r.token.length > 0) {
          upd.run(hashSessionToken(r.token), r.token);
        }
      }
    },
  },
  {
    version: 9,
    name: 'fuel_mileage_expense_preset',
    up: (db) => {
      const bizRows = db.prepare('SELECT id FROM businesses').all() as Array<{ id: number }>;
      for (const b of bizRows) {
        seedDefaultCatalogPresets(db, b.id);
      }
    },
  },
  {
    version: 10,
    name: 'configurable_stamp_visibility',
    up: (db) => {
      const bizCols = db.prepare('PRAGMA table_info(businesses)').all() as Array<{ name: string }>;
      const bizColNames = new Set(bizCols.map((c) => c.name));
      if (!bizColNames.has('show_stamp')) {
        db.exec(
          'ALTER TABLE businesses ADD COLUMN show_stamp INTEGER NOT NULL DEFAULT 1 CHECK (show_stamp IN (0, 1))'
        );
      }

      const tmplCols = db.prepare('PRAGMA table_info(invoice_templates)').all() as Array<{
        name: string;
      }>;
      const tmplColNames = new Set(tmplCols.map((c) => c.name));
      if (!tmplColNames.has('show_stamp')) {
        db.exec(
          'ALTER TABLE invoice_templates ADD COLUMN show_stamp INTEGER NOT NULL DEFAULT 1 CHECK (show_stamp IN (0, 1))'
        );
      }
    },
  },
  {
    version: 11,
    name: 'consultant_charges_per_day_default',
    up: (db) => {
      db.exec(
        `UPDATE services
         SET default_unit_price_paise = 100000,
             description = 'Default professional consulting & advisory per-day fee (configurable)'
         WHERE lower(name) = 'consultant charges'
           AND default_unit_price_paise = 2500000`
      );
    },
  },
  {
    version: 12,
    name: 'indian_gst_tds_compliance_v1',
    up: (db) => {
      const gstCols = db.prepare('PRAGMA table_info(gst_configurations)').all() as Array<{
        name: string;
      }>;
      const gstColNames = new Set(gstCols.map((c) => c.name));
      if (!gstColNames.has('lut_arn')) {
        db.exec('ALTER TABLE gst_configurations ADD COLUMN lut_arn TEXT');
      }

      const invCols = db.prepare('PRAGMA table_info(invoices)').all() as Array<{ name: string }>;
      const invColNames = new Set(invCols.map((c) => c.name));
      if (!invColNames.has('document_type')) {
        db.exec(
          "ALTER TABLE invoices ADD COLUMN document_type TEXT NOT NULL DEFAULT 'INVOICE' CHECK (document_type IN ('INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE'))"
        );
      }
      if (!invColNames.has('original_invoice_id')) {
        db.exec(
          'ALTER TABLE invoices ADD COLUMN original_invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL'
        );
      }
      if (!invColNames.has('reverse_charge')) {
        db.exec(
          'ALTER TABLE invoices ADD COLUMN reverse_charge INTEGER NOT NULL DEFAULT 0 CHECK (reverse_charge IN (0, 1))'
        );
      }
      if (!invColNames.has('is_pure_agent_reimbursement')) {
        db.exec(
          'ALTER TABLE invoices ADD COLUMN is_pure_agent_reimbursement INTEGER NOT NULL DEFAULT 0 CHECK (is_pure_agent_reimbursement IN (0, 1))'
        );
      }
      if (!invColNames.has('lut_arn')) {
        db.exec('ALTER TABLE invoices ADD COLUMN lut_arn TEXT');
      }

      const taxCols = db.prepare('PRAGMA table_info(invoice_tax_details)').all() as Array<{
        name: string;
      }>;
      const taxColNames = new Set(taxCols.map((c) => c.name));
      if (!taxColNames.has('reverse_charge')) {
        db.exec(
          'ALTER TABLE invoice_tax_details ADD COLUMN reverse_charge INTEGER NOT NULL DEFAULT 0 CHECK (reverse_charge IN (0, 1))'
        );
      }

      // Finance Act 2025 (effective FY 2025-26) threshold updates on untouched preset rules
      db.exec(`
        UPDATE tds_rules
        SET threshold_paise = 5000000,
            single_transaction_threshold_paise = 5000000,
            description = 'Fees for professional services (Rs 50,000 FY threshold per Finance Act 2025, configurable)'
        WHERE section = '194J'
          AND is_preset = 1
          AND threshold_paise = 3000000;

        UPDATE tds_rules
        SET threshold_paise = 2000000,
            single_transaction_threshold_paise = 2000000,
            description = 'Commission or brokerage fees (Rs 20,000 FY threshold per Finance Act 2025, configurable)'
        WHERE section = '194H'
          AND is_preset = 1
          AND threshold_paise = 1500000;

        UPDATE tds_rules
        SET threshold_paise = 5000000,
            single_transaction_threshold_paise = 5000000,
            description = 'Rent of plant, machinery or equipment (Rs 50,000/month threshold per Finance Act 2025)'
        WHERE name = 'Section 194I(a) - Rent of Plant & Machinery (2%)'
          AND is_preset = 1
          AND threshold_paise = 24000000;

        UPDATE tds_rules
        SET threshold_paise = 5000000,
            single_transaction_threshold_paise = 5000000,
            description = 'Rent of land, building or furniture (Rs 50,000/month threshold per Finance Act 2025)'
        WHERE name = 'Section 194I(b) - Rent of Land / Building / Furniture (10%)'
          AND is_preset = 1
          AND threshold_paise = 24000000;
      `);
    },
  },
  {
    version: 13,
    name: 'customer_contacts_notes_tags_and_autolock_v1',
    up: (db) => {
      const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
      const userColNames = new Set(userCols.map((c) => c.name));
      if (!userColNames.has('pin_hash')) {
        db.exec('ALTER TABLE users ADD COLUMN pin_hash TEXT');
      }
      if (!userColNames.has('pin_updated_at')) {
        db.exec('ALTER TABLE users ADD COLUMN pin_updated_at TEXT');
      }

      const settingsCols = db.prepare('PRAGMA table_info(app_settings)').all() as Array<{
        name: string;
      }>;
      const settingsColNames = new Set(settingsCols.map((c) => c.name));
      if (!settingsColNames.has('auto_lock_minutes')) {
        db.exec('ALTER TABLE app_settings ADD COLUMN auto_lock_minutes INTEGER NOT NULL DEFAULT 0');
      }

      const clientCols = db.prepare('PRAGMA table_info(clients)').all() as Array<{ name: string }>;
      const clientColNames = new Set(clientCols.map((c) => c.name));
      if (!clientColNames.has('notes')) {
        db.exec('ALTER TABLE clients ADD COLUMN notes TEXT');
      }
      if (!clientColNames.has('tags_json')) {
        db.exec("ALTER TABLE clients ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'");
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS client_contacts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_id INTEGER NOT NULL,
          business_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          role_title TEXT,
          email TEXT,
          phone TEXT,
          is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
          FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_client_contacts_client ON client_contacts(business_id, client_id);
      `);
    },
  },
  {
    version: 14,
    name: 'quotes_and_recurring_invoices_v1',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS quotes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          business_id INTEGER NOT NULL,
          client_id INTEGER NOT NULL,
          template_id INTEGER,
          bank_account_id INTEGER,
          quote_number TEXT NOT NULL,
          quote_type TEXT NOT NULL DEFAULT 'QUOTE' CHECK (quote_type IN ('QUOTE', 'ESTIMATE', 'PROFORMA')),
          status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'CONVERTED')),
          quote_date TEXT NOT NULL,
          valid_until TEXT,
          place_of_supply_state_code TEXT NOT NULL,
          place_of_supply_state_name TEXT NOT NULL,
          taxable_value_paise INTEGER NOT NULL DEFAULT 0,
          gst_amount_paise INTEGER NOT NULL DEFAULT 0,
          gross_amount_paise INTEGER NOT NULL DEFAULT 0,
          tds_amount_paise INTEGER NOT NULL DEFAULT 0,
          net_payable_paise INTEGER NOT NULL DEFAULT 0,
          payload_json TEXT NOT NULL,
          notes TEXT,
          converted_invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
          converted_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
          FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
          FOREIGN KEY (template_id) REFERENCES invoice_templates(id) ON DELETE SET NULL,
          FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL,
          UNIQUE (business_id, quote_number)
        );

        CREATE TABLE IF NOT EXISTS recurring_invoices (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          business_id INTEGER NOT NULL,
          client_id INTEGER NOT NULL,
          template_id INTEGER,
          bank_account_id INTEGER,
          title TEXT NOT NULL,
          frequency TEXT NOT NULL CHECK (frequency IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')),
          start_date TEXT NOT NULL,
          next_run_date TEXT NOT NULL,
          last_run_date TEXT,
          end_date TEXT,
          due_days INTEGER NOT NULL DEFAULT 15,
          auto_issue INTEGER NOT NULL DEFAULT 0 CHECK (auto_issue IN (0, 1)),
          payload_json TEXT NOT NULL,
          estimated_gross_paise INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
          FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
          FOREIGN KEY (template_id) REFERENCES invoice_templates(id) ON DELETE SET NULL,
          FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_quotes_business_date ON quotes(business_id, quote_date, status);
        CREATE INDEX IF NOT EXISTS idx_recurring_invoices_due ON recurring_invoices(business_id, is_active, next_run_date);
      `);
    },
  },
  {
    version: 15,
    name: 'payments_allocations_and_followups_v1',
    disableForeignKeys: true,
    up: (db) => {
      const invCols = db.prepare('PRAGMA table_info(invoices)').all() as Array<{ name: string }>;
      const invColNames = new Set(invCols.map((c) => c.name));
      if (!invColNames.has('follow_up_status')) {
        db.exec(
          "ALTER TABLE invoices ADD COLUMN follow_up_status TEXT NOT NULL DEFAULT 'NONE' CHECK (follow_up_status IN ('NONE', 'REMINDED', 'PROMISED', 'DISPUTED', 'ESCALATED'))"
        );
      }
      if (!invColNames.has('follow_up_notes')) {
        db.exec('ALTER TABLE invoices ADD COLUMN follow_up_notes TEXT');
      }
      if (!invColNames.has('next_follow_up_date')) {
        db.exec('ALTER TABLE invoices ADD COLUMN next_follow_up_date TEXT');
      }
      if (!invColNames.has('follow_up_updated_at')) {
        db.exec('ALTER TABLE invoices ADD COLUMN follow_up_updated_at TEXT');
      }
      if (!invColNames.has('follow_up_updated_by')) {
        db.exec('ALTER TABLE invoices ADD COLUMN follow_up_updated_by TEXT');
      }

      const payCols = db.prepare('PRAGMA table_info(payments)').all() as Array<{
        name: string;
        notnull: number;
      }>;
      const payColMap = new Map(payCols.map((c) => [c.name, c]));
      const invoiceIdCol = payColMap.get('invoice_id');
      const needsPaymentRebuild =
        (invoiceIdCol && invoiceIdCol.notnull === 1) ||
        !payColMap.has('unapplied_paise') ||
        !payColMap.has('idempotency_key');

      if (needsPaymentRebuild) {
        db.exec(`
          CREATE TABLE payments_v14_mig (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            business_id INTEGER NOT NULL,
            invoice_id INTEGER,
            client_id INTEGER NOT NULL,
            bank_account_id INTEGER,
            payment_date TEXT NOT NULL,
            amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
            unapplied_paise INTEGER NOT NULL DEFAULT 0 CHECK (unapplied_paise >= 0),
            payment_mode TEXT NOT NULL DEFAULT 'NEFT' CHECK (payment_mode IN ('NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'WIRE', 'CASH', 'OTHER')),
            reference_number TEXT,
            notes TEXT,
            idempotency_key TEXT,
            is_reversed INTEGER NOT NULL DEFAULT 0 CHECK (is_reversed IN (0, 1)),
            reversed_at TEXT,
            reversed_by TEXT,
            reversal_reason TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
            FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
            FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
            FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL
          );

          INSERT INTO payments_v14_mig (
            id, business_id, invoice_id, client_id, bank_account_id, payment_date,
            amount_paise, unapplied_paise, payment_mode, reference_number, notes,
            idempotency_key, is_reversed, reversed_at, reversed_by, reversal_reason, created_at
          )
          SELECT
            id, business_id, invoice_id, client_id, bank_account_id, payment_date,
            amount_paise, 0, payment_mode, reference_number, notes,
            NULL, is_reversed, reversed_at, reversed_by, reversal_reason, created_at
          FROM payments;

          DROP TABLE payments;
          ALTER TABLE payments_v14_mig RENAME TO payments;

          CREATE INDEX IF NOT EXISTS idx_payments_business_bank ON payments(business_id, bank_account_id, payment_date);
          CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(business_id, invoice_id);
          CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_idempotency ON payments(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
        `);
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS payment_allocations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          business_id INTEGER NOT NULL,
          payment_id INTEGER NOT NULL,
          invoice_id INTEGER NOT NULL,
          allocated_paise INTEGER NOT NULL CHECK (allocated_paise > 0),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
          FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
          FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
          UNIQUE (payment_id, invoice_id)
        );

        CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment ON payment_allocations(business_id, payment_id);
        CREATE INDEX IF NOT EXISTS idx_payment_allocations_invoice ON payment_allocations(business_id, invoice_id);

        INSERT OR IGNORE INTO payment_allocations (
          business_id, payment_id, invoice_id, allocated_paise, created_at
        )
        SELECT business_id, id, invoice_id, amount_paise, created_at
        FROM payments
        WHERE invoice_id IS NOT NULL;
      `);
    },
  },
  {
    version: 16,
    name: 'user_avatar_data_v1',
    up: (db) => {
      const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
      const userColNames = new Set(userCols.map((c) => c.name));
      if (!userColNames.has('avatar_data')) {
        db.exec('ALTER TABLE users ADD COLUMN avatar_data TEXT');
      }
    },
  },
];

export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export function getSchemaUserVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  return Number(row?.user_version ?? 0);
}

function createPreMigrationSnapshot(
  db: DatabaseSync,
  snapshotDir: string,
  fromVersion: number,
  toVersion: number
): void {
  fs.mkdirSync(snapshotDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const destPath = path.join(
    snapshotDir,
    `pre-migration-v${fromVersion}-to-v${toVersion}-${stamp}.db`
  );
  if (fs.existsSync(destPath)) return;
  const escaped = destPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
}

function runVersionedMigrations(
  db: DatabaseSync,
  options: { snapshotDir: string | null; isExistingDatabase: boolean }
): void {
  const currentVersion = getSchemaUserVersion(db);
  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    throw new AppError(
      `Database schema version v${currentVersion} is newer than this version of Lekhyra (supports up to v${CURRENT_SCHEMA_VERSION}). Update the application before opening this file.`,
      400,
      'SCHEMA_VERSION_TOO_NEW'
    );
  }

  // Brand-new databases already created by SCHEMA_SQL just need their initial version stamped
  if (!options.isExistingDatabase && currentVersion === 0) {
    db.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`);
    return;
  }

  const pending = MIGRATIONS.filter((m) => m.version > currentVersion);
  if (pending.length === 0) {
    return;
  }

  if (options.isExistingDatabase && options.snapshotDir) {
    createPreMigrationSnapshot(db, options.snapshotDir, currentVersion, CURRENT_SCHEMA_VERSION);
  }

  for (const migration of pending) {
    // PRAGMA foreign_keys MUST be toggled outside of an active transaction
    if (migration.disableForeignKeys) {
      db.exec('PRAGMA foreign_keys = OFF;');
    }
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        migration.up(db);
        db.exec(`PRAGMA user_version = ${migration.version};`);
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error if already aborted
        }
        throw err;
      }
    } finally {
      if (migration.disableForeignKeys) {
        db.exec('PRAGMA foreign_keys = ON;');
      }
    }
  }
}

export function ensureSystemDefaults(db: DatabaseSync, paths: DataPathsDTO): void {
  // Ensure singleton app_settings row (include_key_in_backup defaults to 0 for safety)
  const settingsRow = db.prepare('SELECT id FROM app_settings WHERE id = 1').get();
  if (!settingsRow) {
    db.prepare(
      `INSERT INTO app_settings (
        id, backup_directory, backup_folder_configured, auto_backup_enabled,
        auto_backup_frequency, max_backups_to_keep, include_key_in_backup
      ) VALUES (1, ?, 0, 1, 'daily', 10, 0)`
    ).run(paths.backupsDir);
  }

  // Ensure at least one active non-deleted business is marked default if businesses exist
  const defaultBiz = db
    .prepare(
      'SELECT id FROM businesses WHERE is_default = 1 AND is_active = 1 AND deleted_at IS NULL'
    )
    .get();
  if (!defaultBiz) {
    const firstActive = db
      .prepare(
        'SELECT id FROM businesses WHERE is_active = 1 AND deleted_at IS NULL ORDER BY id ASC LIMIT 1'
      )
      .get() as { id: number } | undefined;
    if (firstActive) {
      db.prepare('UPDATE businesses SET is_default = 1 WHERE id = ?').run(firstActive.id);
    }
  }
}

export function openDatabase(dbPath?: string): DatabaseSync {
  const paths = getDataPaths(dbPath);

  if (paths.databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(paths.databasePath), { recursive: true });
    fs.mkdirSync(paths.backupsDir, { recursive: true });
  }

  const db = new DatabaseSync(paths.databasePath);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
    db.exec('PRAGMA trusted_schema = OFF;');

    // Check schema version BEFORE running SCHEMA_SQL so future DBs fail immediately untouched
    const existingTable = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='businesses'")
      .get();
    const isExistingDatabase = Boolean(existingTable);
    if (getSchemaUserVersion(db) > CURRENT_SCHEMA_VERSION) {
      throw new AppError(
        `Database schema version v${getSchemaUserVersion(db)} is newer than this version of Lekhyra (supports up to v${CURRENT_SCHEMA_VERSION}). Update the application before opening this file.`,
        400,
        'SCHEMA_VERSION_TOO_NEW'
      );
    }

    const snapshotDir =
      paths.databasePath === ':memory:'
        ? null
        : dbPath && !process.env.DATA_DIR
          ? path.join(path.dirname(paths.databasePath), 'backups')
          : paths.backupsDir;

    db.exec(SCHEMA_SQL);
    runVersionedMigrations(db, { snapshotDir, isExistingDatabase });
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_idempotency ON payments(business_id, idempotency_key) WHERE idempotency_key IS NOT NULL;'
    );
    ensureSystemDefaults(db, paths);
    // Purge any expired session rows on every startup
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  } catch (err) {
    try {
      db.close();
    } catch {
      // ignore close error on failed init
    }
    throw err;
  }

  if (paths.databasePath !== ':memory:') {
    const samples: Array<{ payload: string; aad?: string }> = [];
    const bankSample = db
      .prepare('SELECT id, account_number_encrypted FROM bank_accounts LIMIT 1')
      .get() as { id: number; account_number_encrypted: string } | undefined;
    if (bankSample?.account_number_encrypted) {
      samples.push({
        payload: bankSample.account_number_encrypted,
        aad: `bank_accounts:${bankSample.id}`,
      });
    }
    const sigSample = db
      .prepare(
        'SELECT id, signing_private_key_encrypted FROM businesses WHERE signing_private_key_encrypted IS NOT NULL LIMIT 1'
      )
      .get() as { id: number; signing_private_key_encrypted: string } | undefined;
    if (sigSample?.signing_private_key_encrypted) {
      samples.push({
        payload: sigSample.signing_private_key_encrypted,
        aad: `businesses:${sigSample.id}:signing`,
      });
    }
    reconcilePendingKeyRotation(samples);
  }

  return db;
}

const txDepthByDb = new WeakMap<DatabaseSync, number>();

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  const depth = txDepthByDb.get(db) ?? 0;
  if (depth === 0) {
    db.exec('BEGIN IMMEDIATE');
    txDepthByDb.set(db, 1);
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback errors if already rolled back
      }
      throw err;
    } finally {
      txDepthByDb.delete(db);
    }
  }

  const sp = `sp_${depth}`;
  db.exec(`SAVEPOINT ${sp}`);
  txDepthByDb.set(db, depth + 1);
  try {
    const result = fn();
    db.exec(`RELEASE SAVEPOINT ${sp}`);
    return result;
  } catch (err) {
    try {
      db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
      db.exec(`RELEASE SAVEPOINT ${sp}`);
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    txDepthByDb.set(db, depth);
  }
}

export function computeAuditEntryHash(row: {
  prevHash: string;
  businessId: number | null;
  entityType: string;
  entityId: number;
  action: string;
  changedBy: string;
  reason: string | null;
  oldValuesJson: string | null;
  newValuesJson: string | null;
  createdAt: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        row.prevHash,
        row.businessId ?? null,
        row.entityType,
        row.entityId,
        row.action,
        row.changedBy,
        row.reason ?? null,
        row.oldValuesJson ?? null,
        row.newValuesJson ?? null,
        row.createdAt,
      ])
    )
    .digest('hex');
}

export interface AuditLogInput {
  businessId?: number | null;
  entityType: string;
  entityId: number;
  action: string;
  changedBy?: string;
  reason?: string | null;
  oldValues?: unknown;
  newValues?: unknown;
}

export interface LogAuditOptions {
  createdAtOverride?: string;
  rawOldValuesJson?: string | null;
  rawNewValuesJson?: string | null;
}

export function logAudit(db: DatabaseSync, entry: AuditLogInput, options?: LogAuditOptions): void {
  const lastRow = db.prepare('SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1').get() as
    { entry_hash: string | null } | undefined;
  const prevHash = lastRow?.entry_hash || 'GENESIS';
  const createdAt =
    options?.createdAtOverride || new Date().toISOString().slice(0, 19).replace('T', ' ');
  const changedBy =
    String(entry.changedBy || 'system')
      .trim()
      .slice(0, 64) || 'system';
  const reason = entry.reason != null ? String(entry.reason).slice(0, 1000) : null;
  const oldValuesJson =
    options?.rawOldValuesJson !== undefined
      ? options.rawOldValuesJson
      : entry.oldValues !== undefined
        ? JSON.stringify(entry.oldValues)
        : null;
  const newValuesJson =
    options?.rawNewValuesJson !== undefined
      ? options.rawNewValuesJson
      : entry.newValues !== undefined
        ? JSON.stringify(entry.newValues)
        : null;
  const businessId = entry.businessId ?? null;

  const entryHash = computeAuditEntryHash({
    prevHash,
    businessId,
    entityType: entry.entityType,
    entityId: entry.entityId,
    action: entry.action,
    changedBy,
    reason,
    oldValuesJson,
    newValuesJson,
    createdAt,
  });

  const stmt = db.prepare(`
    INSERT INTO audit_logs (
      business_id, entity_type, entity_id, action, changed_by, reason,
      old_values_json, new_values_json, prev_hash, entry_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    businessId,
    entry.entityType,
    entry.entityId,
    entry.action,
    changedBy,
    reason,
    oldValuesJson,
    newValuesJson,
    prevHash,
    entryHash,
    createdAt
  );
}

export function verifyAuditLogChain(db: DatabaseSync): AuditChainStatusDTO {
  const rows = db
    .prepare(
      `SELECT id, business_id, entity_type, entity_id, action, changed_by, reason,
              old_values_json, new_values_json, prev_hash, entry_hash, created_at
       FROM audit_logs
       ORDER BY id ASC`
    )
    .all() as Array<{
    id: number;
    business_id: number | null;
    entity_type: string;
    entity_id: number;
    action: string;
    changed_by: string;
    reason: string | null;
    old_values_json: string | null;
    new_values_json: string | null;
    prev_hash: string | null;
    entry_hash: string | null;
    created_at: string;
  }>;

  let expectedPrevHash = 'GENESIS';
  let checkedEntries = 0;
  for (const row of rows) {
    if (!row.entry_hash || !row.prev_hash) {
      return {
        valid: false,
        totalEntries: rows.length,
        checkedEntries,
        brokenAtId: row.id,
        tailHash: expectedPrevHash === 'GENESIS' ? null : expectedPrevHash,
      };
    }
    const expectedEntryHash = computeAuditEntryHash({
      prevHash: expectedPrevHash,
      businessId: row.business_id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      changedBy: row.changed_by,
      reason: row.reason,
      oldValuesJson: row.old_values_json,
      newValuesJson: row.new_values_json,
      createdAt: row.created_at,
    });
    if (row.prev_hash !== expectedPrevHash || row.entry_hash !== expectedEntryHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        checkedEntries,
        brokenAtId: row.id,
        tailHash: expectedPrevHash === 'GENESIS' ? null : expectedPrevHash,
      };
    }
    expectedPrevHash = row.entry_hash;
    checkedEntries += 1;
  }

  return {
    valid: true,
    totalEntries: rows.length,
    checkedEntries,
    brokenAtId: null,
    tailHash: rows.length > 0 ? expectedPrevHash : null,
  };
}

export function getCurrentFinancialYear(dateIso: string): string {
  const parts = dateIso.split('-').map(Number);
  const year = parts[0] || 2026;
  const month = parts[1] || 4;
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}

export function seedBusinessDefaults(
  db: DatabaseSync,
  businessId: number,
  options?: {
    gstEnabled?: boolean;
    gstin?: string | null;
    registrationType?: 'REGULAR' | 'COMPOSITION' | 'UNREGISTERED' | 'SEZ' | 'EXPORT';
    registeredAddress?: string;
    stateCode?: string;
    stateName?: string;
    tanNumber?: string | null;
    effectiveFrom?: string;
    financialYear?: string;
  }
): void {
  const biz = db
    .prepare('SELECT id, address, state_code, state_name FROM businesses WHERE id = ?')
    .get(businessId) as
    { id: number; address: string; state_code: string; state_name: string } | undefined;
  if (!biz) {
    throw notFound(`Business ${businessId} not found`);
  }

  const effectiveFrom = options?.effectiveFrom || '2025-04-01';
  const fy =
    options?.financialYear || getCurrentFinancialYear(new Date().toISOString().slice(0, 10));
  const stateCode = options?.stateCode || biz.state_code;
  const stateName = options?.stateName || findStateByCode(stateCode)?.name || biz.state_name;

  // Seed editable GST rates in DB (never hardcoded in calculation logic)
  const insertRate = db.prepare(`
    INSERT INTO gst_rates (
      business_id, name, rate_bps, cgst_bps, sgst_bps, igst_bps, sac_code,
      taxability_type, effective_from, effective_to, is_default, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1)
  `);

  const r18 = Number(
    insertRate.run(
      businessId,
      'GST 18% (Standard Services)',
      1800,
      900,
      900,
      1800,
      '998314',
      'TAXABLE',
      effectiveFrom,
      1
    ).lastInsertRowid
  );
  insertRate.run(
    businessId,
    'GST 12%',
    1200,
    600,
    600,
    1200,
    '998313',
    'TAXABLE',
    effectiveFrom,
    0
  );
  insertRate.run(businessId, 'GST 5%', 500, 250, 250, 500, '9983', 'TAXABLE', effectiveFrom, 0);
  insertRate.run(
    businessId,
    'GST 28%',
    2800,
    1400,
    1400,
    2800,
    '9996',
    'TAXABLE',
    effectiveFrom,
    0
  );
  insertRate.run(
    businessId,
    'GST 0% (Exempt Supply)',
    0,
    0,
    0,
    0,
    null,
    'EXEMPT',
    effectiveFrom,
    0
  );
  insertRate.run(
    businessId,
    'GST 0% (Zero-Rated / Export)',
    0,
    0,
    0,
    0,
    null,
    'ZERO_RATED',
    effectiveFrom,
    0
  );
  insertRate.run(businessId, 'Non-GST Supply', 0, 0, 0, 0, null, 'NON_GST', effectiveFrom, 0);

  // Seed GST configuration
  db.prepare(
    `
    INSERT INTO gst_configurations (
      business_id, gst_enabled, gstin, registered_address, state_code, state_name,
      registration_type, default_gst_rate_id, default_pricing_mode, rounding_mode,
      effective_from, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'EXCLUSIVE', 'NEAREST_RUPEE', ?, 1)
  `
  ).run(
    businessId,
    options?.gstEnabled === false ? 0 : 1,
    options?.gstin ?? null,
    options?.registeredAddress || biz.address,
    stateCode,
    stateName,
    options?.registrationType || 'REGULAR',
    r18,
    effectiveFrom
  );

  // Seed configurable TDS rule presets (all rates, thresholds, effective dates stored in DB)
  const insertTdsRule = db.prepare(`
    INSERT INTO tds_rules (
      business_id, name, section, description, rate_bps, threshold_paise,
      single_transaction_threshold_paise, effective_from, effective_to,
      deduction_basis, financial_year, conditions_json, is_preset, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, 1)
  `);

  const r194j = Number(
    insertTdsRule.run(
      businessId,
      'Section 194J - Professional Fees (10%)',
      '194J',
      'Fees for professional services (Rs 50,000 FY threshold per Finance Act 2025, configurable)',
      1000,
      5000000, // Rs 50,000 in paise (Finance Act 2025)
      5000000,
      effectiveFrom,
      'EXCLUSIVE_OF_GST',
      fy,
      JSON.stringify({ category: 'Professional Services', thresholdType: 'ANNUAL_AGGREGATE' })
    ).lastInsertRowid
  );

  insertTdsRule.run(
    businessId,
    'Section 194J(a) - Technical / Call Center Services (2%)',
    '194J',
    'Fees for technical services (Rs 50,000 FY threshold per Finance Act 2025)',
    200,
    5000000,
    5000000,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ category: 'Technical Services', thresholdType: 'ANNUAL_AGGREGATE' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194C - Contractors (Individual / HUF 1%)',
    '194C',
    'Payments to contractors - Individual or HUF',
    100,
    10000000, // Rs 1,00,000 aggregate
    3000000, // Rs 30,000 single
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ deducteeType: 'INDIVIDUAL_HUF', thresholdType: 'SINGLE_OR_AGGREGATE' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194C - Contractors (Company / Firm 2%)',
    '194C',
    'Payments to contractors - Other than Individual/HUF',
    200,
    10000000,
    3000000,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ deducteeType: 'COMPANY_FIRM', thresholdType: 'SINGLE_OR_AGGREGATE' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194H - Commission or Brokerage (2%)',
    '194H',
    'Commission or brokerage fees (Rs 20,000 FY threshold per Finance Act 2025, configurable)',
    200,
    2000000, // Rs 20,000 (Finance Act 2025)
    2000000,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ category: 'Commission/Brokerage', thresholdType: 'ANNUAL_AGGREGATE' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194I(a) - Rent of Plant & Machinery (2%)',
    '194I',
    'Rent of plant, machinery or equipment (Rs 50,000/month threshold per Finance Act 2025)',
    200,
    5000000, // Rs 50,000/month
    5000000,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ assetType: 'PLANT_MACHINERY', thresholdType: 'MONTHLY_50000' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194I(b) - Rent of Land / Building / Furniture (10%)',
    '194I',
    'Rent of land, building or furniture (Rs 50,000/month threshold per Finance Act 2025)',
    1000,
    5000000, // Rs 50,000/month
    5000000,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ assetType: 'LAND_BUILDING', thresholdType: 'MONTHLY_50000' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194Q - Purchase of Goods (0.1%)',
    '194Q',
    'Purchase of goods exceeding threshold',
    10,
    500000000, // Rs 50,00,000
    null,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ category: 'Purchase of Goods', thresholdType: 'ANNUAL_AGGREGATE' })
  );

  // Seed TDS configuration
  db.prepare(
    `
    INSERT INTO tds_configurations (
      business_id, tds_enabled, default_tds_rule_id, default_deduction_mode,
      tan_number, effective_from, is_active
    ) VALUES (?, 1, ?, 'EXCLUSIVE_OF_GST', ?, ?, 1)
  `
  ).run(businessId, r194j, options?.tanNumber ?? null, effectiveFrom);

  // Seed 4 Light, Toner-Conscious Invoice Templates (1 default + 3 selectable styles)
  const insertTemplate = db.prepare(`
    INSERT INTO invoice_templates (
      business_id, name, layout_style, show_tax_section, show_bank_section, show_upi,
      show_tds_section, show_sac_code, show_place_of_supply, show_rounding_adjustment,
      show_amount_in_words, show_signature, show_qr_code, footer_notes, is_default
    ) VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, ?, ?)
  `);
  insertTemplate.run(
    businessId,
    'Executive Clean',
    'EXECUTIVE_BAND',
    DEFAULT_PAYMENT_TERMS_EXECUTIVE,
    1
  );
  insertTemplate.run(
    businessId,
    'Classic Tax Ledger',
    'CLASSIC_LEDGER',
    DEFAULT_PAYMENT_TERMS_CLASSIC,
    0
  );
  insertTemplate.run(
    businessId,
    'Minimal Studio Light',
    'MINIMAL_SLATE',
    DEFAULT_PAYMENT_TERMS_MINIMAL,
    0
  );
  insertTemplate.run(
    businessId,
    'Printer-Friendly (B&W)',
    'PRINTER_FRIENDLY',
    DEFAULT_PAYMENT_TERMS_MINIMAL,
    0
  );

  // Seed configurable built-in consulting, special charge & reimbursable expense presets
  seedDefaultCatalogPresets(db, businessId);
}

export function seedDefaultCatalogPresets(db: DatabaseSync, businessId: number): void {
  const defaultRate = db
    .prepare(
      'SELECT id FROM gst_rates WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1'
    )
    .get(businessId) as { id: number } | undefined;
  const gstRateId = defaultRate?.id ?? null;

  const presets: Array<{
    name: string;
    description: string;
    itemKind: 'SERVICE' | 'EXPENSE';
    sacCode: string;
    defaultPricePaise: number;
    taxability: 'TAXABLE' | 'EXEMPT' | 'ZERO_RATED' | 'NON_GST';
  }> = [
    {
      name: 'Consultant Charges',
      description: 'Default professional consulting & advisory per-day fee (configurable)',
      itemKind: 'SERVICE',
      sacCode: '998314',
      defaultPricePaise: 100000, // Rs 1,000 / day (30 days = Rs 30,000)
      taxability: 'TAXABLE',
    },
    {
      name: 'Retainer / Advisory Fee',
      description: 'Monthly ongoing consulting retainer and strategic advisory',
      itemKind: 'SERVICE',
      sacCode: '998311',
      defaultPricePaise: 3000000, // Rs 30,000
      taxability: 'TAXABLE',
    },
    {
      name: 'Special Charges',
      description: 'Priority turnaround, weekend support, or special engagement charges',
      itemKind: 'SERVICE',
      sacCode: '999799',
      defaultPricePaise: 500000, // Rs 5,000
      taxability: 'TAXABLE',
    },
    {
      name: 'Travel & Conveyance Expense',
      description: 'Reimbursable flight, rail, cab & local travel expenses',
      itemKind: 'EXPENSE',
      sacCode: '996411',
      defaultPricePaise: 0,
      taxability: 'NON_GST',
    },
    {
      name: 'Fuel & Mileage Expense (Petrol / Diesel / CNG)',
      description: 'Reimbursable Petrol, Diesel, or CNG fuel & mileage expenses (distance × ₹/km)',
      itemKind: 'EXPENSE',
      sacCode: '996411',
      defaultPricePaise: 0,
      taxability: 'NON_GST',
    },
    {
      name: 'Food & Meal Expense',
      description: 'Reimbursable business meals & subsistence expenses',
      itemKind: 'EXPENSE',
      sacCode: '996331',
      defaultPricePaise: 0,
      taxability: 'NON_GST',
    },
    {
      name: 'Accommodation / Lodging Expense',
      description: 'Reimbursable hotel & outstation lodging expenses',
      itemKind: 'EXPENSE',
      sacCode: '996311',
      defaultPricePaise: 0,
      taxability: 'NON_GST',
    },
    {
      name: 'Courier, Printing & Misc Expense',
      description: 'Reimbursable courier, stationery, software & out-of-pocket charges',
      itemKind: 'EXPENSE',
      sacCode: '996812',
      defaultPricePaise: 0,
      taxability: 'NON_GST',
    },
  ];

  const existsStmt = db.prepare(
    'SELECT 1 FROM services WHERE business_id = ? AND lower(name) = lower(?)'
  );
  const insertStmt = db.prepare(`
    INSERT INTO services (
      business_id, name, description, item_kind, sac_code, default_unit_price_paise, gst_rate_id, gst_taxability, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const p of presets) {
    if (!existsStmt.get(businessId, p.name)) {
      insertStmt.run(
        businessId,
        p.name,
        p.description,
        p.itemKind,
        p.sacCode,
        p.defaultPricePaise,
        p.taxability === 'NON_GST' ? null : gstRateId,
        p.taxability
      );
    }
  }
}
