import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDataPaths, openDatabase } from '../server/db/database.ts';
import { createApp } from '../server/index.ts';
import { generateSetupCode } from '../server/utils/apiSecurity.ts';

async function startTestServer() {
  const paths = getDataPaths(':memory:');
  const db = openDatabase(':memory:');
  const ctx = { db, paths };
  const setupCode = generateSetupCode();
  const app = createApp(ctx, { mode: 'web', setupCode });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;
  return {
    ctx,
    baseUrl,
    setupCode,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}

async function reqJson<T = any>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as T) : ({} as T);
  return { status: res.status, data };
}

async function setupBusinessWithClientAndInvoices(baseUrl: string, setupCode: string) {
  const setupRes = await reqJson<{ token: string }>(baseUrl, '/auth/setup', {
    method: 'POST',
    body: {
      setupCode,
      username: 'owner',
      fullName: 'Owner User',
      password: 'StrongPassword!123',
      loadDemo: false,
    },
  });
  assert.equal(setupRes.status, 201);
  const token = setupRes.data.token;

  const bizRes = await reqJson<{ business: { id: number } }>(baseUrl, '/businesses', {
    method: 'POST',
    token,
    body: {
      name: 'Test Studio',
      legal_name: 'Test Studio Pvt Ltd',
      state_code: '27',
      address: 'Mumbai, MH',
      pan: 'AABCT1234F',
      invoice_prefix: 'INV',
      gst_enabled: false,
    },
  });
  assert.equal(bizRes.status, 201);
  const businessId = bizRes.data.business.id;

  const clientRes = await reqJson<{ client: { id: number } }>(
    baseUrl,
    `/businesses/${businessId}/clients`,
    {
      method: 'POST',
      token,
      body: {
        name: 'Acme Corp',
        billing_address: 'Pune, MH',
        state_code: '27',
        gst_treatment: 'UNREGISTERED',
      },
    }
  );
  assert.equal(clientRes.status, 201);
  const clientId = clientRes.data.client.id;

  const createIssuedInvoice = async (invoiceDate: string, dueDate: string, amountPaise: number) => {
    const invRes = await reqJson<{
      invoice: { id: number; net_payable_paise: number; invoice_number: string };
    }>(baseUrl, `/businesses/${businessId}/invoices`, {
      method: 'POST',
      token,
      body: {
        clientId,
        invoiceDate,
        dueDate,
        status: 'ISSUED',
        pricingMode: 'EXCLUSIVE',
        roundingMode: 'NONE',
        tds: { deductionMode: 'NO_TDS' },
        items: [
          {
            description: 'Consulting',
            quantityMilli: 1000,
            unitPricePaise: amountPaise,
          },
        ],
      },
    });
    assert.equal(invRes.status, 201);
    return invRes.data.invoice;
  };

  return { token, businessId, clientId, createIssuedInvoice };
}

test('Phase 8: full, partial, multiple partial, invalid, and over-allocation payments reconcile balances', async () => {
  const srv = await startTestServer();
  try {
    const { token, businessId, clientId, createIssuedInvoice } =
      await setupBusinessWithClientAndInvoices(srv.baseUrl, srv.setupCode);

    const inv1 = await createIssuedInvoice('2026-04-01', '2026-04-15', 100000); // Rs 1,000
    assert.equal(inv1.net_payable_paise, 100000);

    // 1. Invalid payment (zero/negative amount)
    const invalidRes = await reqJson(srv.baseUrl, `/businesses/${businessId}/payments`, {
      method: 'POST',
      token,
      body: {
        clientId,
        paymentDate: '2026-04-05',
        amountPaise: 0,
        paymentMode: 'NEFT',
      },
    });
    assert.equal(invalidRes.status, 400);

    // 2. Over-allocation (allocating more than invoice balance)
    const overAllocRes = await reqJson(srv.baseUrl, `/businesses/${businessId}/payments`, {
      method: 'POST',
      token,
      body: {
        clientId,
        paymentDate: '2026-04-05',
        amountPaise: 150000,
        paymentMode: 'NEFT',
        allocations: [{ invoiceId: inv1.id, amountPaise: 150000 }],
      },
    });
    assert.equal(overAllocRes.status, 400);

    // 3. First partial payment (Rs 400)
    const part1 = await reqJson<{ payment: any; invoices: any[] }>(
      srv.baseUrl,
      `/businesses/${businessId}/payments`,
      {
        method: 'POST',
        token,
        body: {
          clientId,
          paymentDate: '2026-04-05',
          amountPaise: 40000,
          paymentMode: 'UPI',
          allocations: [{ invoiceId: inv1.id, amountPaise: 40000 }],
        },
      }
    );
    assert.equal(part1.status, 201);
    assert.equal(part1.data.invoices[0].status, 'PARTIALLY_PAID');
    assert.equal(part1.data.invoices[0].actual_cash_received_paise, 40000);
    assert.equal(part1.data.invoices[0].remaining_balance_paise, 60000);

    // 4. Second partial payment settling remaining Rs 600 -> PAID
    const part2 = await reqJson<{ payment: any; invoices: any[] }>(
      srv.baseUrl,
      `/businesses/${businessId}/payments`,
      {
        method: 'POST',
        token,
        body: {
          clientId,
          paymentDate: '2026-04-10',
          amountPaise: 60000,
          paymentMode: 'NEFT',
          allocations: [{ invoiceId: inv1.id, amountPaise: 60000 }],
        },
      }
    );
    assert.equal(part2.status, 201);
    assert.equal(part2.data.invoices[0].status, 'PAID');
    assert.equal(part2.data.invoices[0].actual_cash_received_paise, 100000);
    assert.equal(part2.data.invoices[0].remaining_balance_paise, 0);

    // Client receivable balance should now be 0
    const recRes = await reqJson<{ receivables: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/receivables`,
      { token }
    );
    assert.equal(recRes.status, 200);
    assert.equal(recRes.data.receivables.totalOutstandingPaise, 0);
  } finally {
    await srv.close();
  }
});

test('Phase 8: multi-invoice allocation (D-007), unapplied credit, idempotency, concurrency, and reversal', async () => {
  const srv = await startTestServer();
  try {
    const { token, businessId, clientId, createIssuedInvoice } =
      await setupBusinessWithClientAndInvoices(srv.baseUrl, srv.setupCode);

    const invA = await createIssuedInvoice('2026-04-01', '2026-04-10', 100000); // Rs 1,000
    const invB = await createIssuedInvoice('2026-04-02', '2026-04-15', 200000); // Rs 2,000
    const invC = await createIssuedInvoice('2026-04-03', '2026-04-30', 150000); // Rs 1,500

    // 1. Single payment of Rs 3,500 covering invA (1,000) + invB (2,000) + Rs 500 unapplied credit
    const idempotencyKey = 'idem-multi-001';
    const multiPay = await reqJson<{ payment: any; invoices: any[]; idempotentReplay: boolean }>(
      srv.baseUrl,
      `/businesses/${businessId}/payments`,
      {
        method: 'POST',
        token,
        body: {
          clientId,
          paymentDate: '2026-04-12',
          amountPaise: 350000,
          paymentMode: 'RTGS',
          referenceNumber: 'UTR-MULTI-01',
          idempotencyKey,
          allocations: [
            { invoiceId: invA.id, amountPaise: 100000 },
            { invoiceId: invB.id, amountPaise: 200000 },
          ],
        },
      }
    );
    assert.equal(multiPay.status, 201);
    assert.equal(multiPay.data.idempotentReplay, false);
    assert.equal(multiPay.data.payment.unapplied_paise, 50000);
    assert.equal(multiPay.data.payment.allocations.length, 2);

    // 2. Idempotent replay with same idempotencyKey should return 200 without double-recording
    const replay = await reqJson<{ payment: any; idempotentReplay: boolean }>(
      srv.baseUrl,
      `/businesses/${businessId}/payments`,
      {
        method: 'POST',
        token,
        body: {
          clientId,
          paymentDate: '2026-04-12',
          amountPaise: 350000,
          paymentMode: 'RTGS',
          idempotencyKey,
          allocations: [
            { invoiceId: invA.id, amountPaise: 100000 },
            { invoiceId: invB.id, amountPaise: 200000 },
          ],
        },
      }
    );
    assert.equal(replay.status, 200);
    assert.equal(replay.data.idempotentReplay, true);
    assert.equal(replay.data.payment.id, multiPay.data.payment.id);

    // 3. Apply the Rs 500 unapplied credit onto invC
    const allocRes = await reqJson<{ payment: any; invoices: any[] }>(
      srv.baseUrl,
      `/businesses/${businessId}/payments/${multiPay.data.payment.id}/allocate`,
      {
        method: 'POST',
        token,
        body: {
          allocations: [{ invoiceId: invC.id, amountPaise: 50000 }],
        },
      }
    );
    assert.equal(allocRes.status, 200);
    assert.equal(allocRes.data.payment.unapplied_paise, 0);
    assert.equal(allocRes.data.invoices[0].status, 'PARTIALLY_PAID');
    assert.equal(allocRes.data.invoices[0].remaining_balance_paise, 100000);

    // 4. Concurrent payment requests for invC's remaining Rs 1,000: only one may succeed
    const [c1, c2] = await Promise.all([
      reqJson(srv.baseUrl, `/businesses/${businessId}/payments`, {
        method: 'POST',
        token,
        body: {
          clientId,
          paymentDate: '2026-04-20',
          amountPaise: 100000,
          paymentMode: 'NEFT',
          allocations: [{ invoiceId: invC.id, amountPaise: 100000 }],
        },
      }),
      reqJson(srv.baseUrl, `/businesses/${businessId}/payments`, {
        method: 'POST',
        token,
        body: {
          clientId,
          paymentDate: '2026-04-20',
          amountPaise: 100000,
          paymentMode: 'NEFT',
          allocations: [{ invoiceId: invC.id, amountPaise: 100000 }],
        },
      }),
    ]);
    const statuses = [c1.status, c2.status].sort();
    assert.deepEqual(statuses, [201, 400]);

    // 5. Reverse the multi-invoice payment -> invA, invB, and invC should all restore balances
    const revRes = await reqJson<{ payment: any; invoices: any[] }>(
      srv.baseUrl,
      `/businesses/${businessId}/payments/${multiPay.data.payment.id}/reverse`,
      {
        method: 'POST',
        token,
        body: { reason: 'Cheque dishonoured by bank' },
      }
    );
    assert.equal(revRes.status, 200);
    assert.equal(revRes.data.payment.is_reversed, 1);

    const recAfterRev = await reqJson<{ receivables: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/receivables?asOfDate=2026-04-25`,
      { token }
    );
    assert.equal(recAfterRev.status, 200);
    // invA (1000) + invB (2000) + invC (500 remaining after the 1000 concurrent payment) = 3500
    assert.equal(recAfterRev.data.receivables.totalOutstandingPaise, 350000);
    // invA (due 04-10) and invB (due 04-15) are overdue as of 04-25
    assert.equal(recAfterRev.data.receivables.overduePaise, 300000);
    // invC (due 04-30) is due within 7 days of 04-25
    assert.equal(recAfterRev.data.receivables.dueSoonPaise, 50000);

    // 6. Follow-up update & Client Statement & Exports
    const fuRes = await reqJson<{ invoice: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/invoices/${invA.id}/follow-up`,
      {
        method: 'PUT',
        token,
        body: {
          followUpStatus: 'PROMISED',
          nextFollowUpDate: '2026-04-28',
          followUpNotes: 'Client promised RTGS on Monday',
        },
      }
    );
    assert.equal(fuRes.status, 200);
    assert.equal(fuRes.data.invoice.follow_up_status, 'PROMISED');

    const stmtRes = await reqJson<{ statement: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/clients/${clientId}/statement`,
      { token }
    );
    assert.equal(stmtRes.status, 200);
    assert.equal(stmtRes.data.statement.closingBalancePaise, 350000);

    const receiptRes = await fetch(
      `${srv.baseUrl}/businesses/${businessId}/payments/${multiPay.data.payment.id}/receipt.pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(receiptRes.status, 200);
    assert.equal(receiptRes.headers.get('content-type'), 'application/pdf');
    const receiptBuf = Buffer.from(await receiptRes.arrayBuffer());
    assert.equal(receiptBuf.subarray(0, 5).toString('utf8'), '%PDF-');

    const recPdfRes = await fetch(
      `${srv.baseUrl}/businesses/${businessId}/receivables?format=pdf`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    assert.equal(recPdfRes.status, 200);
    assert.equal(recPdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(
      Buffer.from(await recPdfRes.arrayBuffer())
        .subarray(0, 5)
        .toString('utf8'),
      '%PDF-'
    );

    const stmtPdfRes = await fetch(
      `${srv.baseUrl}/businesses/${businessId}/clients/${clientId}/statement?format=pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(stmtPdfRes.status, 200);
    assert.equal(stmtPdfRes.headers.get('content-type'), 'application/pdf');
    assert.equal(
      Buffer.from(await stmtPdfRes.arrayBuffer())
        .subarray(0, 5)
        .toString('utf8'),
      '%PDF-'
    );
  } finally {
    await srv.close();
  }
});

test('Phase 8 migration v15 upgrades existing pre-v15 database without idempotency_key error', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lekhyra-v14-mig-'));
  const dbPath = path.join(tmpDir, 'legacy.db');
  try {
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      PRAGMA user_version = 13;
      CREATE TABLE businesses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        legal_name TEXT NOT NULL,
        state_code TEXT NOT NULL,
        state_name TEXT NOT NULL,
        address TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        signing_private_key_encrypted TEXT,
        deleted_at TEXT
      );
      CREATE TABLE clients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        business_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        billing_address TEXT NOT NULL,
        state_code TEXT NOT NULL,
        state_name TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE bank_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        business_id INTEGER NOT NULL,
        account_number_encrypted TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        business_id INTEGER NOT NULL,
        client_id INTEGER NOT NULL,
        invoice_number TEXT NOT NULL,
        invoice_date TEXT NOT NULL,
        financial_year TEXT NOT NULL DEFAULT '2026-27',
        status TEXT NOT NULL DEFAULT 'PAID',
        net_payable_paise INTEGER NOT NULL DEFAULT 10000,
        actual_cash_received_paise INTEGER NOT NULL DEFAULT 10000,
        remaining_balance_paise INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        business_id INTEGER NOT NULL,
        invoice_id INTEGER NOT NULL,
        client_id INTEGER NOT NULL,
        bank_account_id INTEGER,
        payment_date TEXT NOT NULL,
        amount_paise INTEGER NOT NULL,
        payment_mode TEXT NOT NULL DEFAULT 'NEFT',
        reference_number TEXT,
        notes TEXT,
        is_reversed INTEGER NOT NULL DEFAULT 0,
        reversed_at TEXT,
        reversed_by TEXT,
        reversal_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO businesses (id, name, legal_name, state_code, state_name, address)
      VALUES (1, 'Legacy Biz', 'Legacy Biz', '27', 'Maharashtra', 'Mumbai');
      INSERT INTO clients (id, business_id, name, billing_address, state_code, state_name)
      VALUES (1, 1, 'Legacy Client', 'Pune', '27', 'Maharashtra');
      INSERT INTO invoices (id, business_id, client_id, invoice_number, invoice_date)
      VALUES (1, 1, 1, 'INV-0001', '2026-04-01');
      INSERT INTO payments (id, business_id, invoice_id, client_id, payment_date, amount_paise)
      VALUES (1, 1, 1, 1, '2026-04-05', 10000);
    `);
    legacy.close();

    const upgraded = openDatabase(dbPath);
    try {
      const alloc = upgraded
        .prepare('SELECT * FROM payment_allocations WHERE payment_id = 1')
        .get() as { allocated_paise: number; invoice_id: number } | undefined;
      assert.ok(alloc);
      assert.equal(alloc.invoice_id, 1);
      assert.equal(alloc.allocated_paise, 10000);

      const inv = upgraded.prepare('SELECT follow_up_status FROM invoices WHERE id = 1').get() as {
        follow_up_status: string;
      };
      assert.equal(inv.follow_up_status, 'NONE');
    } finally {
      upgraded.close();
    }
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // ignore Windows temp cleanup lock
    }
  }
});
