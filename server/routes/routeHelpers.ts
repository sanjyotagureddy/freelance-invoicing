import type { Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { BankAccountPublic } from '../../shared/types.js';

export function toPublicBankAccount(row: Record<string, any>): BankAccountPublic {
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

export function parseId(raw: string | string[]): number {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error('Invalid numeric ID');
  }
  return n;
}

export function getBusinessOr404(db: DatabaseSync, businessId: number, res: Response): boolean {
  const biz = db.prepare('SELECT id FROM businesses WHERE id = ?').get(businessId);
  if (!biz) {
    res.status(404).json({ error: `Business ${businessId} not found` });
    return false;
  }
  return true;
}

export function enrichBusinessWithStats(db: DatabaseSync, row: Record<string, any>) {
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
              COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN gross_invoice_amount_paise ELSE 0 END), 0) AS gross,
              COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN remaining_balance_paise ELSE 0 END), 0) AS pending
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
