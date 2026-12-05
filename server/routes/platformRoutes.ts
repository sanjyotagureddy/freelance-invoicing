import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  authenticateUser,
  changeOwnPassword,
  createFirstAdmin,
  createUser,
  deleteUserAccount,
  getUserAccessScope,
  listUsers,
  listUserTenantAccess,
  logoutSession,
  needsFirstRunSetup,
  PASSWORD_MIN_LENGTH,
  revokeUserSessions,
  setUserTenantAccess,
  updateUser,
} from '../services/authService.js';
import { seedDemoDataIfEmpty } from '../db/seedDemo.js';
import {
  archiveBackupsByMonth,
  checkDatabaseIntegrity,
  createBackup,
  ensureAutoBackupIfDue,
  exportDatabaseSnapshot,
  getBackupStatus,
  listBackups,
  restoreBackup,
  rotateMasterKey,
  verifyBackupFile,
  type DbContext,
} from '../services/backupService.js';
import { getAppSettings, updateAppSettings } from '../services/settingsService.js';
import { checkLatestRelease, getCurrentAppVersion } from '../services/updateService.js';
import {
  beginPasskeyAuthentication,
  beginPasskeyRegistration,
  finishPasskeyAuthentication,
  finishPasskeyRegistration,
  getPasskeyStatus,
  listUserPasskeys,
  removeUserPasskey,
} from '../services/webauthnService.js';
import { isMasterKeyProtectedOnDisk } from '../utils/crypto.js';
import { requireAdmin, requireAuth } from './middleware.js';

export function createPlatformRouter(ctx: DbContext): express.Router {
  const router = express.Router();

  // =========================================================================
  // AUTHENTICATION
  // =========================================================================
  const loginSchema = z.object({
    username: z.string().min(1),
    password: z.string().min(1),
  });

  router.post('/auth/login', (req, res) => {
    try {
      const { username, password } = loginSchema.parse(req.body);
      const { user, token } = authenticateUser(ctx.db, username, password);
      let autoBackup = null;
      if (user.role === 'admin') {
        try {
          autoBackup = ensureAutoBackupIfDue(ctx, user.username, 'login');
        } catch {
          // Do not block login if configured backup directory is temporarily unavailable
        }
      }
      res.json({ user, token, autoBackup });
    } catch (err: any) {
      res.status(401).json({ error: err.message });
    }
  });

  router.post('/auth/logout', (req, res) => {
    logoutSession(ctx.db, req.authToken);
    res.json({ ok: true });
  });

  router.get('/auth/session', (req, res) => {
    res.json({ user: req.authUser ?? null });
  });

  router.get('/auth/setup-status', (_req, res) => {
    const bizCount = (
      ctx.db.prepare('SELECT COUNT(*) AS cnt FROM businesses').get() as { cnt: number }
    ).cnt;
    res.json({
      needsSetup: needsFirstRunSetup(ctx.db),
      hasBusinesses: bizCount > 0,
    });
  });

  const firstRunSetupSchema = z.object({
    username: z.string().min(2).max(50),
    fullName: z.string().min(1).max(100),
    password: z.string().min(PASSWORD_MIN_LENGTH),
    loadDemoData: z.boolean().optional(),
  });

  router.post('/auth/setup', (req, res) => {
    try {
      const data = firstRunSetupSchema.parse(req.body);
      const { user, token } = createFirstAdmin(ctx.db, {
        username: data.username,
        fullName: data.fullName,
        password: data.password,
      });
      if (data.loadDemoData) {
        seedDemoDataIfEmpty(ctx.db);
      }
      res.status(201).json({ user, token });
    } catch (err: any) {
      const msg = err?.message || 'Setup failed';
      res
        .status(msg.includes('already exists') || msg.includes('already completed') ? 409 : 400)
        .json({ error: msg });
    }
  });

  const changePasswordSchema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH),
  });

  router.post('/auth/change-password', requireAuth, (req, res) => {
    try {
      const data = changePasswordSchema.parse(req.body);
      const user = changeOwnPassword(
        ctx.db,
        req.authUser!.id,
        data.currentPassword,
        data.newPassword
      );
      res.json({ user });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // WebAuthn / Biometric Passkey routes
  router.get('/auth/webauthn/status', (req, res) => {
    const username = typeof req.query.username === 'string' ? req.query.username : undefined;
    res.json(getPasskeyStatus(ctx.db, username));
  });

  router.post('/auth/webauthn/login/options', async (req, res) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
      const payload = await beginPasskeyAuthentication(ctx.db, req, username);
      res.json(payload);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/auth/webauthn/login/verify', async (req, res) => {
    try {
      const challengeId = String(req.body?.challengeId || '');
      const response = req.body?.response;
      if (!challengeId || !response) {
        return res.status(400).json({ error: 'challengeId and WebAuthn response are required.' });
      }
      const { user, token } = await finishPasskeyAuthentication(ctx.db, challengeId, response);
      let autoBackup = null;
      if (user.role === 'admin') {
        try {
          autoBackup = ensureAutoBackupIfDue(ctx, user.username, 'login');
        } catch {
          // Do not block login if configured backup directory is temporarily unavailable
        }
      }
      res.json({ user, token, autoBackup });
    } catch (err: any) {
      res.status(401).json({ error: err.message });
    }
  });

  router.get('/auth/webauthn/credentials', requireAuth, (req, res) => {
    res.json({ credentials: listUserPasskeys(ctx.db, req.authUser!.id) });
  });

  router.post('/auth/webauthn/register/options', requireAuth, async (req, res) => {
    try {
      const payload = await beginPasskeyRegistration(ctx.db, req.authUser!, req);
      res.json(payload);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/auth/webauthn/register/verify', requireAuth, async (req, res) => {
    try {
      const challengeId = String(req.body?.challengeId || '');
      const response = req.body?.response;
      const deviceName = typeof req.body?.deviceName === 'string' ? req.body.deviceName : undefined;
      if (!challengeId || !response) {
        return res.status(400).json({ error: 'challengeId and WebAuthn response are required.' });
      }
      const credential = await finishPasskeyRegistration(
        ctx.db,
        req.authUser!,
        challengeId,
        response,
        deviceName
      );
      res.status(201).json({ credential });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/auth/webauthn/credentials/:credentialId', requireAuth, (req, res) => {
    const rawId = Array.isArray(req.params.credentialId)
      ? req.params.credentialId[0]
      : req.params.credentialId;
    const removed = removeUserPasskey(ctx.db, req.authUser!, rawId);
    if (!removed) {
      return res.status(404).json({ error: 'Biometric credential not found.' });
    }
    res.json({ ok: true });
  });

  router.post('/demo/load', requireAdmin, (_req, res) => {
    try {
      const bizCount = (
        ctx.db.prepare('SELECT COUNT(*) AS cnt FROM businesses').get() as { cnt: number }
      ).cnt;
      if (bizCount > 0) {
        return res
          .status(400)
          .json({ error: 'Sample data can only be loaded into an empty workspace.' });
      }
      seedDemoDataIfEmpty(ctx.db);
      res.status(201).json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // LOCAL USERS & ROLES (Admin)
  // =========================================================================
  router.get('/users', requireAdmin, (_req, res) => {
    res.json({ users: listUsers(ctx.db) });
  });

  const createUserSchema = z.object({
    username: z.string().min(2).max(50),
    fullName: z.string().min(1).max(100),
    password: z.string().min(PASSWORD_MIN_LENGTH),
    role: z.enum(['admin', 'accountant', 'viewer']),
    accessScope: z.enum(['ALL', 'SELECTED']).optional(),
    mustChangePassword: z.boolean().optional(),
  });

  router.post('/users', requireAdmin, (req, res) => {
    try {
      const data = createUserSchema.parse(req.body);
      const user = createUser(ctx.db, data, req.authUser!.username);
      res.status(201).json({ user });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const updateUserSchema = z.object({
    fullName: z.string().min(1).max(100).optional(),
    role: z.enum(['admin', 'accountant', 'viewer']).optional(),
    accessScope: z.enum(['ALL', 'SELECTED']).optional(),
    isActive: z.boolean().optional(),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).optional(),
    mustChangePassword: z.boolean().optional(),
  });

  router.put('/users/:userId', requireAdmin, (req, res) => {
    try {
      const id = Number(req.params.userId);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }
      const data = updateUserSchema.parse(req.body);
      const user = updateUser(ctx.db, { id, ...data }, req.authUser!.username);
      res.json({ user });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/users/:userId', requireAdmin, (req, res) => {
    try {
      const id = Number(req.params.userId);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }
      const result = deleteUserAccount(ctx.db, id, req.authUser!);
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/users/:userId/revoke-sessions', requireAdmin, (req, res) => {
    try {
      const id = Number(req.params.userId);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }
      const result = revokeUserSessions(ctx.db, id, req.authUser!.username);
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/users/:userId/access', requireAdmin, (req, res) => {
    try {
      const id = Number(req.params.userId);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }
      const accessScope = getUserAccessScope(ctx.db, id);
      const assignments = listUserTenantAccess(ctx.db, id);
      res.json({ accessScope, assignments });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const userTenantAccessSchema = z.object({
    accessScope: z.enum(['ALL', 'SELECTED']).optional(),
    assignments: z
      .array(
        z.object({
          businessId: z.number().int().positive(),
          role: z.enum(['admin', 'accountant', 'viewer']),
        })
      )
      .default([]),
  });

  router.put('/users/:userId/access', requireAdmin, (req, res) => {
    try {
      const id = Number(req.params.userId);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }
      const data = userTenantAccessSchema.parse(req.body);
      const result = setUserTenantAccess(
        ctx.db,
        id,
        data.assignments,
        req.authUser!.username,
        data.accessScope
      );
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // WebAuthn / Biometric Passkey routes
  router.get('/auth/webauthn/status', (req, res) => {
    const username = typeof req.query.username === 'string' ? req.query.username : undefined;
    res.json(getPasskeyStatus(ctx.db, username));
  });

  router.post('/auth/webauthn/login/options', async (req, res) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
      const payload = await beginPasskeyAuthentication(ctx.db, req, username);
      res.json(payload);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/auth/webauthn/login/verify', async (req, res) => {
    try {
      const challengeId = String(req.body?.challengeId || '');
      const response = req.body?.response;
      if (!challengeId || !response) {
        return res.status(400).json({ error: 'challengeId and WebAuthn response are required.' });
      }
      const { user, token } = await finishPasskeyAuthentication(ctx.db, challengeId, response);
      let autoBackup = null;
      if (user.role === 'admin') {
        try {
          autoBackup = ensureAutoBackupIfDue(ctx, user.username, 'login');
        } catch {
          // Do not block login if configured backup directory is temporarily unavailable
        }
      }
      res.json({ user, token, autoBackup });
    } catch (err: any) {
      res.status(401).json({ error: err.message });
    }
  });

  router.get('/auth/webauthn/credentials', requireAuth, (req, res) => {
    res.json({ credentials: listUserPasskeys(ctx.db, req.authUser!.id) });
  });

  router.post('/auth/webauthn/register/options', requireAuth, async (req, res) => {
    try {
      const payload = await beginPasskeyRegistration(ctx.db, req.authUser!, req);
      res.json(payload);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/auth/webauthn/register/verify', requireAuth, async (req, res) => {
    try {
      const challengeId = String(req.body?.challengeId || '');
      const response = req.body?.response;
      const deviceName = typeof req.body?.deviceName === 'string' ? req.body.deviceName : undefined;
      if (!challengeId || !response) {
        return res.status(400).json({ error: 'challengeId and WebAuthn response are required.' });
      }
      const credential = await finishPasskeyRegistration(
        ctx.db,
        req.authUser!,
        challengeId,
        response,
        deviceName
      );
      res.status(201).json({ credential });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.delete('/auth/webauthn/credentials/:credentialId', requireAuth, (req, res) => {
    const rawId = Array.isArray(req.params.credentialId)
      ? req.params.credentialId[0]
      : req.params.credentialId;
    const removed = removeUserPasskey(ctx.db, req.authUser!, rawId);
    if (!removed) {
      return res.status(404).json({ error: 'Biometric credential not found.' });
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // APPLICATION & BACKUP SETTINGS
  // =========================================================================
  router.get('/settings', requireAuth, (_req, res) => {
    res.json({ settings: getAppSettings(ctx.db, ctx.paths) });
  });

  const settingsPatchSchema = z.object({
    backupDirectory: z.string().min(1).optional(),
    backupFolderConfigured: z.boolean().optional(),
    autoBackupEnabled: z.boolean().optional(),
    autoBackupFrequency: z.enum(['daily', 'weekly', 'on_close']).optional(),
    maxBackupsToKeep: z.number().int().min(1).max(100).optional(),
    includeKeyInBackup: z.boolean().optional(),
  });

  router.put('/settings', requireAdmin, (req, res) => {
    try {
      const data = settingsPatchSchema.parse(req.body);
      const settings = updateAppSettings(ctx.db, ctx.paths, data, req.authUser!.username);
      res.json({ settings });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // =========================================================================
  // BACKUP & RESTORE
  // =========================================================================
  router.get('/backups', requireAuth, (_req, res) => {
    try {
      res.json({
        backups: listBackups(ctx),
        status: getBackupStatus(ctx),
        paths: ctx.paths,
        integrity: checkDatabaseIntegrity(ctx.db),
        keyProtected: isMasterKeyProtectedOnDisk(),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/backups/rotate-key', requireAdmin, (req, res) => {
    try {
      const result = rotateMasterKey(ctx, req.authUser!.username);
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/backups/verify', requireAdmin, (req, res) => {
    try {
      const filePath = z.string().min(1).parse(req.body?.filePath);
      const verification = verifyBackupFile(ctx, filePath);
      res.json({ verification });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/backups/integrity', requireAuth, (_req, res) => {
    res.json({ integrity: checkDatabaseIntegrity(ctx.db) });
  });

  router.post('/backups/create', requireAdmin, (req, res) => {
    try {
      const targetDir =
        typeof req.body?.targetDir === 'string' ? req.body.targetDir : undefined;
      const backup = createBackup(ctx, false, req.authUser!.username, targetDir);
      res.status(201).json({ backup });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  const archiveBackupsSchema = z.object({
    mode: z.enum(['move_older_months', 'move_month', 'create_snapshot', 'move_file']).optional(),
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format.')
      .optional(),
    filePath: z.string().min(1).optional(),
  });

  router.post('/backups/archive', requireAdmin, (req, res) => {
    try {
      const data = archiveBackupsSchema.parse(req.body ?? {});
      const result = archiveBackupsByMonth(ctx, req.authUser!.username, data);
      res.status(data.mode === 'create_snapshot' ? 201 : 200).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/backups/restore', requireAdmin, (req, res) => {
    try {
      const filePath = z.string().min(1).parse(req.body?.filePath);
      const result = restoreBackup(ctx, filePath, req.authUser!.username);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/backups/export-db', requireAdmin, (req, res) => {
    try {
      const tempDest = path.join(ctx.paths.backupsDir, `export-${Date.now()}.db`);
      exportDatabaseSnapshot(ctx, tempDest, req.authUser!.username);
      res.download(tempDest, `lekhyra-backup-${new Date().toISOString().slice(0, 10)}.db`, () => {
        try {
          if (fs.existsSync(tempDest)) fs.unlinkSync(tempDest);
        } catch {
          // ignore cleanup
        }
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/audit-logs', requireAdmin, (req, res) => {
    const rawPage = Number(req.query.page || 1);
    const rawSize = Number(req.query.pageSize || 25);
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.trunc(rawPage)) : 1;
    const pageSize = Number.isFinite(rawSize)
      ? Math.min(100, Math.max(1, Math.trunc(rawSize)))
      : 25;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const whereClauses: string[] = [];
    const params: Array<string | number> = [];
    if (search) {
      const pattern = `%${search}%`;
      whereClauses.push(
        '(changed_by LIKE ? OR action LIKE ? OR entity_type LIKE ? OR COALESCE(reason, \'\') LIKE ? OR COALESCE(new_values_json, \'\') LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }
    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const totalRow = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM audit_logs ${whereSql}`)
      .get(...params) as { cnt: number };
    const total = Number(totalRow?.cnt || 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const logs = ctx.db
      .prepare(
        `SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, pageSize, offset);

    res.json({ logs, total, page: safePage, pageSize });
  });

  router.get('/updates/check', requireAuth, async (_req, res) => {
    const result = await checkLatestRelease();
    res.json({ update: result });
  });

  router.get('/updates/version', (_req, res) => {
    res.json({ currentVersion: getCurrentAppVersion() });
  });

  return router;
}
