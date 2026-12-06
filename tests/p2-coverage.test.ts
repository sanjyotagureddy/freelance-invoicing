import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CURRENT_SCHEMA_VERSION,
  getDataPaths,
  openDatabase,
  seedBusinessDefaults,
} from '../server/db/database.ts';
import { calculateInvoiceFinancials } from '../server/engine/calculator.ts';
import {
  authenticateUser,
  changeOwnPassword,
  createFirstAdmin,
  createUser,
  getSessionUser,
  pruneExpiredSessions,
  revokeUserSessions,
  updateUser,
} from '../server/services/authService.ts';
import {
  createBackup,
  exportRecoveryKeyForAdmin,
  getPairedKeyFilePath,
  importRecoveryKeyForAdmin,
  restoreBackup,
  rotateMasterKey,
} from '../server/services/backupService.ts';
import {
  cancelInvoice,
  createInvoice,
  recordInvoicePayment,
} from '../server/services/invoiceService.ts';
import { updateAppSettings } from '../server/services/settingsService.ts';
import { checkLatestRelease, getCurrentAppVersion } from '../server/services/updateService.ts';
import {
  getPasskeyStatus,
  listUserPasskeys,
  removeUserPasskey,
  resolveWebAuthnOrigin,
} from '../server/services/webauthnService.ts';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  encryptWithKey,
  getAccountLast4,
  getKeyringPath,
  getNextKeyPath,
  getPrevKeyPath,
  hashSessionToken,
  prepareKeyRotation,
  resetMasterKeyCache,
} from '../server/utils/crypto.ts';
import { AppError, badRequest, conflict, notFound } from '../server/utils/errors.ts';
import {
  formatUpdaterError,
  getGitHubReleaseUrl,
  normalizeReleaseNotes,
} from '../shared/updateUtils.ts';
import { detectWindowsSigningMode } from '../scripts/build-release.mjs';

test('P2: AppError helpers and updateService version/feed gating', async () => {
  assert.equal(badRequest('bad').statusCode, 400);
  assert.equal(notFound('missing').statusCode, 404);
  assert.equal(conflict('dup').statusCode, 409);
  assert.ok(badRequest('x') instanceof AppError);

  const prevVer = process.env.LEKHYRA_APP_VERSION;
  const prevFeed = process.env.LEKHYRA_UPDATE_FEED_URL;
  const prevPackaged = process.env.LEKHYRA_PACKAGED;
  try {
    process.env.LEKHYRA_APP_VERSION = '2.4.6';
    assert.equal(getCurrentAppVersion(), '2.4.6');

    let fetchedUrl = '';
    process.env.LEKHYRA_UPDATE_FEED_URL = 'http://127.0.0.1:9999/mock-feed.json';
    process.env.LEKHYRA_PACKAGED = '1';
    await checkLatestRelease(async (input) => {
      fetchedUrl = String(input);
      return new Response(null, { status: 404 });
    });
    assert.ok(
      fetchedUrl.startsWith('https://api.github.com/'),
      'Expected packaged build to ignore LEKHYRA_UPDATE_FEED_URL'
    );
  } finally {
    if (prevVer !== undefined) process.env.LEKHYRA_APP_VERSION = prevVer;
    else delete process.env.LEKHYRA_APP_VERSION;
    if (prevFeed !== undefined) process.env.LEKHYRA_UPDATE_FEED_URL = prevFeed;
    else delete process.env.LEKHYRA_UPDATE_FEED_URL;
    if (prevPackaged !== undefined) process.env.LEKHYRA_PACKAGED = prevPackaged;
    else delete process.env.LEKHYRA_PACKAGED;
  }
});

test('P2: FY boundary (31 Mar vs 1 Apr), odd-paise CGST/SGST split, and TDS threshold crossing mid-year', () => {
  const db = openDatabase(':memory:');
  try {
    const bizId = Number(
      db
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address, invoice_prefix)
           VALUES ('Engine Biz', 'Engine Biz LLP', '27', 'Maharashtra', 'Mumbai', 'ENG')`
        )
        .run().lastInsertRowid
    );
    seedBusinessDefaults(db, bizId, {
      gstEnabled: true,
      gstin: '27AAAAB1234C1Z5',
      registrationType: 'REGULAR',
      effectiveFrom: '2025-04-01',
      financialYear: '2025-26',
    });

    const rate5Id = Number(
      db
        .prepare(
          `INSERT INTO gst_rates (business_id, name, rate_bps, cgst_bps, sgst_bps, igst_bps, taxability_type, effective_from, is_active)
           VALUES (?, 'GST 5%', 500, 250, 250, 500, 'TAXABLE', '2025-04-01', 1)`
        )
        .run(bizId).lastInsertRowid
    );

    const rule194J = db
      .prepare("SELECT id FROM tds_rules WHERE business_id = ? AND section = '194J' LIMIT 1")
      .get(bizId) as { id: number };

    const clientId = Number(
      db
        .prepare(
          `INSERT INTO clients (business_id, name, billing_address, state_code, state_name, gst_treatment, default_gst_rate_id, default_tds_rule_id)
           VALUES (?, 'Local Client', 'Mumbai', '27', 'Maharashtra', 'REGISTERED', ?, ?)`
        )
        .run(bizId, rate5Id, rule194J.id).lastInsertRowid
    );

    // 1. FY boundary: 31 Mar 2026 -> 2025-26, 1 Apr 2026 -> 2026-27
    const mar31 = calculateInvoiceFinancials(db, {
      businessId: bizId,
      clientId,
      invoiceDate: '2026-03-31',
      pricingMode: 'EXCLUSIVE',
      roundingMode: 'NONE',
      items: [{ description: 'Advisory', quantityMilli: 1000, unitPricePaise: 10000 }],
    });
    assert.equal(mar31.financialYear, '2025-26');

    const apr1 = calculateInvoiceFinancials(db, {
      businessId: bizId,
      clientId,
      invoiceDate: '2026-04-01',
      pricingMode: 'EXCLUSIVE',
      roundingMode: 'NONE',
      items: [{ description: 'Advisory', quantityMilli: 1000, unitPricePaise: 10000 }],
    });
    assert.equal(apr1.financialYear, '2026-27');

    // 2. Odd-paise CGST + SGST split: 100 paise * 5% = 5 paise total GST -> cgst + sgst === 5
    const oddPaise = calculateInvoiceFinancials(db, {
      businessId: bizId,
      clientId,
      invoiceDate: '2026-04-15',
      pricingMode: 'EXCLUSIVE',
      roundingMode: 'NONE',
      items: [{ description: 'Odd Paise Fee', quantityMilli: 1000, unitPricePaise: 100 }],
    });
    assert.equal(oddPaise.gstAmountPaise, 5);
    assert.equal(oddPaise.cgstPaise + oddPaise.sgstPaise, 5);

    // 3. TDS threshold crossing mid-year (194J threshold = Rs 30,000 = 3,000,000 paise)
    const belowRes = createInvoice(
      db,
      bizId,
      {
        clientId,
        invoiceDate: '2026-05-01',
        status: 'ISSUED',
        discountType: 'NONE',
        discountValue: 0,
        roundingMode: 'NONE',
        items: [{ description: 'Phase 1', quantityMilli: 1000, unitPricePaise: 2000000 }],
        tds: { enforceThreshold: true },
      },
      'tester'
    );
    assert.equal(belowRes.calculation.tds.thresholdExceeded, false);
    assert.equal(belowRes.calculation.tdsDeductionPaise, 0);

    const crossingRes = createInvoice(
      db,
      bizId,
      {
        clientId,
        invoiceDate: '2026-06-01',
        status: 'ISSUED',
        discountType: 'NONE',
        discountValue: 0,
        roundingMode: 'NONE',
        items: [{ description: 'Phase 2', quantityMilli: 1000, unitPricePaise: 2000000 }],
        tds: { enforceThreshold: true },
      },
      'tester'
    );
    assert.equal(crossingRes.calculation.tds.thresholdExceeded, true);
    assert.equal(crossingRes.calculation.tdsDeductionPaise, 200000);

    // 4. Service-layer payment + cancel round-trip
    const payRes = recordInvoicePayment(
      db,
      bizId,
      crossingRes.invoice.id,
      {
        paymentDate: '2026-06-10',
        amountPaise: 100000,
        paymentMode: 'NEFT',
      },
      'tester'
    );
    assert.equal(payRes.invoice.status, 'PARTIALLY_PAID');

    const cancelled = cancelInvoice(db, bizId, belowRes.invoice.id, 'tester', 'Test cancel');
    assert.equal(cancelled.status, 'CANCELLED');
  } finally {
    db.close();
  }
});

test('P2: Encrypted bank restore round-trip with rotated key and missing key detection', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lekhyra-p2-restore-'));
  const prevDataDir = process.env.DATA_DIR;
  process.env.DATA_DIR = tempRoot;
  resetMasterKeyCache();

  const dbPath = path.join(tempRoot, 'live.db');
  const paths = getDataPaths(dbPath);
  const db = openDatabase(dbPath);
  const ctx = { db, paths };

  try {
    const bizId = Number(
      db
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address)
           VALUES ('Crypto Biz', 'Crypto Biz', '27', 'Maharashtra', 'Mumbai')`
        )
        .run().lastInsertRowid
    );
    const acctInsert = db
      .prepare(
        `INSERT INTO bank_accounts (
          business_id, account_holder, bank_name, account_number_encrypted, account_number_last4, ifsc
        ) VALUES (?, 'Crypto Biz', 'Test Bank', ?, ?, 'TEST0001')`
      )
      .run(bizId, encryptSensitiveText('987654321012'), getAccountLast4('987654321012'));
    const acctId = Number(acctInsert.lastInsertRowid);

    // Export portable recovery key before rotating
    const recoveryBeforeRotate = exportRecoveryKeyForAdmin(ctx, 'StrongRecoveryPass123!', 'admin');

    // Backup A under initial key (with paired per-backup key file)
    updateAppSettings(db, paths, { includeKeyInBackup: true }, 'admin');
    const dirA = path.join(tempRoot, 'backup-shared');
    const bA = createBackup(ctx, false, 'admin', dirA);
    const pairedKeyA = getPairedKeyFilePath(bA.filePath);
    assert.ok(fs.existsSync(pairedKeyA));

    // Backup A-unpaired under initial key (without paired key copy)
    updateAppSettings(db, paths, { includeKeyInBackup: false }, 'admin');
    const dirUnpaired = path.join(tempRoot, 'backup-a-unpaired');
    const bAUnpaired = createBackup(ctx, false, 'admin', dirUnpaired);
    assert.equal(fs.existsSync(getPairedKeyFilePath(bAUnpaired.filePath)), false);

    // Rotate master key and verify live row decrypts with new key + AAD,
    // and Backup B in the SAME folder writes its own key file without overwriting Backup A's key
    updateAppSettings(db, paths, { includeKeyInBackup: true }, 'admin');
    rotateMasterKey(ctx, 'admin');
    const rotatedRow = ctx.db
      .prepare('SELECT id, account_number_encrypted FROM bank_accounts WHERE business_id = ?')
      .get(bizId) as { id: number; account_number_encrypted: string };
    assert.match(rotatedRow.account_number_encrypted, /^v2:[0-9a-f]{12}:/);
    assert.equal(
      decryptSensitiveText(rotatedRow.account_number_encrypted, `bank_accounts:${rotatedRow.id}`),
      '987654321012'
    );
    const bB = createBackup(ctx, false, 'admin', dirA);
    const pairedKeyB = getPairedKeyFilePath(bB.filePath);
    assert.notEqual(pairedKeyA, pairedKeyB);
    assert.ok(fs.existsSync(pairedKeyA));
    assert.ok(fs.existsSync(pairedKeyB));

    // Simulate restoring unpaired Backup A onto a clean machine without Key A -> warns & fails decrypt
    for (const p of [
      ctx.paths.keyPath,
      getPrevKeyPath(ctx.paths.keyPath),
      getKeyringPath(ctx.paths.keyPath),
    ]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    resetMasterKeyCache();
    const unpairedRestore = restoreBackup(ctx, bAUnpaired.filePath, 'admin');
    assert.equal(unpairedRestore.decryptionCheck.ok, false);
    assert.ok(unpairedRestore.warning && unpairedRestore.warning.length > 0);
    const rowAfterUnpaired = ctx.db
      .prepare('SELECT id, account_number_encrypted FROM bank_accounts WHERE business_id = ?')
      .get(bizId) as { id: number; account_number_encrypted: string };
    assert.throws(() =>
      decryptSensitiveText(rowAfterUnpaired.account_number_encrypted, `bank_accounts:${acctId}`)
    );

    // Importing portable recovery key unlocks the restored DB immediately
    const imported = importRecoveryKeyForAdmin(
      ctx,
      { bundleJson: recoveryBeforeRotate.recoveryBundleJson, passphrase: 'StrongRecoveryPass123!' },
      'admin'
    );
    assert.equal(imported.decryptionCheck.ok, true);
    assert.equal(
      decryptSensitiveText(
        rowAfterUnpaired.account_number_encrypted,
        `bank_accounts:${rowAfterUnpaired.id}`
      ),
      '987654321012'
    );

    // Restore paired Backup A -> automatically restores paired key and decrypts cleanly
    fs.rmSync(ctx.paths.backupsDir, { recursive: true, force: true });
    const pairedRestore = restoreBackup(ctx, bA.filePath, 'admin');
    assert.equal(pairedRestore.decryptionCheck.ok, true);
    const rowAfterPaired = ctx.db
      .prepare('SELECT id, account_number_encrypted FROM bank_accounts WHERE business_id = ?')
      .get(bizId) as { id: number; account_number_encrypted: string };
    assert.equal(
      decryptSensitiveText(
        rowAfterPaired.account_number_encrypted,
        `bank_accounts:${rowAfterPaired.id}`
      ),
      '987654321012'
    );

    // Missing all local key/keyring files altogether -> decrypt throws instead of silently succeeding
    for (const p of [
      ctx.paths.keyPath,
      getPrevKeyPath(ctx.paths.keyPath),
      getKeyringPath(ctx.paths.keyPath),
    ]) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    resetMasterKeyCache();
    assert.throws(() =>
      decryptSensitiveText(
        rowAfterPaired.account_number_encrypted,
        `bank_accounts:${rowAfterPaired.id}`
      )
    );
  } finally {
    try {
      ctx.db.close();
    } catch {
      // ignore
    }
    if (prevDataDir !== undefined) process.env.DATA_DIR = prevDataDir;
    else delete process.env.DATA_DIR;
    resetMasterKeyCache();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('P2: Old-schema fixture migration adds missing columns and template constraint cleanly', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lekhyra-p2-mig-'));
  const oldDbPath = path.join(tempDir, 'old.db');
  const rawDb = new DatabaseSync(oldDbPath);

  try {
    rawDb.exec(`
      CREATE TABLE businesses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        legal_name TEXT NOT NULL,
        state_code TEXT NOT NULL,
        state_name TEXT NOT NULL,
        address TEXT NOT NULL,
        pan TEXT,
        email TEXT,
        phone TEXT,
        base_currency TEXT NOT NULL DEFAULT 'INR',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO businesses (name, legal_name, state_code, state_name, address)
      VALUES ('Legacy Firm', 'Legacy Firm', '27', 'Maharashtra', 'Pune');

      CREATE TABLE invoice_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        business_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        layout_style TEXT NOT NULL DEFAULT 'EXECUTIVE_BAND'
          CHECK (layout_style IN ('EXECUTIVE_BAND', 'CLASSIC_LEDGER', 'MINIMAL_SLATE')),
        accent_color TEXT NOT NULL DEFAULT '#1E3A8A',
        show_tax_section INTEGER NOT NULL DEFAULT 1,
        show_bank_section INTEGER NOT NULL DEFAULT 1,
        show_upi INTEGER NOT NULL DEFAULT 1,
        show_tds_section INTEGER NOT NULL DEFAULT 1,
        show_sac_code INTEGER NOT NULL DEFAULT 1,
        show_place_of_supply INTEGER NOT NULL DEFAULT 1,
        show_rounding_adjustment INTEGER NOT NULL DEFAULT 1,
        footer_notes TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO invoice_templates (business_id, name, layout_style, is_default)
      VALUES (1, 'Legacy Clean', 'EXECUTIVE_BAND', 1);
    `);
  } finally {
    rawDb.close();
  }

  const migrated = openDatabase(oldDbPath);
  try {
    const biz = migrated
      .prepare(
        'SELECT invoice_prefix, next_invoice_seq, seq_padding, is_active FROM businesses WHERE id = 1'
      )
      .get() as {
      invoice_prefix: string;
      next_invoice_seq: number;
      seq_padding: number;
      is_active: number;
    };
    assert.equal(biz.invoice_prefix, 'INV');
    assert.equal(biz.next_invoice_seq, 1);
    assert.equal(biz.seq_padding, 4);
    assert.equal(biz.is_active, 1);

    // Migration upgrades existing businesses to all 4 templates and allows inserting another PRINTER_FRIENDLY row
    migrated
      .prepare(
        `INSERT INTO invoice_templates (business_id, name, layout_style, is_default)
         VALUES (1, 'B&W', 'PRINTER_FRIENDLY', 0)`
      )
      .run();
    const tmpls = migrated.prepare('SELECT COUNT(*) AS cnt FROM invoice_templates').get() as {
      cnt: number;
    };
    assert.equal(tmpls.cnt, 5);

    // Versioned migration stamps user_version and enforces hardened connection PRAGMAs
    const verRow = migrated.prepare('PRAGMA user_version').get() as { user_version: number };
    assert.equal(verRow.user_version, CURRENT_SCHEMA_VERSION);
    const fkRow = migrated.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
    assert.equal(fkRow.foreign_keys, 1);
    const trustedRow = migrated.prepare('PRAGMA trusted_schema').get() as {
      trusted_schema: number;
    };
    assert.equal(trustedRow.trusted_schema, 0);
    const busyRow = migrated.prepare('PRAGMA busy_timeout').get() as { timeout: number };
    assert.equal(busyRow.timeout, 5000);

    // Pre-migration VACUUM INTO snapshot was taken automatically
    const snapDir = path.join(tempDir, 'backups');
    const snaps = fs.existsSync(snapDir) ? fs.readdirSync(snapDir) : [];
    assert.ok(snaps.some((f) => f.startsWith(`pre-migration-v0-to-v${CURRENT_SCHEMA_VERSION}-`)));

    // Future schema version must be refused cleanly
    migrated.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION + 5};`);
    migrated.close();
    assert.throws(
      () => openDatabase(oldDbPath),
      (err: unknown) => err instanceof AppError && err.code === 'SCHEMA_VERSION_TOO_NEW'
    );
  } finally {
    try {
      migrated.close();
    } catch {
      // already closed after future-version check
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('P2: Auth session revocation and passkey credential lifecycle', () => {
  const db = openDatabase(':memory:');
  try {
    const { user, token } = createFirstAdmin(db, {
      username: 'secadmin',
      fullName: 'Sec Admin',
      password: 'VeryStrongPassword123!',
    });
    assert.ok(getSessionUser(db, token));

    // Seed a passkey credential and test status/list/remove
    db.prepare(
      `INSERT INTO webauthn_credentials (id, user_id, public_key_b64, counter, device_name)
       VALUES ('cred-1', ?, 'AQID', 1, 'Test Key')`
    ).run(user.id);

    const status = getPasskeyStatus(db, 'secadmin');
    assert.equal(status.enrolledCount, 1);
    assert.equal(status.hasUserPasskeys, true);
    assert.equal(listUserPasskeys(db, user.id).length, 1);
    assert.equal(removeUserPasskey(db, user, 'cred-1'), true);
    assert.equal(listUserPasskeys(db, user.id).length, 0);

    // Admin password reset revokes active session; revokeUserSessions clears active sessions
    updateUser(db, { id: user.id, newPassword: 'AnotherStrongPassword123!' }, 'secadmin');
    assert.equal(getSessionUser(db, token), null);
    const secondLogin = authenticateUser(db, 'secadmin', 'AnotherStrongPassword123!');
    assert.ok(getSessionUser(db, secondLogin.token));
    const revoked = revokeUserSessions(db, user.id, 'secadmin');
    assert.equal(revoked.revokedCount, 1);
    assert.equal(getSessionUser(db, secondLogin.token), null);

    // S4: Sessions are stored SHA-256 hashed, slide on activity, and purge expired rows
    const storedHashedSession = db
      .prepare('SELECT token FROM sessions WHERE token = ?')
      .get(hashSessionToken(secondLogin.token));
    assert.equal(storedHashedSession, undefined);

    const activeLogin1 = authenticateUser(db, 'secadmin', 'AnotherStrongPassword123!');
    const activeLogin2 = authenticateUser(db, 'secadmin', 'AnotherStrongPassword123!');
    assert.equal(
      db.prepare('SELECT token FROM sessions WHERE token = ?').get(activeLogin1.token),
      undefined
    );
    assert.ok(
      db
        .prepare('SELECT token FROM sessions WHERE token = ?')
        .get(hashSessionToken(activeLogin1.token))
    );

    // Near-expiry session slides back out to ~7 days on active getSessionUser
    const twoDaysLeftIso = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(
      twoDaysLeftIso,
      hashSessionToken(activeLogin1.token)
    );
    assert.ok(getSessionUser(db, activeLogin1.token));
    const slidRow = db
      .prepare('SELECT expires_at FROM sessions WHERE token = ?')
      .get(hashSessionToken(activeLogin1.token)) as { expires_at: string };
    assert.ok(Date.parse(slidRow.expires_at) > Date.now() + 6.5 * 24 * 60 * 60 * 1000);

    // Expired row is purged cleanly
    db.prepare(
      "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES ('expired-hash', ?, '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z')"
    ).run(user.id);
    assert.equal(pruneExpiredSessions(db), 1);

    // S4: changeOwnPassword keeps caller session and revokes other sessions
    changeOwnPassword(
      db,
      user.id,
      'AnotherStrongPassword123!',
      'SelfChangedPass123!',
      activeLogin1.token
    );
    assert.ok(getSessionUser(db, activeLogin1.token));
    assert.equal(getSessionUser(db, activeLogin2.token), null);

    // S4: Admin password reset and deactivation clear user's passkeys
    const worker = createUser(
      db,
      {
        username: 'worker1',
        fullName: 'Worker One',
        password: 'WorkerPassword123!',
        role: 'accountant',
      },
      'secadmin'
    );
    db.prepare(
      `INSERT INTO webauthn_credentials (id, user_id, public_key_b64, counter, device_name)
       VALUES ('cred-worker-1', ?, 'AQID', 1, 'Worker Key')`
    ).run(worker.id);
    assert.equal(listUserPasskeys(db, worker.id).length, 1);
    updateUser(db, { id: worker.id, newPassword: 'WorkerResetPassword123!' }, 'secadmin');
    assert.equal(listUserPasskeys(db, worker.id).length, 0);

    // S4: Deactivated user gets identical 401 message; repeated failures throttle and log lockout ONCE
    updateUser(db, { id: worker.id, isActive: false }, 'secadmin');
    assert.throws(
      () => authenticateUser(db, 'worker1', 'WorkerResetPassword123!', '10.0.0.5'),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 401 &&
        err.message === 'Invalid username or password.'
    );
    for (let i = 0; i < 6; i++) {
      try {
        authenticateUser(db, 'nobody_user', 'WrongPassword123!', '10.0.0.99');
      } catch {
        // expected 401 for first 5, 429 afterwards
      }
    }
    assert.throws(
      () => authenticateUser(db, 'nobody_user', 'WrongPassword123!', '10.0.0.99'),
      (err: unknown) =>
        err instanceof AppError && err.statusCode === 429 && err.code === 'LOGIN_LOCKED_OUT'
    );
    const lockoutLogs = db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = 'AUTH_LOCKOUT' AND changed_by = 'nobody_user'"
      )
      .get() as { cnt: number };
    assert.equal(lockoutLogs.cnt, 1);

    // C7: resolveWebAuthnOrigin ignores untrusted Origin/IP headers and pins localhost
    const fakeUntrustedReq = {
      headers: { origin: 'https://evil.example.com', host: 'evil.example.com' },
      socket: { localPort: 45123 },
    } as any;
    assert.deepEqual(resolveWebAuthnOrigin(fakeUntrustedReq), {
      rpID: 'localhost',
      origin: 'http://localhost:45123',
    });

    const devReq = {
      headers: { origin: 'http://localhost:5173', host: 'localhost:3001' },
      socket: { localPort: 3001 },
    } as any;
    assert.deepEqual(resolveWebAuthnOrigin(devReq, { pinnedOrigins: ['http://localhost:5173'] }), {
      rpID: 'localhost',
      origin: 'http://localhost:5173',
    });
  } finally {
    db.close();
  }
});

test('Updater helpers sanitize release notes and detect Windows signing modes', () => {
  assert.equal(
    normalizeReleaseNotes('<p>Fix <strong>bug</strong></p><ul><li>Item 1</li></ul>'),
    'Fix bug\n• Item 1'
  );
  assert.equal(
    getGitHubReleaseUrl('v1.2.3'),
    'https://github.com/sanjyotagureddy/freelance-invoicing/releases/tag/v1.2.3'
  );
  assert.match(
    formatUpdaterError(new Error('ERR_UPDATER_INVALID_SIGNATURE')),
    /publisher certificate/i
  );
  assert.match(formatUpdaterError(new Error('Cannot find latest.yml')), /latest\.yml/i);

  assert.equal(detectWindowsSigningMode({}).kind, 'none');
  assert.equal(detectWindowsSigningMode({ WIN_CSC_LINK: 'cert.pfx' }).kind, 'pfx');
  const azure = detectWindowsSigningMode({
    AZURE_TENANT_ID: 't',
    AZURE_CLIENT_ID: 'c',
    AZURE_CLIENT_SECRET: 's',
    AZURE_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net/',
    AZURE_SIGNING_ACCOUNT: 'acct',
    AZURE_SIGNING_PROFILE: 'prof',
    AZURE_SIGNING_PUBLISHER: 'CN=Lekhyra',
  });
  assert.equal(azure.kind, 'azure');
  assert.equal(azure.extraBuilderArgs.length, 4);
  assert.throws(() =>
    detectWindowsSigningMode({
      AZURE_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net/',
      AZURE_SIGNING_ACCOUNT: 'acct',
      AZURE_SIGNING_PROFILE: 'prof',
      AZURE_SIGNING_PUBLISHER: 'CN=Lekhyra',
    })
  );
});

test('S3: crash-safe rotation reconciles staged .next key after crash, binds AAD per row, and uses scrypt for env passphrase', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lekhyra-s3-crash-'));
  const prevDataDir = process.env.DATA_DIR;
  const prevEnvKey = process.env.BANK_ENCRYPTION_KEY;
  process.env.DATA_DIR = tempRoot;
  delete process.env.BANK_ENCRYPTION_KEY;
  resetMasterKeyCache();

  const dbPath = path.join(tempRoot, 'live.db');
  const db = openDatabase(dbPath);

  try {
    const bizId = Number(
      db
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address)
           VALUES ('S3 Biz', 'S3 Biz LLP', '27', 'Maharashtra', 'Pune')`
        )
        .run().lastInsertRowid
    );
    const bankInsert = db
      .prepare(
        `INSERT INTO bank_accounts (
          business_id, account_holder, bank_name, account_number_encrypted, account_number_last4, ifsc
        ) VALUES (?, 'S3 Biz', 'Axis', ?, ?, 'UTIB0001')`
      )
      .run(bizId, 'placeholder', '4455');
    const bankId = Number(bankInsert.lastInsertRowid);
    const v2Cipher = encryptSensitiveText('556677884455', `bank_accounts:${bankId}`);
    db.prepare('UPDATE bank_accounts SET account_number_encrypted = ? WHERE id = ?').run(
      v2Cipher,
      bankId
    );

    // AAD mismatch across row IDs must fail authentication
    assert.throws(() => decryptSensitiveText(v2Cipher, `bank_accounts:${bankId + 99}`));

    // Simulate crash during key rotation:
    // 1. Stage .next on disk
    const staged = prepareKeyRotation();
    const nextPath = getNextKeyPath();
    assert.ok(fs.existsSync(nextPath));

    // 2. Commit DB row encrypted with nextKey, then CRASH before calling commitNextKey()
    const reencrypted = encryptWithKey('556677884455', staged.nextKey, `bank_accounts:${bankId}`);
    db.prepare('UPDATE bank_accounts SET account_number_encrypted = ? WHERE id = ?').run(
      reencrypted,
      bankId
    );
    db.close();
    resetMasterKeyCache();

    // Verify crash state: master.key still holds old key while .next holds staged key
    const staleRawKey = fs.readFileSync(getDataPaths(dbPath).keyPath, 'utf8').trim();
    assert.notEqual(staleRawKey, staged.nextKey.toString('hex'));
    assert.ok(fs.existsSync(nextPath));

    // Reopen DB on startup -> reconcilePendingKeyRotation auto-promotes .next -> master.key cleanly
    const recoveredDb = openDatabase(dbPath);
    try {
      assert.equal(fs.existsSync(nextPath), false);
      assert.ok(fs.existsSync(getPrevKeyPath()));
      const row = recoveredDb
        .prepare('SELECT account_number_encrypted FROM bank_accounts WHERE id = ?')
        .get(bankId) as { account_number_encrypted: string };
      assert.equal(
        decryptSensitiveText(row.account_number_encrypted, `bank_accounts:${bankId}`),
        '556677884455'
      );
    } finally {
      recoveredDb.close();
    }

    // Non-hex BANK_ENCRYPTION_KEY uses scrypt (different from raw SHA-256)
    process.env.BANK_ENCRYPTION_KEY = 'custom-team-passphrase-for-ci';
    resetMasterKeyCache();
    const envCt = encryptSensitiveText('998877665544', 'bank_accounts:1');
    assert.equal(decryptSensitiveText(envCt, 'bank_accounts:1'), '998877665544');
  } finally {
    delete process.env.BANK_ENCRYPTION_KEY;
    if (prevEnvKey !== undefined) process.env.BANK_ENCRYPTION_KEY = prevEnvKey;
    if (prevDataDir !== undefined) process.env.DATA_DIR = prevDataDir;
    else delete process.env.DATA_DIR;
    resetMasterKeyCache();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
