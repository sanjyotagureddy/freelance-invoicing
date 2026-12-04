import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  authenticateUser,
  createUser,
  listUsers,
  logoutSession,
  updateUser,
} from '../services/authService.js';
import {
  checkDatabaseIntegrity,
  createBackup,
  ensureAutoBackupIfDue,
  exportDatabaseSnapshot,
  getBackupStatus,
  listBackups,
  restoreBackup,
  verifyBackupFile,
  type DbContext,
} from '../services/backupService.js';
import { getAppSettings, updateAppSettings } from '../services/settingsService.js';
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

  // =========================================================================
  // LOCAL USERS & ROLES (Admin)
  // =========================================================================
  router.get('/users', requireAdmin, (_req, res) => {
    res.json({ users: listUsers(ctx.db) });
  });

  const createUserSchema = z.object({
    username: z.string().min(2).max(50),
    fullName: z.string().min(1).max(100),
    password: z.string().min(6),
    role: z.enum(['admin', 'accountant', 'viewer']),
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
    isActive: z.boolean().optional(),
    newPassword: z.string().min(6).optional(),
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
      });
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
      res.download(tempDest, `bharatledger-backup-${new Date().toISOString().slice(0, 10)}.db`, () => {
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

  router.get('/audit-logs', requireAdmin, (_req, res) => {
    const logs = ctx.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 200')
      .all();
    res.json({ logs });
  });

  return router;
}
