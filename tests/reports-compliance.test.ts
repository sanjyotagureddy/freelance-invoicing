import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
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

test('Phase 9: revenue-summary, invoice-register, collections, and receivables-aging reconcile with source records', async () => {
  const srv = await startTestServer();
  try {
    const setupRes = await reqJson<{ token: string }>(srv.baseUrl, '/auth/setup', {
      method: 'POST',
      body: {
        setupCode: srv.setupCode,
        username: 'owner',
        fullName: 'Owner',
        password: 'StrongPassword!123',
        loadDemo: false,
      },
    });
    const token = setupRes.data.token;

    const bizRes = await reqJson<{ business: { id: number } }>(srv.baseUrl, '/businesses', {
      method: 'POST',
      token,
      body: {
        name: 'Reports Studio',
        legal_name: 'Reports Studio LLP',
        state_code: '27',
        address: 'Mumbai, MH',
        gst_enabled: false,
      },
    });
    const businessId = bizRes.data.business.id;

    const clientRes = await reqJson<{ client: { id: number } }>(
      srv.baseUrl,
      `/businesses/${businessId}/clients`,
      {
        method: 'POST',
        token,
        body: {
          name: 'Delta Corp',
          billing_address: 'Pune, MH',
          state_code: '27',
          gst_treatment: 'UNREGISTERED',
        },
      }
    );
    const clientId = clientRes.data.client.id;

    const invRes = await reqJson<{ invoice: { id: number } }>(
      srv.baseUrl,
      `/businesses/${businessId}/invoices`,
      {
        method: 'POST',
        token,
        body: {
          clientId,
          invoiceDate: '2026-04-05',
          dueDate: '2026-04-20',
          status: 'ISSUED',
          pricingMode: 'EXCLUSIVE',
          roundingMode: 'NONE',
          tds: { deductionMode: 'NO_TDS' },
          items: [
            {
              description: 'Advisory',
              quantityMilli: 1000,
              unitPricePaise: 200000, // Rs 2,000
            },
          ],
        },
      }
    );
    const invoiceId = invRes.data.invoice.id;

    await reqJson(srv.baseUrl, `/businesses/${businessId}/payments`, {
      method: 'POST',
      token,
      body: {
        clientId,
        paymentDate: '2026-04-10',
        amountPaise: 75000, // Rs 750
        paymentMode: 'UPI',
        allocations: [{ invoiceId, amountPaise: 75000 }],
      },
    });

    const revRes = await reqJson<{ report: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/reports/revenue-summary`,
      { token }
    );
    assert.equal(revRes.status, 200);
    assert.equal(revRes.data.report.totals.gross_revenue, '2000.00');
    assert.ok(revRes.data.report.calculationBasis);

    const regRes = await reqJson<{ report: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/reports/invoice-register`,
      { token }
    );
    assert.equal(regRes.status, 200);
    assert.equal(regRes.data.report.totals.net_payable, '2000.00');
    assert.equal(regRes.data.report.totals.collected, '750.00');
    assert.equal(regRes.data.report.totals.outstanding, '1250.00');

    const colRes = await reqJson<{ report: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/reports/collections`,
      { token }
    );
    assert.equal(colRes.status, 200);
    assert.equal(colRes.data.report.totals.amount, '750.00');

    const agingRes = await reqJson<{ report: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/reports/receivables-aging`,
      { token }
    );
    assert.equal(agingRes.status, 200);
    assert.equal(agingRes.data.report.totals.outstanding, '1250.00');

    const csvRes = await fetch(
      `${srv.baseUrl}/businesses/${businessId}/reports/collections?format=csv`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(csvRes.status, 200);
    assert.ok((await csvRes.text()).includes('750.00'));

    const pdfRes = await fetch(
      `${srv.baseUrl}/businesses/${businessId}/reports/revenue-summary?format=pdf`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  } finally {
    await srv.close();
  }
});
