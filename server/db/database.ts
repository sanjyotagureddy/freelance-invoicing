import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema.js';
import { findStateByCode } from '../../shared/indianStates.js';
import type { DataPathsDTO } from '../../shared/types.js';
import { getMasterKeyPath, hashPassword } from '../utils/crypto.js';

export function getDataPaths(dbPath?: string): DataPathsDTO {
  const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), '.data');
  const databasePath =
    dbPath || process.env.DB_PATH || path.resolve(dataDir, 'freelance_invoicing.db');
  const backupsDir = path.resolve(dataDir, 'backups');
  const keyPath = getMasterKeyPath();
  return { dataDir, databasePath, backupsDir, keyPath };
}

function runMigrations(db: DatabaseSync): void {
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

  const tmplCols = db.prepare('PRAGMA table_info(invoice_templates)').all() as Array<{ name: string }>;
  const tmplColNames = new Set(tmplCols.map((c) => c.name));
  if (!tmplColNames.has('show_amount_in_words')) {
    db.exec('ALTER TABLE invoice_templates ADD COLUMN show_amount_in_words INTEGER NOT NULL DEFAULT 1');
  }
  if (!tmplColNames.has('show_signature')) {
    db.exec('ALTER TABLE invoice_templates ADD COLUMN show_signature INTEGER NOT NULL DEFAULT 1');
  }
  if (!tmplColNames.has('show_qr_code')) {
    db.exec('ALTER TABLE invoice_templates ADD COLUMN show_qr_code INTEGER NOT NULL DEFAULT 1');
  }
  if (!tmplColNames.has('layout_style')) {
    db.exec(
      "ALTER TABLE invoice_templates ADD COLUMN layout_style TEXT NOT NULL DEFAULT 'EXECUTIVE_BAND'"
    );
  }

  // Upgrade existing businesses that only have 1 template so they get all 3 curated templates
  const bizRows = db.prepare('SELECT id FROM businesses').all() as Array<{ id: number }>;
  for (const b of bizRows) {
    const existingTmpls = db
      .prepare('SELECT id, name, layout_style, is_default FROM invoice_templates WHERE business_id = ?')
      .all(b.id) as Array<{ id: number; name: string; layout_style: string; is_default: number }>;
    if (existingTmpls.length === 1 && existingTmpls[0].name === 'Standard Indian Tax Invoice') {
      db.prepare(
        "UPDATE invoice_templates SET name = 'Executive Navy', layout_style = 'EXECUTIVE_BAND' WHERE id = ?"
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
        'Executive Navy',
        'EXECUTIVE_BAND',
        'Thank you for your business. Please remit payment by the due date.',
        hasDefault ? 0 : 1
      );
    }
    if (!stylesPresent.has('CLASSIC_LEDGER')) {
      insertTmpl.run(
        b.id,
        'Classic Tax Ledger',
        'CLASSIC_LEDGER',
        'Certified that the particulars given above are true and correct.',
        0
      );
    }
    if (!stylesPresent.has('MINIMAL_SLATE')) {
      insertTmpl.run(
        b.id,
        'Minimal Studio Slate',
        'MINIMAL_SLATE',
        'Thank you for your continued partnership.',
        0
      );
    }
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

  // Global audit events (such as sign-in and user-management events) do not
  // belong to a specific business. Earlier database versions made this
  // column NOT NULL, so rebuild that table for existing installations.
  const auditCols = db.prepare('PRAGMA table_info(audit_logs)').all() as Array<{
    name: string;
    notnull: number;
  }>;
  if (auditCols.find((column) => column.name === 'business_id')?.notnull === 1) {
    db.exec(`
      BEGIN IMMEDIATE;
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
      COMMIT;
    `);
  }
}

export function ensureSystemDefaults(db: DatabaseSync, paths: DataPathsDTO): void {
  // Ensure singleton app_settings row
  const settingsRow = db.prepare('SELECT id FROM app_settings WHERE id = 1').get();
  if (!settingsRow) {
    db.prepare(
      `INSERT INTO app_settings (
        id, backup_directory, backup_folder_configured, auto_backup_enabled,
        auto_backup_frequency, max_backups_to_keep, include_key_in_backup
      ) VALUES (1, ?, 0, 1, 'daily', 10, 1)`
    ).run(paths.backupsDir);
  }

  // Ensure default local users exist when users table is empty
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (userCount.cnt === 0) {
    db.prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, 1)`
    ).run('admin', 'System Administrator', hashPassword('admin123'), 'admin');
    db.prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, 1)`
    ).run('accountant', 'Accounts Operator', hashPassword('accountant123'), 'accountant');
  }

  // Ensure at least one active business is marked default if businesses exist
  const defaultBiz = db.prepare('SELECT id FROM businesses WHERE is_default = 1 AND is_active = 1').get();
  if (!defaultBiz) {
    const firstActive = db
      .prepare('SELECT id FROM businesses WHERE is_active = 1 ORDER BY id ASC LIMIT 1')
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
  db.exec(SCHEMA_SQL);
  runMigrations(db);
  ensureSystemDefaults(db, paths);
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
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
  }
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

export function logAudit(db: DatabaseSync, entry: AuditLogInput): void {
  const stmt = db.prepare(`
    INSERT INTO audit_logs (
      business_id, entity_type, entity_id, action, changed_by, reason, old_values_json, new_values_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    entry.businessId ?? null,
    entry.entityType,
    entry.entityId,
    entry.action,
    entry.changedBy || 'system',
    entry.reason ?? null,
    entry.oldValues !== undefined ? JSON.stringify(entry.oldValues) : null,
    entry.newValues !== undefined ? JSON.stringify(entry.newValues) : null
  );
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
    | { id: number; address: string; state_code: string; state_name: string }
    | undefined;
  if (!biz) {
    throw new Error(`Business ${businessId} not found`);
  }

  const effectiveFrom = options?.effectiveFrom || '2025-04-01';
  const fy = options?.financialYear || getCurrentFinancialYear(new Date().toISOString().slice(0, 10));
  const stateCode = options?.stateCode || biz.state_code;
  const stateName =
    options?.stateName || findStateByCode(stateCode)?.name || biz.state_name;

  // Seed editable GST rates in DB (never hardcoded in calculation logic)
  const insertRate = db.prepare(`
    INSERT INTO gst_rates (
      business_id, name, rate_bps, cgst_bps, sgst_bps, igst_bps, sac_code,
      taxability_type, effective_from, effective_to, is_default, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1)
  `);

  const r18 = Number(
    insertRate.run(businessId, 'GST 18% (Standard Services)', 1800, 900, 900, 1800, '998314', 'TAXABLE', effectiveFrom, 1).lastInsertRowid
  );
  insertRate.run(businessId, 'GST 12%', 1200, 600, 600, 1200, '998313', 'TAXABLE', effectiveFrom, 0);
  insertRate.run(businessId, 'GST 5%', 500, 250, 250, 500, '9983', 'TAXABLE', effectiveFrom, 0);
  insertRate.run(businessId, 'GST 28%', 2800, 1400, 1400, 2800, '9996', 'TAXABLE', effectiveFrom, 0);
  insertRate.run(businessId, 'GST 0% (Exempt Supply)', 0, 0, 0, 0, null, 'EXEMPT', effectiveFrom, 0);
  insertRate.run(businessId, 'GST 0% (Zero-Rated / Export)', 0, 0, 0, 0, null, 'ZERO_RATED', effectiveFrom, 0);
  insertRate.run(businessId, 'Non-GST Supply', 0, 0, 0, 0, null, 'NON_GST', effectiveFrom, 0);

  // Seed GST configuration
  db.prepare(`
    INSERT INTO gst_configurations (
      business_id, gst_enabled, gstin, registered_address, state_code, state_name,
      registration_type, default_gst_rate_id, default_pricing_mode, rounding_mode,
      effective_from, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'EXCLUSIVE', 'NEAREST_RUPEE', ?, 1)
  `).run(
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
      'Fees for professional services (configurable rate and threshold)',
      1000,
      3000000, // Rs 30,000 in paise
      3000000,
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
    'Fees for technical services (excluding professional services)',
    200,
    3000000,
    3000000,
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
    3000000,  // Rs 30,000 single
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
    'Commission or brokerage fees (configurable)',
    200,
    1500000, // Rs 15,000
    1500000,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ category: 'Commission/Brokerage', thresholdType: 'ANNUAL_AGGREGATE' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194I(a) - Rent of Plant & Machinery (2%)',
    '194I',
    'Rent of plant, machinery or equipment',
    200,
    24000000, // Rs 2,40,000
    null,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ assetType: 'PLANT_MACHINERY', thresholdType: 'ANNUAL_AGGREGATE' })
  );

  insertTdsRule.run(
    businessId,
    'Section 194I(b) - Rent of Land / Building / Furniture (10%)',
    '194I',
    'Rent of land, building or furniture',
    1000,
    24000000,
    null,
    effectiveFrom,
    'EXCLUSIVE_OF_GST',
    fy,
    JSON.stringify({ assetType: 'LAND_BUILDING', thresholdType: 'ANNUAL_AGGREGATE' })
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
  db.prepare(`
    INSERT INTO tds_configurations (
      business_id, tds_enabled, default_tds_rule_id, default_deduction_mode,
      tan_number, effective_from, is_active
    ) VALUES (?, 1, ?, 'EXCLUSIVE_OF_GST', ?, ?, 1)
  `).run(businessId, r194j, options?.tanNumber ?? null, effectiveFrom);

  // Seed 3 Professional Invoice Templates (1 default + 2 selectable styles)
  const insertTemplate = db.prepare(`
    INSERT INTO invoice_templates (
      business_id, name, layout_style, show_tax_section, show_bank_section, show_upi,
      show_tds_section, show_sac_code, show_place_of_supply, show_rounding_adjustment,
      show_amount_in_words, show_signature, show_qr_code, footer_notes, is_default
    ) VALUES (?, ?, ?, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, ?, ?)
  `);
  insertTemplate.run(
    businessId,
    'Executive Navy',
    'EXECUTIVE_BAND',
    'Thank you for your business. Please remit payment by the due date.',
    1
  );
  insertTemplate.run(
    businessId,
    'Classic Tax Ledger',
    'CLASSIC_LEDGER',
    'Certified that the particulars given above are true and correct.',
    0
  );
  insertTemplate.run(
    businessId,
    'Minimal Studio Slate',
    'MINIMAL_SLATE',
    'Thank you for your continued partnership.',
    0
  );
}
