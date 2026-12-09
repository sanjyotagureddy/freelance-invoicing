import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { getDataPaths, openDatabase } from '../server/db/database.ts';
import { createFirstAdmin } from '../server/services/authService.js';
import { createApp, type CreateAppOptions } from '../server/index.ts';
import { generateSetupCode } from '../server/utils/apiSecurity.ts';

async function startConfiguredServer(options: CreateAppOptions = {}) {
  const paths = getDataPaths(':memory:');
  const db = openDatabase(':memory:');
  const ctx = { db, paths };
  const app = createApp(ctx, options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return {
    db,
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolve();
        });
      }),
  };
}

function rawHttpRequest(opts: {
  port: number;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: opts.port,
        path: opts.path,
        method: opts.method || 'GET',
        headers: opts.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

test('S1: security headers, Host header validation, and strict CORS policy', async () => {
  const srv = await startConfiguredServer({
    mode: 'web',
    setupCode: generateSetupCode(),
    allowedOrigins: ['http://localhost:5173'],
  });

  try {
    // 1. Security headers present and x-powered-by disabled
    const okRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: { Host: `127.0.0.1:${srv.port}` },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers['x-powered-by'], undefined);
    assert.equal(okRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(okRes.headers['referrer-policy'], 'no-referrer');
    assert.equal(okRes.headers['x-frame-options'], 'DENY');
    const csp = String(okRes.headers['content-security-policy'] || '');
    assert.ok(csp.includes("frame-ancestors 'none'"));
    assert.ok(csp.includes("default-src 'self'"));

    // 2. Host header DNS-rebinding defence
    for (const badHost of [
      'attacker.example',
      `attacker.example:${srv.port}`,
      '127.0.0.1:9999',
      '127.0.0.1',
    ]) {
      const res = await rawHttpRequest({
        port: srv.port,
        path: '/api/health',
        headers: { Host: badHost },
      });
      assert.equal(res.status, 403, `Expected Host "${badHost}" to be rejected`);
    }

    const localhostHostRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: { Host: `localhost:${srv.port}` },
    });
    assert.equal(localhostHostRes.status, 200);

    // 3. Disallowed Origin rejected (preflight & POST /auth/setup) with no ACAO header
    const evilPreflight = await rawHttpRequest({
      port: srv.port,
      path: '/api/auth/setup',
      method: 'OPTIONS',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Authorization, Content-Type',
      },
    });
    assert.equal(evilPreflight.status, 403);
    assert.equal(evilPreflight.headers['access-control-allow-origin'], undefined);

    const evilPost = await rawHttpRequest({
      port: srv.port,
      path: '/api/auth/setup',
      method: 'POST',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username: 'attacker',
        fullName: 'Evil',
        password: 'LongEnoughPassword123!',
      }),
    });
    assert.equal(evilPost.status, 403);
    assert.equal(evilPost.headers['access-control-allow-origin'], undefined);

    // 4. Configured Vite dev origin allowed explicitly (never wildcard *)
    const devOriginRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: 'http://localhost:5173',
      },
    });
    assert.equal(devOriginRes.status, 200);
    assert.equal(devOriginRes.headers['access-control-allow-origin'], 'http://localhost:5173');

    // 5. Same-origin requests allowed without wildcard CORS
    const sameOriginRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: `http://127.0.0.1:${srv.port}`,
      },
    });
    assert.equal(sameOriginRes.status, 200);
    assert.equal(sameOriginRes.headers['access-control-allow-origin'], undefined);

    const sameHttpsLoopbackOriginRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: {
        Host: `localhost:${srv.port}`,
        Origin: `https://localhost:${srv.port}`,
      },
    });
    assert.equal(sameHttpsLoopbackOriginRes.status, 200);
    assert.equal(sameHttpsLoopbackOriginRes.headers['access-control-allow-origin'], undefined);

    // 6. lekhyra.com and www.lekhyra.com hosts & HTTP/HTTPS origins allowed in web mode; lookalikes rejected
    for (const validHost of [
      'lekhyra.com',
      'www.lekhyra.com',
      'lekhyra.com:443',
      `lekhyra.com:${srv.port}`,
    ]) {
      const hostRes = await rawHttpRequest({
        port: srv.port,
        path: '/api/health',
        headers: { Host: validHost },
      });
      assert.equal(hostRes.status, 200, `Expected Host "${validHost}" to be accepted in web mode`);
    }

    // Same-origin script/module & API requests from http://lekhyra.com:<port>
    const sameHttpHostOriginRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: {
        Host: `lekhyra.com:${srv.port}`,
        Origin: `http://lekhyra.com:${srv.port}`,
      },
    });
    assert.equal(sameHttpHostOriginRes.status, 200);

    for (const validOrigin of ['https://lekhyra.com', 'https://www.lekhyra.com']) {
      const originRes = await rawHttpRequest({
        port: srv.port,
        path: '/api/health',
        headers: {
          Host: 'lekhyra.com',
          Origin: validOrigin,
        },
      });
      assert.equal(originRes.status, 200);
    }

    // Also verify cross-host from https://www.lekhyra.com to lekhyra.com includes ACAO header
    const wwwCrossRes = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: {
        Host: 'lekhyra.com',
        Origin: 'https://www.lekhyra.com',
      },
    });
    assert.equal(wwwCrossRes.status, 200);
    assert.equal(wwwCrossRes.headers['access-control-allow-origin'], 'https://www.lekhyra.com');

    for (const spoofedHost of [
      'evil-lekhyra.com',
      'lekhyra.com.attacker.example',
      'notlekhyra.com',
    ]) {
      const spoofRes = await rawHttpRequest({
        port: srv.port,
        path: '/api/health',
        headers: { Host: spoofedHost },
      });
      assert.equal(spoofRes.status, 403, `Expected spoofed Host "${spoofedHost}" to be rejected`);
    }
  } finally {
    await srv.close();
  }
});

test('S1: Electron mode enforces per-launch API secret, disables external CORS, and allows secret-authenticated setup', async () => {
  const apiSecret = crypto.randomBytes(32).toString('hex');
  const srv = await startConfiguredServer({
    mode: 'electron',
    apiSecret,
    allowedOrigins: ['http://localhost:5173'], // must still be ignored in electron mode
  });

  try {
    // External origin blocked even if allowedOrigins was passed
    const crossOrigin = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: {
        Host: `127.0.0.1:${srv.port}`,
        Origin: 'http://localhost:5173',
      },
    });
    assert.equal(crossOrigin.status, 403);

    // Electron mode must also reject external web hosts like lekhyra.com
    const electronExternalHost = await rawHttpRequest({
      port: srv.port,
      path: '/api/health',
      headers: {
        Host: 'lekhyra.com',
      },
    });
    assert.equal(electronExternalHost.status, 403);

    // Missing or wrong API secret rejected on all /api routes
    for (const path of ['/api/health', '/api/auth/setup-status', '/api/auth/setup']) {
      const missingRes = await fetch(`${srv.baseUrl}${path}`, {
        method: path.endsWith('/setup') ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: path.endsWith('/setup') ? '{}' : undefined,
      });
      assert.equal(missingRes.status, 403, `Expected ${path} without secret to return 403`);

      const wrongRes = await fetch(`${srv.baseUrl}${path}`, {
        method: path.endsWith('/setup') ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Lekhyra-Secret': 'wrong-secret',
        },
        body: path.endsWith('/setup') ? '{}' : undefined,
      });
      assert.equal(wrongRes.status, 403, `Expected ${path} with wrong secret to return 403`);
    }

    // Valid secret works and reports requiresSetupCode: false
    const statusRes = await fetch(`${srv.baseUrl}/api/auth/setup-status`, {
      headers: { 'X-Lekhyra-Secret': apiSecret },
    });
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as {
      needsSetup: boolean;
      requiresSetupCode: boolean;
    };
    assert.equal(statusData.needsSetup, true);
    assert.equal(statusData.requiresSetupCode, false);

    // Concurrent /api/auth/setup with valid secret: only one admin created (409 for loser)
    const [r1, r2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Lekhyra-Secret': apiSecret,
        },
        body: JSON.stringify({
          username: 'admin1',
          fullName: 'First Admin',
          password: 'AdminPassword123!',
        }),
      }),
      fetch(`${srv.baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Lekhyra-Secret': apiSecret,
        },
        body: JSON.stringify({
          username: 'admin2',
          fullName: 'Second Admin',
          password: 'AdminPassword123!',
        }),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const userCount = (srv.db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number })
      .cnt;
    assert.equal(userCount, 1);
  } finally {
    await srv.close();
  }
});

test('S1: Web mode guards /api/auth/setup with a one-time setup code', async () => {
  const setupCode = 'ABCD-1234-EF56';
  const srv = await startConfiguredServer({
    mode: 'web',
    setupCode,
  });

  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/auth/setup-status`);
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as {
      needsSetup: boolean;
      requiresSetupCode: boolean;
    };
    assert.equal(statusData.needsSetup, true);
    assert.equal(statusData.requiresSetupCode, true);

    // Missing setup code -> 403
    const missingCodeRes = await fetch(`${srv.baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        fullName: 'Admin',
        password: 'AdminPassword123!',
      }),
    });
    assert.equal(missingCodeRes.status, 403);

    // Wrong setup code -> 403
    const wrongCodeRes = await fetch(`${srv.baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        fullName: 'Admin',
        password: 'AdminPassword123!',
        setupCode: '0000-0000-0000',
      }),
    });
    assert.equal(wrongCodeRes.status, 403);

    // Valid setup code with invalid password -> 400 (does not consume setup code)
    const weakPwRes = await fetch(`${srv.baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        fullName: 'Admin',
        password: 'short',
        setupCode: 'abcd1234ef56',
      }),
    });
    assert.equal(weakPwRes.status, 400);

    // Valid setup code with valid payload -> 201
    const okSetupRes = await fetch(`${srv.baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        fullName: 'Admin',
        password: 'AdminPassword123!',
        setupCode: 'abcd-1234-ef56',
      }),
    });
    assert.equal(okSetupRes.status, 201);

    // Second attempt -> 409
    const repeatRes = await fetch(`${srv.baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin2',
        fullName: 'Admin 2',
        password: 'AdminPassword123!',
        setupCode,
      }),
    });
    assert.equal(repeatRes.status, 409);
  } finally {
    await srv.close();
  }
});

test('S1: /auth/setup-restore enforces setup code, restores existing workspace on first run, and locks after completion', async () => {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lekhyra-restore-src-'));
  const targetDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lekhyra-restore-dst-'));
  const backupFile = path.join(srcDir, 'snapshot.db');
  const setupCode = 'REST-1234-CODE';
  let dstSrv:
    | {
        db: ReturnType<typeof openDatabase>;
        baseUrl: string;
        close: () => Promise<void>;
      }
    | undefined;
  try {
    // 1. Create source backup DB with an admin + business
    const srcDb = openDatabase(path.join(srcDir, 'source.db'));
    try {
      createFirstAdmin(srcDb, {
        username: 'restored_admin',
        fullName: 'Restored Admin',
        password: 'RestoredPassword123!',
      });
      srcDb
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address, invoice_prefix)
           VALUES ('Restored Biz', 'Restored Biz LLP', '27', 'Maharashtra', 'Mumbai', 'RST')`
        )
        .run();
      srcDb.exec(`VACUUM INTO '${backupFile.replace(/'/g, "''")}'`);
    } finally {
      srcDb.close();
    }

    const dstPaths = {
      dataDir: targetDir,
      databasePath: path.join(targetDir, 'target.db'),
      backupsDir: path.join(targetDir, 'backups'),
      keyPath: path.join(targetDir, 'master.key'),
    };
    const dstDb = openDatabase(dstPaths.databasePath);
    const ctx = { db: dstDb, paths: dstPaths };
    const app = createApp(ctx, { setupCode });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    dstSrv = {
      db: dstDb,
      baseUrl: `http://127.0.0.1:${addr.port}`,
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

    const fileBase64 = fs.readFileSync(backupFile).toString('base64');

    // Missing/wrong setup code -> 403
    const badCode = await fetch(`${dstSrv.baseUrl}/api/auth/setup-restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileBase64, setupCode: 'WRONG' }),
    });
    assert.equal(badCode.status, 403);

    // Valid setup code -> 200 and flips needsSetup = false
    const okRes = await fetch(`${dstSrv.baseUrl}/api/auth/setup-restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileBase64, setupCode }),
    });
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as { restored: boolean; needsSetup: boolean };
    assert.equal(body.restored, true);
    assert.equal(body.needsSetup, false);

    // Repeating after restore -> 409
    const repeatRes = await fetch(`${dstSrv.baseUrl}/api/auth/setup-restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileBase64, setupCode }),
    });
    assert.equal(repeatRes.status, 409);

    const statusRes = await fetch(`${dstSrv.baseUrl}/api/auth/setup-status`);
    const statusJson = (await statusRes.json()) as { needsSetup: boolean; hasBusinesses: boolean };
    assert.equal(statusJson.needsSetup, false);
    assert.equal(statusJson.hasBusinesses, true);
  } finally {
    if (dstSrv) await dstSrv.close();
    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
});
