import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema.js';
import { findStateByCode } from '../../shared/indianStates.js';

export function openDatabase(dbPath?: string): DatabaseSync {
  const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), '.data');
  const targetPath =
    dbPath ||
    process.env.DB_PATH ||
    path.resolve(dataDir, 'freelance_invoicing.db');

  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec(SCHEMA_SQL);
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
  businessId: number;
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
    entry.businessId,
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

  // Seed Default Invoice Template
  db.prepare(`
    INSERT INTO invoice_templates (
      business_id, name, show_tax_section, show_bank_section, show_upi,
      show_tds_section, show_sac_code, show_place_of_supply,
      show_rounding_adjustment, footer_notes, is_default
    ) VALUES (?, 'Standard Indian Tax Invoice', 1, 1, 1, 1, 1, 1, 1, 'Thank you for your business.', 1)
  `).run(businessId);
}
