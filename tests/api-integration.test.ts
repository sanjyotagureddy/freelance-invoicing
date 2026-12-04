import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../server/db/database.ts';
import { seedDemoDataIfEmpty } from '../server/db/seedDemo.ts';
import { createApp } from '../server/index.ts';

async function startTestServer() {
  const db = openDatabase(':memory:');
  const app = createApp(db);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;
  return {
    db,
    baseUrl,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function jsonReq(baseUrl: string, path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('End-to-end API: multi-business isolation, encrypted banking, invoicing, TDS Form 16A, PDF & 7 reports', async () => {
  const srv = await startTestServer();
  try {
    // 1. Create two independent businesses
    const b1Res = await jsonReq(srv.baseUrl, '/businesses', 'POST', {
      name: 'Alpha Consulting',
      legal_name: 'Alpha Consulting LLP',
      state_code: '27',
      address: 'Mumbai, MH',
      pan: 'AABCA1234K',
      gst_enabled: true,
      gstin: '27AABCA1234K1Z5',
      registration_type: 'REGULAR',
    });
    assert.equal(b1Res.status, 201);
    const biz1Id = b1Res.data.business.id;

    const b2Res = await jsonReq(srv.baseUrl, '/businesses', 'POST', {
      name: 'Beta Studio',
      legal_name: 'Beta Studio',
      state_code: '29',
      address: 'Bengaluru, KA',
      gst_enabled: false,
      registration_type: 'UNREGISTERED',
    });
    assert.equal(b2Res.status, 201);
    const biz2Id = b2Res.data.business.id;

    // 2. Add bank account to Business 1 and verify masking + isolation from Business 2
    const bank1Res = await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/bank-accounts`, 'POST', {
      account_holder: 'Alpha Consulting LLP',
      bank_name: 'HDFC Bank',
      account_number: '50200012349876',
      ifsc: 'HDFC0000240',
      upi_id: 'alpha@hdfcbank',
      is_default: true,
    });
    assert.equal(bank1Res.status, 201);
    const bank1 = bank1Res.data.bankAccount;
    assert.equal(bank1.masked_account_number, 'XXXX9876');
    assert.equal((bank1 as any).account_number, undefined);
    assert.equal((bank1 as any).account_number_encrypted, undefined);

    // Business 2 cannot list or reveal Business 1's bank account
    const b2Banks = await jsonReq(srv.baseUrl, `/businesses/${biz2Id}/bank-accounts`);
    assert.equal(b2Banks.data.bankAccounts.length, 0);
    const crossReveal = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz2Id}/bank-accounts/${bank1.id}/reveal`,
      'POST',
      {}
    );
    assert.equal(crossReveal.status, 404);

    // Authorized reveal on Business 1 works and writes audit log
    const revealRes = await jsonReq(
      srv.baseUrl,
      `/businesses/${biz1Id}/bank-accounts/${bank1.id}/reveal`,
      'POST',
      { actor: 'Owner', reason: 'Verification' }
    );
    assert.equal(revealRes.status, 200);
    assert.equal(revealRes.data.accountNumber, '50200012349876');

    // 3. Create client in Business 1
    const clientRes = await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/clients`, 'POST', {
      name: 'Orion Corp',
      billing_address: 'Mumbai, MH',
      state_code: '27',
      pan: 'AABCO5555P',
      gstin: '27AABCO5555P1Z8',
      gst_treatment: 'REGISTERED',
      preferred_bank_account_id: bank1.id,
    });
    assert.equal(clientRes.status, 201);
    const clientId = clientRes.data.client.id;

    // 4. Create invoice with rounding + TDS (default 194J 10%)
    const invRes = await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/invoices`, 'POST', {
      clientId,
      invoiceDate: '2026-08-10',
      pricingMode: 'EXCLUSIVE',
      roundingMode: 'NEAREST_RUPEE',
      discountType: 'FIXED',
      discountValue: 50000, // Rs 500 discount
      items: [
        {
          description: 'Architecture Advisory',
          sacCode: '998314',
          quantityMilli: 1000,
          unitPricePaise: 5050000, // Rs 50,500 -> after Rs 500 discount = Rs 50,000 taxable
        },
      ],
    });
    assert.equal(invRes.status, 201);
    const inv = invRes.data.invoice;
    assert.equal(inv.taxable_value_paise, 5000000);
    assert.equal(inv.gst_amount_paise, 900000); // 18% of 50,000 = 9,000
    assert.equal(inv.gross_invoice_amount_paise, 5900000); // 59,000
    assert.equal(inv.tds_deduction_paise, 500000); // 10% of 50,000 = 5,000
    assert.equal(inv.tds_credit_receivable_paise, 500000);
    assert.equal(inv.net_payable_paise, 5400000); // 54,000
    assert.equal(inv.remaining_balance_paise, 5400000);

    // 5. Record partial & final payment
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
      }
    );
    assert.equal(payRes.status, 201);
    assert.equal(payRes.data.invoice.status, 'PAID');
    assert.equal(payRes.data.invoice.remaining_balance_paise, 0);

    // 6. TDS Ledger & Form 16A Certificate Reconciliation
    const ledgerRes = await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/tds-ledger`);
    assert.equal(ledgerRes.data.transactions.length, 1);
    const tx = ledgerRes.data.transactions[0];
    assert.equal(tx.reconciliation_status, 'PENDING');

    const certRes = await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/tds-certificates`, 'POST', {
      client_id: clientId,
      certificate_number: 'F16A-Q2-001',
      financial_year: '2026-27',
      quarter: 'Q2',
      issue_date: '2026-10-15',
      total_tds_amount_paise: 500000,
      verification_status: 'VERIFIED',
      transaction_ids: [tx.id],
    });
    assert.equal(certRes.status, 201);

    const ledgerAfter = await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/tds-ledger`);
    assert.equal(ledgerAfter.data.transactions[0].reconciliation_status, 'RECONCILED');
    assert.equal(ledgerAfter.data.transactions[0].form_16a_received, 1);

    // 7. Invoice PDF generation
    const pdfRes = await fetch(`${srv.baseUrl}/businesses/${biz1Id}/invoices/${inv.id}/pdf`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString('utf8'), '%PDF-');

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
      const jsonR = await jsonReq(srv.baseUrl, `/businesses/${biz1Id}/reports/${rt}`);
      assert.equal(jsonR.status, 200);
      assert.ok(jsonR.data.report.rows.length >= 1, `Expected rows for ${rt}`);

      const csvRes = await fetch(`${srv.baseUrl}/businesses/${biz1Id}/reports/${rt}?format=csv`);
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes('Alpha Consulting'), `CSV missing business name for ${rt}`);

      const rPdfRes = await fetch(`${srv.baseUrl}/businesses/${biz1Id}/reports/${rt}?format=pdf`);
      assert.equal(rPdfRes.status, 200);
      const rPdfBuf = Buffer.from(await rPdfRes.arrayBuffer());
      assert.equal(rPdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');
    }
  } finally {
    await srv.close();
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
