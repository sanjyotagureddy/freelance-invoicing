import express, { type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { INDIAN_STATES, findStateByCode } from '../../shared/indianStates.js';
import { STATUTORY_DISCLAIMER, type BankAccountPublic, type DashboardStatsDTO } from '../../shared/types.js';
import {
  getDataPaths,
  logAudit,
  seedBusinessDefaults,
  withTransaction,
} from '../db/database.js';
import { calculateInvoiceFinancials } from '../engine/calculator.js';
import {
  listBusinessAccess,
  setBusinessAccess,
  userCanAccessBusiness,
} from '../services/authService.js';
import type { DbContext } from '../services/backupService.js';
import { generateInvoicePdfBuffer } from '../services/invoicePdf.js';
import {
  digitallySignInvoice,
  verifyInvoiceSignature,
} from '../services/signatureService.js';
import {
  generateReportData,
  reportToCsv,
  reportToPdfBuffer,
  type ReportType,
} from '../services/reports.js';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  getAccountLast4,
  maskAccountNumber,
} from '../utils/crypto.js';
import {
  attachAuth,
  requireAdmin,
  requireAuth,
  requireBusinessAccess,
  requireWriteRole,
} from './middleware.js';
import { createPlatformRouter } from './platformRoutes.js';

function toPublicBankAccount(row: Record<string, any>): BankAccountPublic {
  return {
    id: row.id,
    business_id: row.business_id,
    account_holder: row.account_holder,
    bank_name: row.bank_name,
    masked_account_number: `XXXX${row.account_number_last4}`,
    account_number_last4: row.account_number_last4,
    ifsc: row.ifsc,
    branch: row.branch,
    account_type: row.account_type,
    upi_id: row.upi_id,
    swift_bic: row.swift_bic,
    currency: row.currency,
    payment_instructions: row.payment_instructions,
    is_default: row.is_default,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function parseId(raw: string | string[]): number {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error('Invalid numeric ID');
  }
  return n;
}

function getBusinessOr404(db: DatabaseSync, businessId: number, res: Response): boolean {
  const biz = db.prepare('SELECT id FROM businesses WHERE id = ?').get(businessId);
  if (!biz) {
    res.status(404).json({ error: `Business ${businessId} not found` });
    return false;
  }
  return true;
}

function enrichBusinessWithStats(db: DatabaseSync, row: Record<string, any>) {
  const clientCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM clients WHERE business_id = ?').get(row.id) as {
      cnt: number;
    }
  ).cnt;
  const bankCount = (
    db
      .prepare('SELECT COUNT(*) AS cnt FROM bank_accounts WHERE business_id = ? AND is_active = 1')
      .get(row.id) as { cnt: number }
  ).cnt;
  const invStats = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN gross_invoice_amount_paise ELSE 0 END), 0) AS gross,
              COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN remaining_balance_paise ELSE 0 END), 0) AS pending
       FROM invoices WHERE business_id = ?`
    )
    .get(row.id) as { cnt: number; gross: number; pending: number };

  const { signing_private_key_encrypted: _omitKey, signing_public_key_pem: _omitPub, ...safeRow } =
    row;

  return {
    ...safeRow,
    stats: {
      clientCount,
      invoiceCount: invStats.cnt,
      bankCount,
      grossInvoicedPaise: invStats.gross,
      pendingBalancePaise: invStats.pending,
    },
  };
}

export function createApiRouter(dbOrCtx: DatabaseSync | DbContext): express.Router {
  const ctx: DbContext =
    'db' in dbOrCtx ? dbOrCtx : { db: dbOrCtx, paths: getDataPaths() };

  const router = express.Router();

  // Attach authenticated user if Bearer/query token present
  router.use(attachAuth(ctx));

  router.get('/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  router.get('/states', (_req, res) => {
    res.json({ states: INDIAN_STATES, disclaimer: STATUTORY_DISCLAIMER });
  });

  // Auth, users, settings, backup/restore routes
  router.use(createPlatformRouter(ctx));

  // Enforce authentication and per-tenant authorization for all business routes
  router.use('/businesses', requireAuth);
  router.use('/businesses/:businessId', requireBusinessAccess(ctx));
  router.use('/businesses/:businessId/*splat', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return requireWriteRole(req, res, next);
    }
    next();
  });

  // =========================================================================
  // BUSINESSES / TENANTS
  // =========================================================================
  router.get('/businesses', (req, res) => {
    const db = ctx.db;
    const all = db
      .prepare('SELECT * FROM businesses ORDER BY is_default DESC, id ASC')
      .all() as Record<string, any>[];
    const allowed = all.filter((b) => userCanAccessBusiness(db, req.authUser!, b.id).allowed);
    res.json({ businesses: allowed.map((b) => enrichBusinessWithStats(db, b)) });
  });

  const businessSchema = z.object({
    name: z.string().min(1),
    legal_name: z.string().min(1),
    state_code: z.string().min(1).max(4),
    address: z.string().min(1),
    pan: z.string().nullable().optional(),
    signatory_name: z.string().nullable().optional(),
    signature_image_data: z
      .string()
      .max(850_000, 'Signature image too large (max ~600 KB)')
      .refine(
        (val) => /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=\s]+$/i.test(val.trim()),
        'Signature image must be a valid PNG or JPEG image'
      )
      .nullable()
      .optional(),
    email: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    base_currency: z.string().default('INR'),
    invoice_prefix: z.string().min(1).max(12).default('INV'),
    next_invoice_seq: z.number().int().min(1).default(1),
    seq_padding: z.number().int().min(2).max(8).default(4),
    is_default: z.boolean().optional(),
    is_active: z.boolean().optional(),
    gst_enabled: z.boolean().optional(),
    gstin: z.string().nullable().optional(),
    registration_type: z
      .enum(['REGULAR', 'COMPOSITION', 'UNREGISTERED', 'SEZ', 'EXPORT'])
      .optional(),
    tan_number: z.string().nullable().optional(),
  });

  router.post('/businesses', requireAdmin, (req, res) => {
    const db = ctx.db;
    try {
      const data = businessSchema.parse(req.body);
      const stateCode = data.state_code.padStart(2, '0');
      const stateName = findStateByCode(stateCode)?.name || 'Unknown';
      const prefix = data.invoice_prefix.trim().toUpperCase();

      const created = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE businesses SET is_default = 0').run();
        }
        const info = db
          .prepare(
            `INSERT INTO businesses (
              name, legal_name, state_code, state_name, address, pan, signatory_name, signature_image_data, email, phone,
              base_currency, invoice_prefix, next_invoice_seq, seq_padding, is_default, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            data.name,
            data.legal_name,
            stateCode,
            stateName,
            data.address,
            data.pan ?? null,
            data.signatory_name ?? null,
            data.signature_image_data ?? null,
            data.email ?? null,
            data.phone ?? null,
            data.base_currency,
            prefix,
            data.next_invoice_seq,
            data.seq_padding,
            data.is_default ? 1 : 0,
            data.is_active === false ? 0 : 1
          );
        const bizId = Number(info.lastInsertRowid);
        seedBusinessDefaults(db, bizId, {
          gstEnabled: data.gst_enabled ?? true,
          gstin: data.gstin ?? null,
          registrationType: data.registration_type ?? 'REGULAR',
          registeredAddress: data.address,
          stateCode,
          stateName,
          tanNumber: data.tan_number ?? null,
        });
        logAudit(db, {
          businessId: bizId,
          entityType: 'business',
          entityId: bizId,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: data,
        });
        const row = db.prepare('SELECT * FROM businesses WHERE id = ?').get(bizId) as Record<
          string,
          any
        >;
        return enrichBusinessWithStats(db, row);
      });

      res.status(201).json({ business: created });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId', requireAdmin, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = businessSchema.partial().parse(req.body);
      const oldBiz = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as Record<
        string,
        any
      >;

      if (data.is_active === false) {
        const otherActive = db
          .prepare('SELECT id FROM businesses WHERE is_active = 1 AND id != ?')
          .all(businessId);
        if (otherActive.length === 0) {
          return res.status(400).json({ error: 'Cannot deactivate the last active business entity.' });
        }
      }

      const stateCode = (data.state_code || oldBiz.state_code).padStart(2, '0');
      const stateName = findStateByCode(stateCode)?.name || oldBiz.state_name;

      withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE businesses SET is_default = 0').run();
        }
        db.prepare(
          `UPDATE businesses SET name = ?, legal_name = ?, state_code = ?, state_name = ?,
           address = ?, pan = ?, signatory_name = ?, signature_image_data = ?, email = ?, phone = ?, base_currency = ?,
           invoice_prefix = ?, next_invoice_seq = ?, seq_padding = ?,
           is_default = ?, is_active = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          data.name ?? oldBiz.name,
          data.legal_name ?? oldBiz.legal_name,
          stateCode,
          stateName,
          data.address ?? oldBiz.address,
          data.pan !== undefined ? data.pan : oldBiz.pan,
          data.signatory_name !== undefined ? data.signatory_name : oldBiz.signatory_name,
          data.signature_image_data !== undefined
            ? data.signature_image_data
            : oldBiz.signature_image_data,
          data.email !== undefined ? data.email : oldBiz.email,
          data.phone !== undefined ? data.phone : oldBiz.phone,
          data.base_currency ?? oldBiz.base_currency,
          data.invoice_prefix
            ? data.invoice_prefix.trim().toUpperCase()
            : oldBiz.invoice_prefix,
          data.next_invoice_seq ?? oldBiz.next_invoice_seq,
          data.seq_padding ?? oldBiz.seq_padding,
          data.is_default !== undefined ? (data.is_default ? 1 : 0) : oldBiz.is_default,
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : oldBiz.is_active,
          businessId
        );
        logAudit(db, {
          businessId,
          entityType: 'business',
          entityId: businessId,
          action: 'UPDATE',
          changedBy: req.authUser!.username,
          oldValues: oldBiz,
          newValues: data,
        });
      });

      const updated = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as Record<
        string,
        any
      >;
      res.json({ business: enrichBusinessWithStats(db, updated) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/businesses/:businessId/activate', requireWriteRole, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const biz = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as
        | Record<string, any>
        | undefined;
      if (!biz) return res.status(404).json({ error: 'Business not found' });
      if (biz.is_active !== 1) {
        return res.status(400).json({ error: 'Cannot switch to an inactive business.' });
      }
      withTransaction(db, () => {
        db.prepare('UPDATE businesses SET is_default = 0').run();
        db.prepare("UPDATE businesses SET is_default = 1, updated_at = datetime('now') WHERE id = ?").run(
          businessId
        );
        logAudit(db, {
          businessId,
          entityType: 'business',
          entityId: businessId,
          action: 'TENANT_ACTIVATED',
          changedBy: req.authUser!.username,
          newValues: { name: biz.name },
        });
      });
      const updated = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as Record<
        string,
        any
      >;
      res.json({ business: enrichBusinessWithStats(db, updated) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/businesses/:businessId', requireAdmin, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const oldBiz = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as
        | Record<string, any>
        | undefined;
      if (!oldBiz) {
        return res.status(404).json({ error: `Business ${businessId} not found` });
      }

      const total = (
        db.prepare('SELECT COUNT(*) AS cnt FROM businesses').get() as { cnt: number }
      ).cnt;
      if (total <= 1) {
        return res
          .status(400)
          .json({ error: 'Cannot delete the last remaining business entity.' });
      }

      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim()
          : 'Tenant deleted via administrator console';

      withTransaction(db, () => {
        const childTables = [
          'payments',
          'tds_transactions',
          'tds_certificates',
          'invoice_tds_details',
          'invoice_tax_details',
          'invoice_items',
          'invoices',
          'clients',
          'services',
          'invoice_templates',
          'bank_accounts',
          'gst_configurations',
          'gst_rates',
          'tds_configurations',
          'tds_rules',
          'user_business_access',
          'audit_logs',
        ];
        for (const table of childTables) {
          db.prepare(`DELETE FROM ${table} WHERE business_id = ?`).run(businessId);
        }
        db.prepare('DELETE FROM businesses WHERE id = ?').run(businessId);

        if (oldBiz.is_default === 1) {
          const fallback = db
            .prepare(
              'SELECT id FROM businesses ORDER BY is_active DESC, id ASC LIMIT 1'
            )
            .get() as { id: number } | undefined;
          if (fallback) {
            db.prepare(
              "UPDATE businesses SET is_default = 1, is_active = 1, updated_at = datetime('now') WHERE id = ?"
            ).run(fallback.id);
          }
        }

        logAudit(db, {
          businessId: null,
          entityType: 'business',
          entityId: businessId,
          action: 'DELETE',
          changedBy: req.authUser!.username,
          reason,
          oldValues: {
            name: oldBiz.name,
            legal_name: oldBiz.legal_name,
            state_code: oldBiz.state_code,
          },
        });
      });

      res.json({ deletedBusinessId: businessId });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/access', requireAdmin, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(ctx.db, businessId, res)) return;
      res.json({ access: listBusinessAccess(ctx.db, businessId) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/access', requireAdmin, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(ctx.db, businessId, res)) return;
      const assignments = z
        .array(
          z.object({
            userId: z.number().int().positive(),
            role: z.enum(['admin', 'accountant', 'viewer']),
          })
        )
        .parse(req.body?.assignments || []);
      const access = setBusinessAccess(
        ctx.db,
        businessId,
        assignments,
        req.authUser!.username
      );
      res.json({ access });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/dashboard', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;

      const clientCount = (
        db.prepare('SELECT COUNT(*) AS cnt FROM clients WHERE business_id = ?').get(businessId) as {
          cnt: number;
        }
      ).cnt;
      const serviceCount = (
        db.prepare('SELECT COUNT(*) AS cnt FROM services WHERE business_id = ?').get(businessId) as {
          cnt: number;
        }
      ).cnt;
      const bankAccountCount = (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM bank_accounts WHERE business_id = ? AND is_active = 1')
          .get(businessId) as { cnt: number }
      ).cnt;
      const agg = db
        .prepare(
          `SELECT COUNT(*) AS cnt,
                  COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN gross_invoice_amount_paise ELSE 0 END), 0) AS gross,
                  COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN gst_amount_paise ELSE 0 END), 0) AS gst,
                  COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN tds_credit_receivable_paise ELSE 0 END), 0) AS tds,
                  COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN actual_cash_received_paise ELSE 0 END), 0) AS cash,
                  COALESCE(SUM(CASE WHEN status != 'CANCELLED' THEN remaining_balance_paise ELSE 0 END), 0) AS rem
           FROM invoices WHERE business_id = ?`
        )
        .get(businessId) as Record<string, number>;

      const tdsPendingCount = (
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM tds_transactions t
             JOIN invoices i ON i.id = t.invoice_id
             WHERE t.business_id = ? AND i.status != 'CANCELLED' AND t.reconciliation_status != 'RECONCILED'`
          )
          .get(businessId) as { cnt: number }
      ).cnt;

      const recentInvoices = db
        .prepare(
          `SELECT i.id, i.invoice_number, i.invoice_date, c.name AS client_name,
                  i.gross_invoice_amount_paise, i.tds_deduction_paise, i.net_payable_paise,
                  i.remaining_balance_paise, i.status
           FROM invoices i
           JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
           WHERE i.business_id = ?
           ORDER BY i.invoice_date DESC, i.id DESC
           LIMIT 8`
        )
        .all(businessId) as DashboardStatsDTO['recentInvoices'];

      const stats: DashboardStatsDTO = {
        businessId,
        clientCount,
        serviceCount,
        bankAccountCount,
        invoiceCount: agg.cnt,
        grossInvoicedPaise: agg.gross,
        gstCollectedPaise: agg.gst,
        tdsCreditReceivablePaise: agg.tds,
        tdsPendingReconciliationCount: tdsPendingCount,
        cashReceivedPaise: agg.cash,
        remainingBalancePaise: agg.rem,
        recentInvoices,
      };
      res.json({ stats });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // GST CONFIGURATION & RATES
  // =========================================================================
  router.get('/businesses/:businessId/gst-config', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const configs = db
        .prepare(
          'SELECT * FROM gst_configurations WHERE business_id = ? ORDER BY effective_from DESC, id DESC'
        )
        .all(businessId);
      const activeConfig = configs.find((c: any) => c.is_active === 1) || configs[0] || null;
      res.json({ config: activeConfig, history: configs });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const gstConfigSchema = z.object({
    gst_enabled: z.boolean(),
    gstin: z.string().nullable().optional(),
    registered_address: z.string().min(1),
    state_code: z.string().min(1).max(4),
    registration_type: z.enum(['REGULAR', 'COMPOSITION', 'UNREGISTERED', 'SEZ', 'EXPORT']),
    default_gst_rate_id: z.number().int().positive().nullable().optional(),
    default_pricing_mode: z.enum(['EXCLUSIVE', 'INCLUSIVE']),
    rounding_mode: z.enum(['NONE', 'NEAREST_RUPEE', 'UP_RUPEE', 'DOWN_RUPEE']),
    effective_from: z.string().min(10),
    effective_to: z.string().nullable().optional(),
    changed_by: z.string().optional(),
    reason: z.string().optional(),
  });

  router.put('/businesses/:businessId/gst-config', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = gstConfigSchema.parse(req.body);
      const stateCode = data.state_code.padStart(2, '0');
      const stateName = findStateByCode(stateCode)?.name || 'Unknown';
      const actor = data.changed_by || req.authUser!.username;

      const current = db
        .prepare(
          'SELECT * FROM gst_configurations WHERE business_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1'
        )
        .get(businessId) as Record<string, any> | undefined;

      const updated = withTransaction(db, () => {
        if (current) {
          db.prepare(
            `UPDATE gst_configurations
             SET gst_enabled = ?, gstin = ?, registered_address = ?, state_code = ?, state_name = ?,
                 registration_type = ?, default_gst_rate_id = ?, default_pricing_mode = ?,
                 rounding_mode = ?, effective_from = ?, effective_to = ?, updated_at = datetime('now')
             WHERE id = ? AND business_id = ?`
          ).run(
            data.gst_enabled ? 1 : 0,
            data.gstin ?? null,
            data.registered_address,
            stateCode,
            stateName,
            data.registration_type,
            data.default_gst_rate_id ?? null,
            data.default_pricing_mode,
            data.rounding_mode,
            data.effective_from,
            data.effective_to ?? null,
            current.id,
            businessId
          );
          logAudit(db, {
            businessId,
            entityType: 'gst_configuration',
            entityId: current.id,
            action: 'UPDATE',
            changedBy: actor,
            reason: data.reason ?? null,
            oldValues: current,
            newValues: data,
          });
          return db
            .prepare('SELECT * FROM gst_configurations WHERE id = ? AND business_id = ?')
            .get(current.id, businessId);
        } else {
          const info = db
            .prepare(
              `INSERT INTO gst_configurations (
                business_id, gst_enabled, gstin, registered_address, state_code, state_name,
                registration_type, default_gst_rate_id, default_pricing_mode, rounding_mode,
                effective_from, effective_to, is_active
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
            )
            .run(
              businessId,
              data.gst_enabled ? 1 : 0,
              data.gstin ?? null,
              data.registered_address,
              stateCode,
              stateName,
              data.registration_type,
              data.default_gst_rate_id ?? null,
              data.default_pricing_mode,
              data.rounding_mode,
              data.effective_from,
              data.effective_to ?? null
            );
          const id = Number(info.lastInsertRowid);
          logAudit(db, {
            businessId,
            entityType: 'gst_configuration',
            entityId: id,
            action: 'CREATE',
            changedBy: actor,
            newValues: data,
          });
          return db.prepare('SELECT * FROM gst_configurations WHERE id = ?').get(id);
        }
      });

      res.json({ config: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/gst-rates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const rates = db
        .prepare('SELECT * FROM gst_rates WHERE business_id = ? ORDER BY is_default DESC, rate_bps DESC, id ASC')
        .all(businessId);
      res.json({ rates });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const gstRateSchema = z.object({
    name: z.string().min(1),
    rate_bps: z.number().int().min(0).max(10000),
    cgst_bps: z.number().int().min(0).optional(),
    sgst_bps: z.number().int().min(0).optional(),
    igst_bps: z.number().int().min(0).optional(),
    sac_code: z.string().nullable().optional(),
    taxability_type: z.enum(['TAXABLE', 'EXEMPT', 'ZERO_RATED', 'NON_GST']),
    effective_from: z.string().min(10),
    effective_to: z.string().nullable().optional(),
    is_default: z.boolean().optional(),
    is_active: z.boolean().optional(),
  });

  router.post('/businesses/:businessId/gst-rates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = gstRateSchema.parse(req.body);
      const effectiveRate = data.taxability_type === 'TAXABLE' ? data.rate_bps : 0;
      const cgst = data.cgst_bps ?? Math.floor(effectiveRate / 2);
      const sgst = data.sgst_bps ?? effectiveRate - cgst;
      const igst = data.igst_bps ?? effectiveRate;

      const rate = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE gst_rates SET is_default = 0 WHERE business_id = ?').run(businessId);
        }
        const info = db
          .prepare(
            `INSERT INTO gst_rates (
              business_id, name, rate_bps, cgst_bps, sgst_bps, igst_bps, sac_code,
              taxability_type, effective_from, effective_to, is_default, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            businessId,
            data.name,
            effectiveRate,
            cgst,
            sgst,
            igst,
            data.sac_code ?? null,
            data.taxability_type,
            data.effective_from,
            data.effective_to ?? null,
            data.is_default ? 1 : 0,
            data.is_active === false ? 0 : 1
          );
        const id = Number(info.lastInsertRowid);
        if (data.is_default) {
          db.prepare('UPDATE gst_configurations SET default_gst_rate_id = ? WHERE business_id = ?').run(
            id,
            businessId
          );
        }
        logAudit(db, {
          businessId,
          entityType: 'gst_rate',
          entityId: id,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: data,
        });
        return db.prepare('SELECT * FROM gst_rates WHERE id = ?').get(id);
      });

      res.status(201).json({ rate });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/gst-rates/:rateId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const rateId = parseId(req.params.rateId);
      const existing = db
        .prepare('SELECT * FROM gst_rates WHERE id = ? AND business_id = ?')
        .get(rateId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'GST rate not found' });

      const data = gstRateSchema.partial().parse(req.body);
      const taxability = data.taxability_type ?? existing.taxability_type;
      const rateBps =
        taxability !== 'TAXABLE' ? 0 : data.rate_bps !== undefined ? data.rate_bps : existing.rate_bps;
      const cgstBps =
        data.cgst_bps !== undefined
          ? data.cgst_bps
          : data.rate_bps !== undefined
            ? Math.floor(rateBps / 2)
            : existing.cgst_bps;
      const sgstBps =
        data.sgst_bps !== undefined
          ? data.sgst_bps
          : data.rate_bps !== undefined
            ? rateBps - cgstBps
            : existing.sgst_bps;
      const igstBps =
        data.igst_bps !== undefined
          ? data.igst_bps
          : data.rate_bps !== undefined
            ? rateBps
            : existing.igst_bps;

      const updated = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE gst_rates SET is_default = 0 WHERE business_id = ?').run(businessId);
        }
        db.prepare(
          `UPDATE gst_rates SET name = ?, rate_bps = ?, cgst_bps = ?, sgst_bps = ?, igst_bps = ?,
           sac_code = ?, taxability_type = ?, effective_from = ?, effective_to = ?,
           is_default = ?, is_active = ?, updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          data.name ?? existing.name,
          rateBps,
          cgstBps,
          sgstBps,
          igstBps,
          data.sac_code !== undefined ? data.sac_code : existing.sac_code,
          taxability,
          data.effective_from ?? existing.effective_from,
          data.effective_to !== undefined ? data.effective_to : existing.effective_to,
          data.is_default !== undefined ? (data.is_default ? 1 : 0) : existing.is_default,
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
          rateId,
          businessId
        );
        if (data.is_default) {
          db.prepare('UPDATE gst_configurations SET default_gst_rate_id = ? WHERE business_id = ?').run(
            rateId,
            businessId
          );
        }
        logAudit(db, {
          businessId,
          entityType: 'gst_rate',
          entityId: rateId,
          action: 'UPDATE',
          changedBy: req.authUser!.username,
          oldValues: existing,
          newValues: data,
        });
        return db.prepare('SELECT * FROM gst_rates WHERE id = ?').get(rateId);
      });

      res.json({ rate: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // TDS CONFIGURATION & RULES
  // =========================================================================
  router.get('/businesses/:businessId/tds-config', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const config = db
        .prepare(
          'SELECT * FROM tds_configurations WHERE business_id = ? AND is_active = 1 ORDER BY effective_from DESC, id DESC LIMIT 1'
        )
        .get(businessId);
      res.json({ config: config || null });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const tdsConfigSchema = z.object({
    tds_enabled: z.boolean(),
    default_tds_rule_id: z.number().int().positive().nullable().optional(),
    default_deduction_mode: z.enum([
      'EXCLUSIVE_OF_GST',
      'INCLUSIVE_OF_GST',
      'CUSTOM_BASE',
      'NO_TDS',
    ]),
    tan_number: z.string().nullable().optional(),
    effective_from: z.string().min(10),
    effective_to: z.string().nullable().optional(),
    changed_by: z.string().optional(),
    reason: z.string().optional(),
  });

  router.put('/businesses/:businessId/tds-config', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = tdsConfigSchema.parse(req.body);
      const actor = data.changed_by || req.authUser!.username;
      const current = db
        .prepare(
          'SELECT * FROM tds_configurations WHERE business_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1'
        )
        .get(businessId) as Record<string, any> | undefined;

      const updated = withTransaction(db, () => {
        if (current) {
          db.prepare(
            `UPDATE tds_configurations
             SET tds_enabled = ?, default_tds_rule_id = ?, default_deduction_mode = ?,
                 tan_number = ?, effective_from = ?, effective_to = ?, updated_at = datetime('now')
             WHERE id = ? AND business_id = ?`
          ).run(
            data.tds_enabled ? 1 : 0,
            data.default_tds_rule_id ?? null,
            data.default_deduction_mode,
            data.tan_number ?? null,
            data.effective_from,
            data.effective_to ?? null,
            current.id,
            businessId
          );
          logAudit(db, {
            businessId,
            entityType: 'tds_configuration',
            entityId: current.id,
            action: 'UPDATE',
            changedBy: actor,
            reason: data.reason ?? null,
            oldValues: current,
            newValues: data,
          });
          return db.prepare('SELECT * FROM tds_configurations WHERE id = ?').get(current.id);
        } else {
          const info = db
            .prepare(
              `INSERT INTO tds_configurations (
                business_id, tds_enabled, default_tds_rule_id, default_deduction_mode,
                tan_number, effective_from, effective_to, is_active
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
            )
            .run(
              businessId,
              data.tds_enabled ? 1 : 0,
              data.default_tds_rule_id ?? null,
              data.default_deduction_mode,
              data.tan_number ?? null,
              data.effective_from,
              data.effective_to ?? null
            );
          const id = Number(info.lastInsertRowid);
          logAudit(db, {
            businessId,
            entityType: 'tds_configuration',
            entityId: id,
            action: 'CREATE',
            changedBy: actor,
            newValues: data,
          });
          return db.prepare('SELECT * FROM tds_configurations WHERE id = ?').get(id);
        }
      });

      res.json({ config: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/tds-rules', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const rules = db
        .prepare('SELECT * FROM tds_rules WHERE business_id = ? ORDER BY section ASC, rate_bps DESC, id ASC')
        .all(businessId);
      res.json({ rules });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const tdsRuleSchema = z.object({
    name: z.string().min(1),
    section: z.string().min(1),
    description: z.string().nullable().optional(),
    rate_bps: z.number().int().min(0).max(10000),
    threshold_paise: z.number().int().min(0),
    single_transaction_threshold_paise: z.number().int().min(0).nullable().optional(),
    effective_from: z.string().min(10),
    effective_to: z.string().nullable().optional(),
    deduction_basis: z.enum(['EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS']),
    financial_year: z.string().min(4),
    conditions_json: z.string().nullable().optional(),
    is_active: z.boolean().optional(),
  });

  router.post('/businesses/:businessId/tds-rules', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = tdsRuleSchema.parse(req.body);

      const rule = withTransaction(db, () => {
        const info = db
          .prepare(
            `INSERT INTO tds_rules (
              business_id, name, section, description, rate_bps, threshold_paise,
              single_transaction_threshold_paise, effective_from, effective_to,
              deduction_basis, financial_year, conditions_json, is_preset, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
          )
          .run(
            businessId,
            data.name,
            data.section.trim().toUpperCase(),
            data.description ?? null,
            data.rate_bps,
            data.threshold_paise,
            data.single_transaction_threshold_paise ?? null,
            data.effective_from,
            data.effective_to ?? null,
            data.deduction_basis,
            data.financial_year,
            data.conditions_json ?? null,
            data.is_active === false ? 0 : 1
          );
        const id = Number(info.lastInsertRowid);
        logAudit(db, {
          businessId,
          entityType: 'tds_rule',
          entityId: id,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: data,
        });
        return db.prepare('SELECT * FROM tds_rules WHERE id = ?').get(id);
      });

      res.status(201).json({ rule });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/tds-rules/:ruleId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const ruleId = parseId(req.params.ruleId);
      const existing = db
        .prepare('SELECT * FROM tds_rules WHERE id = ? AND business_id = ?')
        .get(ruleId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'TDS rule not found' });

      const data = tdsRuleSchema.partial().parse(req.body);
      const updated = withTransaction(db, () => {
        db.prepare(
          `UPDATE tds_rules SET name = ?, section = ?, description = ?, rate_bps = ?,
           threshold_paise = ?, single_transaction_threshold_paise = ?, effective_from = ?,
           effective_to = ?, deduction_basis = ?, financial_year = ?, conditions_json = ?,
           is_active = ?, updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          data.name ?? existing.name,
          data.section ? data.section.trim().toUpperCase() : existing.section,
          data.description !== undefined ? data.description : existing.description,
          data.rate_bps ?? existing.rate_bps,
          data.threshold_paise ?? existing.threshold_paise,
          data.single_transaction_threshold_paise !== undefined
            ? data.single_transaction_threshold_paise
            : existing.single_transaction_threshold_paise,
          data.effective_from ?? existing.effective_from,
          data.effective_to !== undefined ? data.effective_to : existing.effective_to,
          data.deduction_basis ?? existing.deduction_basis,
          data.financial_year ?? existing.financial_year,
          data.conditions_json !== undefined ? data.conditions_json : existing.conditions_json,
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
          ruleId,
          businessId
        );
        logAudit(db, {
          businessId,
          entityType: 'tds_rule',
          entityId: ruleId,
          action: 'UPDATE',
          changedBy: req.authUser!.username,
          oldValues: existing,
          newValues: data,
        });
        return db.prepare('SELECT * FROM tds_rules WHERE id = ?').get(ruleId);
      });

      res.json({ rule: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // BANK ACCOUNTS (Encrypted locally, masked in UI, strict business scoping)
  // =========================================================================
  router.get('/businesses/:businessId/bank-accounts', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const rows = db
        .prepare(
          'SELECT * FROM bank_accounts WHERE business_id = ? ORDER BY is_default DESC, is_active DESC, id ASC'
        )
        .all(businessId) as Record<string, any>[];
      res.json({ bankAccounts: rows.map(toPublicBankAccount) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const bankAccountSchema = z.object({
    account_holder: z.string().min(1),
    bank_name: z.string().min(1),
    account_number: z.string().min(4),
    ifsc: z.string().min(4),
    branch: z.string().nullable().optional(),
    account_type: z.enum(['CURRENT', 'SAVINGS', 'OD', 'CC', 'OTHER']).default('CURRENT'),
    upi_id: z.string().nullable().optional(),
    swift_bic: z.string().nullable().optional(),
    currency: z.string().default('INR'),
    payment_instructions: z.string().nullable().optional(),
    is_default: z.boolean().optional(),
    is_active: z.boolean().optional(),
  });

  router.post('/businesses/:businessId/bank-accounts', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = bankAccountSchema.parse(req.body);
      const encrypted = encryptSensitiveText(data.account_number.trim());
      const last4 = getAccountLast4(data.account_number);

      const created = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE bank_accounts SET is_default = 0 WHERE business_id = ?').run(businessId);
        }
        const info = db
          .prepare(
            `INSERT INTO bank_accounts (
              business_id, account_holder, bank_name, account_number_encrypted, account_number_last4,
              ifsc, branch, account_type, upi_id, swift_bic, currency, payment_instructions,
              is_default, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            businessId,
            data.account_holder,
            data.bank_name,
            encrypted,
            last4,
            data.ifsc.trim().toUpperCase(),
            data.branch ?? null,
            data.account_type,
            data.upi_id ?? null,
            data.swift_bic ? data.swift_bic.trim().toUpperCase() : null,
            data.currency,
            data.payment_instructions ?? null,
            data.is_default ? 1 : 0,
            data.is_active === false ? 0 : 1
          );
        const id = Number(info.lastInsertRowid);
        logAudit(db, {
          businessId,
          entityType: 'bank_account',
          entityId: id,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: {
            bank_name: data.bank_name,
            ifsc: data.ifsc,
            masked: maskAccountNumber(data.account_number),
          },
        });
        return db.prepare('SELECT * FROM bank_accounts WHERE id = ?').get(id) as Record<string, any>;
      });

      res.status(201).json({ bankAccount: toPublicBankAccount(created) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/bank-accounts/:accountId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const accountId = parseId(req.params.accountId);
      const existing = db
        .prepare('SELECT * FROM bank_accounts WHERE id = ? AND business_id = ?')
        .get(accountId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'Bank account not found for this business' });

      const data = bankAccountSchema.partial().parse(req.body);
      const encrypted = data.account_number
        ? encryptSensitiveText(data.account_number.trim())
        : existing.account_number_encrypted;
      const last4 = data.account_number
        ? getAccountLast4(data.account_number)
        : existing.account_number_last4;

      const updated = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE bank_accounts SET is_default = 0 WHERE business_id = ?').run(businessId);
        }
        db.prepare(
          `UPDATE bank_accounts SET account_holder = ?, bank_name = ?, account_number_encrypted = ?,
           account_number_last4 = ?, ifsc = ?, branch = ?, account_type = ?, upi_id = ?,
           swift_bic = ?, currency = ?, payment_instructions = ?, is_default = ?, is_active = ?,
           updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          data.account_holder ?? existing.account_holder,
          data.bank_name ?? existing.bank_name,
          encrypted,
          last4,
          data.ifsc ? data.ifsc.trim().toUpperCase() : existing.ifsc,
          data.branch !== undefined ? data.branch : existing.branch,
          data.account_type ?? existing.account_type,
          data.upi_id !== undefined ? data.upi_id : existing.upi_id,
          data.swift_bic !== undefined
            ? data.swift_bic?.trim().toUpperCase() ?? null
            : existing.swift_bic,
          data.currency ?? existing.currency,
          data.payment_instructions !== undefined
            ? data.payment_instructions
            : existing.payment_instructions,
          data.is_default !== undefined ? (data.is_default ? 1 : 0) : existing.is_default,
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
          accountId,
          businessId
        );
        logAudit(db, {
          businessId,
          entityType: 'bank_account',
          entityId: accountId,
          action: 'UPDATE',
          changedBy: req.authUser!.username,
          newValues: {
            bank_name: data.bank_name ?? existing.bank_name,
            last4,
            is_default: data.is_default,
            is_active: data.is_active,
          },
        });
        return db.prepare('SELECT * FROM bank_accounts WHERE id = ?').get(accountId) as Record<
          string,
          any
        >;
      });

      res.json({ bankAccount: toPublicBankAccount(updated) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/businesses/:businessId/bank-accounts/:accountId/reveal', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const accountId = parseId(req.params.accountId);
      const existing = db
        .prepare('SELECT * FROM bank_accounts WHERE id = ? AND business_id = ?')
        .get(accountId, businessId) as Record<string, any> | undefined;
      if (!existing) {
        return res.status(404).json({ error: 'Bank account not found for this business' });
      }
      const decrypted = decryptSensitiveText(existing.account_number_encrypted);
      logAudit(db, {
        businessId,
        entityType: 'bank_account',
        entityId: accountId,
        action: 'REVEAL_ACCOUNT_NUMBER',
        changedBy: req.authUser!.username,
        reason: (req.body?.reason as string) || 'Authorized UI view',
      });
      res.json({ accountNumber: decrypted });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // CLIENTS, SERVICES & TEMPLATES
  // =========================================================================
  router.get('/businesses/:businessId/clients', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const clients = db
        .prepare('SELECT * FROM clients WHERE business_id = ? ORDER BY name ASC')
        .all(businessId);
      res.json({ clients });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const clientSchema = z.object({
    name: z.string().min(1),
    email: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    billing_address: z.string().min(1),
    state_code: z.string().min(1).max(4),
    pan: z.string().nullable().optional(),
    gstin: z.string().nullable().optional(),
    gst_treatment: z
      .enum(['REGISTERED', 'UNREGISTERED', 'COMPOSITION', 'SEZ', 'EXPORT', 'EXEMPT'])
      .default('REGISTERED'),
    default_gst_rate_id: z.number().int().positive().nullable().optional(),
    default_tds_rule_id: z.number().int().positive().nullable().optional(),
    tds_override_mode: z
      .enum(['EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS'])
      .nullable()
      .optional(),
    preferred_bank_account_id: z.number().int().positive().nullable().optional(),
    is_active: z.boolean().optional(),
  });

  router.post('/businesses/:businessId/clients', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = clientSchema.parse(req.body);

      if (data.preferred_bank_account_id) {
        const bank = db
          .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ?')
          .get(data.preferred_bank_account_id, businessId);
        if (!bank) {
          return res.status(400).json({ error: 'Preferred bank account does not belong to this business' });
        }
      }

      const stateCode = data.state_code.padStart(2, '0');
      const stateName = findStateByCode(stateCode)?.name || 'Unknown';
      const info = db
        .prepare(
          `INSERT INTO clients (
            business_id, name, email, phone, billing_address, state_code, state_name,
            pan, gstin, gst_treatment, default_gst_rate_id, default_tds_rule_id,
            tds_override_mode, preferred_bank_account_id, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          businessId,
          data.name,
          data.email ?? null,
          data.phone ?? null,
          data.billing_address,
          stateCode,
          stateName,
          data.pan ? data.pan.trim().toUpperCase() : null,
          data.gstin ? data.gstin.trim().toUpperCase() : null,
          data.gst_treatment,
          data.default_gst_rate_id ?? null,
          data.default_tds_rule_id ?? null,
          data.tds_override_mode ?? null,
          data.preferred_bank_account_id ?? null,
          data.is_active === false ? 0 : 1
        );
      const clientId = Number(info.lastInsertRowid);
      logAudit(db, {
        businessId,
        entityType: 'client',
        entityId: clientId,
        action: 'CREATE',
        changedBy: req.authUser!.username,
        newValues: { name: data.name, gstin: data.gstin },
      });
      const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId);
      res.status(201).json({ client });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/clients/:clientId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const clientId = parseId(req.params.clientId);
      const existing = db
        .prepare('SELECT * FROM clients WHERE id = ? AND business_id = ?')
        .get(clientId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'Client not found' });

      const data = clientSchema.partial().parse(req.body);
      if (data.preferred_bank_account_id) {
        const bank = db
          .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ?')
          .get(data.preferred_bank_account_id, businessId);
        if (!bank) {
          return res.status(400).json({ error: 'Preferred bank account does not belong to this business' });
        }
      }

      const stateCode = (data.state_code || existing.state_code).padStart(2, '0');
      const stateName = findStateByCode(stateCode)?.name || existing.state_name;

      db.prepare(
        `UPDATE clients SET name = ?, email = ?, phone = ?, billing_address = ?, state_code = ?,
         state_name = ?, pan = ?, gstin = ?, gst_treatment = ?, default_gst_rate_id = ?,
         default_tds_rule_id = ?, tds_override_mode = ?, preferred_bank_account_id = ?,
         is_active = ?, updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      ).run(
        data.name ?? existing.name,
        data.email !== undefined ? data.email : existing.email,
        data.phone !== undefined ? data.phone : existing.phone,
        data.billing_address ?? existing.billing_address,
        stateCode,
        stateName,
        data.pan !== undefined ? (data.pan ? data.pan.trim().toUpperCase() : null) : existing.pan,
        data.gstin !== undefined
          ? data.gstin
            ? data.gstin.trim().toUpperCase()
            : null
          : existing.gstin,
        data.gst_treatment ?? existing.gst_treatment,
        data.default_gst_rate_id !== undefined
          ? data.default_gst_rate_id
          : existing.default_gst_rate_id,
        data.default_tds_rule_id !== undefined
          ? data.default_tds_rule_id
          : existing.default_tds_rule_id,
        data.tds_override_mode !== undefined ? data.tds_override_mode : existing.tds_override_mode,
        data.preferred_bank_account_id !== undefined
          ? data.preferred_bank_account_id
          : existing.preferred_bank_account_id,
        data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
        clientId,
        businessId
      );

      logAudit(db, {
        businessId,
        entityType: 'client',
        entityId: clientId,
        action: 'UPDATE',
        changedBy: req.authUser!.username,
        newValues: data,
      });

      const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId);
      res.json({ client });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/services', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const services = db
        .prepare('SELECT * FROM services WHERE business_id = ? ORDER BY name ASC')
        .all(businessId);
      res.json({ services });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const serviceSchema = z.object({
    name: z.string().min(1),
    description: z.string().nullable().optional(),
    sac_code: z.string().nullable().optional(),
    default_unit_price_paise: z.number().int().min(0),
    gst_rate_id: z.number().int().positive().nullable().optional(),
    gst_taxability: z.enum(['TAXABLE', 'EXEMPT', 'ZERO_RATED', 'NON_GST']).default('TAXABLE'),
    is_active: z.boolean().optional(),
  });

  router.post('/businesses/:businessId/services', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = serviceSchema.parse(req.body);
      const info = db
        .prepare(
          `INSERT INTO services (
            business_id, name, description, sac_code, default_unit_price_paise,
            gst_rate_id, gst_taxability, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          businessId,
          data.name,
          data.description ?? null,
          data.sac_code ?? null,
          data.default_unit_price_paise,
          data.gst_rate_id ?? null,
          data.gst_taxability,
          data.is_active === false ? 0 : 1
        );
      const service = db.prepare('SELECT * FROM services WHERE id = ?').get(Number(info.lastInsertRowid));
      res.status(201).json({ service });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/services/:serviceId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const serviceId = parseId(req.params.serviceId);
      const existing = db
        .prepare('SELECT * FROM services WHERE id = ? AND business_id = ?')
        .get(serviceId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'Service not found' });
      const data = serviceSchema.partial().parse(req.body);
      db.prepare(
        `UPDATE services SET name = ?, description = ?, sac_code = ?, default_unit_price_paise = ?,
         gst_rate_id = ?, gst_taxability = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      ).run(
        data.name ?? existing.name,
        data.description !== undefined ? data.description : existing.description,
        data.sac_code !== undefined ? data.sac_code : existing.sac_code,
        data.default_unit_price_paise ?? existing.default_unit_price_paise,
        data.gst_rate_id !== undefined ? data.gst_rate_id : existing.gst_rate_id,
        data.gst_taxability ?? existing.gst_taxability,
        data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
        serviceId,
        businessId
      );
      const service = db.prepare('SELECT * FROM services WHERE id = ?').get(serviceId);
      res.json({ service });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/templates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const templates = db
        .prepare('SELECT * FROM invoice_templates WHERE business_id = ? ORDER BY is_default DESC, id ASC')
        .all(businessId);
      res.json({ templates });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const templateSchema = z.object({
    name: z.string().min(1),
    layout_style: z
      .enum(['EXECUTIVE_BAND', 'CLASSIC_LEDGER', 'MINIMAL_SLATE', 'PRINTER_FRIENDLY'])
      .default('EXECUTIVE_BAND'),
    show_tax_section: z.boolean().default(true),
    show_bank_section: z.boolean().default(true),
    show_upi: z.boolean().default(true),
    show_tds_section: z.boolean().default(true),
    show_sac_code: z.boolean().default(true),
    show_place_of_supply: z.boolean().default(true),
    show_rounding_adjustment: z.boolean().default(true),
    show_amount_in_words: z.boolean().default(true),
    show_signature: z.boolean().default(true),
    show_qr_code: z.boolean().default(true),
    footer_notes: z.string().nullable().optional(),
    is_default: z.boolean().optional(),
  });

  router.post('/businesses/:businessId/templates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = templateSchema.parse(req.body);
      const template = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE invoice_templates SET is_default = 0 WHERE business_id = ?').run(
            businessId
          );
        }
        const info = db
          .prepare(
            `INSERT INTO invoice_templates (
              business_id, name, layout_style, show_tax_section, show_bank_section, show_upi,
              show_tds_section, show_sac_code, show_place_of_supply,
              show_rounding_adjustment, show_amount_in_words, show_signature, show_qr_code,
              footer_notes, is_default
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            businessId,
            data.name,
            data.layout_style,
            data.show_tax_section ? 1 : 0,
            data.show_bank_section ? 1 : 0,
            data.show_upi ? 1 : 0,
            data.show_tds_section ? 1 : 0,
            data.show_sac_code ? 1 : 0,
            data.show_place_of_supply ? 1 : 0,
            data.show_rounding_adjustment ? 1 : 0,
            data.show_amount_in_words ? 1 : 0,
            data.show_signature ? 1 : 0,
            data.show_qr_code ? 1 : 0,
            data.footer_notes ?? null,
            data.is_default ? 1 : 0
          );
        return db
          .prepare('SELECT * FROM invoice_templates WHERE id = ?')
          .get(Number(info.lastInsertRowid));
      });
      res.status(201).json({ template });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/templates/:templateId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const templateId = parseId(req.params.templateId);
      const existing = db
        .prepare('SELECT * FROM invoice_templates WHERE id = ? AND business_id = ?')
        .get(templateId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'Template not found' });
      const data = templateSchema.partial().parse(req.body);
      const template = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE invoice_templates SET is_default = 0 WHERE business_id = ?').run(
            businessId
          );
        }
        db.prepare(
          `UPDATE invoice_templates SET name = ?, layout_style = ?, show_tax_section = ?, show_bank_section = ?,
           show_upi = ?, show_tds_section = ?, show_sac_code = ?, show_place_of_supply = ?,
           show_rounding_adjustment = ?, show_amount_in_words = ?, show_signature = ?,
           show_qr_code = ?, footer_notes = ?, is_default = ?, updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          data.name ?? existing.name,
          data.layout_style ?? existing.layout_style ?? 'EXECUTIVE_BAND',
          data.show_tax_section !== undefined
            ? data.show_tax_section
              ? 1
              : 0
            : existing.show_tax_section,
          data.show_bank_section !== undefined
            ? data.show_bank_section
              ? 1
              : 0
            : existing.show_bank_section,
          data.show_upi !== undefined ? (data.show_upi ? 1 : 0) : existing.show_upi,
          data.show_tds_section !== undefined
            ? data.show_tds_section
              ? 1
              : 0
            : existing.show_tds_section,
          data.show_sac_code !== undefined
            ? data.show_sac_code
              ? 1
              : 0
            : existing.show_sac_code,
          data.show_place_of_supply !== undefined
            ? data.show_place_of_supply
              ? 1
              : 0
            : existing.show_place_of_supply,
          data.show_rounding_adjustment !== undefined
            ? data.show_rounding_adjustment
              ? 1
              : 0
            : existing.show_rounding_adjustment,
          data.show_amount_in_words !== undefined
            ? data.show_amount_in_words
              ? 1
              : 0
            : existing.show_amount_in_words,
          data.show_signature !== undefined
            ? data.show_signature
              ? 1
              : 0
            : existing.show_signature,
          data.show_qr_code !== undefined
            ? data.show_qr_code
              ? 1
              : 0
            : existing.show_qr_code,
          data.footer_notes !== undefined ? data.footer_notes : existing.footer_notes,
          data.is_default !== undefined ? (data.is_default ? 1 : 0) : existing.is_default,
          templateId,
          businessId
        );
        return db.prepare('SELECT * FROM invoice_templates WHERE id = ?').get(templateId);
      });
      res.json({ template });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // INVOICES, CALCULATION PREVIEW, PAYMENTS & PDF
  // =========================================================================
  const invoiceLineSchema = z.object({
    serviceId: z.number().int().positive().nullable().optional(),
    description: z.string().min(1),
    sacCode: z.string().nullable().optional(),
    quantityMilli: z.number().int().positive(),
    unitPricePaise: z.number().int().min(0),
    discountPaise: z.number().int().min(0).optional(),
    pricingMode: z.enum(['EXCLUSIVE', 'INCLUSIVE']).optional(),
    gstRateId: z.number().int().positive().nullable().optional(),
    gstRateBpsOverride: z.number().int().min(0).max(10000).nullable().optional(),
    gstTaxabilityOverride: z.enum(['TAXABLE', 'EXEMPT', 'ZERO_RATED', 'NON_GST']).nullable().optional(),
  });

  const invoiceRequestSchema = z.object({
    clientId: z.number().int().positive(),
    templateId: z.number().int().positive().nullable().optional(),
    bankAccountId: z.number().int().positive().nullable().optional(),
    invoiceNumber: z.string().min(1).optional(),
    invoiceDate: z.string().min(10),
    dueDate: z.string().nullable().optional(),
    billingPeriodFrom: z.string().nullable().optional(),
    billingPeriodTo: z.string().nullable().optional(),
    durationMonths: z.number().int().min(1).max(60).nullable().optional(),
    billingPeriodLabel: z.string().nullable().optional(),
    status: z.enum(['DRAFT', 'ISSUED']).default('ISSUED'),
    placeOfSupplyStateCode: z.string().nullable().optional(),
    supplyTypeOverride: z
      .enum(['INTRA_STATE', 'INTER_STATE', 'EXEMPT', 'ZERO_RATED', 'NON_GST'])
      .nullable()
      .optional(),
    supplyTypeOverrideReason: z.string().nullable().optional(),
    supplyTypeAuthorizedBy: z.string().nullable().optional(),
    pricingMode: z.enum(['EXCLUSIVE', 'INCLUSIVE']).optional(),
    roundingMode: z.enum(['NONE', 'NEAREST_RUPEE', 'UP_RUPEE', 'DOWN_RUPEE']).optional(),
    discountType: z.enum(['NONE', 'PERCENTAGE', 'FIXED']).default('NONE'),
    discountValue: z.number().int().min(0).default(0),
    items: z.array(invoiceLineSchema).min(1),
    tds: z
      .object({
        tdsRuleId: z.number().int().positive().nullable().optional(),
        deductionMode: z
          .enum(['EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS'])
          .optional(),
        rateBps: z.number().int().min(0).max(10000).nullable().optional(),
        customBasePaise: z.number().int().min(0).nullable().optional(),
        enforceThreshold: z.boolean().optional(),
        isOverridden: z.boolean().optional(),
        overrideReason: z.string().nullable().optional(),
        authorizedBy: z.string().nullable().optional(),
      })
      .optional(),
    notes: z.string().nullable().optional(),
    digitallySign: z.boolean().optional(),
  });

  const invoiceRevisionSchema = invoiceRequestSchema.extend({
    revisionReason: z.string().trim().min(1).optional(),
  });

  const getInvoiceRevisions = (db: DatabaseSync, businessId: number, invoiceId: number) => {
    const rows = db
      .prepare(
        `SELECT id, revision_number, revision_reason, revised_by, snapshot_json, created_at
         FROM invoice_revisions
         WHERE invoice_id = ? AND business_id = ?
         ORDER BY revision_number DESC, id DESC`
      )
      .all(invoiceId, businessId) as Array<Record<string, any>>;
    return rows.map((r) => {
      let snapshot: any = null;
      try {
        snapshot = JSON.parse(r.snapshot_json);
      } catch {
        snapshot = null;
      }
      return {
        id: r.id,
        revision_number: r.revision_number,
        revision_reason: r.revision_reason,
        revised_by: r.revised_by,
        created_at: r.created_at,
        snapshot,
      };
    });
  };

  const captureInvoiceSnapshot = (db: DatabaseSync, businessId: number, invoiceId: number) => {
    const invoice = db
      .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
      .get(invoiceId, businessId) as Record<string, any> | undefined;
    if (!invoice) return null;
    const items = db
      .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND business_id = ? ORDER BY id ASC')
      .all(invoiceId, businessId);
    const taxDetails = db
      .prepare('SELECT * FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?')
      .get(invoiceId, businessId);
    const tdsDetails = db
      .prepare('SELECT * FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?')
      .get(invoiceId, businessId);
    return { invoice, items, taxDetails, tdsDetails };
  };

  const resolveInvoiceParties = (
    db: DatabaseSync,
    businessId: number,
    data: z.infer<typeof invoiceRequestSchema>
  ) => {
    const client = db
      .prepare('SELECT * FROM clients WHERE id = ? AND business_id = ?')
      .get(data.clientId, businessId) as Record<string, any> | undefined;
    if (!client) {
      const err: any = new Error('Client not found for this business');
      err.statusCode = 404;
      throw err;
    }

    let bankAccountId = data.bankAccountId ?? client.preferred_bank_account_id ?? null;
    if (bankAccountId) {
      const bank = db
        .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ? AND is_active = 1')
        .get(bankAccountId, businessId);
      if (!bank) {
        throw new Error('Selected bank account does not belong to this business');
      }
    } else {
      const defBank = db
        .prepare(
          'SELECT id FROM bank_accounts WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1'
        )
        .get(businessId) as { id: number } | undefined;
      bankAccountId = defBank?.id ?? null;
    }

    let templateId = data.templateId ?? null;
    if (templateId) {
      const tmpl = db
        .prepare('SELECT id FROM invoice_templates WHERE id = ? AND business_id = ?')
        .get(templateId, businessId);
      if (!tmpl) {
        throw new Error('Template does not belong to this business');
      }
    } else {
      const defTmpl = db
        .prepare(
          'SELECT id FROM invoice_templates WHERE business_id = ? ORDER BY is_default DESC, id ASC LIMIT 1'
        )
        .get(businessId) as { id: number } | undefined;
      templateId = defTmpl?.id ?? null;
    }

    return { client, bankAccountId, templateId };
  };

  const syncInvoiceDerivedRecords = (
    db: DatabaseSync,
    businessId: number,
    invoiceId: number,
    client: Record<string, any>,
    invoiceDate: string,
    calc: ReturnType<typeof calculateInvoiceFinancials>,
    replaceExisting: boolean
  ) => {
    if (replaceExisting) {
      db.prepare('DELETE FROM invoice_items WHERE invoice_id = ? AND business_id = ?').run(
        invoiceId,
        businessId
      );
      db.prepare('DELETE FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?').run(
        invoiceId,
        businessId
      );
      db.prepare('DELETE FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?').run(
        invoiceId,
        businessId
      );
    }

    const insertItem = db.prepare(
      `INSERT INTO invoice_items (
        business_id, invoice_id, service_id, description, sac_code, quantity_milli,
        unit_price_paise, discount_paise, pricing_mode, gst_taxability, gst_rate_id,
        gst_rate_bps, service_value_paise, taxable_value_paise, cgst_paise, sgst_paise,
        igst_paise, total_gst_paise, line_total_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of calc.items) {
      insertItem.run(
        businessId,
        invoiceId,
        item.serviceId,
        item.description,
        item.sacCode,
        item.quantityMilli,
        item.unitPricePaise,
        item.lineDiscountPaise + item.allocatedInvoiceDiscountPaise,
        item.pricingMode,
        item.gstTaxability,
        item.gstRateId,
        item.gstRateBps,
        item.serviceValuePaise,
        item.taxableValuePaise,
        item.cgstPaise,
        item.sgstPaise,
        item.igstPaise,
        item.totalGstPaise,
        item.lineTotalPaise
      );
    }

    db.prepare(
      `INSERT INTO invoice_tax_details (
        business_id, invoice_id, gst_enabled, gstin, registration_type,
        business_state_code, business_state_name, place_of_supply_state_code,
        place_of_supply_state_name, supply_type, auto_determined_supply_type,
        is_supply_type_overridden, override_reason, authorized_by, pricing_mode,
        taxable_amount_paise, cgst_paise, sgst_paise, igst_paise, total_gst_paise,
        rounding_adjustment_paise, gross_invoice_amount_paise, tax_breakdown_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      businessId,
      invoiceId,
      calc.gstEnabled ? 1 : 0,
      calc.gstin,
      calc.registrationType,
      calc.businessStateCode,
      calc.businessStateName,
      calc.placeOfSupplyStateCode,
      calc.placeOfSupplyStateName,
      calc.supplyType,
      calc.autoDeterminedSupplyType,
      calc.isSupplyTypeOverridden ? 1 : 0,
      calc.supplyTypeOverrideReason,
      calc.supplyTypeAuthorizedBy,
      calc.pricingMode,
      calc.taxableValuePaise,
      calc.cgstPaise,
      calc.sgstPaise,
      calc.igstPaise,
      calc.gstAmountPaise,
      calc.roundingAdjustmentPaise,
      calc.grossInvoiceAmountPaise,
      JSON.stringify(calc.rateBreakdown)
    );

    db.prepare(
      `INSERT INTO invoice_tds_details (
        business_id, invoice_id, tds_applicable, tds_rule_id, tds_name, tds_section,
        deduction_mode, rate_bps, threshold_paise, threshold_exceeded,
        deduction_base_paise, custom_base_paise, tds_amount_paise, net_payable_paise,
        is_overridden, override_reason, authorized_by, financial_year
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      businessId,
      invoiceId,
      calc.tds.tdsApplicable ? 1 : 0,
      calc.tds.tdsRuleId,
      calc.tds.tdsName,
      calc.tds.tdsSection,
      calc.tds.deductionMode,
      calc.tds.rateBps,
      calc.tds.thresholdPaise,
      calc.tds.thresholdExceeded ? 1 : 0,
      calc.tds.deductionBasePaise,
      calc.tds.customBasePaise,
      calc.tds.tdsAmountPaise,
      calc.netPayablePaise,
      calc.tds.isOverridden ? 1 : 0,
      calc.tds.overrideReason,
      calc.tds.authorizedBy,
      calc.financialYear
    );

    const existingTdsTx = db
      .prepare('SELECT id, deducted_amount_paise, certificate_id, reconciliation_status FROM tds_transactions WHERE invoice_id = ? AND business_id = ?')
      .get(invoiceId, businessId) as
      | { id: number; deducted_amount_paise: number; certificate_id: number | null; reconciliation_status: string }
      | undefined;

    if (calc.tds.tdsApplicable && calc.tds.tdsAmountPaise > 0) {
      if (existingTdsTx) {
        const nextReconcileStatus =
          existingTdsTx.deducted_amount_paise !== calc.tds.tdsAmountPaise &&
          existingTdsTx.reconciliation_status === 'RECONCILED' &&
          !existingTdsTx.certificate_id
            ? 'PENDING'
            : existingTdsTx.reconciliation_status;
        db.prepare(
          `UPDATE tds_transactions
           SET client_id = ?, tds_rule_id = ?, tds_section = ?, tds_rate_bps = ?,
               deduction_base_paise = ?, deducted_amount_paise = ?, deduction_date = ?,
               financial_year = ?, client_pan = ?, reconciliation_status = ?, updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          client.id,
          calc.tds.tdsRuleId,
          calc.tds.tdsSection || 'CUSTOM',
          calc.tds.rateBps,
          calc.tds.deductionBasePaise,
          calc.tds.tdsAmountPaise,
          invoiceDate,
          calc.financialYear,
          client.pan ?? null,
          nextReconcileStatus,
          existingTdsTx.id,
          businessId
        );
      } else {
        db.prepare(
          `INSERT INTO tds_transactions (
            business_id, client_id, invoice_id, tds_rule_id, tds_section, tds_rate_bps,
            deduction_base_paise, deducted_amount_paise, deduction_date, financial_year,
            client_pan, form_16a_received, reconciliation_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PENDING')`
        ).run(
          businessId,
          client.id,
          invoiceId,
          calc.tds.tdsRuleId,
          calc.tds.tdsSection || 'CUSTOM',
          calc.tds.rateBps,
          calc.tds.deductionBasePaise,
          calc.tds.tdsAmountPaise,
          invoiceDate,
          calc.financialYear,
          client.pan ?? null
        );
      }
    } else if (existingTdsTx) {
      db.prepare('DELETE FROM tds_transactions WHERE id = ? AND business_id = ?').run(
        existingTdsTx.id,
        businessId
      );
    }
  };

  router.post('/businesses/:businessId/invoices/preview', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = invoiceRequestSchema.parse(req.body);
      const calc = calculateInvoiceFinancials(db, {
        businessId,
        clientId: data.clientId,
        invoiceDate: data.invoiceDate,
        placeOfSupplyStateCode: data.placeOfSupplyStateCode,
        supplyTypeOverride: data.supplyTypeOverride,
        supplyTypeOverrideReason: data.supplyTypeOverrideReason,
        supplyTypeAuthorizedBy: data.supplyTypeAuthorizedBy,
        pricingMode: data.pricingMode,
        roundingMode: data.roundingMode,
        discountType: data.discountType,
        discountValue: data.discountValue,
        items: data.items,
        tds: data.tds,
      });
      res.json({ calculation: calc, disclaimer: STATUTORY_DISCLAIMER });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/invoices', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const invoices = db
        .prepare(
          `SELECT i.*, c.name AS client_name, c.pan AS client_pan, c.gstin AS client_gstin,
                  itd.supply_type, itd.cgst_paise, itd.sgst_paise, itd.igst_paise,
                  itds.tds_section, itds.rate_bps AS tds_rate_bps, itds.deduction_mode AS tds_deduction_mode
           FROM invoices i
           JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
           LEFT JOIN invoice_tax_details itd ON itd.invoice_id = i.id AND itd.business_id = i.business_id
           LEFT JOIN invoice_tds_details itds ON itds.invoice_id = i.id AND itds.business_id = i.business_id
           WHERE i.business_id = ?
           ORDER BY i.invoice_date DESC, i.id DESC`
        )
        .all(businessId);
      res.json({ invoices });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/invoices/:invoiceId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const invoice = db
        .prepare(
          `SELECT i.*, c.name AS client_name, c.pan AS client_pan, c.gstin AS client_gstin,
                  c.billing_address AS client_address
           FROM invoices i
           JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
           WHERE i.id = ? AND i.business_id = ?`
        )
        .get(invoiceId, businessId) as Record<string, any> | undefined;
      if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

      const items = db
        .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? AND business_id = ? ORDER BY id ASC')
        .all(invoiceId, businessId);
      const taxDetails = db
        .prepare('SELECT * FROM invoice_tax_details WHERE invoice_id = ? AND business_id = ?')
        .get(invoiceId, businessId);
      const tdsDetails = db
        .prepare('SELECT * FROM invoice_tds_details WHERE invoice_id = ? AND business_id = ?')
        .get(invoiceId, businessId);
      const payments = db
        .prepare(
          `SELECT p.*, ba.bank_name, ba.account_number_last4
           FROM payments p
           LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id AND ba.business_id = p.business_id
           WHERE p.invoice_id = ? AND p.business_id = ?
           ORDER BY p.payment_date DESC, p.id DESC`
        )
        .all(invoiceId, businessId);
      const bankRow = invoice.bank_account_id
        ? (db
            .prepare('SELECT * FROM bank_accounts WHERE id = ? AND business_id = ?')
            .get(invoice.bank_account_id, businessId) as Record<string, any> | undefined)
        : undefined;

      res.json({
        invoice,
        items,
        taxDetails,
        tdsDetails,
        payments,
        revisions: getInvoiceRevisions(db, businessId, invoiceId),
        bankAccount: bankRow ? toPublicBankAccount(bankRow) : null,
        signatureVerification: verifyInvoiceSignature(db, businessId, invoiceId),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/businesses/:businessId/invoices', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = invoiceRequestSchema.parse(req.body);
      const { client, bankAccountId, templateId } = resolveInvoiceParties(db, businessId, data);

      const calc = calculateInvoiceFinancials(db, {
        businessId,
        clientId: data.clientId,
        invoiceDate: data.invoiceDate,
        placeOfSupplyStateCode: data.placeOfSupplyStateCode,
        supplyTypeOverride: data.supplyTypeOverride,
        supplyTypeOverrideReason: data.supplyTypeOverrideReason,
        supplyTypeAuthorizedBy: data.supplyTypeAuthorizedBy,
        pricingMode: data.pricingMode,
        roundingMode: data.roundingMode,
        discountType: data.discountType,
        discountValue: data.discountValue,
        items: data.items,
        tds: data.tds,
      });

      const created = withTransaction(db, () => {
        const bizMeta = db
          .prepare('SELECT invoice_prefix, next_invoice_seq, seq_padding FROM businesses WHERE id = ?')
          .get(businessId) as {
          invoice_prefix: string;
          next_invoice_seq: number;
          seq_padding: number;
        };
        const prefix = bizMeta?.invoice_prefix || 'INV';
        const pad = bizMeta?.seq_padding || 4;
        const existsInvoiceStmt = db.prepare(
          'SELECT 1 FROM invoices WHERE business_id = ? AND invoice_number = ?'
        );
        const manualNumber = data.invoiceNumber?.trim();

        let invoiceNumber: string;
        if (manualNumber) {
          invoiceNumber = manualNumber;
          if (existsInvoiceStmt.get(businessId, invoiceNumber)) {
            const err: any = new Error(
              `Invoice number "${invoiceNumber}" already exists for this business.`
            );
            err.statusCode = 409;
            throw err;
          }
        } else {
          let seqNum = Math.max(1, bizMeta?.next_invoice_seq || 1);
          invoiceNumber = `${prefix}-${calc.financialYear}-${String(seqNum).padStart(pad, '0')}`;
          while (existsInvoiceStmt.get(businessId, invoiceNumber)) {
            seqNum += 1;
            invoiceNumber = `${prefix}-${calc.financialYear}-${String(seqNum).padStart(pad, '0')}`;
          }
          db.prepare('UPDATE businesses SET next_invoice_seq = ? WHERE id = ?').run(
            seqNum + 1,
            businessId
          );
        }

        const invInfo = db
          .prepare(
            `INSERT INTO invoices (
              business_id, client_id, template_id, bank_account_id, invoice_number,
              invoice_date, due_date, billing_period_from, billing_period_to,
              duration_months, billing_period_label, financial_year, place_of_supply_state_code,
              place_of_supply_state_name, status, currency, pricing_mode, discount_type,
              discount_value, service_value_paise, discount_paise, taxable_value_paise,
              gst_amount_paise, rounding_mode, rounding_adjustment_paise,
              gross_invoice_amount_paise, tds_deduction_paise, net_payable_paise,
              actual_cash_received_paise, tds_credit_receivable_paise, remaining_balance_paise, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
          )
          .run(
            businessId,
            data.clientId,
            templateId,
            bankAccountId,
            invoiceNumber,
            data.invoiceDate,
            data.dueDate ?? null,
            data.billingPeriodFrom ?? null,
            data.billingPeriodTo ?? null,
            data.durationMonths ?? null,
            data.billingPeriodLabel ?? null,
            calc.financialYear,
            calc.placeOfSupplyStateCode,
            calc.placeOfSupplyStateName,
            data.status,
            calc.pricingMode,
            data.discountType,
            data.discountValue,
            calc.serviceValuePaise,
            calc.discountPaise,
            calc.taxableValuePaise,
            calc.gstAmountPaise,
            calc.roundingMode,
            calc.roundingAdjustmentPaise,
            calc.grossInvoiceAmountPaise,
            calc.tdsDeductionPaise,
            calc.netPayablePaise,
            calc.tdsCreditReceivablePaise,
            calc.remainingBalancePaise,
            data.notes ?? null
          );
        const invoiceId = Number(invInfo.lastInsertRowid);
        syncInvoiceDerivedRecords(db, businessId, invoiceId, client, data.invoiceDate, calc, false);

        if (calc.isSupplyTypeOverridden) {
          logAudit(db, {
            businessId,
            entityType: 'invoice_tax_details',
            entityId: invoiceId,
            action: 'SUPPLY_TYPE_OVERRIDE',
            changedBy: calc.supplyTypeAuthorizedBy || req.authUser!.username,
            reason: calc.supplyTypeOverrideReason,
            oldValues: { autoDeterminedSupplyType: calc.autoDeterminedSupplyType },
            newValues: { supplyType: calc.supplyType },
          });
        }

        if (calc.tds.isOverridden) {
          logAudit(db, {
            businessId,
            entityType: 'invoice_tds_details',
            entityId: invoiceId,
            action: 'TDS_OVERRIDE',
            changedBy: calc.tds.authorizedBy || req.authUser!.username,
            reason: calc.tds.overrideReason,
            newValues: calc.tds,
          });
        }

        logAudit(db, {
          businessId,
          entityType: 'invoice',
          entityId: invoiceId,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: {
            invoiceNumber,
            gross: calc.grossInvoiceAmountPaise,
            gst: calc.gstAmountPaise,
            tds: calc.tdsDeductionPaise,
            netPayable: calc.netPayablePaise,
          },
        });

        if (data.digitallySign && data.status !== 'DRAFT') {
          digitallySignInvoice(db, businessId, invoiceId, req.authUser!.username);
        }

        return db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
      });

      res.status(201).json({ invoice: created, calculation: calc });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
      res.status(status).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/invoices/:invoiceId', requireWriteRole, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      if (!getBusinessOr404(db, businessId, res)) return;

      const existing = db
        .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
        .get(invoiceId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'Invoice not found' });
      if (existing.status === 'CANCELLED') {
        return res.status(409).json({ error: 'Cancelled invoices cannot be modified.' });
      }

      const data = invoiceRevisionSchema.parse(req.body);
      const revisionReason = data.revisionReason || 'Invoice revised by user';
      const { client, bankAccountId, templateId } = resolveInvoiceParties(db, businessId, data);

      const calc = calculateInvoiceFinancials(db, {
        businessId,
        clientId: data.clientId,
        invoiceDate: data.invoiceDate,
        placeOfSupplyStateCode: data.placeOfSupplyStateCode,
        supplyTypeOverride: data.supplyTypeOverride,
        supplyTypeOverrideReason: data.supplyTypeOverrideReason,
        supplyTypeAuthorizedBy: data.supplyTypeAuthorizedBy,
        pricingMode: data.pricingMode,
        roundingMode: data.roundingMode,
        discountType: data.discountType,
        discountValue: data.discountValue,
        items: data.items,
        tds: data.tds,
      });

      const result = withTransaction(db, () => {
        const payRow = db
          .prepare(
            'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE invoice_id = ? AND business_id = ?'
          )
          .get(invoiceId, businessId) as { total_paid: number };
        const actualCash = Number(payRow.total_paid || 0);
        if (calc.netPayablePaise < actualCash) {
          const err: any = new Error(
            `Revised net payable cannot be less than cash already received (${actualCash} paise).`
          );
          err.statusCode = 400;
          throw err;
        }

        const oldRev = Number(existing.revision_number || 0);
        const baselineExists = db
          .prepare(
            'SELECT 1 FROM invoice_revisions WHERE business_id = ? AND invoice_id = ? AND revision_number = ?'
          )
          .get(businessId, invoiceId, oldRev);
        const oldSnapshot = captureInvoiceSnapshot(db, businessId, invoiceId);
        if (!baselineExists && oldSnapshot) {
          db.prepare(
            `INSERT INTO invoice_revisions (
              business_id, invoice_id, revision_number, revision_reason, revised_by, snapshot_json
            ) VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            businessId,
            invoiceId,
            oldRev,
            oldRev === 0 ? 'Original invoice' : existing.last_revision_reason || 'Prior revision',
            req.authUser!.username,
            JSON.stringify(oldSnapshot)
          );
        }

        const nextRev = oldRev + 1;
        const remaining = calc.netPayablePaise - actualCash;
        const nextStatus =
          actualCash > 0
            ? remaining <= 0
              ? 'PAID'
              : 'PARTIALLY_PAID'
            : data.status;

        db.prepare(
          `UPDATE invoices SET
            client_id = ?, template_id = ?, bank_account_id = ?, invoice_date = ?, due_date = ?,
            billing_period_from = ?, billing_period_to = ?, duration_months = ?, billing_period_label = ?,
            financial_year = ?, place_of_supply_state_code = ?, place_of_supply_state_name = ?,
            status = ?, pricing_mode = ?, discount_type = ?, discount_value = ?,
            service_value_paise = ?, discount_paise = ?, taxable_value_paise = ?, gst_amount_paise = ?,
            rounding_mode = ?, rounding_adjustment_paise = ?, gross_invoice_amount_paise = ?,
            tds_deduction_paise = ?, net_payable_paise = ?, actual_cash_received_paise = ?,
            tds_credit_receivable_paise = ?, remaining_balance_paise = ?, notes = ?,
            digitally_signed = 0, signed_at = NULL, signed_by = NULL,
            signature_digest = NULL, signature_value = NULL, signer_fingerprint = NULL,
            revision_number = ?, last_revision_reason = ?, last_revised_at = datetime('now'),
            updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          data.clientId,
          templateId,
          bankAccountId,
          data.invoiceDate,
          data.dueDate ?? null,
          data.billingPeriodFrom ?? null,
          data.billingPeriodTo ?? null,
          data.durationMonths ?? null,
          data.billingPeriodLabel ?? null,
          calc.financialYear,
          calc.placeOfSupplyStateCode,
          calc.placeOfSupplyStateName,
          nextStatus,
          calc.pricingMode,
          data.discountType,
          data.discountValue,
          calc.serviceValuePaise,
          calc.discountPaise,
          calc.taxableValuePaise,
          calc.gstAmountPaise,
          calc.roundingMode,
          calc.roundingAdjustmentPaise,
          calc.grossInvoiceAmountPaise,
          calc.tdsDeductionPaise,
          calc.netPayablePaise,
          actualCash,
          calc.tdsCreditReceivablePaise,
          remaining,
          data.notes ?? null,
          nextRev,
          revisionReason,
          invoiceId,
          businessId
        );

        syncInvoiceDerivedRecords(db, businessId, invoiceId, client, data.invoiceDate, calc, true);

        if (data.digitallySign && nextStatus !== 'DRAFT') {
          digitallySignInvoice(db, businessId, invoiceId, req.authUser!.username);
        }

        const newSnapshot = captureInvoiceSnapshot(db, businessId, invoiceId);
        db.prepare(
          `INSERT INTO invoice_revisions (
            business_id, invoice_id, revision_number, revision_reason, revised_by, snapshot_json
          ) VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
          businessId,
          invoiceId,
          nextRev,
          revisionReason,
          req.authUser!.username,
          JSON.stringify(newSnapshot)
        );

        logAudit(db, {
          businessId,
          entityType: 'invoice',
          entityId: invoiceId,
          action: 'REVISE',
          changedBy: req.authUser!.username,
          reason: revisionReason,
          oldValues: {
            revisionNumber: oldRev,
            gross: existing.gross_invoice_amount_paise,
            netPayable: existing.net_payable_paise,
          },
          newValues: {
            revisionNumber: nextRev,
            gross: calc.grossInvoiceAmountPaise,
            gst: calc.gstAmountPaise,
            tds: calc.tdsDeductionPaise,
            netPayable: calc.netPayablePaise,
          },
        });

        return {
          invoice: db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId),
          revisions: getInvoiceRevisions(db, businessId, invoiceId),
        };
      });

      res.json({
        invoice: result.invoice,
        revisions: result.revisions,
        calculation: calc,
      });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 400;
      res.status(status).json({ error: err.message });
    }
  });

  const paymentSchema = z.object({
    bankAccountId: z.number().int().positive().nullable().optional(),
    paymentDate: z.string().min(10),
    amountPaise: z.number().int().positive(),
    paymentMode: z
      .enum(['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'WIRE', 'CASH', 'OTHER'])
      .default('NEFT'),
    referenceNumber: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
  });

  router.post('/businesses/:businessId/invoices/:invoiceId/payments', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const data = paymentSchema.parse(req.body);

      const invoice = db
        .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
        .get(invoiceId, businessId) as Record<string, any> | undefined;
      if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
      if (invoice.status === 'CANCELLED') {
        return res.status(400).json({ error: 'Cannot record payment on a cancelled invoice' });
      }

      const bankAccountId = data.bankAccountId ?? invoice.bank_account_id ?? null;
      if (bankAccountId) {
        const bank = db
          .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ?')
          .get(bankAccountId, businessId);
        if (!bank) {
          return res.status(400).json({ error: 'Bank account does not belong to this business' });
        }
      }

      const result = withTransaction(db, () => {
        const payInfo = db
          .prepare(
            `INSERT INTO payments (
              business_id, invoice_id, client_id, bank_account_id, payment_date,
              amount_paise, payment_mode, reference_number, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            businessId,
            invoiceId,
            invoice.client_id,
            bankAccountId,
            data.paymentDate,
            data.amountPaise,
            data.paymentMode,
            data.referenceNumber ?? null,
            data.notes ?? null
          );

        const sumRow = db
          .prepare(
            'SELECT COALESCE(SUM(amount_paise), 0) AS total_paid FROM payments WHERE invoice_id = ? AND business_id = ?'
          )
          .get(invoiceId, businessId) as { total_paid: number };

        const actualCash = sumRow.total_paid;
        const remaining = invoice.net_payable_paise - actualCash;
        const newStatus =
          remaining <= 0 ? 'PAID' : actualCash > 0 ? 'PARTIALLY_PAID' : 'ISSUED';

        db.prepare(
          `UPDATE invoices SET actual_cash_received_paise = ?, remaining_balance_paise = ?,
           status = ?, updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(actualCash, remaining, newStatus, invoiceId, businessId);

        logAudit(db, {
          businessId,
          entityType: 'payment',
          entityId: Number(payInfo.lastInsertRowid),
          action: 'RECORD_PAYMENT',
          changedBy: req.authUser!.username,
          newValues: {
            invoiceId,
            amountPaise: data.amountPaise,
            actualCash,
            remaining,
            newStatus,
          },
        });

        return {
          payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(payInfo.lastInsertRowid)),
          invoice: db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId),
        };
      });

      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.put('/businesses/:businessId/invoices/:invoiceId/cancel', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const invoice = db
        .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
        .get(invoiceId, businessId) as Record<string, any> | undefined;
      if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

      withTransaction(db, () => {
        db.prepare(
          `UPDATE invoices SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ? AND business_id = ?`
        ).run(invoiceId, businessId);
        logAudit(db, {
          businessId,
          entityType: 'invoice',
          entityId: invoiceId,
          action: 'CANCEL',
          changedBy: req.authUser!.username,
          reason: (req.body?.reason as string) || 'Cancelled by user',
        });
      });

      res.json({ invoice: db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post(
    '/businesses/:businessId/invoices/:invoiceId/sign',
    requireWriteRole,
    (req, res) => {
      const db = ctx.db;
      try {
        const businessId = parseId(req.params.businessId);
        const invoiceId = parseId(req.params.invoiceId);
        const signerName =
          typeof req.body?.signerName === 'string' ? req.body.signerName : undefined;
        const signatureVerification = withTransaction(db, () =>
          digitallySignInvoice(db, businessId, invoiceId, req.authUser!.username, signerName)
        );
        const invoice = db
          .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
          .get(invoiceId, businessId);
        res.json({ invoice, signatureVerification });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  router.put(
    '/businesses/:businessId/invoices/:invoiceId/template',
    requireWriteRole,
    (req, res) => {
      const db = ctx.db;
      try {
        const businessId = parseId(req.params.businessId);
        const invoiceId = parseId(req.params.invoiceId);
        const existing = db
          .prepare('SELECT id, invoice_number, template_id FROM invoices WHERE id = ? AND business_id = ?')
          .get(invoiceId, businessId) as Record<string, any> | undefined;
        if (!existing) return res.status(404).json({ error: 'Invoice not found' });

        const rawId = req.body?.templateId;
        const templateId = rawId === null || rawId === '' || rawId === undefined ? null : Number(rawId);
        if (templateId !== null) {
          if (!Number.isInteger(templateId) || templateId <= 0) {
            return res.status(400).json({ error: 'Invalid template ID' });
          }
          const tmpl = db
            .prepare('SELECT id, name FROM invoice_templates WHERE id = ? AND business_id = ?')
            .get(templateId, businessId) as { id: number; name: string } | undefined;
          if (!tmpl) {
            return res.status(400).json({ error: 'Template does not belong to this business' });
          }
        }

        withTransaction(db, () => {
          db.prepare(
            "UPDATE invoices SET template_id = ?, updated_at = datetime('now') WHERE id = ? AND business_id = ?"
          ).run(templateId, invoiceId, businessId);
          logAudit(db, {
            businessId,
            entityType: 'invoice',
            entityId: invoiceId,
            action: 'TEMPLATE_CHANGED',
            changedBy: req.authUser!.username,
            oldValues: { template_id: existing.template_id },
            newValues: { template_id: templateId },
          });
        });

        const invoice = db
          .prepare('SELECT * FROM invoices WHERE id = ? AND business_id = ?')
          .get(invoiceId, businessId);
        res.json({ invoice });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  router.get('/businesses/:businessId/invoices/:invoiceId/pdf', async (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const rawTemplateId = req.query.templateId ? Number(req.query.templateId) : undefined;
      const templateIdOverride =
        rawTemplateId && Number.isInteger(rawTemplateId) && rawTemplateId > 0
          ? rawTemplateId
          : undefined;
      const printerFriendly =
        req.query.printerFriendly === '1' || req.query.printerFriendly === 'true';
      const { buffer, invoiceNumber } = await generateInvoicePdfBuffer(db, businessId, invoiceId, {
        templateIdOverride,
        printerFriendly,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="invoice-${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
      );
      res.send(buffer);
    } catch (err: any) {
      res.status(404).json({ error: err.message });
    }
  });

  // =========================================================================
  // TDS LEDGER & FORM 16A CERTIFICATES
  // =========================================================================
  router.get('/businesses/:businessId/tds-ledger', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const fy = req.query.financialYear as string | undefined;
      const status = req.query.status as string | undefined;

      const clauses = ['t.business_id = ?', "i.status != 'CANCELLED'"];
      const params: (string | number)[] = [businessId];
      if (fy) {
        clauses.push('t.financial_year = ?');
        params.push(fy);
      }
      if (status) {
        clauses.push('t.reconciliation_status = ?');
        params.push(status);
      }

      const transactions = db
        .prepare(
          `SELECT t.*, c.name AS client_name, i.invoice_number, i.gross_invoice_amount_paise,
                  cert.certificate_number AS linked_certificate_number
           FROM tds_transactions t
           JOIN clients c ON c.id = t.client_id AND c.business_id = t.business_id
           JOIN invoices i ON i.id = t.invoice_id AND i.business_id = t.business_id
           LEFT JOIN tds_certificates cert ON cert.id = t.certificate_id AND cert.business_id = t.business_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY t.deduction_date DESC, t.id DESC`
        )
        .all(...params);

      res.json({ transactions });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const tdsTxUpdateSchema = z.object({
    form_16a_received: z.boolean().optional(),
    certificate_id: z.number().int().positive().nullable().optional(),
    certificate_reference: z.string().nullable().optional(),
    reconciliation_status: z.enum(['PENDING', 'PARTIAL', 'RECONCILED', 'DISPUTED']).optional(),
    client_pan: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
  });

  router.put('/businesses/:businessId/tds-ledger/:txId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const txId = parseId(req.params.txId);
      const existing = db
        .prepare('SELECT * FROM tds_transactions WHERE id = ? AND business_id = ?')
        .get(txId, businessId) as Record<string, any> | undefined;
      if (!existing) return res.status(404).json({ error: 'TDS transaction not found' });

      const data = tdsTxUpdateSchema.parse(req.body);
      const updated = withTransaction(db, () => {
        db.prepare(
          `UPDATE tds_transactions SET form_16a_received = ?, certificate_id = ?,
           certificate_reference = ?, reconciliation_status = ?, client_pan = ?, notes = ?,
           updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          data.form_16a_received !== undefined
            ? data.form_16a_received
              ? 1
              : 0
            : existing.form_16a_received,
          data.certificate_id !== undefined ? data.certificate_id : existing.certificate_id,
          data.certificate_reference !== undefined
            ? data.certificate_reference
            : existing.certificate_reference,
          data.reconciliation_status ?? existing.reconciliation_status,
          data.client_pan !== undefined ? data.client_pan : existing.client_pan,
          data.notes !== undefined ? data.notes : existing.notes,
          txId,
          businessId
        );
        logAudit(db, {
          businessId,
          entityType: 'tds_transaction',
          entityId: txId,
          action: 'RECONCILE_UPDATE',
          changedBy: req.authUser!.username,
          oldValues: existing,
          newValues: data,
        });
        return db.prepare('SELECT * FROM tds_transactions WHERE id = ?').get(txId);
      });

      res.json({ transaction: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/businesses/:businessId/tds-certificates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const certificates = db
        .prepare(
          `SELECT cert.*, c.name AS client_name
           FROM tds_certificates cert
           JOIN clients c ON c.id = cert.client_id AND c.business_id = cert.business_id
           WHERE cert.business_id = ?
           ORDER BY cert.issue_date DESC, cert.id DESC`
        )
        .all(businessId);
      res.json({ certificates });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const tdsCertSchema = z.object({
    client_id: z.number().int().positive(),
    certificate_number: z.string().min(1),
    financial_year: z.string().min(4),
    quarter: z.enum(['Q1', 'Q2', 'Q3', 'Q4']),
    issue_date: z.string().min(10),
    received_date: z.string().nullable().optional(),
    total_tds_amount_paise: z.number().int().min(0),
    tan_of_deductor: z.string().nullable().optional(),
    pan_of_deductee: z.string().nullable().optional(),
    verification_status: z.enum(['UNVERIFIED', 'VERIFIED', 'MISMATCH']).default('VERIFIED'),
    notes: z.string().nullable().optional(),
    transaction_ids: z.array(z.number().int().positive()).optional(),
  });

  router.post('/businesses/:businessId/tds-certificates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = tdsCertSchema.parse(req.body);

      const client = db
        .prepare('SELECT id FROM clients WHERE id = ? AND business_id = ?')
        .get(data.client_id, businessId);
      if (!client) {
        return res.status(404).json({ error: 'Client not found for this business' });
      }

      const created = withTransaction(db, () => {
        const info = db
          .prepare(
            `INSERT INTO tds_certificates (
              business_id, client_id, certificate_number, financial_year, quarter,
              issue_date, received_date, total_tds_amount_paise, tan_of_deductor,
              pan_of_deductee, verification_status, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            businessId,
            data.client_id,
            data.certificate_number,
            data.financial_year,
            data.quarter,
            data.issue_date,
            data.received_date ?? data.issue_date,
            data.total_tds_amount_paise,
            data.tan_of_deductor ?? null,
            data.pan_of_deductee ?? null,
            data.verification_status,
            data.notes ?? null
          );
        const certId = Number(info.lastInsertRowid);

        if (data.transaction_ids && data.transaction_ids.length > 0) {
          const newStatus =
            data.verification_status === 'MISMATCH'
              ? 'DISPUTED'
              : data.verification_status === 'VERIFIED'
                ? 'RECONCILED'
                : 'PARTIAL';
          const linkStmt = db.prepare(
            `UPDATE tds_transactions
             SET form_16a_received = 1, certificate_id = ?, certificate_reference = ?,
                 reconciliation_status = ?, updated_at = datetime('now')
             WHERE id = ? AND business_id = ? AND client_id = ?`
          );
          for (const txId of data.transaction_ids) {
            linkStmt.run(
              certId,
              data.certificate_number,
              newStatus,
              txId,
              businessId,
              data.client_id
            );
          }
        }

        logAudit(db, {
          businessId,
          entityType: 'tds_certificate',
          entityId: certId,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: data,
        });

        return db.prepare('SELECT * FROM tds_certificates WHERE id = ?').get(certId);
      });

      res.status(201).json({ certificate: created });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // REPORTS (JSON, CSV, PDF)
  // =========================================================================
  const VALID_REPORTS: ReportType[] = [
    'gst-collected',
    'gst-rate-wise',
    'tds-receivable',
    'tds-reconciliation',
    'client-tds',
    'bank-payments',
    'fy-tax-summary',
  ];

  router.get('/businesses/:businessId/reports/:reportType', async (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const reportType = req.params.reportType as ReportType;
      if (!VALID_REPORTS.includes(reportType)) {
        return res.status(400).json({ error: `Unsupported report type: ${reportType}` });
      }

      const format = ((req.query.format as string) || 'json').toLowerCase();
      const report = generateReportData(db, reportType, {
        businessId,
        financialYear: (req.query.financialYear as string) || undefined,
        fromDate: (req.query.fromDate as string) || undefined,
        toDate: (req.query.toDate as string) || undefined,
        clientId: req.query.clientId ? parseId(String(req.query.clientId)) : undefined,
      });

      if (format === 'csv') {
        const csv = reportToCsv(report);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${reportType}.csv"`);
        return res.send(csv);
      }

      if (format === 'pdf') {
        const pdf = await reportToPdfBuffer(report);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${reportType}.pdf"`);
        return res.send(pdf);
      }

      res.json({ report });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // AUDIT LOGS
  // =========================================================================
  router.get('/businesses/:businessId/audit-logs', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const logs = db
        .prepare(
          'SELECT * FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC, id DESC LIMIT 100'
        )
        .all(businessId);
      res.json({ logs });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  return router;
}
