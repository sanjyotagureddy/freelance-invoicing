import type { Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { BankAccountPublic } from '../../shared/types.js';
import type { BankAccountRow, BusinessRow, CountRow, DbRow } from '../db/rowTypes.js';
import { badRequest } from '../utils/errors.js';

export function toPublicBankAccount(row: BankAccountRow | DbRow): BankAccountPublic {
  const acct = row as BankAccountRow;
  return {
    id: acct.id,
    business_id: acct.business_id,
    account_holder: acct.account_holder,
    bank_name: acct.bank_name,
    masked_account_number: `XXXX${acct.account_number_last4}`,
    account_number_last4: acct.account_number_last4,
    ifsc: acct.ifsc,
    branch: acct.branch,
    account_type: acct.account_type,
    upi_id: acct.upi_id,
    swift_bic: acct.swift_bic,
    currency: acct.currency,
    payment_instructions: acct.payment_instructions,
    is_default: acct.is_default,
    is_active: acct.is_active,
    created_at: acct.created_at,
    updated_at: acct.updated_at,
  };
}

export function parseId(raw: string | string[]): number {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) {
    throw badRequest('Invalid numeric ID');
  }
  return n;
}

export function getBusinessOr404(db: DatabaseSync, businessId: number, res: Response): boolean {
  const biz = db
    .prepare('SELECT id FROM businesses WHERE id = ? AND deleted_at IS NULL')
    .get(businessId);
  if (!biz) {
    res.status(404).json({ error: `Business ${businessId} not found` });
    return false;
  }
  return true;
}

export function enrichBusinessWithStats(db: DatabaseSync, row: BusinessRow | DbRow) {
  const biz = row as BusinessRow;
  const clientCount = (
    db
      .prepare('SELECT COUNT(*) AS cnt FROM clients WHERE business_id = ?')
      .get(biz.id) as unknown as CountRow
  ).cnt;
  const bankCount = (
    db
      .prepare('SELECT COUNT(*) AS cnt FROM bank_accounts WHERE business_id = ? AND is_active = 1')
      .get(biz.id) as unknown as CountRow
  ).cnt;
  const invStats = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN gross_invoice_amount_paise ELSE 0 END), 0) AS gross,
              COALESCE(SUM(CASE WHEN status NOT IN ('CANCELLED', 'DRAFT') THEN remaining_balance_paise ELSE 0 END), 0) AS pending
       FROM invoices WHERE business_id = ?`
    )
    .get(biz.id) as { cnt: number; gross: number; pending: number };

  const {
    signing_private_key_encrypted: _omitKey,
    signing_public_key_pem: _omitPub,
    ...safeRow
  } = biz;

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
