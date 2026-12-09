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

test('Phase 7: client detail summary reconciles invoices/payments/statement and preserves archived clients & services', async () => {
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
    assert.equal(setupRes.status, 201);
    const token = setupRes.data.token;

    const bizRes = await reqJson<{ business: { id: number } }>(srv.baseUrl, '/businesses', {
      method: 'POST',
      token,
      body: {
        name: 'Catalog Studio',
        legal_name: 'Catalog Studio LLP',
        state_code: '27',
        address: 'Mumbai, MH',
        gst_enabled: false,
      },
    });
    assert.equal(bizRes.status, 201);
    const businessId = bizRes.data.business.id;

    // Create client & service
    const clientRes = await reqJson<{ client: { id: number } }>(
      srv.baseUrl,
      `/businesses/${businessId}/clients`,
      {
        method: 'POST',
        token,
        body: {
          name: 'Beta Industries',
          billing_address: 'Pune, MH',
          state_code: '27',
          gst_treatment: 'UNREGISTERED',
        },
      }
    );
    assert.equal(clientRes.status, 201);
    const clientId = clientRes.data.client.id;

    const srvRes = await reqJson<{ service: { id: number } }>(
      srv.baseUrl,
      `/businesses/${businessId}/services`,
      {
        method: 'POST',
        token,
        body: {
          name: 'Architecture Review',
          description: 'System design review',
          item_kind: 'SERVICE',
          sac_code: '998314',
          default_unit_price_paise: 150000,
          gst_taxability: 'TAXABLE',
        },
      }
    );
    assert.equal(srvRes.status, 201);
    const serviceId = srvRes.data.service.id;

    // Issue invoice using service
    const invRes = await reqJson<{ invoice: { id: number } }>(
      srv.baseUrl,
      `/businesses/${businessId}/invoices`,
      {
        method: 'POST',
        token,
        body: {
          clientId,
          invoiceDate: '2026-04-01',
          dueDate: '2026-04-15',
          status: 'ISSUED',
          pricingMode: 'EXCLUSIVE',
          roundingMode: 'NONE',
          tds: { deductionMode: 'NO_TDS' },
          items: [
            {
              serviceId,
              description: 'System design review',
              sacCode: '998314',
              quantityMilli: 1000,
              unitPricePaise: 150000,
            },
          ],
        },
      }
    );
    assert.equal(invRes.status, 201);
    const invoiceId = invRes.data.invoice.id;

    // Record partial payment of Rs 500
    const payRes = await reqJson(srv.baseUrl, `/businesses/${businessId}/payments`, {
      method: 'POST',
      token,
      body: {
        clientId,
        paymentDate: '2026-04-06',
        amountPaise: 50000,
        paymentMode: 'NEFT',
        allocations: [{ invoiceId, amountPaise: 50000 }],
      },
    });
    assert.equal(payRes.status, 201);

    // Archive both client & service (should succeed and preserve historical invoice)
    const archClient = await reqJson<{ client: { is_active: number } }>(
      srv.baseUrl,
      `/businesses/${businessId}/clients/${clientId}`,
      { method: 'PUT', token, body: { is_active: false } }
    );
    assert.equal(archClient.status, 200);
    assert.equal(archClient.data.client.is_active, 0);

    const archSrv = await reqJson<{ service: { is_active: number } }>(
      srv.baseUrl,
      `/businesses/${businessId}/services/${serviceId}`,
      { method: 'PUT', token, body: { is_active: false } }
    );
    assert.equal(archSrv.status, 200);
    assert.equal(archSrv.data.service.is_active, 0);

    // Deleting referenced client must be blocked (409)
    const delClient = await reqJson(srv.baseUrl, `/businesses/${businessId}/clients/${clientId}`, {
      method: 'DELETE',
      token,
    });
    assert.equal(delClient.status, 409);

    // Client summary must reconcile totals with invoices & statement
    const sumRes = await reqJson<{ summary: any }>(
      srv.baseUrl,
      `/businesses/${businessId}/clients/${clientId}/summary`,
      { token }
    );
    assert.equal(sumRes.status, 200);
    const { totals, invoices, payments, statement } = sumRes.data.summary;
    assert.equal(totals.totalInvoicedPaise, 150000);
    assert.equal(totals.totalCollectedPaise, 50000);
    assert.equal(totals.outstandingPaise, 100000);
    assert.equal(statement.closingBalancePaise, 100000);
    assert.equal(invoices.length, 1);
    assert.equal(payments.length, 1);
  } finally {
    await srv.close();
  }
});
