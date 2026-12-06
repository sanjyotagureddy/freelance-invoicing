import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {
  isAllowedAppNavigationUrl,
  isAllowedExternalGitHubUrl,
  isAllowedSenderOrigin,
  validateSafeOpenTarget,
} from '../electron/security.ts';
import { ensureAllowedBackupDirExists } from '../server/utils/openTargetSecurity.ts';

test('S2: validates IPC sender origin and prevents renderer navigation escapes', () => {
  const appUrl = 'http://127.0.0.1:41234';

  assert.equal(isAllowedSenderOrigin('http://127.0.0.1:41234/', appUrl), true);
  assert.equal(isAllowedSenderOrigin('http://127.0.0.1:41234/settings', appUrl), true);
  assert.equal(isAllowedSenderOrigin('http://127.0.0.1:9999/', appUrl), false);
  assert.equal(isAllowedSenderOrigin('https://attacker.example/', appUrl), false);
  assert.equal(isAllowedSenderOrigin('file:///C:/evil.html', appUrl), false);
  assert.equal(isAllowedSenderOrigin(null, appUrl), false);

  assert.equal(isAllowedAppNavigationUrl('http://127.0.0.1:41234/invoices', appUrl), true);
  assert.equal(isAllowedAppNavigationUrl('blob:http://127.0.0.1:41234/1234-abcd', appUrl), true);
  assert.equal(isAllowedAppNavigationUrl('blob:https://evil.example/abcd', appUrl), false);
  assert.equal(isAllowedAppNavigationUrl('https://evil.example/login', appUrl), false);
  assert.equal(isAllowedAppNavigationUrl('javascript:alert(1)', appUrl), false);
});

test('S2: parses external GitHub URLs with strict host and path-segment equality', () => {
  assert.equal(isAllowedExternalGitHubUrl('https://github.com/sanjyotagureddy'), true);
  assert.equal(
    isAllowedExternalGitHubUrl('https://github.com/sanjyotagureddy/freelance-invoicing/releases'),
    true
  );
  assert.equal(isAllowedExternalGitHubUrl('https://github.com/sanjyotagureddyXYZ'), false);
  assert.equal(isAllowedExternalGitHubUrl('https://github.com/sanjyotagureddy-clone/repo'), false);
  assert.equal(isAllowedExternalGitHubUrl('http://github.com/sanjyotagureddy'), false);
  assert.equal(isAllowedExternalGitHubUrl('https://user@github.com/sanjyotagureddy'), false);
  assert.equal(isAllowedExternalGitHubUrl('https://evil.example/sanjyotagureddy'), false);
});

test('S2: validateSafeOpenTarget restricts desktop:openPath to safe dirs/non-executable files', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lekhyra-s2-open-'));
  const dataDir = path.join(tmpRoot, 'data');
  const backupsDir = path.join(dataDir, 'backups');
  const outsideDir = path.join(tmpRoot, 'outside');

  fs.mkdirSync(backupsDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const dbFile = path.join(backupsDir, 'manual-lekhyra.db');
  const keyFile = path.join(dataDir, 'master.key');
  const badScript = path.join(dataDir, 'payload.bat');
  const badExe = path.join(backupsDir, 'dropper.exe');
  const outsideFile = path.join(outsideDir, 'secret.txt');

  fs.writeFileSync(dbFile, 'sqlite-bytes');
  fs.writeFileSync(keyFile, '00'.repeat(32));
  fs.writeFileSync(badScript, 'calc.exe');
  fs.writeFileSync(badExe, 'mz');
  fs.writeFileSync(outsideFile, 'nope');

  try {
    // Allowed directories open directly
    const dirCheck = validateSafeOpenTarget(backupsDir, [dataDir, backupsDir]);
    assert.equal(dirCheck.ok, true);
    if (dirCheck.ok) {
      assert.equal(dirCheck.isDirectory, true);
      assert.equal(dirCheck.useShowInFolder, false);
    }

    // Safe files inside allowed directories use showItemInFolder instead of shell.openPath
    const dbCheck = validateSafeOpenTarget(dbFile, [dataDir, backupsDir]);
    assert.equal(dbCheck.ok, true);
    if (dbCheck.ok) {
      assert.equal(dbCheck.isDirectory, false);
      assert.equal(dbCheck.useShowInFolder, true);
    }

    const keyCheck = validateSafeOpenTarget(keyFile, [dataDir, backupsDir]);
    assert.equal(keyCheck.ok, true);

    // Executable/script files inside allowed roots are rejected
    assert.equal(validateSafeOpenTarget(badScript, [dataDir, backupsDir]).ok, false);
    assert.equal(validateSafeOpenTarget(badExe, [dataDir, backupsDir]).ok, false);

    // Paths outside allowed roots, traversal attempts, and URIs are rejected
    assert.equal(validateSafeOpenTarget(outsideDir, [dataDir, backupsDir]).ok, false);
    assert.equal(validateSafeOpenTarget(outsideFile, [dataDir, backupsDir]).ok, false);
    assert.equal(
      validateSafeOpenTarget(path.join(dataDir, '..', 'outside', 'secret.txt'), [
        dataDir,
        backupsDir,
      ]).ok,
      false
    );
    assert.equal(validateSafeOpenTarget('ms-msdt:/id', [dataDir, backupsDir]).ok, false);

    // Configured backup directories auto-create safely only when matching approved backup dirs
    const lazyBackupDir = path.join(tmpRoot, 'lazy-backup-dir');
    assert.equal(fs.existsSync(lazyBackupDir), false);
    ensureAllowedBackupDirExists(lazyBackupDir, [backupsDir, lazyBackupDir]);
    assert.equal(fs.existsSync(lazyBackupDir), true);

    const unrelatedMissingDir = path.join(tmpRoot, 'unrelated-missing-dir');
    ensureAllowedBackupDirExists(unrelatedMissingDir, [backupsDir, lazyBackupDir]);
    assert.equal(fs.existsSync(unrelatedMissingDir), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('S2: electron-builder fuses dependency resolves cleanly', () => {
  const req = createRequire(import.meta.url);
  const builderPkgDir = path.dirname(req.resolve('electron-builder/package.json'));
  const builderReq = createRequire(path.join(builderPkgDir, 'package.json'));
  const fuses = builderReq('@electron/fuses') as {
    flipFuses: unknown;
    FuseVersion: { V1: string };
    FuseV1Options: Record<string, number>;
  };
  assert.equal(typeof fuses.flipFuses, 'function');
  assert.equal(fuses.FuseVersion.V1, '1');
  assert.equal(typeof fuses.FuseV1Options.RunAsNode, 'number');
  assert.equal(typeof fuses.FuseV1Options.OnlyLoadAppFromAsar, 'number');
});
