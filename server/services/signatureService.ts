import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { InvoiceSignatureVerificationDTO } from '../../shared/types.js';
import { logAudit } from '../db/database.js';
import type { DbRow } from '../db/rowTypes.js';
import { decryptSensitiveText, encryptSensitiveText } from '../utils/crypto.js';
import { badRequest, getErrorMessage, notFound } from '../utils/errors.js';

export function ensureBusinessSigningKey(
  db: DatabaseSync,
  businessId: number
): { publicKeyPem: string; privateKeyEncrypted: string; fingerprint: string } {
  const row = db
    .prepare(
      'SELECT signing_public_key_pem, signing_private_key_encrypted, signing_key_fingerprint FROM businesses WHERE id = ?'
    )
    .get(businessId) as
    | {
        signing_public_key_pem: string | null;
        signing_private_key_encrypted: string | null;
        signing_key_fingerprint: string | null;
      }
    | undefined;

  if (!row) {
    throw notFound(`Business ${businessId} not found.`);
  }
  if (
    row.signing_public_key_pem &&
    row.signing_private_key_encrypted &&
    row.signing_key_fingerprint
  ) {
    return {
      publicKeyPem: row.signing_public_key_pem,
      privateKeyEncrypted: row.signing_private_key_encrypted,
      fingerprint: row.signing_key_fingerprint,
    };
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ format: 'pem', type: 'spki' }).toString();
  const privateKeyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const fingerprint = crypto
    .createHash('sha256')
    .update(spkiDer)
    .digest('hex')
    .slice(0, 24)
    .toUpperCase();
  const privateKeyEncrypted = encryptSensitiveText(privateKeyPem);

  db.prepare(
    `UPDATE businesses
     SET signing_public_key_pem = ?, signing_private_key_encrypted = ?, signing_key_fingerprint = ?
     WHERE id = ?`
  ).run(publicKeyPem, privateKeyEncrypted, fingerprint, businessId);

  return { publicKeyPem, privateKeyEncrypted, fingerprint };
}

export function buildCanonicalInvoicePayload(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): string {
  const inv = db
    .prepare(
      `SELECT i.id, i.business_id, i.client_id, i.invoice_number, i.invoice_date, i.financial_year,
              i.revision_number, i.service_value_paise, i.discount_paise, i.taxable_value_paise,
              i.gst_amount_paise, i.rounding_adjustment_paise, i.gross_invoice_amount_paise,
              i.tds_deduction_paise, i.net_payable_paise, b.legal_name AS biz_legal_name,
              b.pan AS biz_pan, c.name AS client_name, c.gstin AS client_gstin, c.pan AS client_pan,
              itd.gstin AS biz_gstin, itd.supply_type
       FROM invoices i
       JOIN businesses b ON b.id = i.business_id
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       LEFT JOIN invoice_tax_details itd ON itd.invoice_id = i.id AND itd.business_id = i.business_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as DbRow | undefined;

  if (!inv) {
    throw notFound(`Invoice ${invoiceId} not found.`);
  }

  const items = db
    .prepare(
      `SELECT description, sac_code, quantity_milli, unit_price_paise, discount_paise,
              taxable_value_paise, total_gst_paise, line_total_paise
       FROM invoice_items
       WHERE invoice_id = ? AND business_id = ?
       ORDER BY id ASC`
    )
    .all(invoiceId, businessId) as DbRow[];

  return JSON.stringify({
    v: 1,
    businessId: inv.business_id,
    invoiceId: inv.id,
    invoiceNumber: inv.invoice_number,
    ...(Number(inv.revision_number || 0) > 0
      ? { revisionNumber: Number(inv.revision_number) }
      : {}),
    invoiceDate: inv.invoice_date,
    financialYear: inv.financial_year,
    seller: {
      legalName: inv.biz_legal_name,
      pan: inv.biz_pan ?? null,
      gstin: inv.biz_gstin ?? null,
    },
    buyer: {
      name: inv.client_name,
      pan: inv.client_pan ?? null,
      gstin: inv.client_gstin ?? null,
    },
    supplyType: inv.supply_type ?? null,
    totals: {
      serviceValuePaise: inv.service_value_paise,
      discountPaise: inv.discount_paise,
      taxableValuePaise: inv.taxable_value_paise,
      gstAmountPaise: inv.gst_amount_paise,
      roundingAdjustmentPaise: inv.rounding_adjustment_paise,
      grossInvoiceAmountPaise: inv.gross_invoice_amount_paise,
      tdsDeductionPaise: inv.tds_deduction_paise,
      netPayablePaise: inv.net_payable_paise,
    },
    items: items.map((it) => ({
      description: it.description,
      sacCode: it.sac_code ?? null,
      quantityMilli: it.quantity_milli,
      unitPricePaise: it.unit_price_paise,
      discountPaise: it.discount_paise,
      taxableValuePaise: it.taxable_value_paise,
      totalGstPaise: it.total_gst_paise,
      lineTotalPaise: it.line_total_paise,
    })),
  });
}

export function digitallySignInvoice(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number,
  actorUsername: string,
  signerDisplayName?: string
): InvoiceSignatureVerificationDTO {
  const inv = db
    .prepare(
      `SELECT i.id, i.invoice_number, i.status, b.signatory_name, b.legal_name, b.name
       FROM invoices i
       JOIN businesses b ON b.id = i.business_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as
    | {
        id: number;
        invoice_number: string;
        status: string;
        signatory_name: string | null;
        legal_name: string | null;
        name: string;
      }
    | undefined;

  if (!inv) {
    throw notFound(`Invoice ${invoiceId} not found.`);
  }
  if (inv.status === 'CANCELLED') {
    throw badRequest('Cancelled invoices cannot be digitally signed.');
  }

  const { privateKeyEncrypted, fingerprint } = ensureBusinessSigningKey(db, businessId);
  const privateKeyPem = decryptSensitiveText(privateKeyEncrypted);
  const canonical = buildCanonicalInvoicePayload(db, businessId, invoiceId);
  const digest = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').toUpperCase();
  const sigBuf = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKeyPem);
  const signatureValue = sigBuf.toString('base64');
  const signedAt = new Date().toISOString();
  const tenantName = String(inv.legal_name || inv.name || '').trim();
  const signatoryName = inv.signatory_name ? String(inv.signatory_name).trim() : '';
  const tenantSignerLabel = signatoryName ? `${tenantName} (${signatoryName})` : tenantName;
  const resolvedSigner = signerDisplayName?.trim() || tenantSignerLabel;

  db.prepare(
    `UPDATE invoices
     SET digitally_signed = 1, signed_at = ?, signed_by = ?, signature_digest = ?,
         signature_value = ?, signer_fingerprint = ?, updated_at = datetime('now')
     WHERE id = ? AND business_id = ?`
  ).run(signedAt, resolvedSigner, digest, signatureValue, fingerprint, invoiceId, businessId);

  logAudit(db, {
    businessId,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'INVOICE_DIGITALLY_SIGNED',
    changedBy: actorUsername,
    newValues: {
      invoiceNumber: inv.invoice_number,
      tenantName,
      signedBy: resolvedSigner,
      initiatedByUser: actorUsername,
      fingerprint,
      digest,
    },
  });

  return verifyInvoiceSignature(db, businessId, invoiceId);
}

export function verifyInvoiceSignature(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): InvoiceSignatureVerificationDTO {
  const row = db
    .prepare(
      `SELECT i.digitally_signed, i.signed_at, i.signed_by, i.signature_digest,
              i.signature_value, i.signer_fingerprint, b.signing_public_key_pem
       FROM invoices i
       JOIN businesses b ON b.id = i.business_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as
    | {
        digitally_signed: number;
        signed_at: string | null;
        signed_by: string | null;
        signature_digest: string | null;
        signature_value: string | null;
        signer_fingerprint: string | null;
        signing_public_key_pem: string | null;
      }
    | undefined;

  if (!row || row.digitally_signed !== 1) {
    return {
      signed: false,
      valid: false,
      signedAt: null,
      signedBy: null,
      signerFingerprint: null,
      digest: null,
    };
  }

  if (!row.signing_public_key_pem || !row.signature_value) {
    return {
      signed: true,
      valid: false,
      reason: 'Missing signing public key or signature value.',
      signedAt: row.signed_at ?? null,
      signedBy: row.signed_by ?? null,
      signerFingerprint: row.signer_fingerprint ?? null,
      digest: row.signature_digest ?? null,
    };
  }

  try {
    const canonical = buildCanonicalInvoicePayload(db, businessId, invoiceId);
    const currentDigest = crypto
      .createHash('sha256')
      .update(canonical, 'utf8')
      .digest('hex')
      .toUpperCase();
    const digestMatch = currentDigest === row.signature_digest;
    const cryptoValid = crypto.verify(
      null,
      Buffer.from(canonical, 'utf8'),
      row.signing_public_key_pem,
      Buffer.from(String(row.signature_value), 'base64')
    );

    const valid = digestMatch && cryptoValid;
    return {
      signed: true,
      valid,
      reason: valid ? undefined : 'Invoice data changed after signature.',
      signedAt: row.signed_at ?? null,
      signedBy: row.signed_by ?? null,
      signerFingerprint: row.signer_fingerprint ?? null,
      digest: row.signature_digest ?? null,
    };
  } catch (err: unknown) {
    return {
      signed: true,
      valid: false,
      reason: getErrorMessage(err, 'Signature verification failed.'),
      signedAt: row.signed_at ?? null,
      signedBy: row.signed_by ?? null,
      signerFingerprint: row.signer_fingerprint ?? null,
      digest: row.signature_digest ?? null,
    };
  }
}
