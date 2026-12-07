import type express from 'express';
import { z } from 'zod';
import { findStateByCode, validateGstinAndPan } from '../../shared/indianStates.js';
import { logAudit, withTransaction } from '../db/database.js';
import type { DbContext } from '../services/backupService.js';
import { badRequest, parsePartialSchema, sendRouteError } from '../utils/errors.js';
import { getBusinessOr404, parseId } from './routeHelpers.js';

export function registerTaxRoutes(router: express.Router, ctx: DbContext): void {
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
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  const gstConfigSchema = z.object({
    gst_enabled: z.boolean(),
    gstin: z.string().nullable().optional(),
    lut_arn: z.string().trim().max(40).nullable().optional(),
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
      const bizRow = db.prepare('SELECT pan FROM businesses WHERE id = ?').get(businessId) as
        { pan: string | null } | undefined;
      const taxIdCheck = validateGstinAndPan({
        pan: bizRow?.pan ?? null,
        gstin: data.gstin,
        stateCode,
      });
      if (taxIdCheck.error) {
        throw badRequest(taxIdCheck.error.message, 'VALIDATION_ERROR', [taxIdCheck.error]);
      }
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
             SET gst_enabled = ?, gstin = ?, lut_arn = ?, registered_address = ?, state_code = ?, state_name = ?,
                 registration_type = ?, default_gst_rate_id = ?, default_pricing_mode = ?,
                 rounding_mode = ?, effective_from = ?, effective_to = ?, updated_at = datetime('now')
             WHERE id = ? AND business_id = ?`
          ).run(
            data.gst_enabled ? 1 : 0,
            taxIdCheck.normalizedGstin,
            data.lut_arn !== undefined ? data.lut_arn || null : (current.lut_arn ?? null),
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
                business_id, gst_enabled, gstin, lut_arn, registered_address, state_code, state_name,
                registration_type, default_gst_rate_id, default_pricing_mode, rounding_mode,
                effective_from, effective_to, is_active
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
            )
            .run(
              businessId,
              data.gst_enabled ? 1 : 0,
              taxIdCheck.normalizedGstin,
              data.lut_arn ?? null,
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
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  router.get('/businesses/:businessId/gst-rates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const rates = db
        .prepare(
          'SELECT * FROM gst_rates WHERE business_id = ? ORDER BY is_default DESC, rate_bps DESC, id ASC'
        )
        .all(businessId);
      res.json({ rates });
    } catch (err: unknown) {
      sendRouteError(res, err);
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
          db.prepare(
            'UPDATE gst_configurations SET default_gst_rate_id = ? WHERE business_id = ?'
          ).run(id, businessId);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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

      const data = parsePartialSchema(gstRateSchema, req.body);
      const taxability = data.taxability_type ?? existing.taxability_type;
      const rateBps =
        taxability !== 'TAXABLE'
          ? 0
          : data.rate_bps !== undefined
            ? data.rate_bps
            : existing.rate_bps;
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
          db.prepare(
            'UPDATE gst_configurations SET default_gst_rate_id = ? WHERE business_id = ?'
          ).run(rateId, businessId);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  router.get('/businesses/:businessId/tds-rules', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const rules = db
        .prepare(
          'SELECT * FROM tds_rules WHERE business_id = ? ORDER BY section ASC, rate_bps DESC, id ASC'
        )
        .all(businessId);
      res.json({ rules });
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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

      const data = parsePartialSchema(tdsRuleSchema, req.body);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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

      const clauses = ['t.business_id = ?', "i.status NOT IN ('CANCELLED', 'DRAFT')"];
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });
}
