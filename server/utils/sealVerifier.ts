import crypto from 'node:crypto';
import type {
  InvoiceSealProofDTO,
  StandaloneSealVerificationResultDTO,
} from '../../shared/types.js';

export const PDF_SEAL_MARKER = 'LEKHYRA_SEAL_V1:';

export function computePublicKeyFingerprint(publicKeyPem: string): string {
  const keyObj = crypto.createPublicKey(publicKeyPem);
  const spkiDer = keyObj.export({ format: 'der', type: 'spki' });
  return crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 24).toUpperCase();
}

export function extractSealProofFromPdfBuffer(pdfBuffer: Buffer): InvoiceSealProofDTO | null {
  const latin1 = pdfBuffer.toString('latin1');
  const idx = latin1.indexOf(PDF_SEAL_MARKER);
  if (idx === -1) return null;

  const after = latin1.slice(idx + PDF_SEAL_MARKER.length);
  const match = after.match(/^([A-Za-z0-9+/=\r\n]+)/);
  if (!match) return null;

  const base64Clean = match[1].replace(/\s+/g, '');
  try {
    const jsonStr = Buffer.from(base64Clean, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr) as InvoiceSealProofDTO;
    if (parsed && parsed.format === 'lekhyra-seal-v1') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function verifyStandaloneSealProof(
  proof: InvoiceSealProofDTO
): StandaloneSealVerificationResultDTO {
  if (!proof || proof.format !== 'lekhyra-seal-v1') {
    return { valid: false, reason: 'Unrecognized seal proof format (expected lekhyra-seal-v1).' };
  }
  if (!proof.payloadJson || !proof.signature || !proof.publicKeyPem) {
    return {
      valid: false,
      reason: 'Seal proof is incomplete (missing payload, signature, or public key).',
    };
  }

  let parsedPayload: Record<string, any> | undefined;
  try {
    parsedPayload = JSON.parse(proof.payloadJson) as Record<string, any>;
  } catch {
    return { valid: false, reason: 'Signed payload JSON is malformed.' };
  }

  let computedFingerprint: string;
  try {
    computedFingerprint = computePublicKeyFingerprint(proof.publicKeyPem);
  } catch {
    return { valid: false, reason: 'Embedded public key PEM is invalid.' };
  }

  const computedDigest = crypto
    .createHash('sha256')
    .update(proof.payloadJson, 'utf8')
    .digest('hex')
    .toUpperCase();

  const fingerprintMatches =
    !proof.signerFingerprint ||
    computedFingerprint.toUpperCase() === proof.signerFingerprint.toUpperCase();
  const digestMatches =
    !proof.digest || computedDigest === String(proof.digest).trim().toUpperCase();

  let signatureMatches: boolean;
  try {
    signatureMatches = crypto.verify(
      null,
      Buffer.from(proof.payloadJson, 'utf8'),
      proof.publicKeyPem,
      Buffer.from(proof.signature, 'base64')
    );
  } catch {
    signatureMatches = false;
  }

  const valid = signatureMatches && digestMatches && fingerprintMatches;
  let reason: string | undefined;
  if (!fingerprintMatches) {
    reason = 'Public key fingerprint does not match the embedded signer fingerprint.';
  } else if (!digestMatches) {
    reason = 'Payload SHA-256 digest mismatch — payload has been modified.';
  } else if (!signatureMatches) {
    reason = 'Ed25519 signature verification failed.';
  }

  return {
    valid,
    reason,
    invoiceNumber:
      typeof parsedPayload?.invoiceNumber === 'string' ? parsedPayload.invoiceNumber : undefined,
    invoiceDate:
      typeof parsedPayload?.invoiceDate === 'string' ? parsedPayload.invoiceDate : undefined,
    sellerName:
      typeof parsedPayload?.seller?.legalName === 'string'
        ? parsedPayload.seller.legalName
        : undefined,
    buyerName:
      typeof parsedPayload?.buyer?.name === 'string' ? parsedPayload.buyer.name : undefined,
    netPayablePaise:
      typeof parsedPayload?.totals?.netPayablePaise === 'number'
        ? parsedPayload.totals.netPayablePaise
        : undefined,
    signedAt: proof.signedAt,
    signedBy: proof.signedBy,
    signedByUser: proof.signedByUser ?? null,
    signerFingerprint: proof.signerFingerprint,
    computedFingerprint,
    digest: proof.digest,
    computedDigest,
    payload: parsedPayload,
  };
}
