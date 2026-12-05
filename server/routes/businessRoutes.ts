import type express from 'express';
import { z } from 'zod';
import { findStateByCode } from '../../shared/indianStates.js';
import type { DashboardStatsDTO } from '../../shared/types.js';
import { logAudit, seedBusinessDefaults, withTransaction } from '../db/database.js';
import { listBusinessAccess, setBusinessAccess, userCanAccessBusiness } from '../services/authService.js';
import type { DbContext } from '../services/backupService.js';
import { requireAdmin, requireWriteRole } from './middleware.js';
import { enrichBusinessWithStats, getBusinessOr404, parseId } from './routeHelpers.js';

export function registerBusinessRoutes(router: express.Router, ctx: DbContext): void {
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

  // Lightweight paginated search endpoint designed for 1,000+ tenants (no per-row stats overhead)
  router.get('/businesses/search', (req, res) => {
    const db = ctx.db;
    const user = req.authUser!;
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const parsedLimit = Number(req.query.limit);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(50, Math.max(1, Math.trunc(parsedLimit)))
      : 25;
    const parsedOffset = Number(req.query.offset);
    const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.trunc(parsedOffset)) : 0;

    const whereClauses = ['b.is_active = 1'];
    const params: Array<string | number> = [];

    if (user.role !== 'admin' && user.accessScope !== 'ALL') {
      whereClauses.push(
        'EXISTS (SELECT 1 FROM user_business_access uba WHERE uba.business_id = b.id AND uba.user_id = ?)'
      );
      params.push(user.id);
    }

    if (rawQuery) {
      const like = `%${rawQuery.toLowerCase()}%`;
      whereClauses.push(
        '(lower(b.name) LIKE ? OR lower(b.legal_name) LIKE ? OR lower(COALESCE(b.pan, \'\')) LIKE ? OR lower(b.state_name) LIKE ?)'
      );
      params.push(like, like, like, like);
    }

    const whereSql = whereClauses.join(' AND ');
    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM businesses b WHERE ${whereSql}`)
      .get(...params) as { cnt: number };

    const rows = db
      .prepare(
        `SELECT b.id, b.name, b.legal_name, b.state_name, b.pan, b.is_default
         FROM businesses b
         WHERE ${whereSql}
         ORDER BY b.is_default DESC, b.name ASC, b.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({
      businesses: rows,
      total: Number(countRow.cnt || 0),
    });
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
                  COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN gross_invoice_amount_paise ELSE 0 END), 0) AS gross,
                  COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN gst_amount_paise ELSE 0 END), 0) AS gst,
                  COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN tds_credit_receivable_paise ELSE 0 END), 0) AS tds,
                  COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN actual_cash_received_paise ELSE 0 END), 0) AS cash,
                  COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN remaining_balance_paise ELSE 0 END), 0) AS rem
           FROM invoices WHERE business_id = ?`
        )
        .get(businessId) as Record<string, number>;

      const tdsPendingCount = (
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM tds_transactions t
             JOIN invoices i ON i.id = t.invoice_id
             WHERE t.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') AND t.reconciliation_status != 'RECONCILED'`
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

}
