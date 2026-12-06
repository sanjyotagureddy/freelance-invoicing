import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { InvoiceSealProofDTO, InvoiceSignatureVerificationDTO } from '../../shared/types.js';
import { logAudit } from '../db/database.js';
import type { DbRow } from '../db/rowTypes.js';
import { decryptSensitiveText, encryptSensitiveText } from '../utils/crypto.js';
import { badRequest, getErrorMessage, notFound } from '../utils/errors.js';
import { computePublicKeyFingerprint } from '../utils/sealVerifier.js';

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
  const fingerprint = computePublicKeyFingerprint(publicKeyPem);
  const privateKeyEncrypted = encryptSensitiveText(
    privateKeyPem,
    `businesses:${businessId}:signing`
  );

  db.prepare(
    `UPDATE businesses
     SET signing_public_key_pem = ?, signing_private_key_encrypted = ?, signing_key_fingerprint = ?
     WHERE id = ?`
  ).run(publicKeyPem, privateKeyEncrypted, fingerprint, businessId);

  return { publicKeyPem, privateKeyEncrypted, fingerprint };
}

function buildCanonicalInvoicePayloadV1(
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

/**
 * Builds canonical payload v2 covering every field displayed on the PDF:
 * seller, buyer, invoice dates/billing period, bank remittance details (account number hashed),
 * notes, GST split & breakdown, TDS section/rate/amount, totals, and line-item tax splits.
 */
export function buildCanonicalInvoicePayload(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): string {
  const inv = db
    .prepare(
      `SELECT i.id, i.business_id, i.client_id, i.bank_account_id, i.invoice_number, i.invoice_date,
              i.due_date, i.billing_period_from, i.billing_period_to, i.duration_months,
              i.billing_period_label, i.financial_year, i.place_of_supply_state_code,
              i.place_of_supply_state_name, i.currency, i.pricing_mode, i.discount_type,
              i.discount_value, i.rounding_mode, i.revision_number, i.service_value_paise,
              i.discount_paise, i.taxable_value_paise, i.gst_amount_paise,
              i.rounding_adjustment_paise, i.gross_invoice_amount_paise, i.tds_deduction_paise,
              i.net_payable_paise, i.notes,
              b.legal_name AS biz_legal_name, b.name AS biz_name, b.address AS biz_address,
              b.state_code AS biz_state_code, b.state_name AS biz_state_name,
              b.pan AS biz_pan, b.signatory_name AS biz_signatory_name,
              c.name AS client_name, c.billing_address AS client_billing_address,
              c.state_code AS client_state_code, c.state_name AS client_state_name,
              c.gstin AS client_gstin, c.pan AS client_pan, c.gst_treatment AS client_gst_treatment
       FROM invoices i
       JOIN businesses b ON b.id = i.business_id
       JOIN clients c ON c.id = i.client_id AND c.business_id = i.business_id
       WHERE i.id = ? AND i.business_id = ?`
    )
    .get(invoiceId, businessId) as DbRow | undefined;

  if (!inv) {
    throw notFound(`Invoice ${invoiceId} not found.`);
  }

  const tax = db
    .prepare(
      `SELECT gst_enabled, gstin, registration_type, supply_type, pricing_mode,
              taxable_amount_paise, cgst_paise, sgst_paise, igst_paise, total_gst_paise,
              tax_breakdown_json
       FROM invoice_tax_details
       WHERE invoice_id = ? AND business_id = ?`
    )
    .get(invoiceId, businessId) as DbRow | undefined;

  const tds = db
    .prepare(
      `SELECT tds_applicable, tds_section, tds_name, deduction_mode, rate_bps,
              threshold_paise, deduction_base_paise, custom_base_paise, tds_amount_paise,
              net_payable_paise
       FROM invoice_tds_details
       WHERE invoice_id = ? AND business_id = ?`
    )
    .get(invoiceId, businessId) as DbRow | undefined;

  const bankRow = inv.bank_account_id
    ? (db
        .prepare(
          `SELECT id, account_holder, bank_name, account_number_encrypted, account_number_last4,
                  ifsc, branch, account_type, upi_id, swift_bic, currency, payment_instructions
           FROM bank_accounts
           WHERE id = ? AND business_id = ?`
        )
        .get(inv.bank_account_id as number, businessId) as DbRow | undefined)
    : undefined;

  let bankAccount: Record<string, unknown> | null = null;
  if (bankRow) {
    let accountNumberSha256: string | null;
    try {
      const plainAcct = decryptSensitiveText(
        String(bankRow.account_number_encrypted || ''),
        `bank_accounts:${bankRow.id}`
      );
      accountNumberSha256 = crypto.createHash('sha256').update(plainAcct, 'utf8').digest('hex');
    } catch {
      accountNumberSha256 = null;
    }
    bankAccount = {
      id: bankRow.id,
      bankName: bankRow.bank_name,
      accountHolder: bankRow.account_holder,
      accountLast4: bankRow.account_number_last4,
      accountNumberSha256,
      ifsc: bankRow.ifsc,
      branch: bankRow.branch ?? null,
      accountType: bankRow.account_type,
      upiId: bankRow.upi_id ?? null,
      swiftBic: bankRow.swift_bic ?? null,
      currency: bankRow.currency,
      paymentInstructions: bankRow.payment_instructions ?? null,
    };
  }

  const items = db
    .prepare(
      `SELECT item_kind, description, item_date, sub_items_json, sac_code, quantity_milli,
              unit_price_paise, discount_paise, pricing_mode, gst_taxability, gst_rate_bps,
              service_value_paise, taxable_value_paise, cgst_paise, sgst_paise, igst_paise,
              total_gst_paise, line_total_paise
       FROM invoice_items
       WHERE invoice_id = ? AND business_id = ?
       ORDER BY id ASC`
    )
    .all(invoiceId, businessId) as DbRow[];

  return JSON.stringify({
    v: 2,
    businessId: inv.business_id,
    invoiceId: inv.id,
    invoiceNumber: inv.invoice_number,
    revisionNumber: Number(inv.revision_number || 0),
    invoiceDate: inv.invoice_date,
    dueDate: inv.due_date ?? null,
    billingPeriodFrom: inv.billing_period_from ?? null,
    billingPeriodTo: inv.billing_period_to ?? null,
    durationMonths: inv.duration_months ?? null,
    billingPeriodLabel: inv.billing_period_label ?? null,
    financialYear: inv.financial_year,
    currency: inv.currency,
    placeOfSupplyStateCode: inv.place_of_supply_state_code,
    placeOfSupplyStateName: inv.place_of_supply_state_name,
    pricingMode: inv.pricing_mode,
    discountType: inv.discount_type,
    discountValue: inv.discount_value,
    roundingMode: inv.rounding_mode,
    notes: inv.notes ?? null,
    seller: {
      legalName: inv.biz_legal_name || inv.biz_name,
      address: inv.biz_address,
      stateCode: inv.biz_state_code,
      stateName: inv.biz_state_name,
      pan: inv.biz_pan ?? null,
      gstin: tax?.gstin ?? null,
      signatoryName: inv.biz_signatory_name ?? null,
    },
    buyer: {
      name: inv.client_name,
      billingAddress: inv.client_billing_address,
      stateCode: inv.client_state_code,
      stateName: inv.client_state_name,
      pan: inv.client_pan ?? null,
      gstin: inv.client_gstin ?? null,
      gstTreatment: inv.client_gst_treatment,
    },
    bankAccount,
    taxDetails: tax
      ? {
          gstEnabled: tax.gst_enabled === 1,
          gstin: tax.gstin ?? null,
          registrationType: tax.registration_type,
          supplyType: tax.supply_type,
          pricingMode: tax.pricing_mode,
          taxableAmountPaise: tax.taxable_amount_paise,
          cgstPaise: tax.cgst_paise,
          sgstPaise: tax.sgst_paise,
          igstPaise: tax.igst_paise,
          totalGstPaise: tax.total_gst_paise,
          taxBreakdownJson: tax.tax_breakdown_json ?? '[]',
        }
      : null,
    tdsDetails: tds
      ? {
          tdsApplicable: tds.tds_applicable === 1,
          tdsSection: tds.tds_section ?? null,
          tdsName: tds.tds_name ?? null,
          deductionMode: tds.deduction_mode,
          rateBps: tds.rate_bps,
          thresholdPaise: tds.threshold_paise,
          deductionBasePaise: tds.deduction_base_paise,
          customBasePaise: tds.custom_base_paise ?? null,
          tdsAmountPaise: tds.tds_amount_paise,
          netPayablePaise: tds.net_payable_paise,
        }
      : null,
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
      itemKind: it.item_kind,
      description: it.description,
      itemDate: it.item_date ?? null,
      subItemsJson: it.sub_items_json ?? null,
      sacCode: it.sac_code ?? null,
      quantityMilli: it.quantity_milli,
      unitPricePaise: it.unit_price_paise,
      discountPaise: it.discount_paise,
      pricingMode: it.pricing_mode,
      gstTaxability: it.gst_taxability,
      gstRateBps: it.gst_rate_bps,
      serviceValuePaise: it.service_value_paise,
      taxableValuePaise: it.taxable_value_paise,
      cgstPaise: it.cgst_paise,
      sgstPaise: it.sgst_paise,
      igstPaise: it.igst_paise,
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
    throw badRequest('Cancelled invoices cannot be sealed.');
  }

  const { privateKeyEncrypted, fingerprint } = ensureBusinessSigningKey(db, businessId);
  const privateKeyPem = decryptSensitiveText(
    privateKeyEncrypted,
    `businesses:${businessId}:signing`
  );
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
     SET digitally_signed = 1, signed_at = ?, signed_by = ?, signed_by_user = ?,
         signature_digest = ?, signature_value = ?, signer_fingerprint = ?,
         updated_at = datetime('now')
     WHERE id = ? AND business_id = ?`
  ).run(
    signedAt,
    resolvedSigner,
    actorUsername,
    digest,
    signatureValue,
    fingerprint,
    invoiceId,
    businessId
  );

  logAudit(db, {
    businessId,
    entityType: 'invoice',
    entityId: invoiceId,
    action: 'INVOICE_SEALED',
    changedBy: actorUsername,
    newValues: {
      invoiceNumber: inv.invoice_number,
      tenantName,
      signedBy: resolvedSigner,
      signedByUser: actorUsername,
      fingerprint,
      digest,
      payloadVersion: 2,
    },
  });

  return verifyInvoiceSignature(db, businessId, invoiceId);
}

export function buildInvoiceSealProof(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): InvoiceSealProofDTO | null {
  const row = db
    .prepare(
      `SELECT i.digitally_signed, i.signed_at, i.signed_by, i.signed_by_user, i.signature_digest,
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
        signed_by_user: string | null;
        signature_digest: string | null;
        signature_value: string | null;
        signer_fingerprint: string | null;
        signing_public_key_pem: string | null;
      }
    | undefined;

  if (
    !row ||
    row.digitally_signed !== 1 ||
    !row.signing_public_key_pem ||
    !row.signature_value ||
    !row.signature_digest ||
    !row.signer_fingerprint ||
    !row.signed_at ||
    !row.signed_by
  ) {
    return null;
  }

  // Pick matching canonical version (v2 current, v1 legacy)
  const payloadV2 = buildCanonicalInvoicePayload(db, businessId, invoiceId);
  const digestV2 = crypto
    .createHash('sha256')
    .update(payloadV2, 'utf8')
    .digest('hex')
    .toUpperCase();
  const payloadJson =
    digestV2 === row.signature_digest
      ? payloadV2
      : buildCanonicalInvoicePayloadV1(db, businessId, invoiceId);

  return {
    format: 'lekhyra-seal-v1',
    algorithm: 'Ed25519',
    signedAt: row.signed_at,
    signedBy: row.signed_by,
    signedByUser: row.signed_by_user ?? null,
    signerFingerprint: row.signer_fingerprint,
    digest: row.signature_digest,
    signature: row.signature_value,
    publicKeyPem: row.signing_public_key_pem,
    payloadJson,
  };
}

export function verifyInvoiceSignature(
  db: DatabaseSync,
  businessId: number,
  invoiceId: number
): InvoiceSignatureVerificationDTO {
  const row = db
    .prepare(
      `SELECT i.digitally_signed, i.signed_at, i.signed_by, i.signed_by_user, i.signature_digest,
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
        signed_by_user: string | null;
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
      signedByUser: null,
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
      signedByUser: row.signed_by_user ?? null,
      signerFingerprint: row.signer_fingerprint ?? null,
      digest: row.signature_digest ?? null,
    };
  }

  try {
    const checkCanonical = (canonical: string): boolean => {
      const currentDigest = crypto
        .createHash('sha256')
        .update(canonical, 'utf8')
        .digest('hex')
        .toUpperCase();
      if (currentDigest !== row.signature_digest) return false;
      return crypto.verify(
        null,
        Buffer.from(canonical, 'utf8'),
        row.signing_public_key_pem!,
        Buffer.from(String(row.signature_value), 'base64')
      );
    };

    const valid =
      checkCanonical(buildCanonicalInvoicePayload(db, businessId, invoiceId)) ||
      checkCanonical(buildCanonicalInvoicePayloadV1(db, businessId, invoiceId));

    return {
      signed: true,
      valid,
      reason: valid
        ? undefined
        : 'Invoice data, tax/TDS split, or bank details changed after seal.',
      signedAt: row.signed_at ?? null,
      signedBy: row.signed_by ?? null,
      signedByUser: row.signed_by_user ?? null,
      signerFingerprint: row.signer_fingerprint ?? null,
      digest: row.signature_digest ?? null,
    };
  } catch (err: unknown) {
    return {
      signed: true,
      valid: false,
      reason: getErrorMessage(err, 'Seal verification failed.'),
      signedAt: row.signed_at ?? null,
      signedBy: row.signed_by ?? null,
      signedByUser: row.signed_by_user ?? null,
      signerFingerprint: row.signer_fingerprint ?? null,
      digest: row.signature_digest ?? null,
    };
  }
}
