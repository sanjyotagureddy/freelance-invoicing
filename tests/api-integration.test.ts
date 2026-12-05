import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { getDataPaths, openDatabase } from '../server/db/database.ts';
import { seedDemoDataIfEmpty } from '../server/db/seedDemo.ts';
import { createApp } from '../server/index.ts';

async function startTestServer(dbPath = ':memory:') {
  const paths = getDataPaths(dbPath);
  const db = openDatabase(dbPath);
  const ctx = { db, paths };
  const app = createApp(ctx);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;
  return {
    ctx,
    baseUrl,
    close: () =>
      new Promise<void>((resolve) => {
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

test('End-to-end API: auth, multi-business isolation, encrypted banking, invoicing, TDS Form 16A, PDF & 7 reports', async () => {
  const srv = await startTestServer();
  try {
    // Unauthenticated access is blocked
    const unauth = await jsonReq(srv.baseUrl, '/businesses');
    assert.equal(unauth.status, 401);

    const token = await loginAs(srv.baseUrl, 'admin', 'admin123');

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

    const pdfRes = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/${inv.id}/pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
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
    assert.equal(tmplsRes.data.templates.length, 3);
    const classic = tmplsRes.data.templates.find((t: any) => t.layout_style === 'CLASSIC_LEDGER');
    const minimal = tmplsRes.data.templates.find((t: any) => t.layout_style === 'MINIMAL_SLATE');
    assert.ok(classic && minimal);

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
    const classicPdf = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/${inv.id}/pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(classicPdf.status, 200);
    assert.equal(Buffer.from(await classicPdf.arrayBuffer()).subarray(0, 5).toString('utf8'), '%PDF-');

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
    const minPdf = await fetch(
      `${srv.baseUrl}/businesses/${biz1Id}/invoices/${minInvRes.data.invoice.id}/pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(minPdf.status, 200);
    assert.equal(Buffer.from(await minPdf.arrayBuffer()).subarray(0, 5).toString('utf8'), '%PDF-');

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

      const csvRes = await fetch(
        `${srv.baseUrl}/businesses/${biz1Id}/reports/${rt}?format=csv`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes('Alpha Consulting'), `CSV missing business name for ${rt}`);

      const rPdfRes = await fetch(
        `${srv.baseUrl}/businesses/${biz1Id}/reports/${rt}?format=pdf`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(rPdfRes.status, 200);
      const rPdfBuf = Buffer.from(await rPdfRes.arrayBuffer());
      assert.equal(rPdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');
    }
  } finally {
    await srv.close();
  }
});

test('User management, RBAC, and per-tenant access control', async () => {
  const srv = await startTestServer();
  try {
    const adminToken = await loginAs(srv.baseUrl, 'admin', 'admin123');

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

    // Create a viewer user
    const viewerCreate = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      {
        username: 'auditor',
        fullName: 'External Auditor',
        password: 'password123',
        role: 'viewer',
      },
      adminToken
    );
    assert.equal(viewerCreate.status, 201);
    const viewerId = viewerCreate.data.user.id;

    // Restrict viewer to Tenant One only
    const accessUpdate = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}/access`,
      'PUT',
      { assignments: [{ userId: viewerId, role: 'viewer' }] },
      adminToken
    );
    assert.equal(accessUpdate.status, 200);

    const viewerToken = await loginAs(srv.baseUrl, 'auditor', 'password123');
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

    // Accountant cannot create users or restore backups
    const accToken = await loginAs(srv.baseUrl, 'accountant', 'accountant123');
    const accUserCreate = await jsonReq(
      srv.baseUrl,
      '/users',
      'POST',
      { username: 'x', fullName: 'X', password: 'password123', role: 'viewer' },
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
    const token = await loginAs(srv.baseUrl, 'admin', 'admin123');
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

    // Restore backup
    const restoreRes = await jsonReq(
      srv.baseUrl,
      '/backups/restore',
      'POST',
      { filePath: backupPath },
      token
    );
    assert.equal(restoreRes.status, 200);

    // Verify restored state only has Client Before Backup
    const clientsAfterRestore = await jsonReq(
      srv.baseUrl,
      `/businesses/${bizId}/clients`,
      'GET',
      undefined,
      token
    );
    assert.equal(clientsAfterRestore.data.clients.length, 1);
    assert.equal(clientsAfterRestore.data.clients[0].name, 'Client Before Backup');

    const integrityRes = await jsonReq(
      srv.baseUrl,
      '/backups/integrity',
      'GET',
      undefined,
      token
    );
    assert.equal(integrityRes.data.integrity.ok, true);
  } finally {
    await srv.close();
    if (prevDataDir !== undefined) process.env.DATA_DIR = prevDataDir;
    else delete process.env.DATA_DIR;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Seeded defaults include Sandeep Pralhad Agureddy and client OM MHE TECH PVT LTD', () => {
  const db = openDatabase(':memory:');
  seedDemoDataIfEmpty(db);
  const biz = db
    .prepare("SELECT * FROM businesses WHERE name = 'Sandeep Pralhad Agureddy'")
    .get() as Record<string, any> | undefined;
  assert.ok(biz, 'Expected Sandeep Pralhad Agureddy business');

  const client = db
    .prepare("SELECT * FROM clients WHERE business_id = ? AND name = 'OM MHE TECH PVT LTD'")
    .get(biz.id) as Record<string, any> | undefined;
  assert.ok(client, 'Expected OM MHE TECH PVT LTD client');
  assert.equal(
    client.billing_address,
    '402, Centram Business Square, Wagle Industrial Estate, Thane - 400604'
  );
  assert.equal(client.gstin, '27AADCO0620J1ZO');
  assert.equal(client.pan, 'AADCO0620J');
  assert.equal(client.state_code, '27');
  db.close();
});

test('Tenant deletion removes scoped records, blocks deleting last tenant, and promotes fallback default', async () => {
  const srv = await startTestServer(':memory:');
  try {
    const loginAdmin = await jsonReq(srv.baseUrl, '/auth/login', 'POST', {
      username: 'admin',
      password: 'admin123',
    });
    const adminToken = loginAdmin.data.token as string;

    const loginAcc = await jsonReq(srv.baseUrl, '/auth/login', 'POST', {
      username: 'accountant',
      password: 'accountant123',
    });
    const accToken = loginAcc.data.token as string;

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

    // Admin deletes the first (default) business
    const delRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${b1Id}`,
      'DELETE',
      { reason: 'Cleanup test tenant' },
      adminToken
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.deletedBusinessId, b1Id);

    // Remaining business becomes default and deleted business rows are gone
    const listRes = await jsonReq(srv.baseUrl, '/businesses', 'GET', undefined, adminToken);
    assert.equal(listRes.data.businesses.length, 1);
    assert.equal(listRes.data.businesses[0].id, b2Id);
    assert.equal(listRes.data.businesses[0].is_default, 1);

    const orphanInvoices = srv.ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM invoices WHERE business_id = ?')
      .get(b1Id) as { cnt: number };
    assert.equal(orphanInvoices.cnt, 0);
  } finally {
    await srv.close();
  }
});
