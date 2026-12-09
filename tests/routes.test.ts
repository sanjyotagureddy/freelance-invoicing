import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clientIdFromPath,
  invoiceIdFromPath,
  isNewInvoicePath,
  pathForTab,
  tabForPath,
} from '../src/lib/routes.ts';

test('route mapping gives every existing destination a stable path', () => {
  assert.equal(pathForTab('dashboard'), '/overview');
  assert.equal(pathForTab('invoices'), '/invoices');
  assert.equal(pathForTab('receivables'), '/receivables');
  assert.equal(pathForTab('gst'), '/tax/gst');
  assert.equal(pathForTab('tds'), '/tax/tds');
  assert.equal(pathForTab('banking'), '/banking');
  assert.equal(pathForTab('setup'), '/catalog');
  assert.equal(pathForTab('businesses'), '/businesses');
  assert.equal(pathForTab('reports'), '/reports');
  assert.equal(pathForTab('backup'), '/backup');
  assert.equal(pathForTab('settings'), '/settings');
});

test('legacy and detail invoice paths resolve without weakening unknown routes', () => {
  assert.equal(tabForPath('/dashboard'), 'dashboard');
  assert.equal(tabForPath('/receivables'), 'receivables');
  assert.equal(tabForPath('/receivables/payments'), 'receivables');
  assert.equal(tabForPath('/gst'), 'gst');
  assert.equal(tabForPath('/invoices/42'), 'invoices');
  assert.equal(tabForPath('/invoices/42/edit'), 'invoices');
  assert.equal(tabForPath('/clients/7'), 'setup');
  assert.equal(clientIdFromPath('/clients/7'), 7);
  assert.equal(clientIdFromPath('/catalog/clients/7'), 7);
  assert.equal(clientIdFromPath('/clients/0'), null);
  assert.equal(tabForPath('/unknown'), null);
  assert.equal(invoiceIdFromPath('/invoices/42'), 42);
  assert.equal(invoiceIdFromPath('/invoices/new'), null);
  assert.equal(isNewInvoicePath('/invoices/new'), true);
});

test('route matching rejects invalid detail identifiers', () => {
  assert.equal(invoiceIdFromPath('/invoices/0'), null);
  assert.equal(invoiceIdFromPath('/invoices/not-a-number'), null);
  assert.equal(tabForPath('/invoices/not-a-number'), null);
});
