import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { z } from 'zod';
import { openDatabase } from '../server/db/database.ts';
import { createApp } from '../server/index.ts';
import { AppError, badRequest, normalizeRouteError } from '../server/utils/errors.ts';

async function startTempServer() {
  const db = openDatabase(':memory:');
  const app = createApp(db, {
    mode: 'electron',
    apiSecret: 'test-c6-secret',
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}

test('C6: normalizeRouteError maps Zod issues to fields and masks SQLite/FS internals', () => {
  const schema = z.object({
    username: z.string().min(1),
    amount: z.number().positive(),
  });
  let zodErr: unknown;
  try {
    schema.parse({ amount: -5 });
  } catch (err) {
    zodErr = err;
  }

  const normalizedZod = normalizeRouteError(zodErr);
  assert.equal(normalizedZod.statusCode, 400);
  assert.equal(normalizedZod.body.code, 'VALIDATION_ERROR');
  assert.ok(!normalizedZod.body.error.trim().startsWith('['));
  assert.equal(normalizedZod.body.fields?.length, 2);
  assert.equal(normalizedZod.body.fields?.[0]?.field, 'username');
  assert.match(normalizedZod.body.fields?.[0]?.message || '', /expected string|required/i);
  assert.equal(normalizedZod.body.fields?.[1]?.field, 'amount');
  assert.match(normalizedZod.body.fields?.[1]?.message || '', />0|greater than 0/i);

  const sqliteUnique = Object.assign(new Error('UNIQUE constraint failed: businesses.name'), {
    code: 'ERR_SQLITE_ERROR',
  });
  const normUnique = normalizeRouteError(sqliteUnique);
  assert.equal(normUnique.statusCode, 409);
  assert.equal(normUnique.body.code, 'CONFLICT');
  assert.ok(!normUnique.body.error.includes('businesses.name'));

  const sqliteSchemaErr = Object.assign(new Error('no such column: internal_secret_col'), {
    code: 'ERR_SQLITE_ERROR',
  });
  const normSqlite = normalizeRouteError(sqliteSchemaErr);
  assert.equal(normSqlite.statusCode, 500);
  assert.equal(normSqlite.body.code, 'INTERNAL_ERROR');
  assert.ok(!normSqlite.body.error.includes('internal_secret_col'));

  const fsPathErr = new Error(
    "ENOENT: no such file or directory, open 'C:\\Users\\Alice\\master.key'"
  );
  const normFs = normalizeRouteError(fsPathErr);
  assert.equal(normFs.statusCode, 500);
  assert.equal(normFs.body.code, 'INTERNAL_ERROR');
  assert.ok(!normFs.body.error.includes('master.key'));
  assert.ok(!normFs.body.error.includes('C:\\Users'));

  const appErr = badRequest('Invoice date is invalid.', 'INVALID_DATE', [
    { field: 'invoiceDate', message: 'Must be YYYY-MM-DD' },
  ]);
  const normApp = normalizeRouteError(appErr);
  assert.equal(normApp.statusCode, 400);
  assert.equal(normApp.body.code, 'INVALID_DATE');
  assert.deepEqual(normApp.body.fields, [{ field: 'invoiceDate', message: 'Must be YYYY-MM-DD' }]);
  assert.ok(appErr instanceof AppError);
});

test('C6: HTTP error middleware handles empty login Zod validation, malformed JSON, wrong auth, and 404 API paths', async () => {
  const srv = await startTempServer();
  const headers = {
    'Content-Type': 'application/json',
    'x-lekhyra-secret': 'test-c6-secret',
  };

  try {
    // 1. POST /api/auth/login with {} returns structured 400 with field errors (not raw Zod JSON dump)
    const emptyLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(emptyLogin.status, 400);
    const emptyBody = (await emptyLogin.json()) as {
      error: string;
      code: string;
      fields: Array<{ field: string; message: string }>;
    };
    assert.equal(emptyBody.code, 'VALIDATION_ERROR');
    assert.ok(!emptyBody.error.trim().startsWith('['));
    assert.ok(Array.isArray(emptyBody.fields));
    assert.ok(emptyBody.fields.some((f) => f.field === 'username'));
    assert.ok(emptyBody.fields.some((f) => f.field === 'password'));

    // 2. Invalid credentials returns 401 UNAUTHORIZED
    const badLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ username: 'nobody', password: 'wrongpassword' }),
    });
    assert.equal(badLogin.status, 401);
    const badBody = (await badLogin.json()) as { error: string; code: string };
    assert.equal(badBody.code, 'UNAUTHORIZED');
    assert.equal(badBody.error, 'Invalid username or password.');

    // 3. Malformed JSON body returns 400 INVALID_JSON
    const badJsonRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers,
      body: '{"broken":',
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = (await badJsonRes.json()) as { error: string; code: string };
    assert.equal(badJsonBody.code, 'INVALID_JSON');

    // 4. Unknown API route returns JSON 404 NOT_FOUND
    const unknownRes = await fetch(`${srv.baseUrl}/api/does-not-exist`, {
      headers: { 'x-lekhyra-secret': 'test-c6-secret' },
    });
    assert.equal(unknownRes.status, 404);
    const unknownBody = (await unknownRes.json()) as { error: string; code: string };
    assert.equal(unknownBody.code, 'NOT_FOUND');
  } finally {
    await srv.close();
  }
});
