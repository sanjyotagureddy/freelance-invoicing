import type express from 'express';
import { z } from 'zod';
import { findStateByCode, validateGstinAndPan } from '../../shared/indianStates.js';
import { logAudit, withTransaction } from '../db/database.js';
import type { DbContext } from '../services/backupService.js';
import { listPayments } from '../services/paymentService.js';
import { getClientStatement } from '../services/receivablesService.js';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  getAccountLast4,
  maskAccountNumber,
} from '../utils/crypto.js';
import { badRequest, parsePartialSchema, sendRouteError } from '../utils/errors.js';
import { getBusinessOr404, parseId, toPublicBankAccount } from './routeHelpers.js';

export function registerCatalogRoutes(router: express.Router, ctx: DbContext): void {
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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
      const rawAccountNumber = data.account_number.trim();
      const encrypted = encryptSensitiveText(rawAccountNumber);
      const last4 = getAccountLast4(rawAccountNumber);

      const created = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE bank_accounts SET is_default = 0 WHERE business_id = ?').run(
            businessId
          );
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
        const aadEncrypted = encryptSensitiveText(rawAccountNumber, `bank_accounts:${id}`);
        db.prepare('UPDATE bank_accounts SET account_number_encrypted = ? WHERE id = ?').run(
          aadEncrypted,
          id
        );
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
        return db.prepare('SELECT * FROM bank_accounts WHERE id = ?').get(id) as Record<
          string,
          any
        >;
      });

      res.status(201).json({ bankAccount: toPublicBankAccount(created) });
    } catch (err: unknown) {
      sendRouteError(res, err);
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
      if (!existing)
        return res.status(404).json({ error: 'Bank account not found for this business' });

      const data = parsePartialSchema(bankAccountSchema, req.body);
      const encrypted = data.account_number
        ? encryptSensitiveText(data.account_number.trim(), `bank_accounts:${accountId}`)
        : existing.account_number_encrypted;
      const last4 = data.account_number
        ? getAccountLast4(data.account_number)
        : existing.account_number_last4;

      const updated = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE bank_accounts SET is_default = 0 WHERE business_id = ?').run(
            businessId
          );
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
            ? (data.swift_bic?.trim().toUpperCase() ?? null)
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
    } catch (err: unknown) {
      sendRouteError(res, err);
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
      const decrypted = decryptSensitiveText(
        existing.account_number_encrypted,
        `bank_accounts:${accountId}`
      );
      logAudit(db, {
        businessId,
        entityType: 'bank_account',
        entityId: accountId,
        action: 'REVEAL_ACCOUNT_NUMBER',
        changedBy: req.authUser!.username,
        reason: (req.body?.reason as string) || 'Authorized UI view',
      });
      res.json({ accountNumber: decrypted });
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  router.delete('/businesses/:businessId/bank-accounts/:accountId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const accountId = parseId(req.params.accountId);
      const existing = db
        .prepare(
          'SELECT id, bank_name, account_number_last4 FROM bank_accounts WHERE id = ? AND business_id = ?'
        )
        .get(accountId, businessId) as
        { id: number; bank_name: string; account_number_last4: string } | undefined;
      if (!existing) {
        return res.status(404).json({ error: 'Bank account not found for this business' });
      }

      const invCount = (
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM invoices WHERE bank_account_id = ? AND business_id = ?'
          )
          .get(accountId, businessId) as { cnt: number }
      ).cnt;
      const payCount = (
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM payments WHERE bank_account_id = ? AND business_id = ?'
          )
          .get(accountId, businessId) as { cnt: number }
      ).cnt;
      const clientPrefCount = (
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM clients WHERE preferred_bank_account_id = ? AND business_id = ?'
          )
          .get(accountId, businessId) as { cnt: number }
      ).cnt;

      if (invCount > 0 || payCount > 0) {
        return res.status(409).json({
          error: `Bank account "${existing.bank_name}" is linked to ${invCount} invoice(s) and ${payCount} payment(s). Disable it instead of deleting.`,
        });
      }

      withTransaction(db, () => {
        if (clientPrefCount > 0) {
          db.prepare(
            'UPDATE clients SET preferred_bank_account_id = NULL WHERE preferred_bank_account_id = ? AND business_id = ?'
          ).run(accountId, businessId);
        }
        db.prepare('DELETE FROM bank_accounts WHERE id = ? AND business_id = ?').run(
          accountId,
          businessId
        );
        logAudit(db, {
          businessId,
          entityType: 'bank_account',
          entityId: accountId,
          action: 'DELETE',
          changedBy: req.authUser!.username,
          oldValues: {
            bank_name: existing.bank_name,
            last4: existing.account_number_last4,
          },
        });
      });

      res.json({ deletedAccountId: accountId });
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  const parseTagsJson = (raw: unknown): string[] => {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
    } catch {
      return [];
    }
  };

  const normalizeTags = (tags?: string[]): string[] => {
    if (!tags) return [];
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const raw of tags) {
      const val = raw.trim();
      if (!val) continue;
      const key = val.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push(val);
    }
    return clean;
  };

  const hydrateClients = (db: DbContext['db'], businessId: number, rows: Record<string, any>[]) => {
    const contactRows = db
      .prepare(
        `SELECT id, client_id, business_id, name, role_title, email, phone, is_primary
         FROM client_contacts
         WHERE business_id = ?
         ORDER BY is_primary DESC, id ASC`
      )
      .all(businessId) as Array<Record<string, any>>;

    const contactsByClient = new Map<number, Array<Record<string, any>>>();
    for (const row of contactRows) {
      const list = contactsByClient.get(Number(row.client_id)) || [];
      list.push({
        ...row,
        is_primary: Boolean(row.is_primary),
      });
      contactsByClient.set(Number(row.client_id), list);
    }

    return rows.map((c) => ({
      ...c,
      tags: parseTagsJson(c.tags_json),
      contacts: contactsByClient.get(Number(c.id)) || [],
    }));
  };

  const syncClientContacts = (
    db: DbContext['db'],
    businessId: number,
    clientId: number,
    contacts: Array<{
      name: string;
      role_title?: string | null;
      email?: string | null;
      phone?: string | null;
      is_primary?: boolean;
    }>
  ) => {
    db.prepare('DELETE FROM client_contacts WHERE business_id = ? AND client_id = ?').run(
      businessId,
      clientId
    );
    if (contacts.length === 0) return;
    let primaryAssigned = false;
    const normalized = contacts.map((ct, idx) => {
      const wantsPrimary = Boolean(ct.is_primary) && !primaryAssigned;
      if (wantsPrimary) primaryAssigned = true;
      return { ...ct, _isPrimary: wantsPrimary, _idx: idx };
    });
    if (!primaryAssigned) normalized[0]._isPrimary = true;

    const stmt = db.prepare(
      `INSERT INTO client_contacts (client_id, business_id, name, role_title, email, phone, is_primary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const ct of normalized) {
      stmt.run(
        clientId,
        businessId,
        ct.name.trim(),
        ct.role_title?.trim() || null,
        ct.email?.trim() || null,
        ct.phone?.trim() || null,
        ct._isPrimary ? 1 : 0
      );
    }
  };

  // =========================================================================
  // CLIENTS, SERVICES & TEMPLATES
  // =========================================================================
  router.get('/businesses/:businessId/clients', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const rows = db
        .prepare('SELECT * FROM clients WHERE business_id = ? ORDER BY name ASC')
        .all(businessId) as Record<string, any>[];
      res.json({ clients: hydrateClients(db, businessId, rows) });
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  const clientContactSchema = z.object({
    name: z.string().trim().min(1).max(120),
    role_title: z.string().trim().max(80).nullable().optional(),
    email: z.string().trim().max(160).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    is_primary: z.boolean().optional(),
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
    notes: z.string().max(4000).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(25).optional(),
    contacts: z.array(clientContactSchema).max(20).optional(),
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
          return res
            .status(400)
            .json({ error: 'Preferred bank account does not belong to this business' });
        }
      }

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

      const cleanTags = normalizeTags(data.tags);
      const primaryContact = data.contacts?.find((c) => c.is_primary) || data.contacts?.[0] || null;
      const resolvedEmail = data.email?.trim() || primaryContact?.email?.trim() || null;
      const resolvedPhone = data.phone?.trim() || primaryContact?.phone?.trim() || null;

      const clientId = withTransaction(db, () => {
        const info = db
          .prepare(
            `INSERT INTO clients (
              business_id, name, email, phone, billing_address, state_code, state_name,
              pan, gstin, gst_treatment, default_gst_rate_id, default_tds_rule_id,
              tds_override_mode, preferred_bank_account_id, notes, tags_json, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            businessId,
            data.name,
            resolvedEmail,
            resolvedPhone,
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
            data.notes?.trim() || null,
            JSON.stringify(cleanTags),
            data.is_active === false ? 0 : 1
          );
        const createdId = Number(info.lastInsertRowid);
        if (data.contacts && data.contacts.length > 0) {
          syncClientContacts(db, businessId, createdId, data.contacts);
        }
        logAudit(db, {
          businessId,
          entityType: 'client',
          entityId: createdId,
          action: 'CREATE',
          changedBy: req.authUser!.username,
          newValues: {
            name: data.name,
            gstin: data.gstin,
            contactCount: data.contacts?.length || 0,
            tags: cleanTags,
          },
        });
        return createdId;
      });
      const row = db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId) as Record<
        string,
        any
      >;
      const [client] = hydrateClients(db, businessId, [row]);
      res.status(201).json({ client });
    } catch (err: unknown) {
      sendRouteError(res, err);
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

      const data = parsePartialSchema(clientSchema, req.body);
      if (data.preferred_bank_account_id) {
        const bank = db
          .prepare('SELECT id FROM bank_accounts WHERE id = ? AND business_id = ?')
          .get(data.preferred_bank_account_id, businessId);
        if (!bank) {
          return res
            .status(400)
            .json({ error: 'Preferred bank account does not belong to this business' });
        }
      }

      const stateCode = (data.state_code || existing.state_code).padStart(2, '0');
      const stateName = findStateByCode(stateCode)?.name || existing.state_name;
      const nextPan = data.pan !== undefined ? data.pan : existing.pan;
      const nextGstin = data.gstin !== undefined ? data.gstin : existing.gstin;
      const taxIdCheck = validateGstinAndPan({
        pan: nextPan,
        gstin: nextGstin,
        stateCode,
      });
      if (taxIdCheck.error) {
        throw badRequest(taxIdCheck.error.message, 'VALIDATION_ERROR', [taxIdCheck.error]);
      }

      const nextTagsJson =
        data.tags !== undefined
          ? JSON.stringify(normalizeTags(data.tags))
          : existing.tags_json || '[]';
      const nextNotes = data.notes !== undefined ? data.notes?.trim() || null : existing.notes;
      const primaryContact =
        data.contacts && data.contacts.length > 0
          ? data.contacts.find((c) => c.is_primary) || data.contacts[0]
          : null;
      const nextEmail =
        data.email !== undefined
          ? data.email?.trim() || primaryContact?.email?.trim() || null
          : existing.email || primaryContact?.email?.trim() || null;
      const nextPhone =
        data.phone !== undefined
          ? data.phone?.trim() || primaryContact?.phone?.trim() || null
          : existing.phone || primaryContact?.phone?.trim() || null;

      withTransaction(db, () => {
        db.prepare(
          `UPDATE clients SET name = ?, email = ?, phone = ?, billing_address = ?, state_code = ?,
           state_name = ?, pan = ?, gstin = ?, gst_treatment = ?, default_gst_rate_id = ?,
           default_tds_rule_id = ?, tds_override_mode = ?, preferred_bank_account_id = ?,
           notes = ?, tags_json = ?, is_active = ?, updated_at = datetime('now')
           WHERE id = ? AND business_id = ?`
        ).run(
          data.name ?? existing.name,
          nextEmail,
          nextPhone,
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
          data.tds_override_mode !== undefined
            ? data.tds_override_mode
            : existing.tds_override_mode,
          data.preferred_bank_account_id !== undefined
            ? data.preferred_bank_account_id
            : existing.preferred_bank_account_id,
          nextNotes,
          nextTagsJson,
          data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
          clientId,
          businessId
        );

        if (data.contacts !== undefined) {
          syncClientContacts(db, businessId, clientId, data.contacts);
        }

        logAudit(db, {
          businessId,
          entityType: 'client',
          entityId: clientId,
          action: 'UPDATE',
          changedBy: req.authUser!.username,
          newValues: data,
        });
      });

      const row = db.prepare('SELECT * FROM clients WHERE id = ?').get(clientId) as Record<
        string,
        any
      >;
      const [client] = hydrateClients(db, businessId, [row]);
      res.json({ client });
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  router.delete('/businesses/:businessId/clients/:clientId', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const clientId = parseId(req.params.clientId);
      const existing = db
        .prepare('SELECT id, name FROM clients WHERE id = ? AND business_id = ?')
        .get(clientId, businessId) as { id: number; name: string } | undefined;
      if (!existing) return res.status(404).json({ error: 'Client not found' });

      const invCount = (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM invoices WHERE client_id = ? AND business_id = ?')
          .get(clientId, businessId) as { cnt: number }
      ).cnt;
      const tdsCount = (
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM tds_transactions WHERE client_id = ? AND business_id = ?'
          )
          .get(clientId, businessId) as { cnt: number }
      ).cnt;
      const certCount = (
        db
          .prepare(
            'SELECT COUNT(*) AS cnt FROM tds_certificates WHERE client_id = ? AND business_id = ?'
          )
          .get(clientId, businessId) as { cnt: number }
      ).cnt;
      const payCount = (
        db
          .prepare('SELECT COUNT(*) AS cnt FROM payments WHERE client_id = ? AND business_id = ?')
          .get(clientId, businessId) as { cnt: number }
      ).cnt;

      if (invCount > 0 || tdsCount > 0 || certCount > 0 || payCount > 0) {
        return res.status(409).json({
          error: `Client "${existing.name}" has ${invCount} invoice(s) or TDS/payment records. Deactivate it instead of deleting.`,
        });
      }

      db.prepare('DELETE FROM clients WHERE id = ? AND business_id = ?').run(clientId, businessId);
      logAudit(db, {
        businessId,
        entityType: 'client',
        entityId: clientId,
        action: 'DELETE',
        changedBy: req.authUser!.username,
        oldValues: { name: existing.name },
      });
      res.json({ deletedClientId: clientId });
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  router.get('/businesses/:businessId/clients/:clientId/summary', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      const clientId = parseId(req.params.clientId);
      if (!getBusinessOr404(db, businessId, res)) return;

      const row = db
        .prepare('SELECT * FROM clients WHERE id = ? AND business_id = ?')
        .get(clientId, businessId) as Record<string, any> | undefined;
      if (!row) return res.status(404).json({ error: 'Client not found' });

      const [client] = hydrateClients(db, businessId, [row]);

      const invoices = db
        .prepare(
          `SELECT id, invoice_number, invoice_date, due_date,
                  COALESCE(document_type, 'INVOICE') AS document_type,
                  status, gross_invoice_amount_paise, net_payable_paise,
                  actual_cash_received_paise, remaining_balance_paise
           FROM invoices
           WHERE business_id = ? AND client_id = ?
           ORDER BY invoice_date DESC, id DESC`
        )
        .all(businessId, clientId) as Array<Record<string, any>>;

      const payments = listPayments(db, businessId, {
        clientId,
        includeReversed: true,
      });

      const statement = getClientStatement(db, businessId, clientId);

      const nonDraftNonCancelled = invoices.filter(
        (i) => i.status !== 'DRAFT' && i.status !== 'CANCELLED'
      );
      const totalInvoicedPaise = nonDraftNonCancelled.reduce((sum, i) => {
        const amt = Number(i.net_payable_paise || 0);
        return i.document_type === 'CREDIT_NOTE' ? sum - amt : sum + amt;
      }, 0);
      const totalCollectedPaise = payments
        .filter((p) => p.is_reversed === 0)
        .reduce((sum, p) => sum + Number(p.amount_paise || 0), 0);
      const outstandingPaise = nonDraftNonCancelled
        .filter((i) => i.document_type !== 'CREDIT_NOTE')
        .reduce((sum, i) => sum + Number(i.remaining_balance_paise || 0), 0);
      const unappliedCreditPaise = statement.totalUnappliedPaise;
      const openInvoiceCount = nonDraftNonCancelled.filter(
        (i) => i.document_type !== 'CREDIT_NOTE' && Number(i.remaining_balance_paise || 0) > 0
      ).length;

      res.json({
        summary: {
          client,
          totals: {
            totalInvoicedPaise,
            totalCollectedPaise,
            outstandingPaise,
            unappliedCreditPaise,
            invoiceCount: invoices.length,
            openInvoiceCount,
            paymentCount: payments.filter((p) => p.is_reversed === 0).length,
          },
          invoices,
          payments,
          statement,
        },
      });
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  const serviceSchema = z.object({
    name: z.string().min(1),
    description: z.string().nullable().optional(),
    item_kind: z.enum(['SERVICE', 'EXPENSE']).default('SERVICE'),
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
            business_id, name, description, item_kind, sac_code, default_unit_price_paise,
            gst_rate_id, gst_taxability, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          businessId,
          data.name,
          data.description ?? null,
          data.item_kind,
          data.sac_code ?? null,
          data.default_unit_price_paise,
          data.gst_rate_id ?? null,
          data.gst_taxability,
          data.is_active === false ? 0 : 1
        );
      const service = db
        .prepare('SELECT * FROM services WHERE id = ?')
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ service });
    } catch (err: unknown) {
      sendRouteError(res, err);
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
      const data = parsePartialSchema(serviceSchema, req.body);
      db.prepare(
        `UPDATE services SET name = ?, description = ?, item_kind = ?, sac_code = ?, default_unit_price_paise = ?,
         gst_rate_id = ?, gst_taxability = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ? AND business_id = ?`
      ).run(
        data.name ?? existing.name,
        data.description !== undefined ? data.description : existing.description,
        data.item_kind ?? existing.item_kind ?? 'SERVICE',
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
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });

  router.get('/businesses/:businessId/templates', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const templates = db
        .prepare(
          'SELECT * FROM invoice_templates WHERE business_id = ? ORDER BY is_default DESC, id ASC'
        )
        .all(businessId);
      res.json({ templates });
    } catch (err: unknown) {
      sendRouteError(res, err);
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
    show_stamp: z.boolean().default(true),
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
              show_rounding_adjustment, show_amount_in_words, show_signature, show_stamp, show_qr_code,
              footer_notes, is_default
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
            data.show_stamp ? 1 : 0,
            data.show_qr_code ? 1 : 0,
            data.footer_notes ?? null,
            data.is_default ? 1 : 0
          );
        return db
          .prepare('SELECT * FROM invoice_templates WHERE id = ?')
          .get(Number(info.lastInsertRowid));
      });
      res.status(201).json({ template });
    } catch (err: unknown) {
      sendRouteError(res, err);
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
      const data = parsePartialSchema(templateSchema, req.body);
      const template = withTransaction(db, () => {
        if (data.is_default) {
          db.prepare('UPDATE invoice_templates SET is_default = 0 WHERE business_id = ?').run(
            businessId
          );
        }
        db.prepare(
          `UPDATE invoice_templates SET name = ?, layout_style = ?, show_tax_section = ?, show_bank_section = ?,
           show_upi = ?, show_tds_section = ?, show_sac_code = ?, show_place_of_supply = ?,
           show_rounding_adjustment = ?, show_amount_in_words = ?, show_signature = ?, show_stamp = ?,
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
          data.show_sac_code !== undefined ? (data.show_sac_code ? 1 : 0) : existing.show_sac_code,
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
          data.show_stamp !== undefined ? (data.show_stamp ? 1 : 0) : (existing.show_stamp ?? 1),
          data.show_qr_code !== undefined ? (data.show_qr_code ? 1 : 0) : existing.show_qr_code,
          data.footer_notes !== undefined ? data.footer_notes : existing.footer_notes,
          data.is_default !== undefined ? (data.is_default ? 1 : 0) : existing.is_default,
          templateId,
          businessId
        );
        return db.prepare('SELECT * FROM invoice_templates WHERE id = ?').get(templateId);
      });
      res.json({ template });
    } catch (err: unknown) {
      sendRouteError(res, err);
    }
  });
}
