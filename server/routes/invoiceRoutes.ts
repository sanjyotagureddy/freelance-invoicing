import type express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { STATUTORY_DISCLAIMER } from '../../shared/types.js';
import { logAudit, withTransaction } from '../db/database.js';
import { calculateInvoiceFinancials } from '../engine/calculator.js';
import type { DbContext } from '../services/backupService.js';
import {
  generateInvoicePdfBuffer,
  generatePreviewInvoicePdfBuffer,
} from '../services/invoicePdf.js';
import { digitallySignInvoice, verifyInvoiceSignature } from '../services/signatureService.js';
import { requireWriteRole } from './middleware.js';
import { getBusinessOr404, parseId, toPublicBankAccount } from './routeHelpers.js';

export function registerInvoiceRoutes(router: express.Router, ctx: DbContext): void {
  // =========================================================================
  // INVOICES, CALCULATION PREVIEW, PAYMENTS & PDF
  // =========================================================================
  const invoiceSubItemSchema = z.object({
    label: z.string().min(1),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid sub-item date format (YYYY-MM-DD)')
      .nullable()
      .optional(),
    amountPaise: z.number().int().min(0).nullable().optional(),
  });

  const invoiceLineSchema = z.object({
    serviceId: z.number().int().positive().nullable().optional(),
    itemKind: z.enum(['SERVICE', 'EXPENSE']).optional(),
    description: z.string().min(1),
    itemDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid expense/item date format (YYYY-MM-DD)')
      .nullable()
      .optional(),
    subItems: z.array(invoiceSubItemSchema).optional(),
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
      let snapshot: any;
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

  const allocateInvoiceNumber = (
    db: DatabaseSync,
    businessId: number,
    financialYear: string,
    isDraft: boolean,
    manualNumber?: string | null
  ): string => {
    const existsStmt = db.prepare(
      'SELECT 1 FROM invoices WHERE business_id = ? AND invoice_number = ?'
    );
    const trimmedManual = manualNumber?.trim();
    if (trimmedManual) {
      if (existsStmt.get(businessId, trimmedManual)) {
        const err: any = new Error(
          `Invoice number "${trimmedManual}" already exists for this business.`
        );
        err.statusCode = 409;
        throw err;
      }
      return trimmedManual;
    }

    if (isDraft) {
      let draftSeq = 1;
      let candidate = `DRAFT-${financialYear}-${String(draftSeq).padStart(4, '0')}`;
      while (existsStmt.get(businessId, candidate)) {
        draftSeq += 1;
        candidate = `DRAFT-${financialYear}-${String(draftSeq).padStart(4, '0')}`;
      }
      return candidate;
    }

    const bizMeta = db
      .prepare('SELECT invoice_prefix, next_invoice_seq, seq_padding FROM businesses WHERE id = ?')
      .get(businessId) as {
      invoice_prefix: string;
      next_invoice_seq: number;
      seq_padding: number;
    };
    const prefix = bizMeta?.invoice_prefix || 'INV';
    const pad = bizMeta?.seq_padding || 4;
    let seqNum = Math.max(1, bizMeta?.next_invoice_seq || 1);
    let invoiceNumber = `${prefix}-${financialYear}-${String(seqNum).padStart(pad, '0')}`;
    while (existsStmt.get(businessId, invoiceNumber)) {
      seqNum += 1;
      invoiceNumber = `${prefix}-${financialYear}-${String(seqNum).padStart(pad, '0')}`;
    }
    db.prepare('UPDATE businesses SET next_invoice_seq = ? WHERE id = ?').run(
      seqNum + 1,
      businessId
    );
    return invoiceNumber;
  };

  const syncInvoiceDerivedRecords = (
    db: DatabaseSync,
    businessId: number,
    invoiceId: number,
    client: Record<string, any>,
    invoiceDate: string,
    calc: ReturnType<typeof calculateInvoiceFinancials>,
    replaceExisting: boolean,
    skipTdsLedger = false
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
        business_id, invoice_id, service_id, item_kind, description, item_date, sub_items_json, sac_code, quantity_milli,
        unit_price_paise, discount_paise, pricing_mode, gst_taxability, gst_rate_id,
        gst_rate_bps, service_value_paise, taxable_value_paise, cgst_paise, sgst_paise,
        igst_paise, total_gst_paise, line_total_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of calc.items) {
      insertItem.run(
        businessId,
        invoiceId,
        item.serviceId,
        item.itemKind,
        item.description,
        item.itemDate,
        item.subItems.length > 0 ? JSON.stringify(item.subItems) : null,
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

    if (!skipTdsLedger && calc.tds.tdsApplicable && calc.tds.tdsAmountPaise > 0) {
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
        const invoiceNumber = allocateInvoiceNumber(
          db,
          businessId,
          calc.financialYear,
          data.status === 'DRAFT',
          data.invoiceNumber
        );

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
        syncInvoiceDerivedRecords(
          db,
          businessId,
          invoiceId,
          client,
          data.invoiceDate,
          calc,
          false,
          data.status === 'DRAFT'
        );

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

        const isDraftEdit = existing.status === 'DRAFT';

        if (isDraftEdit) {
          const promoteToIssued = data.status === 'ISSUED';
          const nextInvoiceNumber =
            promoteToIssued && String(existing.invoice_number).startsWith('DRAFT-')
              ? allocateInvoiceNumber(
                  db,
                  businessId,
                  calc.financialYear,
                  false,
                  data.invoiceNumber
                )
              : String(existing.invoice_number);

          db.prepare(
            `UPDATE invoices SET
              client_id = ?, template_id = ?, bank_account_id = ?, invoice_number = ?, invoice_date = ?, due_date = ?,
              billing_period_from = ?, billing_period_to = ?, duration_months = ?, billing_period_label = ?,
              financial_year = ?, place_of_supply_state_code = ?, place_of_supply_state_name = ?,
              status = ?, pricing_mode = ?, discount_type = ?, discount_value = ?,
              service_value_paise = ?, discount_paise = ?, taxable_value_paise = ?, gst_amount_paise = ?,
              rounding_mode = ?, rounding_adjustment_paise = ?, gross_invoice_amount_paise = ?,
              tds_deduction_paise = ?, net_payable_paise = ?, actual_cash_received_paise = 0,
              tds_credit_receivable_paise = ?, remaining_balance_paise = ?, notes = ?,
              updated_at = datetime('now')
             WHERE id = ? AND business_id = ?`
          ).run(
            data.clientId,
            templateId,
            bankAccountId,
            nextInvoiceNumber,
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
            calc.netPayablePaise,
            data.notes ?? null,
            invoiceId,
            businessId
          );

          syncInvoiceDerivedRecords(
            db,
            businessId,
            invoiceId,
            client,
            data.invoiceDate,
            calc,
            true,
            data.status === 'DRAFT'
          );

          if (data.digitallySign && data.status === 'ISSUED') {
            digitallySignInvoice(db, businessId, invoiceId, req.authUser!.username);
          }

          logAudit(db, {
            businessId,
            entityType: 'invoice',
            entityId: invoiceId,
            action: promoteToIssued ? 'ISSUE_DRAFT' : 'UPDATE_DRAFT',
            changedBy: req.authUser!.username,
            newValues: {
              invoiceNumber: nextInvoiceNumber,
              status: data.status,
              netPayable: calc.netPayablePaise,
            },
          });

          return {
            invoice: db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId),
            revisions: getInvoiceRevisions(db, businessId, invoiceId),
          };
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
      if (invoice.status === 'DRAFT') {
        return res.status(400).json({ error: 'Draft invoices must be issued before recording payments' });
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

  router.post('/businesses/:businessId/invoices/preview-pdf', async (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const data = invoiceRequestSchema.parse(req.body);
      const { client } = resolveInvoiceParties(db, businessId, data);

      const rawTemplateId = req.query.templateId ? Number(req.query.templateId) : undefined;
      const templateIdOverride =
        rawTemplateId && Number.isInteger(rawTemplateId) && rawTemplateId > 0
          ? rawTemplateId
          : data.templateId ?? undefined;
      const printerFriendly =
        req.query.printerFriendly === '1' || req.query.printerFriendly === 'true';

      const { buffer, invoiceNumber } = await generatePreviewInvoicePdfBuffer(
        db,
        businessId,
        {
          clientId: data.clientId,
          templateId: data.templateId ?? null,
          bankAccountId: data.bankAccountId ?? client.preferred_bank_account_id ?? null,
          invoiceNumber: data.invoiceNumber ?? null,
          dueDate: data.dueDate ?? null,
          billingPeriodFrom: data.billingPeriodFrom ?? null,
          billingPeriodTo: data.billingPeriodTo ?? null,
          durationMonths: data.durationMonths ?? null,
          billingPeriodLabel: data.billingPeriodLabel ?? null,
          notes: data.notes ?? null,
          calcInput: {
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
          },
        },
        { templateIdOverride, printerFriendly }
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="preview-${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
      );
      res.send(buffer);
    } catch (err: any) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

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

}
