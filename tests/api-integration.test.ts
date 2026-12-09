import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import zlib from 'node:zlib';
import { getDataPaths, openDatabase } from '../server/db/database.ts';
import { seedDemoDataIfEmpty } from '../server/db/seedDemo.ts';
import { createApp } from '../server/index.ts';
import { checkLatestRelease, compareSemver } from '../server/services/updateService.ts';
import { generateSetupCode } from '../server/utils/apiSecurity.ts';
import { resetMasterKeyCache } from '../server/utils/crypto.ts';

function extractPdfStreamText(pdfBuf: Buffer): string {
  const rawPdfLatin1 = pdfBuf.toString('latin1');
  let inflatedText = '';
  for (const m of rawPdfLatin1.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    const payload = m[1].replace(/\r?\n$/, '');
    try {
      inflatedText += zlib.inflateSync(Buffer.from(payload, 'latin1')).toString('latin1');
    } catch {
      // non-deflate stream (e.g., raw image)
    }
  }
  return inflatedText
    .replace(/>\s*-?\d+(?:\.\d+)?\s*</g, '')
    .replace(/<([0-9a-fA-F]+)>/g, (_full, hex) => {
      try {
        return Buffer.from(hex, 'hex').toString('latin1');
      } catch {
        return '';
      }
    });
}

const setupCodesByBaseUrl = new Map<string, string>();

async function startTestServer(dbPath = ':memory:') {
  const paths = getDataPaths(dbPath);
  const db = openDatabase(dbPath);
  const ctx = { db, paths };
  const setupCode = generateSetupCode();
  const app = createApp(ctx, { mode: 'web', setupCode });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;
  setupCodesByBaseUrl.set(baseUrl, setupCode);
  return {
    ctx,
    baseUrl,
    setupCode,
    close: () =>
      new Promise<void>((resolve) => {
        setupCodesByBaseUrl.delete(baseUrl);
        server.close(() => {
          try {
            ctx.db.close();
          } catch {
            // ignore
          }
          resolve();
        });
      }),
  };
}

async function jsonReq(
  baseUrl: string,
  reqPath: string,
  method = 'GET',
  body?: unknown,
  token?: string | null
) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function loginAs(baseUrl: string, username: string, password: string): Promise<string> {
  const res = await jsonReq(baseUrl, '/auth/login', 'POST', { username, password });
  assert.equal(res.status, 200, `Login failed for ${username}`);
  return res.data.token as string;
}

async function setupAdmin(
  baseUrl: string,
  username = 'admin',
  password = 'AdminPassword123!'
): Promise<string> {
  const res = await jsonReq(baseUrl, '/auth/setup', 'POST', {
    username,
    fullName: 'Workspace Admin',
    password,
    setupCode: setupCodesByBaseUrl.get(baseUrl),
  });
  assert.equal(res.status, 201, `First-run setup failed for ${username}`);
  return res.data.token as string;
}

test('End-to-end API: auth, multi-business isolation, encrypted banking, invoicing, TDS Form 16A, PDF & 7 reports', async () => {
  const srv = await startTestServer();
  try {
    // Unauthenticated access is blocked
    const unauth = await jsonReq(srv.baseUrl, '/businesses');
    assert.equal(unauth.status, 401);

    const token = await setupAdmin(srv.baseUrl);

    // 1. Create two independent businesses with custom invoice prefixes
    const b1Res = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Alpha Consulting',
        legal_name: 'Alpha Consulting LLP',
        state_code: '27',
        address: 'Mumbai, MH',
        pan: 'AABCA1234K',
        invoice_prefix: 'ALP',
        next_invoice_seq: 10,
        seq_padding: 4,
        gst_enabled: true,
        gstin: '27AABCA1234K1Z5',
        registration_type: 'REGULAR',
      },
      token
    );
    assert.equal(b1Res.status, 201);
    const biz1Id = b1Res.data.business.id;

    const b2Res = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Beta Studio',
        legal_name: 'Beta Studio',
        state_code: '29',
        address: 'Bengaluru, KA',
        gst_enabled: false,
        registration_type: 'UNREGISTERED',
      },
      token
    );
    assert.equal(b2Res.status, 201);
    const biz2Id = b2Res.data.business.id;

    // 2. Add bank account to Business 1 and verify masking + isolation from Business 2
    const bank1Res = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/bank-accounts`,
      'POST',
      {
        account_holder: 'Alpha Consulting LLP',
        bank_name: 'HDFC Bank',
        account_number: '50200012349876',
        ifsc: 'HDFC0000240',
        upi_id: 'alpha@hdfcbank',
        is_default: true,
      },
      token
    );
    assert.equal(bank1Res.status, 201);
    const bank1 = bank1Res.data.bankAccount;
    assert.equal(bank1.masked_account_number, 'XXXX9876');
    assert.equal((bank1 as any).account_number, undefined);
    assert.equal((bank1 as any).account_number_encrypted, undefined);

    const b2Banks = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz2Id}/bank-accounts`,
      'GET',
      undefined,
      token
    );
    assert.equal(b2Banks.data.bankAccounts.length, 0);
    const crossReveal = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz2Id}/bank-accounts/${bank1.id}/reveal`,
      'POST',
      {},
      token
    );
    assert.equal(crossReveal.status, 404);

    const revealRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/bank-accounts/${bank1.id}/reveal`,
      'POST',
      { reason: 'Verification' },
      token
    );
    assert.equal(revealRes.status, 200);
    assert.equal(revealRes.data.accountNumber, '50200012349876');

    // 3. Create client in Business 1
    const clientRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/clients`,
      'POST',
      {
        name: 'Orion Corp',
        billing_address: 'Mumbai, MH',
        state_code: '27',
        pan: 'AABCO5555P',
        gstin: '27AABCO5555P1Z8',
        gst_treatment: 'REGISTERED',
        preferred_bank_account_id: bank1.id,
      },
      token
    );
    assert.equal(clientRes.status, 201);
    const clientId = clientRes.data.client.id;

    // 4. Create invoice with configured prefix/seq, rounding + TDS (default 194J 10%)
    const invRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices`,
      'POST',
      {
        clientId,
        invoiceDate: '2026-08-10',
        billingPeriodFrom: '2026-08-01',
        billingPeriodTo: '2026-08-31',
        durationMonths: 1,
        billingPeriodLabel: 'Aug 2026 (1 Month)',
        pricingMode: 'EXCLUSIVE',
        roundingMode: 'NEAREST_RUPEE',
        discountType: 'FIXED',
        discountValue: 50000,
        items: [
          {
            description: 'Architecture Advisory',
            sacCode: '998314',
            quantityMilli: 1000,
            unitPricePaise: 5050000,
          },
        ],
      },
      token
    );
    assert.equal(invRes.status, 201);
    const inv = invRes.data.invoice;
    assert.equal(inv.invoice_number, 'ALP-2026-27-0010');
    assert.equal(inv.taxable_value_paise, 5000000);
    assert.equal(inv.gst_amount_paise, 900000);
    assert.equal(inv.gross_invoice_amount_paise, 5900000);
    assert.equal(inv.tds_deduction_paise, 500000);
    assert.equal(inv.tds_credit_receivable_paise, 500000);
    assert.equal(inv.net_payable_paise, 5400000);
    assert.equal(inv.remaining_balance_paise, 5400000);
    assert.equal(inv.duration_months, 1);
    assert.equal(inv.billing_period_from, '2026-08-01');
    assert.equal(inv.billing_period_to, '2026-08-31');
    assert.equal(inv.billing_period_label, 'Aug 2026 (1 Month)');

    // 5. Record payment
    const payRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${inv.id}/payments`,
      'POST',
      {
        bankAccountId: bank1.id,
        paymentDate: '2026-08-20',
        amountPaise: 5400000,
        paymentMode: 'NEFT',
        referenceNumber: 'UTR888999',
      },
      token
    );
    assert.equal(payRes.status, 201);
    assert.equal(payRes.data.invoice.status, 'PAID');
    assert.equal(payRes.data.invoice.remaining_balance_paise, 0);

    // 6. TDS Ledger & Form 16A Certificate Reconciliation
    const ledgerRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/tds-ledger`,
      'GET',
      undefined,
      token
    );
    assert.equal(ledgerRes.data.transactions.length, 1);
    const tx = ledgerRes.data.transactions[0];
    assert.equal(tx.reconciliation_status, 'PENDING');

    const certRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/tds-certificates`,
      'POST',
      {
        client_id: clientId,
        certificate_number: 'F16A-Q2-001',
        financial_year: '2026-27',
        quarter: 'Q2',
        issue_date: '2026-10-15',
        total_tds_amount_paise: 500000,
        verification_status: 'VERIFIED',
        transaction_ids: [tx.id],
      },
      token
    );
    assert.equal(certRes.status, 201);

    const ledgerAfter = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/tds-ledger`,
      'GET',
      undefined,
      token
    );
    assert.equal(ledgerAfter.data.transactions[0].reconciliation_status, 'RECONCILED');
    assert.equal(ledgerAfter.data.transactions[0].form_16a_received, 1);

    // 7. Query-string session tokens are rejected; Authorization header succeeds for PDF download
    const queryTokenReject = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/${inv.id}/pdf?token=${encodeURIComponent(token)}`
    );
    assert.equal(queryTokenReject.status, 401);

    const pdfRes = await fetch(`${srv.baseUrl}/businesses/${biz1Id}/invoices/${inv.id}/pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString('utf8'), '%PDF-');

    // 7b. Switch between the 3 curated PDF templates & set Classic Tax Ledger as default
    const tmplsRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/templates`,
      'GET',
      undefined,
      token
    );
    assert.equal(tmplsRes.data.templates.length, 4);
    const classic = tmplsRes.data.templates.find((t: any) => t.layout_style === 'CLASSIC_LEDGER');
    const minimal = tmplsRes.data.templates.find((t: any) => t.layout_style === 'MINIMAL_SLATE');
    const printerTmpl = tmplsRes.data.templates.find(
      (t: any) => t.layout_style === 'PRINTER_FRIENDLY'
    );
    assert.ok(classic && minimal && printerTmpl);

    // Prebuilt configurable services & common expenses exist by default
    const srvListRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/services`,
      'GET',
      undefined,
      token
    );
    assert.equal(srvListRes.status, 200);
    const presetNames = srvListRes.data.services.map((s: any) => s.name);
    for (const expected of [
      'Consultant Charges',
      'Special Charges',
      'Food & Meal Expense',
      'Travel & Conveyance Expense',
    ]) {
      assert.ok(presetNames.includes(expected), `Expected prebuilt service: ${expected}`);
    }
    const consultantPreset = srvListRes.data.services.find(
      (s: any) => s.name === 'Consultant Charges'
    );
    const travelPreset = srvListRes.data.services.find(
      (s: any) => s.name === 'Travel & Conveyance Expense'
    );
    assert.equal(consultantPreset.item_kind, 'SERVICE');
    assert.equal(travelPreset.item_kind, 'EXPENSE');

    const customExpenseSrv = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/services`,
      'POST',
      {
        name: 'Team Offsite Expense',
        item_kind: 'EXPENSE',
        default_unit_price_paise: 0,
      },
      token
    );
    assert.equal(customExpenseSrv.status, 201);
    assert.equal(customExpenseSrv.data.service.item_kind, 'EXPENSE');
    const consultantUpd = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/services/${consultantPreset.id}`,
      'PUT',
      { default_unit_price_paise: 7500000 },
      token
    );
    assert.equal(consultantUpd.status, 200);
    assert.equal(consultantUpd.data.service.default_unit_price_paise, 7500000);

    const setDefRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/templates/${classic.id}`,
      'PUT',
      { is_default: true },
      token
    );
    assert.equal(setDefRes.status, 200);
    assert.equal(setDefRes.data.template.is_default, 1);

    // Classic Tax Ledger + Minimal Studio Slate PDFs both render cleanly
    const classicPdf = await fetch(`${srv.baseUrl}/businesses/${biz1Id}/invoices/${inv.id}/pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(classicPdf.status, 200);
    assert.equal(
      Buffer.from(await classicPdf.arrayBuffer())
        .subarray(0, 5)
        .toString('utf8'),
      '%PDF-'
    );

    // Preview PDF before creating: returns %PDF- without mutating DB or consuming sequence number
    const beforePreviewCount = (
      await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/invoices`, 'GET', undefined, token)
    ).data.invoices.length;
    const preCreatePdfRes = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/preview-pdf`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clientId,
          invoiceDate: '2026-08-15',
          items: [
            {
              serviceId: travelPreset.id,
              itemKind: 'EXPENSE',
              description: 'Travel Expenses',
              itemDate: '2026-08-12',
              subItems: [{ label: 'Pune to Mumbai cab', date: '2026-08-12', amountPaise: 200000 }],
              quantityMilli: 1000,
              unitPricePaise: 200000,
            },
          ],
        }),
      }
    );
    assert.equal(preCreatePdfRes.status, 200);
    assert.equal(
      Buffer.from(await preCreatePdfRes.arrayBuffer())
        .subarray(0, 5)
        .toString('utf8'),
      '%PDF-'
    );
    const afterPreviewCount = (
      await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/invoices`, 'GET', undefined, token)
    ).data.invoices.length;
    assert.equal(afterPreviewCount, beforePreviewCount);

    // Draft lifecycle: create as DRAFT, update without revision, reject payment while DRAFT, issue without Rev 1
    const draftRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices`,
      'POST',
      {
        clientId,
        invoiceDate: '2026-08-14',
        status: 'DRAFT',
        items: [
          {
            serviceId: consultantPreset.id,
            itemKind: 'SERVICE',
            description: 'Draft Advisory',
            quantityMilli: 1000,
            unitPricePaise: 1000000,
          },
        ],
      },
      token
    );
    assert.equal(draftRes.status, 201);
    assert.equal(draftRes.data.invoice.status, 'DRAFT');
    assert.ok(String(draftRes.data.invoice.invoice_number).startsWith('DRAFT-'));

    const draftPayErr = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${draftRes.data.invoice.id}/payments`,
      'POST',
      { paymentDate: '2026-08-14', amountPaise: 500000, paymentMode: 'NEFT' },
      token
    );
    assert.equal(draftPayErr.status, 400);

    const draftUpdRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${draftRes.data.invoice.id}`,
      'PUT',
      {
        clientId,
        invoiceDate: '2026-08-14',
        status: 'DRAFT',
        items: [
          {
            serviceId: consultantPreset.id,
            itemKind: 'SERVICE',
            description: 'Updated Draft Advisory',
            quantityMilli: 1000,
            unitPricePaise: 1200000,
          },
        ],
      },
      token
    );
    assert.equal(draftUpdRes.status, 200);
    assert.equal(draftUpdRes.data.invoice.status, 'DRAFT');
    assert.equal(draftUpdRes.data.invoice.revision_number, 0);
    assert.equal(draftUpdRes.data.revisions.length, 0);

    const draftIssueRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${draftRes.data.invoice.id}`,
      'PUT',
      {
        clientId,
        invoiceDate: '2026-08-14',
        status: 'ISSUED',
        items: [
          {
            serviceId: consultantPreset.id,
            itemKind: 'SERVICE',
            description: 'Issued From Draft',
            quantityMilli: 1000,
            unitPricePaise: 1200000,
          },
        ],
      },
      token
    );
    assert.equal(draftIssueRes.status, 200);
    assert.equal(draftIssueRes.data.invoice.status, 'ISSUED');
    assert.equal(draftIssueRes.data.invoice.revision_number, 0);
    assert.ok(String(draftIssueRes.data.invoice.invoice_number).startsWith('ALP-'));

    // Expense-only structured sub-items with per-item prices + SERVICE ignores subItems cleanly
    const travelInvRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices`,
      'POST',
      {
        clientId,
        invoiceDate: '2026-08-15',
        items: [
          {
            serviceId: travelPreset.id,
            itemKind: 'EXPENSE',
            description: 'Travel Expenses',
            itemDate: '2026-08-12',
            subItems: [
              { label: 'Pune to Mumbai cab', date: '2026-08-12', amountPaise: 200000 },
              { label: 'Mumbai to Pune cab', date: '2026-08-13', amountPaise: 250000 },
            ],
            sacCode: '996411',
            quantityMilli: 1000,
            unitPricePaise: 450000,
          },
          {
            serviceId: consultantPreset.id,
            itemKind: 'SERVICE',
            description: 'Advisory Session',
            subItems: [{ label: 'Should be stripped on SERVICE', amountPaise: 100 }],
            quantityMilli: 1000,
            unitPricePaise: 500000,
          },
        ],
      },
      token
    );
    assert.equal(travelInvRes.status, 201);
    const travelDetail = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${travelInvRes.data.invoice.id}`,
      'GET',
      undefined,
      token
    );
    assert.equal(travelDetail.status, 200);
    assert.equal(travelDetail.data.items[0].item_kind, 'EXPENSE');
    assert.equal(travelDetail.data.items[0].gst_taxability, 'NON_GST');
    assert.equal(travelDetail.data.items[0].total_gst_paise, 0);
    assert.equal(travelDetail.data.items[0].description, 'Travel Expenses');
    assert.equal(travelDetail.data.items[0].item_date, '2026-08-12');
    const savedSubs = JSON.parse(travelDetail.data.items[0].sub_items_json);
    assert.equal(savedSubs.length, 2);
    assert.equal(savedSubs[0].label, 'Pune to Mumbai cab');
    assert.equal(savedSubs[0].amountPaise, 200000);
    assert.equal(savedSubs[1].amountPaise, 250000);
    assert.equal(travelDetail.data.items[1].item_kind, 'SERVICE');
    assert.equal(travelDetail.data.items[1].gst_taxability, 'TAXABLE');
    assert.ok(travelDetail.data.items[1].total_gst_paise > 0);
    assert.equal(travelDetail.data.items[1].sub_items_json, null);

    const travelPdf = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/${travelInvRes.data.invoice.id}/pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(travelPdf.status, 200);
    assert.equal(
      Buffer.from(await travelPdf.arrayBuffer())
        .subarray(0, 5)
        .toString('utf8'),
      '%PDF-'
    );

    const minInvRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices`,
      'POST',
      {
        clientId,
        templateId: minimal.id,
        invoiceDate: '2026-08-12',
        items: [{ description: 'Design Audit', quantityMilli: 1000, unitPricePaise: 1000000 }],
      },
      token
    );
    assert.equal(minInvRes.status, 201);
    // Digitally sign invoice & attach stamp/signature image to business
    const TINY_PNG_DATA_URL =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const stampUpd = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}`,
      'PUT',
      { signature_image_data: TINY_PNG_DATA_URL },
      token
    );
    assert.equal(stampUpd.status, 200);

    const signRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}/sign`,
      'POST',
      {},
      token
    );
    assert.equal(signRes.status, 200);
    assert.equal(signRes.data.invoice.digitally_signed, 1);
    assert.equal(signRes.data.signatureVerification.signed, true);
    assert.equal(signRes.data.signatureVerification.valid, true);
    assert.equal(signRes.data.signatureVerification.signedBy, 'Alpha Consulting LLP');
    assert.equal(signRes.data.signatureVerification.signedByUser, 'admin');

    const signedDetail = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}`,
      'GET',
      undefined,
      token
    );
    assert.equal(signedDetail.data.signatureVerification.valid, true);
    assert.equal(signedDetail.data.signatureVerification.signedByUser, 'admin');

    const minPdf = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}/pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(minPdf.status, 200);
    const minPdfBuf = Buffer.from(await minPdf.arrayBuffer());
    assert.equal(minPdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');

    // Verify PDF streams do NOT contain non-accreditation notice, and DO reflect honest self-signed seal wording
    const cleanedHexChunks = extractPdfStreamText(minPdfBuf);
    assert.ok(cleanedHexChunks.length > 0);
    assert.equal(cleanedHexChunks.includes('NOT accredited'), false);
    assert.equal(cleanedHexChunks.includes('Chartered Accountant'), false);
    assert.ok(cleanedHexChunks.includes('SELF-SIGNED INTEGRITY SEAL'));
    assert.ok(cleanedHexChunks.includes('Ed25519'));
    assert.ok(cleanedHexChunks.includes('Self-signed Ed25519 integrity seal'));
    assert.ok(minPdfBuf.toString('latin1').includes('LEKHYRA_SEAL_V1:'));

    // Standalone .lekhyra-seal.json export & DB-independent /verify-seal verifier (JSON + PDF + tamper detection)
    const proofRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}/seal-proof`,
      'GET',
      undefined,
      token
    );
    assert.equal(proofRes.status, 200);
    assert.equal(proofRes.data.format, 'lekhyra-seal-v1');
    assert.equal(proofRes.data.signedByUser, 'admin');
    const parsedSignedPayload = JSON.parse(proofRes.data.payloadJson);
    assert.ok('bankAccount' in parsedSignedPayload);
    assert.ok('taxDetails' in parsedSignedPayload);
    assert.ok('tdsDetails' in parsedSignedPayload);
    assert.ok('dueDate' in parsedSignedPayload);
    assert.ok('notes' in parsedSignedPayload);

    const verifyJsonRes = await jsonReq(srv.baseUrl, '/verify-seal', 'POST', {
      proofJson: JSON.stringify(proofRes.data),
    });
    assert.equal(verifyJsonRes.status, 200);
    assert.equal(verifyJsonRes.data.valid, true);
    assert.equal(verifyJsonRes.data.signedByUser, 'admin');

    const verifyPdfRes = await jsonReq(srv.baseUrl, '/verify-seal', 'POST', {
      pdfBase64: minPdfBuf.toString('base64'),
    });
    assert.equal(verifyPdfRes.status, 200);
    assert.equal(verifyPdfRes.data.valid, true);

    const tamperedProof = {
      ...proofRes.data,
      payloadJson: proofRes.data.payloadJson.replace(
        `"netPayablePaise":${parsedSignedPayload.totals.netPayablePaise}`,
        '"netPayablePaise":1'
      ),
    };
    const tamperedVerifyRes = await jsonReq(srv.baseUrl, '/verify-seal', 'POST', {
      proofJson: JSON.stringify(tamperedProof),
    });
    assert.equal(tamperedVerifyRes.status, 200);
    assert.equal(tamperedVerifyRes.data.valid, false);

    // Change template after invoice creation & verify signature stays valid + printer-friendly PDF renders
    const switchTmplRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}/template`,
      'PUT',
      { templateId: printerTmpl.id },
      token
    );
    assert.equal(switchTmplRes.status, 200);
    assert.equal(switchTmplRes.data.invoice.template_id, printerTmpl.id);

    const detailAfterTmplSwitch = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}`,
      'GET',
      undefined,
      token
    );
    assert.equal(detailAfterTmplSwitch.data.signatureVerification.valid, true);

    // Mutating due_date / notes / bank details on a sealed invoice must invalidate verification
    srv.ctx.db
      .prepare("UPDATE invoices SET notes = 'Tampered bank redirect note' WHERE id = ?")
      .run(minInvRes.data.invoice.id);
    const detailAfterTamper = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}`,
      'GET',
      undefined,
      token
    );
    assert.equal(detailAfterTamper.data.signatureVerification.valid, false);

    const pfPdf = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}/pdf?printerFriendly=1`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(pfPdf.status, 200);
    assert.equal(
      Buffer.from(await pfPdf.arrayBuffer())
        .subarray(0, 5)
        .toString('utf8'),
      '%PDF-'
    );

    // 8. All 7 reports in JSON, CSV, and PDF
    const reportTypes = [
      'gst-collected',
      'gst-rate-wise',
      'tds-receivable',
      'tds-reconciliation',
      'client-tds',
      'bank-payments',
      'fy-tax-summary',
    ];
    for (const rt of reportTypes) {
      const jsonR = await jsonReq(
        srv.baseUrl,
        `/businesses/${biz1Id}/reports/${rt}`,
        'GET',
        undefined,
        token
      );
      assert.equal(jsonR.status, 200);
      assert.ok(jsonR.data.report.rows.length >= 1, `Expected rows for ${rt}`);

      const csvRes = await fetch(`${srv.baseUrl}/businesses/${biz1Id}/reports/${rt}?format=csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes('Alpha Consulting'), `CSV missing business name for ${rt}`);

      const rPdfRes = await fetch(`${srv.baseUrl}/businesses/${biz1Id}/reports/${rt}?format=pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(rPdfRes.status, 200);
      const rPdfBuf = Buffer.from(await rPdfRes.arrayBuffer());
      assert.equal(rPdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');
    }
  } finally {
    await srv.close();
  }
});

test('User management, RBAC, and fail-closed per-tenant access control', async () => {
  const srv = await startTestServer();
  try {
    const adminToken = await setupAdmin(srv.baseUrl);

    // Create two businesses
    const b1 = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Tenant One',
        legal_name: 'Tenant One Pvt Ltd',
        state_code: '27',
        address: 'Thane',
      },
      adminToken
    );
    const b2 = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Tenant Two',
        legal_name: 'Tenant Two Pvt Ltd',
        state_code: '29',
        address: 'Bengaluru',
      },
      adminToken
    );
    const b1Id = b1.data.business.id;
    const b2Id = b2.data.business.id;

    // Create a viewer user (minimum 10 chars)
    const viewerCreate = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      {
        username: 'auditor',
        fullName: 'External Auditor',
        password: 'AuditorPassword123!',
        role: 'viewer',
      },
      adminToken
    );
    assert.equal(viewerCreate.status, 201);
    const viewerId = viewerCreate.data.user.id;

    // Without assignment, non-admin viewer has NO business access (fail-closed)
    const viewerToken = await loginAs(srv.baseUrl, 'auditor', 'AuditorPassword123!');
    const unassignedBizList = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'GET',
      undefined,
      viewerToken
    );
    assert.equal(unassignedBizList.data.businesses.length, 0);
    const unassignedClientRead = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/clients`,
      'GET',
      undefined,
      viewerToken
    );
    assert.equal(unassignedClientRead.status, 403);

    // Restrict viewer to Tenant One only
    const accessUpdate = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/access`,
      'PUT',
      { assignments: [{ userId: viewerId, role: 'viewer' }] },
      adminToken
    );
    assert.equal(accessUpdate.status, 200);

    const viewerBizList = await jsonReq(srv.baseUrl, '/businesses', 'GET', undefined, viewerToken);
    assert.equal(viewerBizList.data.businesses.length, 1);
    assert.equal(viewerBizList.data.businesses[0].id, b1Id);

    // Viewer cannot access Tenant Two or mutate Tenant One
    const crossTenant = await jsonReq(
      srv.baseUrl,
      `/businesses/${b2Id}/clients`,
      'GET',
      undefined,
      viewerToken
    );
    assert.equal(crossTenant.status, 403);

    const viewerWrite = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/clients`,
      'POST',
      { name: 'Blocked', billing_address: 'Pune', state_code: '27' },
      viewerToken
    );
    assert.equal(viewerWrite.status, 403);

    // Accountant created explicitly cannot create users or read unassigned businesses
    const accCreate = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      {
        username: 'staffacc',
        fullName: 'Staff Accountant',
        password: 'StaffPassword123!',
        role: 'accountant',
      },
      adminToken
    );
    assert.equal(accCreate.status, 201);
    const accToken = await loginAs(srv.baseUrl, 'staffacc', 'StaffPassword123!');

    const ownAudit = await jsonReq(
      srv.baseUrl,
      '/audit-logs?pageSize=100&search=AUTH_LOGIN_SUCCESS',
      'GET',
      undefined,
      accToken
    );
    assert.equal(ownAudit.status, 200);
    assert.ok(ownAudit.data.logs.length > 0);
    assert.ok(ownAudit.data.logs.every((log: any) => log.changed_by === 'staffacc'));
    assert.equal(ownAudit.data.chainStatus, undefined);

    const ownAuditSearchByOtherUser = await jsonReq(
      srv.baseUrl,
      '/audit-logs?pageSize=100&search=USER_CREATED',
      'GET',
      undefined,
      accToken
    );
    assert.equal(ownAuditSearchByOtherUser.status, 200);
    assert.equal(ownAuditSearchByOtherUser.data.total, 0);

    const accUserCreate = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      { username: 'x', fullName: 'X', password: 'StrongPassword123!', role: 'viewer' },
      accToken
    );
    assert.equal(accUserCreate.status, 403);

    // Cannot deactivate the last active admin
    const usersList = await jsonReq(srv.baseUrl, '/users', 'GET', undefined, adminToken);
    const adminUser = usersList.data.users.find((u: any) => u.username === 'admin');
    const demoteLast = await jsonReq(
      srv.baseUrl,
      `/users/${adminUser.id}`,
      'PUT',
      { isActive: false },
      adminToken
    );
    assert.equal(demoteLast.status, 400);

    // Scalable tenant search (limit + total)
    const searchLimitRes = await jsonReq(
      srv.baseUrl,
      '/businesses/search?q=&limit=1',
      'GET',
      undefined,
      adminToken
    );
    assert.equal(searchLimitRes.status, 200);
    assert.equal(searchLimitRes.data.businesses.length, 1);
    assert.ok(searchLimitRes.data.total >= 2);

    // Edit user (full name, role, mustChangePassword), manage per-user tenant access, revoke sessions, and delete
    const accId = accCreate.data.user.id;
    assert.equal(accCreate.data.user.accessScope, 'SELECTED');

    // Grant ALL-tenant access scope without per-tenant join rows
    const grantAllRes = await jsonReq(
      srv.baseUrl,
      `/users/${accId}/access`,
      'PUT',
      { accessScope: 'ALL', assignments: [] },
      adminToken
    );
    assert.equal(grantAllRes.status, 200);
    assert.equal(grantAllRes.data.accessScope, 'ALL');

    const accAllBusinesses = await jsonReq(srv.baseUrl, '/businesses', 'GET', undefined, accToken);
    assert.equal(accAllBusinesses.status, 200);
    assert.ok(accAllBusinesses.data.businesses.some((b: any) => b.id === b1Id));
    assert.ok(accAllBusinesses.data.businesses.some((b: any) => b.id === b2Id));

    const accEditRes = await jsonReq(
      srv.baseUrl,
      `/users/${accId}`,
      'PUT',
      { fullName: 'Senior Accountant', role: 'viewer', mustChangePassword: true },
      adminToken
    );
    assert.equal(accEditRes.status, 200);
    assert.equal(accEditRes.data.user.fullName, 'Senior Accountant');
    assert.equal(accEditRes.data.user.role, 'viewer');
    assert.equal(accEditRes.data.user.mustChangePassword, true);

    // Toggle back to SELECTED with explicit b2Id assignment -> fail-closed on b1Id
    const userAccessPut = await jsonReq(
      srv.baseUrl,
      `/users/${accId}/access`,
      'PUT',
      { accessScope: 'SELECTED', assignments: [{ businessId: b2Id, role: 'accountant' }] },
      adminToken
    );
    assert.equal(userAccessPut.status, 200);
    assert.equal(userAccessPut.data.accessScope, 'SELECTED');
    assert.equal(userAccessPut.data.assignments.length, 1);
    assert.equal(
      userAccessPut.data.assignments.find((a: any) => a.businessId === b2Id)?.role,
      'accountant'
    );

    const accSelectedBusinesses = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'GET',
      undefined,
      accToken
    );
    assert.equal(accSelectedBusinesses.status, 200);
    assert.ok(!accSelectedBusinesses.data.businesses.some((b: any) => b.id === b1Id));
    assert.ok(accSelectedBusinesses.data.businesses.some((b: any) => b.id === b2Id));

    const revokeRes = await jsonReq(
      srv.baseUrl,
      `/users/${viewerId}/revoke-sessions`,
      'POST',
      {},
      adminToken
    );
    assert.equal(revokeRes.status, 200);
    assert.ok(revokeRes.data.revokedCount >= 1);
    const revokedRead = await jsonReq(srv.baseUrl, '/businesses', 'GET', undefined, viewerToken);
    assert.equal(revokedRead.status, 401);

    const selfDeleteErr = await jsonReq(
      srv.baseUrl,
      `/users/${adminUser.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(selfDeleteErr.status, 400);

    const deleteAccRes = await jsonReq(
      srv.baseUrl,
      `/users/${accId}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(deleteAccRes.status, 200);
    assert.equal(deleteAccRes.data.ok, true);

    // Paginated & searchable audit trail
    const auditPage1 = await jsonReq(
      srv.baseUrl,
      '/audit-logs?page=1&pageSize=3',
      'GET',
      undefined,
      adminToken
    );
    assert.equal(auditPage1.status, 200);
    assert.equal(auditPage1.data.page, 1);
    assert.equal(auditPage1.data.pageSize, 3);
    assert.ok(auditPage1.data.logs.length <= 3);
    assert.ok(auditPage1.data.total >= 4);

    const auditFiltered = await jsonReq(
      srv.baseUrl,
      '/audit-logs?page=1&pageSize=10&search=USER_DELETED',
      'GET',
      undefined,
      adminToken
    );
    assert.equal(auditFiltered.status, 200);
    assert.ok(auditFiltered.data.logs.some((l: any) => l.action === 'USER_DELETED'));
  } finally {
    await srv.close();
  }
});

test('Hot SQLite backup, integrity verification, and disaster recovery restore', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bharatledger-backup-test-'));
  const prevDataDir = process.env.DATA_DIR;
  process.env.DATA_DIR = tempRoot;

  const dbPath = path.join(tempRoot, 'live.db');
  const srv = await startTestServer(dbPath);
  try {
    const token = await setupAdmin(srv.baseUrl);
    const settingsRes = await jsonReq(srv.baseUrl, '/settings', 'GET', undefined, token);
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.data.settings.includeKeyInBackup, false);
    const bRes = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Backup Biz',
        legal_name: 'Backup Biz',
        state_code: '27',
        address: 'Thane',
      },
      token
    );
    const bizId = bRes.data.business.id;

    // Create initial client before backup
    await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      { name: 'Client Before Backup', billing_address: 'Thane', state_code: '27' },
      token
    );

    // Create backup
    const backupRes = await jsonReq(srv.baseUrl, '/backups/create', 'POST', {}, token);
    assert.equal(backupRes.status, 201);
    const backupPath = backupRes.data.backup.filePath as string;
    assert.ok(fs.existsSync(backupPath));

    // Mutate live DB after backup
    await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      { name: 'Client After Backup', billing_address: 'Pune', state_code: '27' },
      token
    );
    const clientsBeforeRestore = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'GET',
      undefined,
      token
    );
    assert.equal(clientsBeforeRestore.data.clients.length, 2);

    // Verify backup status and guided pre-restore verification summary
    const statusBefore = await jsonReq(srv.baseUrl, '/backups', 'GET', undefined, token);
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.status.directoryAccessible, true);
    assert.equal(statusBefore.data.status.lastBackup.filePath, backupPath);

    const verifyRes = await jsonReq(
      srv.baseUrl,
      '/backups/verify',
      'POST',
      { filePath: backupPath },
      token
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.verification.valid, true);
    assert.equal(verifyRes.data.verification.integrityOk, true);
    assert.equal(verifyRes.data.verification.backupSummary.clients, 1);
    assert.equal(verifyRes.data.verification.currentSummary.clients, 2);

    // Unavailable backup directory is reported cleanly
    const badPath = path.join(tempRoot, 'blocked-file');
    fs.writeFileSync(badPath, 'not a dir');
    await jsonReq(srv.baseUrl, '/settings', 'PUT', { backupDirectory: badPath }, token);
    const badStatus = await jsonReq(srv.baseUrl, '/backups', 'GET', undefined, token);
    assert.equal(badStatus.status, 200);
    assert.equal(badStatus.data.status.directoryAccessible, false);
    assert.ok(badStatus.data.status.directoryError);

    // Disallowed arbitrary paths outside approved backup directories return 403
    const unapprovedVerify = await jsonReq(
      srv.baseUrl,
      '/backups/verify',
      'POST',
      { filePath: path.join(os.tmpdir(), 'outside-backup.db') },
      token
    );
    assert.equal(unapprovedVerify.status, 403);

    // Non-admin user cannot inspect backup paths or run integrity checks
    const nonAdminRes = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      {
        username: 'backupviewer',
        fullName: 'Backup Viewer',
        password: 'ViewerPassword123!',
        role: 'viewer',
      },
      token
    );
    assert.equal(nonAdminRes.status, 201);
    const viewerToken = await loginAs(srv.baseUrl, 'backupviewer', 'ViewerPassword123!');
    const viewerBackupsRes = await jsonReq(srv.baseUrl, '/backups', 'GET', undefined, viewerToken);
    assert.equal(viewerBackupsRes.status, 403);
    const viewerIntegrityRes = await jsonReq(
      srv.baseUrl,
      '/backups/integrity',
      'GET',
      undefined,
      viewerToken
    );
    assert.equal(viewerIntegrityRes.status, 403);

    // Interactive filesystem browser + open-path endpoints require admin and enforce safety bounds
    const viewerBrowseRes = await jsonReq(
      srv.baseUrl,
      `/backups/fs/browse?mode=directory&path=${encodeURIComponent(tempRoot)}`,
      'GET',
      undefined,
      viewerToken
    );
    assert.equal(viewerBrowseRes.status, 403);

    const mkdirRes = await jsonReq(
      srv.baseUrl,
      '/backups/fs/mkdir',
      'POST',
      { parentPath: tempRoot, folderName: 'CustomPickerFolder' },
      token
    );
    assert.equal(mkdirRes.status, 201);
    const pickerFolder = mkdirRes.data.createdPath as string;
    assert.ok(fs.existsSync(pickerFolder));

    const badMkdirRes = await jsonReq(
      srv.baseUrl,
      '/backups/fs/mkdir',
      'POST',
      { parentPath: tempRoot, folderName: '../escape' },
      token
    );
    assert.equal(badMkdirRes.status, 400);

    const browseRes = await jsonReq(
      srv.baseUrl,
      `/backups/fs/browse?mode=directory&path=${encodeURIComponent(tempRoot)}`,
      'GET',
      undefined,
      token
    );
    assert.equal(browseRes.status, 200);
    assert.ok(
      (browseRes.data.entries as any[]).some(
        (e) => e.name === 'CustomPickerFolder' && e.kind === 'directory'
      )
    );

    const approveDirRes = await jsonReq(
      srv.baseUrl,
      '/backups/fs/approve',
      'POST',
      { kind: 'directory', targetPath: pickerFolder },
      token
    );
    assert.equal(approveDirRes.status, 200);
    const customSnapshotRes = await jsonReq(
      srv.baseUrl,
      '/backups/create',
      'POST',
      { targetDir: pickerFolder },
      token
    );
    assert.equal(customSnapshotRes.status, 201);
    const customSnapshotPath = customSnapshotRes.data.backup.filePath as string;

    const browseFilesRes = await jsonReq(
      srv.baseUrl,
      `/backups/fs/browse?mode=file&path=${encodeURIComponent(pickerFolder)}`,
      'GET',
      undefined,
      token
    );
    assert.equal(browseFilesRes.status, 200);
    assert.ok((browseFilesRes.data.entries as any[]).some((e) => e.kind === 'file'));

    const prevNoSpawn = process.env.LEKHYRA_NO_OS_SPAWN;
    process.env.LEKHYRA_NO_OS_SPAWN = '1';
    try {
      const configuredUncreatedDir = path.join(tempRoot, 'NewlyConfiguredBackups');
      await jsonReq(
        srv.baseUrl,
        '/settings',
        'PUT',
        { backupDirectory: configuredUncreatedDir },
        token
      );
      const openDirRes = await jsonReq(
        srv.baseUrl,
        '/backups/open-path',
        'POST',
        { targetPath: configuredUncreatedDir },
        token
      );
      assert.equal(openDirRes.status, 200);
      assert.equal(fs.existsSync(configuredUncreatedDir), true);

      const openOutsideRes = await jsonReq(
        srv.baseUrl,
        '/backups/open-path',
        'POST',
        { targetPath: os.tmpdir() },
        token
      );
      assert.equal(openOutsideRes.status, 403);

      const viewerOpenRes = await jsonReq(
        srv.baseUrl,
        '/backups/open-path',
        'POST',
        { targetPath: configuredUncreatedDir },
        viewerToken
      );
      assert.equal(viewerOpenRes.status, 403);
      assert.ok(fs.existsSync(customSnapshotPath));
    } finally {
      if (prevNoSpawn !== undefined) process.env.LEKHYRA_NO_OS_SPAWN = prevNoSpawn;
      else delete process.env.LEKHYRA_NO_OS_SPAWN;
      await jsonReq(srv.baseUrl, '/settings', 'PUT', { backupDirectory: badPath }, token);
    }

    // Integrity check caches across repeated calls and refreshes when requested
    const firstIntegrity = await jsonReq(
      srv.baseUrl,
      '/backups/integrity',
      'GET',
      undefined,
      token
    );
    assert.equal(firstIntegrity.status, 200);
    assert.equal(firstIntegrity.data.integrity.ok, true);
    const secondIntegrity = await jsonReq(
      srv.baseUrl,
      '/backups/integrity',
      'GET',
      undefined,
      token
    );
    assert.equal(secondIntegrity.status, 200);
    assert.equal(secondIntegrity.data.integrity.cached, true);
    const forcedIntegrity = await jsonReq(
      srv.baseUrl,
      '/backups/integrity?refresh=1',
      'GET',
      undefined,
      token
    );
    assert.equal(forcedIntegrity.status, 200);
    assert.equal(forcedIntegrity.data.integrity.cached, false);

    // Newer-schema backup file is rejected safely on restore
    const futureBackupPath = path.join(path.dirname(backupPath), 'future-backup.db');
    fs.copyFileSync(backupPath, futureBackupPath);
    const futureProbe = new DatabaseSync(futureBackupPath);
    futureProbe.exec('PRAGMA user_version = 999;');
    futureProbe.close();
    const futureRestoreRes = await jsonReq(
      srv.baseUrl,
      '/backups/restore',
      'POST',
      { filePath: futureBackupPath },
      token
    );
    assert.equal(futureRestoreRes.status, 400);
    assert.equal(futureRestoreRes.data.code, 'SCHEMA_VERSION_TOO_NEW');

    // Restore backup (invalidates existing sessions afterwards)
    const restoreRes = await jsonReq(
      srv.baseUrl,
      '/backups/restore',
      'POST',
      { filePath: backupPath },
      token
    );
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.data.sessionsInvalidated, true);

    const staleSessionRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'GET',
      undefined,
      token
    );
    assert.equal(staleSessionRes.status, 401);

    // Sign in again and verify restored state only has Client Before Backup
    const freshToken = await loginAs(srv.baseUrl, 'admin', 'AdminPassword123!');
    const clientsAfterRestore = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'GET',
      undefined,
      freshToken
    );
    assert.equal(clientsAfterRestore.data.clients.length, 1);
    assert.equal(clientsAfterRestore.data.clients[0].name, 'Client Before Backup');

    const integrityRes = await jsonReq(
      srv.baseUrl,
      '/backups/integrity?refresh=1',
      'GET',
      undefined,
      freshToken
    );
    assert.equal(integrityRes.data.integrity.ok, true);

    // C5: Audit entries recorded AFTER the backup snapshot are carried across restore with intact hash chain
    const auditAfterRestore = await jsonReq(
      srv.baseUrl,
      '/audit-logs?pageSize=100',
      'GET',
      undefined,
      freshToken
    );
    assert.equal(auditAfterRestore.status, 200);
    assert.equal(auditAfterRestore.data.chainStatus.valid, true);
    const auditActions = (auditAfterRestore.data.logs as any[]).map((l) => l.action);
    assert.ok(auditActions.includes('BACKUP_RESTORED'));
    // Pre-restore mutation / failure attempts carried forward cleanly across the restore
    assert.ok(
      auditActions.includes('BACKUP_VERIFY_FAILED') || auditActions.includes('USER_CREATED')
    );

    // C5: Append-only SQLite triggers forbid UPDATE and DELETE on audit_logs
    assert.throws(() => {
      srv.ctx.db.prepare("UPDATE audit_logs SET action = 'TAMPERED' WHERE id = 1").run();
    }, /append-only/i);
    assert.throws(() => {
      srv.ctx.db.prepare('DELETE FROM audit_logs WHERE id = 1').run();
    }, /append-only/i);

    // C5: Audit-log LIKE search escapes % and _ so wildcards do not match everything
    const pctSearch = await jsonReq(
      srv.baseUrl,
      '/audit-logs?search=%25',
      'GET',
      undefined,
      freshToken
    );
    assert.equal(pctSearch.status, 200);
    assert.equal(pctSearch.data.total, 0);
    const underscoreSearch = await jsonReq(
      srv.baseUrl,
      '/audit-logs?search=_&pageSize=100',
      'GET',
      undefined,
      freshToken
    );
    assert.equal(underscoreSearch.status, 200);
    assert.ok(
      (underscoreSearch.data.logs as any[]).every((l) =>
        [l.changed_by, l.action, l.entity_type, l.reason || '', l.new_values_json || '']
          .join(' ')
          .includes('_')
      )
    );
  } finally {
    await srv.close();
    if (prevDataDir !== undefined) process.env.DATA_DIR = prevDataDir;
    else delete process.env.DATA_DIR;
    resetMasterKeyCache();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Seeded defaults use synthetic sample business and client records', () => {
  const db = openDatabase(':memory:');
  seedDemoDataIfEmpty(db);
  const biz = db
    .prepare("SELECT * FROM businesses WHERE name = 'Sample Freelancer Studio'")
    .get() as Record<string, any> | undefined;
  assert.ok(biz, 'Expected Sample Freelancer Studio business');

  const client = db
    .prepare("SELECT * FROM clients WHERE business_id = ? AND name = 'Example Client Pvt Ltd'")
    .get(biz.id) as Record<string, any> | undefined;
  assert.ok(client, 'Expected Example Client Pvt Ltd client');
  assert.equal(
    client.billing_address,
    '100 Example Plaza, Sample Industrial Estate, Thane - 400000'
  );
  assert.equal(client.gstin, '27AAAAA0000A1Z5');
  assert.equal(client.pan, 'AAAAA0000A');
  assert.equal(client.state_code, '27');
  db.close();
});

test('Tenant deletion removes scoped records, blocks deleting last tenant, and promotes fallback default', async () => {
  const srv = await startTestServer(':memory:');
  try {
    const adminToken = await setupAdmin(srv.baseUrl);

    const accCreate = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      {
        username: 'accountant',
        fullName: 'Bookkeeper',
        password: 'AccountantPass123!',
        role: 'accountant',
      },
      adminToken
    );
    assert.equal(accCreate.status, 201);
    const accToken = await loginAs(srv.baseUrl, 'accountant', 'AccountantPass123!');

    // Seed first default business with a client and invoice
    const b1Res = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Primary Tenant',
        legal_name: 'Primary Tenant LLP',
        state_code: '27',
        address: 'Mumbai',
        is_default: true,
      },
      adminToken
    );
    assert.equal(b1Res.status, 201);
    const b1Id = b1Res.data.business.id as number;

    // Non-admin cannot delete a tenant
    const forbiddenRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}`,
      'DELETE',
      { reason: 'Should be forbidden' },
      accToken
    );
    assert.equal(forbiddenRes.status, 403);

    // Cannot delete the last remaining business
    const lastRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}`,
      'DELETE',
      { reason: 'Last business check' },
      adminToken
    );
    assert.equal(lastRes.status, 400);

    // Create a client & invoice inside b1 to verify clean FK cleanup
    const cRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/clients`,
      'POST',
      {
        name: 'Tenant Client',
        billing_address: 'Pune',
        state_code: '27',
      },
      adminToken
    );
    assert.equal(cRes.status, 201);

    const invRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/invoices`,
      'POST',
      {
        clientId: cRes.data.client.id,
        invoiceDate: '2026-04-15',
        items: [
          {
            description: 'Audit Consulting',
            quantityMilli: 1000,
            unitPricePaise: 1000000,
          },
        ],
      },
      adminToken
    );
    assert.equal(invRes.status, 201);

    // Create second business
    const b2Res = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Surviving Tenant',
        legal_name: 'Surviving Tenant Pvt Ltd',
        state_code: '29',
        address: 'Bengaluru',
      },
      adminToken
    );
    assert.equal(b2Res.status, 201);
    const b2Id = b2Res.data.business.id as number;

    // Admin archive requires exact confirmName AND prior export of business records
    const mismatchDelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}`,
      'DELETE',
      { confirmName: 'Wrong Name', reason: 'Mismatch test' },
      adminToken
    );
    assert.equal(mismatchDelRes.status, 400);
    assert.equal(mismatchDelRes.data.code, 'CONFIRM_NAME_MISMATCH');

    const noExportDelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}`,
      'DELETE',
      { confirmName: 'Primary Tenant', reason: 'Missing export check' },
      adminToken
    );
    assert.equal(noExportDelRes.status, 400);
    assert.equal(noExportDelRes.data.code, 'EXPORT_REQUIRED');

    const archiveExportRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/export`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(archiveExportRes.status, 200);
    assert.equal(archiveExportRes.data.format, 'lekhyra-business-archive-v1');
    assert.equal(archiveExportRes.data.business.id, b1Id);
    assert.equal(archiveExportRes.data.invoices.length, 1);

    // Admin soft-deletes/archives the first (default) business
    const delRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}`,
      'DELETE',
      { confirmName: 'Primary Tenant', reason: 'Cleanup test tenant' },
      adminToken
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.deletedBusinessId, b1Id);
    assert.equal(delRes.data.archived, true);

    // Remaining business becomes default, archived business is hidden from active APIs
    const listRes = await jsonReq(srv.baseUrl, '/businesses', 'GET', undefined, adminToken);
    assert.equal(listRes.data.businesses.length, 1);
    assert.equal(listRes.data.businesses[0].id, b2Id);
    assert.equal(listRes.data.businesses[0].is_default, 1);

    const archivedInvGet = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/invoices`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(archivedInvGet.status, 404);

    // Statutory retention: invoices and audit logs for archived business remain preserved in SQLite
    const retainedBizRow = srv.ctx.db
      .prepare('SELECT deleted_at, deleted_by, is_active, is_default FROM businesses WHERE id = ?')
      .get(b1Id) as {
      deleted_at: string | null;
      deleted_by: string | null;
      is_active: number;
      is_default: number;
    };
    assert.ok(retainedBizRow.deleted_at);
    assert.equal(retainedBizRow.deleted_by, 'admin');
    assert.equal(retainedBizRow.is_active, 0);
    assert.equal(retainedBizRow.is_default, 0);

    const retainedInvoices = srv.ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM invoices WHERE business_id = ?')
      .get(b1Id) as { cnt: number };
    assert.equal(retainedInvoices.cnt, 1);

    const retainedAuditRows = srv.ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM audit_logs WHERE business_id = ?')
      .get(b1Id) as { cnt: number };
    assert.ok(retainedAuditRows.cnt >= 2);
  } finally {
    await srv.close();
  }
});

test('First-run setup, password policy, forced password change, opt-in demo load, and master key rotation', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bharatledger-p0-sec-'));
  const prevDataDir = process.env.DATA_DIR;
  process.env.DATA_DIR = tempRoot;
  resetMasterKeyCache();
  const dbPath = path.join(tempRoot, 'sec.db');
  const srv = await startTestServer(dbPath);
  try {
    // 1. Setup status is incomplete and legacy default passwords fail
    const statusBefore = await jsonReq(srv.baseUrl, '/auth/setup-status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.needsSetup, true);
    assert.equal(statusBefore.data.hasBusinesses, false);

    const legacyAdminLogin = await jsonReq(srv.baseUrl, '/auth/login', 'POST', {
      username: 'admin',
      password: 'admin123',
    });
    assert.equal(legacyAdminLogin.status, 401);

    // 2. Short password is rejected on setup
    const weakSetup = await jsonReq(srv.baseUrl, '/auth/setup', 'POST', {
      username: 'admin',
      fullName: 'Owner',
      password: 'short',
      setupCode: srv.setupCode,
    });
    assert.equal(weakSetup.status, 400);

    // 3. Valid setup completes and locks setup endpoint
    const adminToken = await setupAdmin(srv.baseUrl, 'owneradmin', 'StrongAdminPass123!');
    const statusAfter = await jsonReq(srv.baseUrl, '/auth/setup-status');
    assert.equal(statusAfter.data.needsSetup, false);

    const repeatSetup = await jsonReq(srv.baseUrl, '/auth/setup', 'POST', {
      username: 'another',
      fullName: 'Another',
      password: 'StrongAdminPass123!',
    });
    assert.equal(repeatSetup.status, 409);

    // 4. Forced password change workflow
    const tempUserRes = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      {
        username: 'tempuser',
        fullName: 'Temporary User',
        password: 'TempPassword123!',
        role: 'viewer',
        mustChangePassword: true,
      },
      adminToken
    );
    assert.equal(tempUserRes.status, 201);
    assert.equal(tempUserRes.data.user.mustChangePassword, true);

    const tempLogin = await jsonReq(srv.baseUrl, '/auth/login', 'POST', {
      username: 'tempuser',
      password: 'TempPassword123!',
    });
    assert.equal(tempLogin.data.user.mustChangePassword, true);

    const pwUpdate = await jsonReq(
      srv.baseUrl,
      '/auth/change-password',
      'POST',
      { currentPassword: 'TempPassword123!', newPassword: 'RotatedUserPass123!' },
      tempLogin.data.token
    );
    assert.equal(pwUpdate.status, 200);
    assert.equal(pwUpdate.data.user.mustChangePassword, false);

    // 5. Explicit opt-in demo data load works once on empty workspace and blocks once populated
    const demoLoad = await jsonReq(srv.baseUrl, '/demo/load', 'POST', {}, adminToken);
    assert.equal(demoLoad.status, 201);
    const demoLoadAgain = await jsonReq(srv.baseUrl, '/demo/load', 'POST', {}, adminToken);
    assert.equal(demoLoadAgain.status, 400);

    const bizList = await jsonReq(srv.baseUrl, '/businesses', 'GET', undefined, adminToken);
    assert.ok(bizList.data.businesses.length >= 1);
    const bizId = bizList.data.businesses[0].id as number;

    // 6. Bank account creation & master key rotation round-trip
    const bankAdd = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/bank-accounts`,
      'POST',
      {
        account_holder: 'Rotation Check Account',
        bank_name: 'HDFC Bank',
        account_number: '50200099887766',
        ifsc: 'HDFC0000001',
        is_default: true,
      },
      adminToken
    );
    assert.equal(bankAdd.status, 201);
    const bankId = bankAdd.data.bankAccount.id as number;

    const rotateRes = await jsonReq(srv.baseUrl, '/backups/rotate-key', 'POST', {}, adminToken);
    assert.equal(rotateRes.status, 200);
    assert.ok(rotateRes.data.rotatedAccounts >= 1);

    // Confirm signing key creation & rotation round-trip cleanly
    const cRes2 = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      { name: 'Signed Client', billing_address: 'Mumbai', state_code: '27' },
      adminToken
    );
    assert.equal(cRes2.status, 201);
    const invSignedCreate = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-15',
        digitallySign: true,
        items: [{ description: 'Advisory', quantityMilli: 1000, unitPricePaise: 500000 }],
      },
      adminToken
    );
    assert.equal(invSignedCreate.status, 201);
    assert.equal(invSignedCreate.data.invoice.digitally_signed, 1);

    // Rotate key AFTER business already has encrypted signing private key
    const rotateRes2 = await jsonReq(srv.baseUrl, '/backups/rotate-key', 'POST', {}, adminToken);
    assert.equal(rotateRes2.status, 200);

    // Sign a second invoice using the re-encrypted signing key
    const invSecond = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-16',
        digitallySign: true,
        items: [{ description: 'Retainer', quantityMilli: 1000, unitPricePaise: 600000 }],
      },
      adminToken
    );
    assert.equal(invSecond.status, 201);
    assert.equal(invSecond.data.invoice.digitally_signed, 1);

    const revealAfterRotate = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/bank-accounts/${bankId}/reveal`,
      'POST',
      { reason: 'Verify rotation round-trip' },
      adminToken
    );
    assert.equal(revealAfterRotate.status, 200);
    assert.equal(revealAfterRotate.data.accountNumber, '50200099887766');

    // Regression: lowering next_invoice_seq behind existing invoices skips collisions on auto-generation
    const resetSeqRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}`,
      'PUT',
      { next_invoice_seq: 1 },
      adminToken
    );
    assert.equal(resetSeqRes.status, 200);

    const invAutoAdvance = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-17',
        items: [{ description: 'Advisory Follow-up', quantityMilli: 1000, unitPricePaise: 400000 }],
      },
      adminToken
    );
    assert.equal(invAutoAdvance.status, 201);
    const createdNumber = invAutoAdvance.data.invoice.invoice_number as string;
    assert.ok(
      createdNumber.endsWith('-0003'),
      `Expected collision skip to -0003, got ${createdNumber}`
    );

    // Duplicate manual invoice number returns 409 Conflict instead of raw SQLite UNIQUE error
    const dupManualRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-18',
        invoiceNumber: createdNumber,
        items: [{ description: 'Duplicate Test', quantityMilli: 1000, unitPricePaise: 100000 }],
      },
      adminToken
    );
    assert.equal(dupManualRes.status, 409);

    // Revise an open invoice (creates Rev 1, updates GST/TDS/PDF, re-signs, preserves history)
    const targetInvId = invAutoAdvance.data.invoice.id as number;
    const rev1Res = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}`,
      'PUT',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-17',
        revisionReason: 'Added extended sprint scope',
        digitallySign: true,
        items: [
          { description: 'Advisory & Sprint Scope', quantityMilli: 2000, unitPricePaise: 500000 },
        ],
      },
      adminToken
    );
    assert.equal(rev1Res.status, 200);
    assert.equal(rev1Res.data.invoice.revision_number, 1);
    assert.equal(rev1Res.data.invoice.digitally_signed, 1);
    assert.equal(rev1Res.data.invoice.last_revision_reason, 'Added extended sprint scope');

    // Detail GET includes Rev 0 (Original) + Rev 1 and valid cryptographic verification
    const detailRev1 = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(detailRev1.status, 200);
    assert.equal(detailRev1.data.revisions.length, 2);
    assert.equal(detailRev1.data.revisions[0].revision_number, 1);
    assert.equal(detailRev1.data.revisions[1].revision_number, 0);
    assert.equal(detailRev1.data.signatureVerification.valid, true);

    // PDF includes Rev 1 label
    const revPdfRes = await fetch(
      `${srv.baseUrl}/businesses/${bizId}/invoices/${targetInvId}/pdf`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(revPdfRes.status, 200);
    const revPdfBuf = Buffer.from(await revPdfRes.arrayBuffer());
    assert.ok(extractPdfStreamText(revPdfBuf).includes('Rev 1'));

    // Modifying again without digitallySign clears old signature and increments to Rev 2
    const rev2Res = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}`,
      'PUT',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-17',
        revisionReason: 'Adjusted quantity',
        digitallySign: false,
        items: [
          { description: 'Advisory & Sprint Scope', quantityMilli: 1500, unitPricePaise: 500000 },
        ],
      },
      adminToken
    );
    assert.equal(rev2Res.status, 200);
    assert.equal(rev2Res.data.invoice.revision_number, 2);
    assert.equal(rev2Res.data.invoice.digitally_signed, 0);

    // Partial payment guard: cannot revise below cash received
    const partPayRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}/payments`,
      'POST',
      {
        paymentDate: '2026-08-19',
        amountPaise: 300000,
        paymentMode: 'NEFT',
        referenceNumber: 'UTR-PART-PDF-01',
      },
      adminToken
    );
    assert.equal(partPayRes.status, 201);

    const belowPaidRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}`,
      'PUT',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-17',
        revisionReason: 'Attempt below paid amount',
        items: [{ description: 'Small fee', quantityMilli: 1000, unitPricePaise: 100000 }],
      },
      adminToken
    );
    assert.equal(belowPaidRes.status, 400);

    // Overpayment guard rejects payment exceeding remaining balance
    const overPayRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}/payments`,
      'POST',
      { paymentDate: '2026-08-20', amountPaise: 99999999, paymentMode: 'NEFT' },
      adminToken
    );
    assert.equal(overPayRes.status, 400);
    assert.equal(overPayRes.data.code, 'OVERPAYMENT_NOT_ALLOWED');

    // GST Rule 46(b) rejects manual numbers > 16 chars or invalid characters & prefix overflow
    const badRule46Num = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-20',
        invoiceNumber: 'INV-2026-27-TOO-LONG-99',
        items: [{ description: 'Test', quantityMilli: 1000, unitPricePaise: 100000 }],
      },
      adminToken
    );
    assert.equal(badRule46Num.status, 400);
    assert.equal(badRule46Num.data.code, 'VALIDATION_ERROR');

    const badPrefixBiz = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}`,
      'PUT',
      { invoice_prefix: 'VERYLONGPFX' },
      adminToken
    );
    assert.equal(badPrefixBiz.status, 400);

    // Chronological date warning surfaces when invoiceDate precedes latest issued invoice
    const earlierDateInv = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-01',
        items: [
          { description: 'Backdated Warning Check', quantityMilli: 1000, unitPricePaise: 100000 },
        ],
      },
      adminToken
    );
    assert.equal(earlierDateInv.status, 201);
    assert.ok(
      Array.isArray(earlierDateInv.data.warnings) && earlierDateInv.data.warnings.length > 0
    );

    const partPdfResp = await fetch(
      `${srv.baseUrl}/businesses/${bizId}/invoices/${targetInvId}/pdf`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(partPdfResp.status, 200);
    const partPdfText = extractPdfStreamText(Buffer.from(await partPdfResp.arrayBuffer()));
    assert.ok(partPdfText.includes('PAYMENT RECEIPTS LOG'));
    assert.ok(partPdfText.includes('UTR-PART-PDF-01'));
    assert.ok(partPdfText.includes('NEFT'));

    // Fully paid invoice PDF logs receipts and omits "SCAN TO PAY VIA UPI"
    const paidInvId = earlierDateInv.data.invoice.id as number;
    const paidPayRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${paidInvId}/payments`,
      'POST',
      {
        paymentDate: '2026-08-21',
        amountPaise: earlierDateInv.data.invoice.remaining_balance_paise,
        paymentMode: 'UPI',
        referenceNumber: 'UPI-FULL-PDF-99',
        notes: 'Final settlement',
      },
      adminToken
    );
    assert.equal(paidPayRes.status, 201);
    assert.equal(paidPayRes.data.invoice.status, 'PAID');
    const paidPdfResp = await fetch(
      `${srv.baseUrl}/businesses/${bizId}/invoices/${paidInvId}/pdf`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(paidPdfResp.status, 200);
    const paidPdfText = extractPdfStreamText(Buffer.from(await paidPdfResp.arrayBuffer()));
    assert.ok(paidPdfText.includes('PAYMENT RECEIPTS LOG'));
    assert.ok(paidPdfText.includes('UPI-FULL-PDF-99'));
    assert.ok(paidPdfText.includes('Paid in Full'));
    assert.equal(paidPdfText.includes('SCAN TO PAY VIA UPI'), false);

    // Cancel blocked while active partial payment exists, allowed after reversing payment
    const blockedCancelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}/cancel`,
      'PUT',
      { reason: 'Cancel before reversal' },
      adminToken
    );
    assert.equal(blockedCancelRes.status, 409);

    const reversePayRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}/payments/${partPayRes.data.payment.id}/reverse`,
      'POST',
      { reason: 'Refunded client before cancellation' },
      adminToken
    );
    assert.equal(reversePayRes.status, 200);
    assert.equal(reversePayRes.data.payment.is_reversed, 1);
    assert.equal(reversePayRes.data.invoice.status, 'ISSUED');
    assert.equal(reversePayRes.data.invoice.actual_cash_received_paise, 0);

    // Reversed payment should no longer show as a received payment on the invoice PDF
    const postRevPdfResp = await fetch(
      `${srv.baseUrl}/businesses/${bizId}/invoices/${targetInvId}/pdf`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(postRevPdfResp.status, 200);
    const postRevPdfText = extractPdfStreamText(Buffer.from(await postRevPdfResp.arrayBuffer()));
    assert.equal(postRevPdfText.includes('PAYMENT RECEIPTS LOG'), false);

    // Cancellation reason validation rejects short reason
    const shortCancelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}/cancel`,
      'PUT',
      { reason: 'no' },
      adminToken
    );
    assert.equal(shortCancelRes.status, 400);

    // Cancelled invoice succeeds now, cannot be cancelled twice or modified (409 Conflict)
    const cancelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}/cancel`,
      'PUT',
      { reason: 'Cancel for test' },
      adminToken
    );
    assert.equal(cancelRes.status, 200);

    const doubleCancelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}/cancel`,
      'PUT',
      { reason: 'Double cancel attempt' },
      adminToken
    );
    assert.equal(doubleCancelRes.status, 409);

    const cancelledModifyRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${targetInvId}`,
      'PUT',
      {
        clientId: cRes2.data.client.id,
        invoiceDate: '2026-08-17',
        revisionReason: 'Should fail',
        items: [{ description: 'Blocked edit', quantityMilli: 1000, unitPricePaise: 400000 }],
      },
      adminToken
    );
    assert.equal(cancelledModifyRes.status, 409);

    // WebAuthn / Biometric Passkey API & fail-closed challenge checks
    const webauthnStatusEmpty = await jsonReq(srv.baseUrl, '/auth/webauthn/status');
    assert.equal(webauthnStatusEmpty.status, 200);
    assert.equal(webauthnStatusEmpty.data.enrolledCount, 0);

    const noPasskeyLoginOpt = await jsonReq(
      srv.baseUrl,
      '/auth/webauthn/login/options',
      'POST',
      {}
    );
    assert.equal(noPasskeyLoginOpt.status, 400);

    const regOptRes = await jsonReq(
      srv.baseUrl,
      '/auth/webauthn/register/options',
      'POST',
      {},
      adminToken
    );
    assert.equal(regOptRes.status, 200);
    assert.ok(regOptRes.data.challengeId);
    assert.equal(
      regOptRes.data.options.authenticatorSelection?.authenticatorAttachment,
      'platform'
    );
    assert.equal(regOptRes.data.options.authenticatorSelection?.userVerification, 'required');
    // C7: Server pins rpID to 'localhost' rather than client IP or untrusted Origin
    assert.equal(regOptRes.data.options.rp?.id, 'localhost');
    const regChRow = srv.ctx.db
      .prepare('SELECT rp_id, origin FROM webauthn_challenges WHERE id = ?')
      .get(regOptRes.data.challengeId) as { rp_id: string; origin: string };
    assert.equal(regChRow.rp_id, 'localhost');
    assert.match(regChRow.origin, /^http:\/\/localhost:\d+$/);

    // Invalid registration verify fails closed
    const badRegVerify = await jsonReq(
      srv.baseUrl,
      '/auth/webauthn/register/verify',
      'POST',
      { challengeId: regOptRes.data.challengeId, response: { id: 'bad' } },
      adminToken
    );
    assert.equal(badRegVerify.status, 400);

    // Enrolled passkey shows in status, login options, and can be listed + deleted
    const adminRow = srv.ctx.db
      .prepare("SELECT id FROM users WHERE username = 'owneradmin'")
      .get() as { id: number };
    srv.ctx.db
      .prepare(
        `INSERT INTO webauthn_credentials (id, user_id, public_key_b64, counter, transports_json, device_name)
         VALUES ('cred-test-1', ?, 'dGVzdA==', 0, '["internal"]', 'Test Fingerprint')`
      )
      .run(adminRow.id);

    const webauthnStatusOne = await jsonReq(
      srv.baseUrl,
      '/auth/webauthn/status?username=owneradmin'
    );
    assert.equal(webauthnStatusOne.data.enrolledCount, 1);
    assert.equal(webauthnStatusOne.data.hasUserPasskeys, true);

    const loginOptRes = await jsonReq(srv.baseUrl, '/auth/webauthn/login/options', 'POST', {
      username: 'owneradmin',
    });
    assert.equal(loginOptRes.status, 200);
    assert.equal(loginOptRes.data.options.allowCredentials.length, 1);
    assert.equal(loginOptRes.data.options.allowCredentials[0].id, 'cred-test-1');

    const badLoginVerify = await jsonReq(srv.baseUrl, '/auth/webauthn/login/verify', 'POST', {
      challengeId: loginOptRes.data.challengeId,
      response: { id: 'cred-test-1' },
    });
    assert.equal(badLoginVerify.status, 401);

    const credsListRes = await jsonReq(
      srv.baseUrl,
      '/auth/webauthn/credentials',
      'GET',
      undefined,
      adminToken
    );
    assert.equal(credsListRes.data.credentials.length, 1);

    // Uniform status & login/options do not leak whether a specific username has passkeys
    const webauthnStatusUnknown = await jsonReq(
      srv.baseUrl,
      '/auth/webauthn/status?username=no_such_user_xyz'
    );
    assert.equal(webauthnStatusUnknown.status, 200);
    assert.equal(webauthnStatusUnknown.data.enrolledCount, 1);
    assert.equal(webauthnStatusUnknown.data.hasUserPasskeys, true);

    const unknownLoginOptRes = await jsonReq(srv.baseUrl, '/auth/webauthn/login/options', 'POST', {
      username: 'no_such_user_xyz',
    });
    assert.equal(unknownLoginOptRes.status, 200);
    assert.equal(unknownLoginOptRes.data.options.allowCredentials.length, 1);
    assert.notEqual(unknownLoginOptRes.data.options.allowCredentials[0].id, 'cred-test-1');

    const delCredRes = await jsonReq(
      srv.baseUrl,
      '/auth/webauthn/credentials/cred-test-1',
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delCredRes.status, 200);

    // S4: Oversized login inputs rejected with 400 and unauthenticated passkey endpoints rate-limited
    const giantLoginRes = await jsonReq(srv.baseUrl, '/auth/login', 'POST', {
      username: 'u'.repeat(120),
      password: 'Password123!',
    });
    assert.equal(giantLoginRes.status, 400);
    assert.equal(giantLoginRes.data.code, 'VALIDATION_ERROR');

    let hitPasskeyRateLimit = false;
    for (let i = 0; i < 25; i++) {
      const r = await jsonReq(srv.baseUrl, '/auth/webauthn/login/options', 'POST', {});
      if (r.status === 429) {
        assert.equal(r.data.code, 'WEBAUTHN_RATE_LIMITED');
        hitPasskeyRateLimit = true;
        break;
      }
    }
    assert.equal(hitPasskeyRateLimit, true);

    // Pre-baked release update check tests (auth required + 404/offline/up_to_date/update_available)
    const unauthUpdateRes = await jsonReq(srv.baseUrl, '/updates/check');
    assert.equal(unauthUpdateRes.status, 401);

    assert.equal(compareSemver('1.0.1', '1.0.0'), 1);
    assert.equal(compareSemver('1.10.0', '1.2.0'), 1);
    assert.equal(compareSemver('v1.0.0', '1.0.0'), 0);
    assert.equal(compareSemver('1.0.0', '1.0.2'), -1);

    const noRelRes = await checkLatestRelease(
      (async () => new Response('Not Found', { status: 404 })) as typeof fetch,
      '1.0.0'
    );
    assert.equal(noRelRes.status, 'no_releases_yet');

    const offlineRes = await checkLatestRelease(
      (async () => {
        throw new Error('ENOTFOUND');
      }) as typeof fetch,
      '1.0.0'
    );
    assert.equal(offlineRes.status, 'offline');

    const upToDateRes = await checkLatestRelease(
      (async () =>
        new Response(JSON.stringify({ tag_name: 'v1.0.0', html_url: 'https://example.com/r' }), {
          status: 200,
        })) as typeof fetch,
      '1.0.0'
    );
    assert.equal(upToDateRes.status, 'up_to_date');

    const availRes = await checkLatestRelease(
      (async () =>
        new Response(
          JSON.stringify({
            tag_name: 'v1.1.0',
            name: 'Lekhyra v1.1.0',
            body: 'New features',
            html_url: 'https://example.com/v1.1.0',
            assets: [
              {
                name: 'Lekhyra Setup 1.1.0.exe',
                browser_download_url: 'https://example.com/setup.exe',
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
      '1.0.0'
    );
    assert.equal(availRes.status, 'update_available');
    assert.equal(availRes.latestVersion, '1.1.0');
    assert.equal(availRes.downloadUrl, 'https://example.com/setup.exe');

    // Client edit, deactivate, linked delete rejection (409), and unused delete (200)
    const editClientRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients/${cRes2.data.client.id}`,
      'PUT',
      { name: 'Updated Client Name', phone: '+91 9800000000', is_active: false },
      adminToken
    );
    assert.equal(editClientRes.status, 200);
    assert.equal(editClientRes.data.client.name, 'Updated Client Name');
    assert.equal(editClientRes.data.client.is_active, 0);

    const linkedDelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients/${cRes2.data.client.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(linkedDelRes.status, 409);

    const unusedClientRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      {
        name: 'Temp Unused Client',
        billing_address: 'Pune',
        state_code: '27',
        gst_treatment: 'UNREGISTERED',
      },
      adminToken
    );
    assert.equal(unusedClientRes.status, 201);
    const unusedDelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients/${unusedClientRes.data.client.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(unusedDelRes.status, 200);

    // Bank account edit (preserving existing encrypted number if omitted) + linked/unused delete
    const editBankRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/bank-accounts/${bankId}`,
      'PUT',
      { branch: 'MG Road Branch', upi_id: 'updated@hdfcbank', is_active: true },
      adminToken
    );
    assert.equal(editBankRes.status, 200);
    assert.equal(editBankRes.data.bankAccount.branch, 'MG Road Branch');
    assert.equal(editBankRes.data.bankAccount.upi_id, 'updated@hdfcbank');

    const linkedBankDelRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/bank-accounts/${bankId}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(linkedBankDelRes.status, 409);

    const extraBankRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/bank-accounts`,
      'POST',
      {
        account_holder: 'Owner',
        bank_name: 'Temp ICICI',
        account_number: '112233445566',
        ifsc: 'ICIC0000100',
      },
      adminToken
    );
    assert.equal(extraBankRes.status, 201);
    const delExtraBankRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/bank-accounts/${extraBankRes.data.bankAccount.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delExtraBankRes.status, 200);

    // Enable paired key backup so monthly archive folders include Lekhyra-Keys/master.key.bak
    const enableKeyRes = await jsonReq(
      srv.baseUrl,
      '/settings',
      'PUT',
      { includeKeyInBackup: true },
      adminToken
    );
    assert.equal(enableKeyRes.status, 200);
    assert.equal(enableKeyRes.data.settings.includeKeyInBackup, true);

    // Monthly backup archiving: create snapshot in archive/YYYY-MM, verify & list, and move prior-month backups
    const badArchiveRes = await jsonReq(
      srv.baseUrl,
      '/backups/archive',
      'POST',
      { mode: 'create_snapshot', month: '2026-13' },
      adminToken
    );
    assert.equal(badArchiveRes.status, 400);

    const createArchRes = await jsonReq(
      srv.baseUrl,
      '/backups/archive',
      'POST',
      { mode: 'create_snapshot', month: '2026-10' },
      adminToken
    );
    assert.equal(createArchRes.status, 201);
    assert.equal(createArchRes.data.archivedCount, 1);
    assert.equal(createArchRes.data.createdSnapshot.isArchived, true);
    assert.equal(createArchRes.data.createdSnapshot.monthKey, '2026-10');

    // Create a root backup with a simulated prior-month mtime and archive previous months
    const oldRootBackup = path.join(tempRoot, 'backups', 'manual-lekhyra-2026-09-15.db');
    fs.copyFileSync(createArchRes.data.createdSnapshot.filePath, oldRootBackup);
    const septDate = new Date('2026-09-15T10:00:00Z');
    fs.utimesSync(oldRootBackup, septDate, septDate);

    const moveOlderRes = await jsonReq(
      srv.baseUrl,
      '/backups/archive',
      'POST',
      { mode: 'move_older_months' },
      adminToken
    );
    assert.equal(moveOlderRes.status, 200);
    assert.ok(moveOlderRes.data.archivedCount >= 1);
    assert.ok(moveOlderRes.data.monthKeys.includes('2026-09'));
    assert.equal(fs.existsSync(oldRootBackup), false);

    const listBackupsRes = await jsonReq(srv.baseUrl, '/backups', 'GET', undefined, adminToken);
    assert.equal(listBackupsRes.status, 200);
    const archivedSept = (listBackupsRes.data.backups as any[]).find(
      (b) => b.monthKey === '2026-09' && b.isArchived === true
    );
    assert.ok(archivedSept, 'Moved September backup should appear under archive/2026-09');

    const verifyArchRes = await jsonReq(
      srv.baseUrl,
      '/backups/verify',
      'POST',
      { filePath: archivedSept.filePath },
      adminToken
    );
    assert.equal(verifyArchRes.status, 200);
    assert.equal(verifyArchRes.data.verification.valid, true);
    assert.equal(verifyArchRes.data.verification.hasPairedKey, true);
  } finally {
    await srv.close();
    if (prevDataDir !== undefined) process.env.DATA_DIR = prevDataDir;
    else delete process.env.DATA_DIR;
    resetMasterKeyCache();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Client multi-contacts, internal notes, and tags persist and sync primary contact (F23)', async () => {
  const srv = await startTestServer();
  try {
    const adminToken = await setupAdmin(srv.baseUrl);
    const bizRes = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'F23 Studio',
        legal_name: 'F23 Studio LLP',
        state_code: '27',
        address: 'Pune, Maharashtra',
      },
      adminToken
    );
    assert.equal(bizRes.status, 201);
    const bizId = bizRes.data.business.id;

    const createRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      {
        name: 'Zenith Labs',
        billing_address: 'Bandra, Mumbai',
        state_code: '27',
        gst_treatment: 'REGISTERED',
        gstin: '27AAACZ1234A1Z5',
        notes: 'Net-30 billing cycle; CC finance head',
        tags: ['Retainer', 'Enterprise', 'retainer'],
        contacts: [
          {
            name: 'Priya Sharma',
            role_title: 'Accounts Payable',
            email: 'ap@zenithlabs.in',
            phone: '+91 98200 11111',
            is_primary: true,
          },
          {
            name: 'Rohan Mehta',
            role_title: 'CTO',
            email: 'rohan@zenithlabs.in',
            phone: null,
            is_primary: false,
          },
        ],
      },
      adminToken
    );
    assert.equal(createRes.status, 201);
    const created = createRes.data.client;
    assert.equal(created.notes, 'Net-30 billing cycle; CC finance head');
    assert.deepEqual(created.tags, ['Retainer', 'Enterprise']);
    assert.equal(created.contacts.length, 2);
    assert.equal(created.email, 'ap@zenithlabs.in');
    assert.equal(created.phone, '+91 98200 11111');

    const listRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.clients[0].contacts.length, 2);
    assert.deepEqual(listRes.data.clients[0].tags, ['Retainer', 'Enterprise']);

    const updateRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients/${created.id}`,
      'PUT',
      {
        name: 'Zenith Labs',
        billing_address: 'Bandra, Mumbai',
        state_code: '27',
        gst_treatment: 'REGISTERED',
        gstin: '27AAACZ1234A1Z5',
        email: 'billing@zenithlabs.in',
        notes: 'Updated contract note',
        tags: ['VIP'],
        contacts: [
          {
            name: 'Rohan Mehta',
            role_title: 'Sponsor',
            email: 'rohan@zenithlabs.in',
            is_primary: true,
          },
        ],
        is_active: true,
      },
      adminToken
    );
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.data.client.notes, 'Updated contract note');
    assert.deepEqual(updateRes.data.client.tags, ['VIP']);
    assert.equal(updateRes.data.client.contacts.length, 1);
    assert.equal(updateRes.data.client.contacts[0].name, 'Rohan Mehta');
    assert.equal(updateRes.data.client.contacts[0].is_primary, true);
  } finally {
    await srv.close();
  }
});

test('Quick PIN setup/removal, rate-limited unlock, and autoLockMinutes settings (F24)', async () => {
  const srv = await startTestServer();
  try {
    const adminToken = await setupAdmin(srv.baseUrl, 'admin', 'AdminPassword123!');

    const initialSess = await jsonReq(srv.baseUrl, '/auth/session', 'GET', undefined, adminToken);
    assert.equal(initialSess.status, 200);
    assert.equal(initialSess.data.user.hasPin, false);

    // Reject weak/non-numeric PIN and wrong password
    const badPin = await jsonReq(
      srv.baseUrl,
      '/auth/pin',
      'POST',
      { currentPassword: 'AdminPassword123!', pin: '12' },
      adminToken
    );
    assert.equal(badPin.status, 400);

    const wrongPwd = await jsonReq(
      srv.baseUrl,
      '/auth/pin',
      'POST',
      { currentPassword: 'WrongPassword99!', pin: '4829' },
      adminToken
    );
    assert.equal(wrongPwd.status, 400);

    // Set Quick PIN & autoLockMinutes
    const setPinRes = await jsonReq(
      srv.baseUrl,
      '/auth/pin',
      'POST',
      { currentPassword: 'AdminPassword123!', pin: '4829' },
      adminToken
    );
    assert.equal(setPinRes.status, 200);
    assert.equal(setPinRes.data.user.hasPin, true);

    const settingsRes = await jsonReq(
      srv.baseUrl,
      '/settings',
      'PUT',
      { autoLockMinutes: 15 },
      adminToken
    );
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.data.settings.autoLockMinutes, 15);

    const getSettingsRes = await jsonReq(srv.baseUrl, '/settings', 'GET', undefined, adminToken);
    assert.equal(getSettingsRes.status, 200);
    assert.equal(getSettingsRes.data.settings.autoLockMinutes, 15);

    // Unlock using PIN and password
    const pinUnlock = await jsonReq(
      srv.baseUrl,
      '/auth/unlock',
      'POST',
      { pin: '4829' },
      adminToken
    );
    assert.equal(pinUnlock.status, 200);
    assert.equal(pinUnlock.data.user.hasPin, true);

    const pwdUnlock = await jsonReq(
      srv.baseUrl,
      '/auth/unlock',
      'POST',
      { password: 'AdminPassword123!' },
      adminToken
    );
    assert.equal(pwdUnlock.status, 200);

    // Remove Quick PIN
    const clearPinRes = await jsonReq(
      srv.baseUrl,
      '/auth/pin',
      'DELETE',
      { currentPassword: 'AdminPassword123!' },
      adminToken
    );
    assert.equal(clearPinRes.status, 200);
    assert.equal(clearPinRes.data.user.hasPin, false);

    // Re-set PIN and verify repeated bad PIN triggers rate limit (429)
    const resetPinRes = await jsonReq(
      srv.baseUrl,
      '/auth/pin',
      'POST',
      { currentPassword: 'AdminPassword123!', pin: '7391' },
      adminToken
    );
    assert.equal(resetPinRes.status, 200);

    let saw429 = false;
    for (let i = 0; i < 8; i++) {
      const failRes = await jsonReq(
        srv.baseUrl,
        '/auth/unlock',
        'POST',
        { pin: '0000' },
        adminToken
      );
      if (failRes.status === 429) {
        saw429 = true;
        break;
      }
      assert.equal(failRes.status, 401);
    }
    assert.equal(saw429, true, 'Repeated wrong PIN unlock attempts should return 429');
  } finally {
    await srv.close();
  }
});

test('Quotes/Proformas convert to invoices, stay out of GST ledgers, and generate PDFs (F3)', async () => {
  const srv = await startTestServer();
  try {
    const adminToken = await setupAdmin(srv.baseUrl);
    const bizRes = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Quote Atelier',
        legal_name: 'Quote Atelier LLP',
        state_code: '27',
        address: 'Pune, Maharashtra',
      },
      adminToken
    );
    const bizId = bizRes.data.business.id;
    const clientRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      {
        name: 'Apollo Ventures',
        billing_address: 'Mumbai',
        state_code: '27',
        gst_treatment: 'REGISTERED',
        gstin: '27AAACA9999A1Z5',
      },
      adminToken
    );
    const clientId = clientRes.data.client.id;

    // Create a Proforma Invoice
    const createQuoteRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/quotes`,
      'POST',
      {
        clientId,
        quoteType: 'PROFORMA',
        invoiceDate: '2026-07-01',
        validUntil: '2026-07-31',
        discountType: 'NONE',
        discountValue: 0,
        items: [
          {
            itemKind: 'SERVICE',
            description: 'Discovery Workshop',
            sacCode: '998314',
            quantityMilli: 1000,
            unitPricePaise: 5000000,
          },
        ],
        notes: 'Valid for 30 days',
      },
      adminToken
    );
    assert.equal(createQuoteRes.status, 201);
    const quote = createQuoteRes.data.quote;
    assert.ok(quote.quote_number.startsWith('PI-'));
    assert.equal(quote.status, 'DRAFT');
    assert.ok(quote.gross_amount_paise > 5000000);

    // Ensure non-tax proforma does not create invoices in ledger
    const invBefore = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(invBefore.data.invoices.length, 0);

    // Fetch Proforma PDF
    const quotePdfRes = await fetch(`${srv.baseUrl}/businesses/${bizId}/quotes/${quote.id}/pdf`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(quotePdfRes.status, 200);
    const quotePdfBuf = Buffer.from(await quotePdfRes.arrayBuffer());
    assert.equal(quotePdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');

    // Update quote status SENT -> ACCEPTED and convert to ISSUED invoice
    const sentRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/quotes/${quote.id}/status`,
      'PUT',
      { status: 'ACCEPTED' },
      adminToken
    );
    assert.equal(sentRes.status, 200);
    assert.equal(sentRes.data.quote.status, 'ACCEPTED');

    const convertRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/quotes/${quote.id}/convert`,
      'POST',
      { status: 'ISSUED', invoiceDate: '2026-07-08' },
      adminToken
    );
    assert.equal(convertRes.status, 201);
    assert.equal(convertRes.data.quote.status, 'CONVERTED');
    assert.equal(convertRes.data.quote.converted_invoice_id, convertRes.data.invoice.id);
    assert.equal(convertRes.data.invoice.status, 'ISSUED');

    // Second convert must be rejected (409)
    const doubleConvertRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/quotes/${quote.id}/convert`,
      'POST',
      { status: 'DRAFT' },
      adminToken
    );
    assert.equal(doubleConvertRes.status, 409);

    // Deleting converted quote is blocked
    const delConvertedRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/quotes/${quote.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delConvertedRes.status, 400);
  } finally {
    await srv.close();
  }
});

test('Recurring schedules generate non-duplicate draft invoices when due and payment receipts render PDFs (F2, F11)', async () => {
  const srv = await startTestServer();
  try {
    const adminToken = await setupAdmin(srv.baseUrl);
    const bizRes = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Retainer Desk',
        legal_name: 'Retainer Desk Pvt Ltd',
        state_code: '27',
        address: 'Mumbai',
      },
      adminToken
    );
    const bizId = bizRes.data.business.id;
    const clientRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      {
        name: 'Nimbus Soft',
        billing_address: 'Pune',
        state_code: '27',
        gst_treatment: 'UNREGISTERED',
      },
      adminToken
    );
    const clientId = clientRes.data.client.id;

    // F2: Create monthly recurring schedule starting 2026-04-01
    const schedRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/recurring-invoices`,
      'POST',
      {
        clientId,
        title: 'Monthly Retainer - Nimbus',
        frequency: 'MONTHLY',
        startDate: '2026-04-01',
        dueDays: 10,
        autoIssue: false,
        discountType: 'NONE',
        discountValue: 0,
        items: [
          {
            itemKind: 'SERVICE',
            description: 'Monthly Advisory Retainer',
            sacCode: '998311',
            quantityMilli: 1000,
            unitPricePaise: 2500000,
          },
        ],
      },
      adminToken
    );
    assert.equal(schedRes.status, 201);
    const schedId = schedRes.data.recurring.id;

    // Simulate opening the app on 2026-05-12 -> creates 2 drafts (2026-04-01 & 2026-05-01)
    const run1 = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/recurring-invoices/run-due`,
      'POST',
      { referenceDate: '2026-05-12' },
      adminToken
    );
    assert.equal(run1.status, 200);
    assert.equal(run1.data.count, 2);

    // Re-running on same reference date creates 0 duplicates
    const run2 = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/recurring-invoices/run-due`,
      'POST',
      { referenceDate: '2026-05-12' },
      adminToken
    );
    assert.equal(run2.status, 200);
    assert.equal(run2.data.count, 0);

    // Verify schedules list shows advanced next_run_date = 2026-06-01
    const listSched = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/recurring-invoices`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(listSched.data.recurringInvoices[0].next_run_date, '2026-06-01');

    // Pause schedule and verify future run creates nothing
    await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/recurring-invoices/${schedId}`,
      'PUT',
      { isActive: false },
      adminToken
    );
    const runPaused = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/recurring-invoices/run-due`,
      'POST',
      { referenceDate: '2026-06-15' },
      adminToken
    );
    assert.equal(runPaused.data.count, 0);

    // F11: Create issued invoice, record payment, download receipt PDF
    const invCreate = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId,
        invoiceDate: '2026-05-15',
        status: 'ISSUED',
        discountType: 'NONE',
        discountValue: 0,
        items: [
          {
            itemKind: 'SERVICE',
            description: 'Sprint Delivery',
            quantityMilli: 1000,
            unitPricePaise: 3000000,
          },
        ],
      },
      adminToken
    );
    assert.equal(invCreate.status, 201);
    const invId = invCreate.data.invoice.id;

    const payRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${invId}/payments`,
      'POST',
      {
        paymentDate: '2026-05-20',
        amountPaise: 1500000,
        paymentMode: 'NEFT',
        referenceNumber: 'UTR99887766',
      },
      adminToken
    );
    assert.equal(payRes.status, 201);
    const paymentId = payRes.data.payment.id;

    const receiptPdfRes = await fetch(
      `${srv.baseUrl}/businesses/${bizId}/invoices/${invId}/payments/${paymentId}/receipt.pdf`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(receiptPdfRes.status, 200);
    assert.equal(receiptPdfRes.headers.get('content-type'), 'application/pdf');
    const receiptPdfBuf = Buffer.from(await receiptPdfRes.arrayBuffer());
    assert.equal(receiptPdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');
  } finally {
    await srv.close();
  }
});

test('Dashboard summary aggregates period totals, credit notes, drafts, overdue, TDS, and rejects invalid dates', async () => {
  const srv = await startTestServer();
  try {
    const adminToken = await setupAdmin(srv.baseUrl);
    const bizRes = await jsonReq(
      srv.baseUrl,
      '/businesses',
      'POST',
      {
        name: 'Dashboard Studio',
        legal_name: 'Dashboard Studio LLP',
        state_code: '27',
        address: 'Pune, Maharashtra',
      },
      adminToken
    );
    assert.equal(bizRes.status, 201);
    const bizId = bizRes.data.business.id;

    // Fresh business should flag setup gaps and reject malformed ranges
    const initialDash = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/dashboard`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(initialDash.status, 200);
    assert.equal(initialDash.data.stats.bankAccountCount, 0);
    assert.equal(initialDash.data.stats.clientCount, 0);

    const badDateDash = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/dashboard?from=bad-date`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(badDateDash.status, 400);

    const reversedRangeDash = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/dashboard?from=2026-07-01&to=2026-06-01`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(reversedRangeDash.status, 400);

    // Add client and bank account to resolve setup flags
    const clientRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'POST',
      {
        name: 'Kaveri Systems',
        billing_address: 'Pune',
        state_code: '27',
        gst_treatment: 'REGISTERED',
        gstin: '27AAACK9999K1Z2',
        tds_applicable: 1,
        tds_rate_bps: 1000,
        tds_section: '194J',
      },
      adminToken
    );
    assert.equal(clientRes.status, 201);
    const clientId = clientRes.data.client.id;

    const bankRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/bank-accounts`,
      'POST',
      {
        account_holder: 'Dashboard Studio LLP',
        bank_name: 'HDFC Bank',
        account_number: '50200099887766',
        ifsc: 'HDFC0000123',
        upi_id: 'studio@hdfcbank',
        is_default: true,
      },
      adminToken
    );
    assert.equal(bankRes.status, 201);

    // 1. Overdue invoice in April (outside June filter, still inside live open/overdue receivables)
    const overdueInvRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId,
        invoiceDate: '2026-04-10',
        dueDate: '2026-04-20',
        status: 'ISSUED',
        discountType: 'NONE',
        discountValue: 0,
        items: [
          {
            itemKind: 'SERVICE',
            description: 'April Audit',
            quantityMilli: 1000,
            unitPricePaise: 1000000,
          },
        ],
      },
      adminToken
    );
    assert.equal(overdueInvRes.status, 201);
    const invApr = overdueInvRes.data.invoice;

    // 2. June issued invoice + partial payment
    const juneInvRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId,
        invoiceDate: '2026-06-10',
        dueDate: '2099-12-31',
        status: 'ISSUED',
        discountType: 'NONE',
        discountValue: 0,
        items: [
          {
            itemKind: 'SERVICE',
            description: 'June Retainer',
            quantityMilli: 1000,
            unitPricePaise: 2000000,
          },
        ],
      },
      adminToken
    );
    assert.equal(juneInvRes.status, 201);
    const invJune = juneInvRes.data.invoice;

    const payRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices/${invJune.id}/payments`,
      'POST',
      {
        paymentDate: '2026-06-15',
        amountPaise: 1000000,
        paymentMode: 'NEFT',
        referenceNumber: 'UTR-JUNE-01',
      },
      adminToken
    );
    assert.equal(payRes.status, 201);

    // 3. June Credit Note against June invoice (subtracts from period billed gross)
    const cnRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId,
        documentType: 'CREDIT_NOTE',
        originalInvoiceId: invJune.id,
        invoiceDate: '2026-06-20',
        status: 'ISSUED',
        discountType: 'NONE',
        discountValue: 0,
        items: [
          {
            itemKind: 'SERVICE',
            description: 'Scope Credit Adjustment',
            quantityMilli: 1000,
            unitPricePaise: 500000,
          },
        ],
      },
      adminToken
    );
    assert.equal(cnRes.status, 201);
    const cnJune = cnRes.data.invoice;

    // 4. Draft invoice (must appear in draftCount/draftAmountPaise, excluded from billed gross)
    const draftRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/invoices`,
      'POST',
      {
        clientId,
        invoiceDate: '2026-06-25',
        status: 'DRAFT',
        discountType: 'NONE',
        discountValue: 0,
        items: [
          {
            itemKind: 'SERVICE',
            description: 'Upcoming July Draft',
            quantityMilli: 1000,
            unitPricePaise: 800000,
          },
        ],
      },
      adminToken
    );
    assert.equal(draftRes.status, 201);
    const invDraft = draftRes.data.invoice;

    const juneDash = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/dashboard?from=2026-06-01&to=2026-06-30`,
      'GET',
      undefined,
      adminToken
    );
    assert.equal(juneDash.status, 200);
    const stats = juneDash.data.stats;
    assert.equal(stats.periodFrom, '2026-06-01');
    assert.equal(stats.periodTo, '2026-06-30');
    assert.equal(stats.bankAccountCount, 1);
    assert.equal(stats.clientCount, 1);
    assert.equal(stats.invoiceCount, 2); // June invoice + June credit note only
    assert.equal(
      stats.grossInvoicedPaise,
      invJune.gross_invoice_amount_paise - cnJune.gross_invoice_amount_paise
    );
    assert.equal(stats.cashReceivedPaise, 1000000);
    assert.equal(stats.draftCount, 1);
    assert.equal(stats.draftAmountPaise, invDraft.gross_invoice_amount_paise);
    assert.equal(stats.overdueCount, 1);
    assert.equal(stats.overdueAmountPaise, invApr.remaining_balance_paise);
    assert.ok(stats.openInvoiceCount >= 2);
    assert.ok(stats.remainingBalancePaise >= invApr.remaining_balance_paise);
    assert.equal(stats.tdsPendingReconciliationCount, 1);
    assert.equal(
      stats.tdsPendingAmountPaise,
      invJune.tds_deduction_paise - cnJune.tds_deduction_paise
    );
    assert.equal(
      stats.recentInvoices.some((r: any) => r.id === invApr.id),
      false
    );
    assert.equal(
      stats.recentInvoices.some((r: any) => r.id === invJune.id),
      true
    );
  } finally {
    await srv.close();
  }
});
