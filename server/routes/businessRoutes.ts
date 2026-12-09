import type express from 'express';
import { z } from 'zod';
import { findStateByCode, validateGstinAndPan } from '../../shared/indianStates.js';
import type { DashboardStatsDTO } from '../../shared/types.js';
import { logAudit, seedBusinessDefaults, withTransaction } from '../db/database.js';
import type { BusinessRow } from '../db/rowTypes.js';
import {
  listBusinessAccess,
  setBusinessAccess,
  userCanAccessBusiness,
} from '../services/authService.js';
import type { DbContext } from '../services/backupService.js';
import { badRequest, parsePartialSchema, sendRouteError } from '../utils/errors.js';
import { requireAdmin, requireWriteRole } from './middleware.js';
import { enrichBusinessWithStats, getBusinessOr404, parseId } from './routeHelpers.js';

export function registerBusinessRoutes(router: express.Router, ctx: DbContext): void {
  // =========================================================================
  // BUSINESSES / TENANTS
  // =========================================================================
  router.get('/businesses', (req, res) => {
    const db = ctx.db;
    const all = db
      .prepare('SELECT * FROM businesses WHERE deleted_at IS NULL ORDER BY is_default DESC, id ASC')
      .all() as unknown as BusinessRow[];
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

    const whereClauses = ['b.is_active = 1', 'b.deleted_at IS NULL'];
    const params: Array<string | number> = [];

    if (user.role !== 'admin' && user.accessScope !== 'ALL') {
      whereClauses.push(
        'EXISTS (SELECT 1 FROM user_business_access uba WHERE uba.business_id = b.id AND uba.user_id = ?)'
      );
      params.push(user.id);
    }

    if (rawQuery) {
      const escapedQuery = rawQuery.toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const like = `%${escapedQuery}%`;
      whereClauses.push(
        "(lower(b.name) LIKE ? ESCAPE '\\' OR lower(b.legal_name) LIKE ? ESCAPE '\\' OR lower(COALESCE(b.pan, '')) LIKE ? ESCAPE '\\' OR lower(b.state_name) LIKE ? ESCAPE '\\')"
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
    show_stamp: z.boolean().optional(),
    email: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    base_currency: z.string().default('INR'),
    invoice_prefix: z
      .string()
      .trim()
      .min(1)
      .max(7, 'GST Rule 46(b): prefix + "-YYYY-YY-" + padding must stay within 16 characters.')
      .regex(/^[A-Za-z0-9-/]+$/, 'Only letters, digits, hyphen (-), and slash (/) allowed.')
      .default('INV'),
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
      const taxIdCheck = validateGstinAndPan({
        pan: data.pan,
        gstin: data.gstin,
        stateCode,
      });
      if (taxIdCheck.error) {
        throw badRequest(taxIdCheck.error.message, 'VALIDATION_ERROR', [taxIdCheck.error]);
      }
      const prefix = data.invoice_prefix.trim().toUpperCase();
      const safePad = Math.min(10, Math.max(1, Math.trunc(Number(data.seq_padding) || 4)));
      // Sample format `<PREFIX>-2026-27-<PADDING>` has 9 fixed chars (`-YYYY-YY-`)
      if (prefix.length + 9 + safePad > 16) {
        throw badRequest(
          `Invoice format "${prefix}-2026-27-${'0'.repeat(safePad)}" exceeds the 16-character GST Rule 46(b) limit.`,
          'VALIDATION_ERROR',
          [
            {
              field: 'invoice_prefix',
              message: `Prefix + 9 fixed FY chars + ${safePad} sequence digits must be <= 16 characters.`,
            },
          ]
        );
      }

      const created = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE businesses SET is_default = 0').run();
        }
        const info = db
          .prepare(
            `INSERT INTO businesses (
              name, legal_name, state_code, state_name, address, pan, signatory_name, signature_image_data, show_stamp, email, phone,
              base_currency, invoice_prefix, next_invoice_seq, seq_padding, is_default, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
            data.show_stamp === false ? 0 : 1,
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
        if (data.show_stamp === false) {
          db.prepare('UPDATE invoice_templates SET show_stamp = 0 WHERE business_id = ?').run(
            bizId
          );
        }
        logAudit(db, {
          businessId: bizId,
          entityType: 'business',
          entityId: bizId,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: data,
        });
        const row = db
          .prepare('SELECT * FROM businesses WHERE id = ?')
          .get(bizId) as unknown as BusinessRow;
        return enrichBusinessWithStats(db, row);
      });

      res.status(201).json({ business: created });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.put('/businesses/:businessId', requireAdmin, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = parsePartialSchema(businessSchema, req.body);
      const oldBiz = db
        .prepare('SELECT * FROM businesses WHERE id = ?')
        .get(businessId) as unknown as BusinessRow;

      if (data.is_active === false) {
        const otherActive = db
          .prepare(
            'SELECT id FROM businesses WHERE is_active = 1 AND deleted_at IS NULL AND id != ?'
          )
          .all(businessId);
        if (otherActive.length === 0) {
          return res
            .status(400)
            .json({ error: 'Cannot deactivate the last active business entity.' });
        }
      }

      const stateCode = (data.state_code || oldBiz.state_code).padStart(2, '0');
      const stateName = findStateByCode(stateCode)?.name || oldBiz.state_name;
      const effectivePan = data.pan !== undefined ? data.pan : oldBiz.pan;
      const panCheck = validateGstinAndPan({ pan: effectivePan, stateCode });
      if (panCheck.error) {
        throw badRequest(panCheck.error.message, 'VALIDATION_ERROR', [panCheck.error]);
      }
      const nextPrefix = data.invoice_prefix
        ? data.invoice_prefix.trim().toUpperCase()
        : oldBiz.invoice_prefix;
      const nextPad = Math.min(
        10,
        Math.max(1, Math.trunc(Number(data.seq_padding ?? oldBiz.seq_padding) || 4))
      );
      if (nextPrefix.length + 9 + nextPad > 16) {
        throw badRequest(
          `Invoice format "${nextPrefix}-2026-27-${'0'.repeat(nextPad)}" exceeds the 16-character GST Rule 46(b) limit.`,
          'VALIDATION_ERROR',
          [
            {
              field: 'invoice_prefix',
              message: `Prefix + 9 fixed FY chars + ${nextPad} sequence digits must be <= 16 characters.`,
            },
          ]
        );
      }

      withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE businesses SET is_default = 0').run();
        }
        const nextShowStamp =
          data.show_stamp !== undefined ? (data.show_stamp ? 1 : 0) : (oldBiz.show_stamp ?? 1);
        db.prepare(
          `UPDATE businesses SET name = ?, legal_name = ?, state_code = ?, state_name = ?,
           address = ?, pan = ?, signatory_name = ?, signature_image_data = ?, show_stamp = ?, email = ?, phone = ?, base_currency = ?,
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
          nextShowStamp,
          data.email !== undefined ? data.email : oldBiz.email,
          data.phone !== undefined ? data.phone : oldBiz.phone,
          data.base_currency ?? oldBiz.base_currency,
          data.invoice_prefix ? data.invoice_prefix.trim().toUpperCase() : oldBiz.invoice_prefix,
          data.next_invoice_seq ?? oldBiz.next_invoice_seq,
          data.seq_padding ?? oldBiz.seq_padding,
          data.is_default !== undefined ? (data.is_default ? 1 : 0) : oldBiz.is_default,
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : oldBiz.is_active,
          businessId
        );
        if (data.show_stamp !== undefined) {
          db.prepare('UPDATE invoice_templates SET show_stamp = ? WHERE business_id = ?').run(
            nextShowStamp,
            businessId
          );
        }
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

      const updated = db
        .prepare('SELECT * FROM businesses WHERE id = ?')
        .get(businessId) as unknown as BusinessRow;
      res.json({ business: enrichBusinessWithStats(db, updated) });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/activate', requireWriteRole, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const biz = db
        .prepare('SELECT * FROM businesses WHERE id = ? AND deleted_at IS NULL')
        .get(businessId) as unknown as BusinessRow | undefined;
      if (!biz) return res.status(404).json({ error: 'Business not found' });
      if (biz.is_active !== 1) {
        return res.status(400).json({ error: 'Cannot switch to an inactive business.' });
      }
      withTransaction(db, () => {
        db.prepare('UPDATE businesses SET is_default = 0').run();
        db.prepare(
          "UPDATE businesses SET is_default = 1, updated_at = datetime('now') WHERE id = ?"
        ).run(businessId);
        logAudit(db, {
          businessId,
          entityType: 'business',
          entityId: businessId,
          action: 'TENANT_ACTIVATED',
          changedBy: req.authUser!.username,
          newValues: { name: biz.name },
        });
      });
      const updated = db
        .prepare('SELECT * FROM businesses WHERE id = ?')
        .get(businessId) as unknown as BusinessRow;
      res.json({ business: enrichBusinessWithStats(db, updated) });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/export', requireAdmin, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const biz = db
        .prepare('SELECT * FROM businesses WHERE id = ? AND deleted_at IS NULL')
        .get(businessId) as unknown as BusinessRow | undefined;
      if (!biz) {
        return res.status(404).json({ error: `Business ${businessId} not found` });
      }

      const safeBiz = {
        ...biz,
        signing_private_key_encrypted: undefined,
      };
      const bankAccounts = (
        db
          .prepare('SELECT * FROM bank_accounts WHERE business_id = ? ORDER BY id ASC')
          .all(businessId) as Array<Record<string, unknown>>
      ).map(({ account_number_encrypted: _enc, ...rest }) => rest);

      const clients = db
        .prepare('SELECT * FROM clients WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const services = db
        .prepare('SELECT * FROM services WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const invoices = db
        .prepare('SELECT * FROM invoices WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const invoiceItems = db
        .prepare('SELECT * FROM invoice_items WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const invoiceTaxDetails = db
        .prepare('SELECT * FROM invoice_tax_details WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const invoiceTdsDetails = db
        .prepare('SELECT * FROM invoice_tds_details WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const invoiceRevisions = db
        .prepare('SELECT * FROM invoice_revisions WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const payments = db
        .prepare('SELECT * FROM payments WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const tdsTransactions = db
        .prepare('SELECT * FROM tds_transactions WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const tdsCertificates = db
        .prepare('SELECT * FROM tds_certificates WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);
      const auditLogs = db
        .prepare('SELECT * FROM audit_logs WHERE business_id = ? ORDER BY id ASC')
        .all(businessId);

      logAudit(db, {
        businessId,
        entityType: 'business',
        entityId: businessId,
        action: 'EXPORT_ARCHIVE',
        changedBy: req.authUser!.username,
        newValues: {
          name: biz.name,
          clientCount: clients.length,
          invoiceCount: invoices.length,
          paymentCount: payments.length,
        },
      });

      const slug =
        biz.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') || `business-${businessId}`;
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="lekhyra-archive-${slug}-${stamp}.json"`
      );
      res.json({
        format: 'lekhyra-business-archive-v1',
        exportedAt: new Date().toISOString(),
        exportedBy: req.authUser!.username,
        statutoryRetentionNote:
          'Retain GST records for 72 months from annual return due date (CGST Act Section 36) and Income Tax / TDS books for 6-8 financial years (Rule 6F / Section 149).',
        business: safeBiz,
        bankAccounts,
        clients,
        services,
        invoices,
        invoiceItems,
        invoiceTaxDetails,
        invoiceTdsDetails,
        invoiceRevisions,
        payments,
        tdsTransactions,
        tdsCertificates,
        auditLogs,
      });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.delete('/businesses/:businessId', requireAdmin, (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const oldBiz = db
        .prepare('SELECT * FROM businesses WHERE id = ? AND deleted_at IS NULL')
        .get(businessId) as unknown as BusinessRow | undefined;
      if (!oldBiz) {
        return res.status(404).json({ error: `Business ${businessId} not found` });
      }

      const total = (
        db.prepare('SELECT COUNT(*) AS cnt FROM businesses WHERE deleted_at IS NULL').get() as {
          cnt: number;
        }
      ).cnt;
      if (total <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last remaining business entity.' });
      }

      const confirmName =
        typeof req.body?.confirmName === 'string' ? req.body.confirmName.trim() : '';
      if (confirmName !== oldBiz.name.trim()) {
        return res.status(400).json({
          error: `Type the exact business name "${oldBiz.name}" to confirm archiving.`,
          code: 'CONFIRM_NAME_MISMATCH',
        });
      }

      const hasExported = db
        .prepare(
          `SELECT 1 FROM audit_logs
           WHERE entity_type = 'business' AND entity_id = ? AND action = 'EXPORT_ARCHIVE'
           LIMIT 1`
        )
        .get(businessId);
      if (!hasExported) {
        return res.status(400).json({
          error: 'Download the business records archive export before archiving this entity.',
          code: 'EXPORT_REQUIRED',
        });
      }

      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim()
          : 'Business archived by administrator (records retained for statutory compliance)';

      withTransaction(db, () => {
        db.prepare(
          `UPDATE businesses
           SET deleted_at = datetime('now'), deleted_by = ?, is_active = 0, is_default = 0,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(req.authUser!.username, businessId);

        if (oldBiz.is_default === 1) {
          const fallback = db
            .prepare(
              'SELECT id FROM businesses WHERE deleted_at IS NULL ORDER BY is_active DESC, id ASC LIMIT 1'
            )
            .get() as { id: number } | undefined;
          if (fallback) {
            db.prepare(
              "UPDATE businesses SET is_default = 1, is_active = 1, updated_at = datetime('now') WHERE id = ?"
            ).run(fallback.id);
          }
        }

        logAudit(db, {
          businessId,
          entityType: 'business',
          entityId: businessId,
          action: 'ARCHIVE',
          changedBy: req.authUser!.username,
          reason,
          oldValues: {
            name: oldBiz.name,
            legal_name: oldBiz.legal_name,
            state_code: oldBiz.state_code,
            is_active: oldBiz.is_active,
          },
          newValues: {
            archived: true,
            recordsRetained: true,
          },
        });
      });

      res.json({ deletedBusinessId: businessId, archived: true });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/access', requireAdmin, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(ctx.db, businessId, res)) return;
      res.json({ access: listBusinessAccess(ctx.db, businessId) });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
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
      const access = setBusinessAccess(ctx.db, businessId, assignments, req.authUser!.username);
      res.json({ access });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/dashboard', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;

      const rawFrom = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const rawTo = typeof req.query.to === 'string' ? req.query.to.trim() : '';
      const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
      if (rawFrom && !isoDateRe.test(rawFrom)) {
        res.status(400).json({ error: 'Invalid "from" date format (expected YYYY-MM-DD).' });
        return;
      }
      if (rawTo && !isoDateRe.test(rawTo)) {
        res.status(400).json({ error: 'Invalid "to" date format (expected YYYY-MM-DD).' });
        return;
      }
      if (rawFrom && rawTo && rawFrom > rawTo) {
        res.status(400).json({ error: '"from" date cannot be after "to" date.' });
        return;
      }

      const periodFrom = rawFrom || null;
      const periodTo = rawTo || null;
      const todayIso = new Date().toISOString().slice(0, 10);

      const invDateConditions: string[] = [];
      const invDateParams: string[] = [];
      if (periodFrom) {
        invDateConditions.push('i.invoice_date >= ?');
        invDateParams.push(periodFrom);
      }
      if (periodTo) {
        invDateConditions.push('i.invoice_date <= ?');
        invDateParams.push(periodTo);
      }
      const invDateClause =
        invDateConditions.length > 0 ? ` AND ${invDateConditions.join(' AND ')}` : '';

      const payDateConditions: string[] = [];
      const payDateParams: string[] = [];
      if (periodFrom) {
        payDateConditions.push('p.payment_date >= ?');
        payDateParams.push(periodFrom);
      }
      if (periodTo) {
        payDateConditions.push('p.payment_date <= ?');
        payDateParams.push(periodTo);
      }
      const payDateClause =
        payDateConditions.length > 0 ? ` AND ${payDateConditions.join(' AND ')}` : '';

      const clientCount = (
        db.prepare('SELECT COUNT(*) AS cnt FROM clients WHERE business_id = ?').get(businessId) as {
          cnt: number;
        }
      ).cnt;
      const serviceCount = (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM services WHERE business_id = ?')
          .get(businessId) as {
          cnt: number;
        }
      ).cnt;
      const bankAccountCount = (
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM bank_accounts WHERE business_id = ? AND is_active = 1'
          )
          .get(businessId) as { cnt: number }
      ).cnt;

      const periodAgg = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN i.status NOT IN ('CANCELLED', 'DRAFT') THEN 1 ELSE 0 END), 0) AS issued_cnt,
             COALESCE(SUM(CASE WHEN i.status NOT IN ('CANCELLED', 'DRAFT') THEN (CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -1 ELSE 1 END) * i.gross_invoice_amount_paise ELSE 0 END), 0) AS gross,
             COALESCE(SUM(CASE WHEN i.status NOT IN ('CANCELLED', 'DRAFT') THEN (CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -1 ELSE 1 END) * i.gst_amount_paise ELSE 0 END), 0) AS gst,
             COALESCE(SUM(CASE WHEN i.status NOT IN ('CANCELLED', 'DRAFT') THEN (CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -1 ELSE 1 END) * i.tds_credit_receivable_paise ELSE 0 END), 0) AS tds
           FROM invoices i
           WHERE i.business_id = ?${invDateClause}`
        )
        .get(businessId, ...invDateParams) as Record<string, number>;

      const liveAgg = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN i.status = 'DRAFT' THEN 1 ELSE 0 END), 0) AS draft_cnt,
             COALESCE(SUM(CASE WHEN i.status = 'DRAFT' THEN i.gross_invoice_amount_paise ELSE 0 END), 0) AS draft_gross,
             COALESCE(SUM(CASE WHEN i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.document_type != 'CREDIT_NOTE' AND i.remaining_balance_paise > 0 THEN 1 ELSE 0 END), 0) AS open_cnt,
             COALESCE(SUM(CASE WHEN i.status NOT IN ('CANCELLED', 'DRAFT') AND i.document_type != 'CREDIT_NOTE' THEN i.remaining_balance_paise ELSE 0 END), 0) AS rem,
             COALESCE(SUM(CASE WHEN i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.document_type != 'CREDIT_NOTE' AND i.remaining_balance_paise > 0 AND i.due_date IS NOT NULL AND i.due_date != '' AND i.due_date < ? THEN 1 ELSE 0 END), 0) AS overdue_cnt,
             COALESCE(SUM(CASE WHEN i.status IN ('ISSUED', 'PARTIALLY_PAID') AND i.document_type != 'CREDIT_NOTE' AND i.remaining_balance_paise > 0 AND i.due_date IS NOT NULL AND i.due_date != '' AND i.due_date < ? THEN i.remaining_balance_paise ELSE 0 END), 0) AS overdue_rem
           FROM invoices i
           WHERE i.business_id = ?`
        )
        .get(todayIso, todayIso, businessId) as Record<string, number>;

      const cashAgg = db
        .prepare(
          `SELECT COALESCE(SUM(p.amount_paise), 0) AS cash
           FROM payments p
           JOIN invoices i ON i.id = p.invoice_id AND i.business_id = p.business_id
           WHERE p.business_id = ? AND COALESCE(p.is_reversed, 0) = 0 AND i.status NOT IN ('CANCELLED', 'DRAFT')${payDateClause}`
        )
        .get(businessId, ...payDateParams) as { cash: number };

      const tdsPendingRow = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN i.document_type = 'CREDIT_NOTE' THEN -t.deducted_amount_paise ELSE t.deducted_amount_paise END), 0) AS amt,
             COALESCE(SUM(CASE WHEN i.document_type != 'CREDIT_NOTE' THEN 1 ELSE 0 END), 0) AS non_cn_cnt
           FROM tds_transactions t
           JOIN invoices i ON i.id = t.invoice_id AND i.business_id = t.business_id
           WHERE t.business_id = ? AND i.status NOT IN ('CANCELLED', 'DRAFT') AND t.reconciliation_status != 'RECONCILED'${invDateClause}`
        )
        .get(businessId, ...invDateParams) as { amt: number; non_cn_cnt: number };
      const tdsPendingAmt = Math.max(0, Number(tdsPendingRow.amt || 0));
      const tdsPending = {
        amt: tdsPendingAmt,
        cnt: tdsPendingAmt > 0 ? Number(tdsPendingRow.non_cn_cnt || 0) : 0,
      };

      const recentInvoices = db
        .prepare(
          `SELECT i.id, i.invoice_number, i.invoice_date, i.due_date, c.name AS client_name,
                  i.gross_invoice_amount_paise, i.tds_deduction_paise, i.net_payable_paise,
                  i.remaining_balance_paise, i.status
           FROM invoices i
           JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
           WHERE i.business_id = ?${invDateClause}
           ORDER BY i.invoice_date DESC, i.id DESC
           LIMIT 8`
        )
        .all(businessId, ...invDateParams) as DashboardStatsDTO['recentInvoices'];

      const recentPayments = db
        .prepare(
          `SELECT p.id, p.payment_date, c.name AS client_name, p.amount_paise,
                  p.payment_mode, p.reference_number
           FROM payments p
           JOIN clients c ON c.id = p.client_id AND c.business_id = p.business_id
           WHERE p.business_id = ? AND COALESCE(p.is_reversed, 0) = 0${payDateClause}
           ORDER BY p.payment_date DESC, p.id DESC
           LIMIT 6`
        )
        .all(businessId, ...payDateParams) as NonNullable<DashboardStatsDTO['recentPayments']>;

      const trendMonths: Array<{ month: string; label: string }> = [];
      const anchor = new Date(`${todayIso}T00:00:00Z`);
      for (let offset = 5; offset >= 0; offset--) {
        const d = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - offset, 1));
        const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        const label = d.toLocaleDateString('en-IN', {
          month: 'short',
          year: '2-digit',
          timeZone: 'UTC',
        });
        trendMonths.push({ month: ym, label });
      }
      const earliestMonthStart = `${trendMonths[0].month}-01`;
      const trendRows = db
        .prepare(
          `SELECT substr(p.payment_date, 1, 7) AS ym,
                  COALESCE(SUM(p.amount_paise), 0) AS collected_paise,
                  COUNT(*) AS payment_count
           FROM payments p
           WHERE p.business_id = ? AND COALESCE(p.is_reversed, 0) = 0
             AND p.payment_date >= ?
           GROUP BY substr(p.payment_date, 1, 7)`
        )
        .all(businessId, earliestMonthStart) as Array<{
        ym: string;
        collected_paise: number;
        payment_count: number;
      }>;
      const trendMap = new Map(trendRows.map((r) => [r.ym, r]));
      const collectionsTrend = trendMonths.map((m) => {
        const hit = trendMap.get(m.month);
        return {
          month: m.month,
          label: m.label,
          collectedPaise: Number(hit?.collected_paise || 0),
          paymentCount: Number(hit?.payment_count || 0),
        };
      });

      const stats: DashboardStatsDTO = {
        businessId,
        periodFrom,
        periodTo,
        clientCount,
        serviceCount,
        bankAccountCount,
        invoiceCount: periodAgg.issued_cnt,
        openInvoiceCount: liveAgg.open_cnt,
        overdueCount: liveAgg.overdue_cnt,
        overdueAmountPaise: liveAgg.overdue_rem,
        draftCount: liveAgg.draft_cnt,
        draftAmountPaise: liveAgg.draft_gross,
        grossInvoicedPaise: periodAgg.gross,
        gstCollectedPaise: periodAgg.gst,
        tdsCreditReceivablePaise: periodAgg.tds,
        tdsPendingReconciliationCount: tdsPending.cnt,
        tdsPendingAmountPaise: tdsPending.amt,
        cashReceivedPaise: cashAgg.cash,
        remainingBalancePaise: liveAgg.rem,
        recentInvoices,
        recentPayments,
        collectionsTrend,
      };
      res.json({ stats });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });
}
