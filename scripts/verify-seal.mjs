#!/usr/bin/env node
/**
 * Standalone offline verifier for Lekhyra self-signed Ed25519 integrity seals.
 * Verifies an exported invoice PDF (containing embedded LEKHYRA_SEAL_V1 metadata)
 * or a .lekhyra-seal.json bundle WITHOUT connecting to any SQLite database.
 *
 * Usage:
 *   node scripts/verify-seal.mjs <path-to-invoice.pdf | path-to-file.lekhyra-seal.json>
 */
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PDF_SEAL_MARKER = 'LEKHYRA_SEAL_V1:';

function computePublicKeyFingerprint(publicKeyPem) {
  const keyObj = crypto.createPublicKey(publicKeyPem);
  const spkiDer = keyObj.export({ format: 'der', type: 'spki' });
  return crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 24).toUpperCase();
}

function extractProof(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.subarray(0, 5).toString('utf8') === '%PDF-') {
    const latin1 = buf.toString('latin1');
    const idx = latin1.indexOf(PDF_SEAL_MARKER);
    if (idx === -1) {
      throw new Error('No embedded LEKHYRA_SEAL_V1 proof found inside PDF.');
    }
    const after = latin1.slice(idx + PDF_SEAL_MARKER.length);
    const match = after.match(/^([A-Za-z0-9+/=\r\n]+)/);
    if (!match) {
      throw new Error('Malformed embedded LEKHYRA_SEAL_V1 payload inside PDF.');
    }
    const jsonStr = Buffer.from(match[1].replace(/\s+/g, ''), 'base64').toString('utf8');
    return JSON.parse(jsonStr);
  }
  return JSON.parse(buf.toString('utf8'));
}

const targetArg = process.argv[2];
if (!targetArg) {
  console.error('Usage: node scripts/verify-seal.mjs <invoice.pdf | invoice.lekhyra-seal.json>');
  process.exit(2);
}

const resolved = path.resolve(targetArg);
if (!fs.existsSync(resolved)) {
  console.error(`File not found: ${resolved}`);
  process.exit(2);
}

try {
  const proof = extractProof(resolved);
  if (!proof || proof.format !== 'lekhyra-seal-v1') {
    throw new Error('Unsupported seal proof format (expected lekhyra-seal-v1).');
  }
  const computedFingerprint = computePublicKeyFingerprint(proof.publicKeyPem);
  const computedDigest = crypto
    .createHash('sha256')
    .update(proof.payloadJson, 'utf8')
    .digest('hex')
    .toUpperCase();

  const fpMatch =
    !proof.signerFingerprint ||
    computedFingerprint === String(proof.signerFingerprint).toUpperCase();
  const digestMatch = !proof.digest || computedDigest === String(proof.digest).toUpperCase();
  const sigMatch = crypto.verify(
    null,
    Buffer.from(proof.payloadJson, 'utf8'),
    proof.publicKeyPem,
    Buffer.from(proof.signature, 'base64')
  );

  const payload = JSON.parse(proof.payloadJson);
  const valid = Boolean(fpMatch && digestMatch && sigMatch);

  console.log(`Seal Status:        ${valid ? 'VALID (Self-Signed Integrity Seal)' : 'INVALID'}`);
  console.log(`Invoice Number:     ${payload.invoiceNumber ?? 'N/A'}`);
  console.log(`Invoice Date:       ${payload.invoiceDate ?? 'N/A'}`);
  console.log(`Seller:             ${payload.seller?.legalName ?? 'N/A'}`);
  console.log(`Buyer:              ${payload.buyer?.name ?? 'N/A'}`);
  console.log(
    `Entity Label:       ${proof.signedBy || 'N/A'}${proof.signedByUser ? ` (user: @${proof.signedByUser})` : ''}`
  );
  console.log(`Signed At:          ${proof.signedAt || 'N/A'}`);
  console.log(`Key Fingerprint:    ${computedFingerprint}`);
  console.log(`Payload SHA-256:    ${computedDigest}`);
  console.log(
    'Note:               Software integrity seal only — not a statutory CA-issued DSC / e-Sign.'
  );

  process.exit(valid ? 0 : 1);
} catch (err) {
  console.error(`Verification failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
