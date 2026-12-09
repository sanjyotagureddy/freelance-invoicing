import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  authenticateUser,
  changeOwnPassword,
  clearUserPin,
  createFirstAdmin,
  createUser,
  deleteUserAccount,
  getUserAccessScope,
  listUsers,
  listUserTenantAccess,
  logoutSession,
  needsFirstRunSetup,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PIN_REGEX,
  pruneExpiredSessions,
  revokeUserSessions,
  setUserPin,
  setUserTenantAccess,
  updateOwnProfile,
  updateUser,
  verifySessionUnlock,
} from '../services/authService.js';
import { seedDemoDataIfEmpty } from '../db/seedDemo.js';
import {
  archiveBackupsByMonth,
  assertAllowedBackupDir,
  assertAllowedBackupFile,
  checkEncryptedColumnsReadable,
  createBackup,
  exportDatabaseSnapshot,
  exportRecoveryKeyForAdmin,
  getBackupStatus,
  getCachedDatabaseIntegrity,
  getPairedKeyFilePath,
  getPrintableRecoveryCodeForAdmin,
  importRecoveryKeyForAdmin,
  listBackups,
  restoreBackup,
  rotateMasterKey,
  scheduleAutoBackupCheck,
  verifyBackupFile,
  type DbContext,
} from '../services/backupService.js';
import { getAppSettings, updateAppSettings } from '../services/settingsService.js';
import { verifyAuditLogChain } from '../db/database.js';
import { extractSealProofFromPdfBuffer, verifyStandaloneSealProof } from '../utils/sealVerifier.js';
import {
  approveSelectedFsTarget,
  browseFilesystem,
  createSubdirectory,
  openPathInLocalExplorer,
} from '../services/fsBrowserService.js';
import { checkLatestRelease, getCurrentAppVersion } from '../services/updateService.js';
import {
  beginPasskeyAuthentication,
  beginPasskeyRegistration,
  beginPasskeyUnlock,
  finishPasskeyAuthentication,
  finishPasskeyRegistration,
  finishPasskeyUnlock,
  getPasskeyStatus,
  listUserPasskeys,
  removeUserPasskey,
  type WebAuthnServerConfig,
} from '../services/webauthnService.js';
import { getActiveMasterKeyId, isMasterKeyProtectedOnDisk } from '../utils/crypto.js';
import {
  createSetupCodeGuard,
  SETUP_CODE_HEADER,
  type SetupCodeGuard,
} from '../utils/apiSecurity.js';
import { badRequest, conflict, forbidden, notFound, tooManyRequests } from '../utils/errors.js';
import { checkPasskeyEndpointRateLimit, normalizeClientIp } from '../utils/rateLimiter.js';
import { requireAdmin, requireAuth } from './middleware.js';

export function createPlatformRouter(
  ctx: DbContext,
  setupGuard?: SetupCodeGuard,
  webauthnConfig?: WebAuthnServerConfig
): express.Router {
  const router = express.Router();
  const activeSetupGuard = setupGuard ?? createSetupCodeGuard({ hasApiSecret: false });

  // Daily cleanup of expired sessions alongside startup purge
  const sessionCleanupTimer = setInterval(
    () => {
      try {
        pruneExpiredSessions(ctx.db);
      } catch {
        // ignore if DB already closed during shutdown
      }
    },
    24 * 60 * 60 * 1000
  );
  sessionCleanupTimer.unref();

  // =========================================================================
  // AUTHENTICATION
  // =========================================================================
  const loginSchema = z.object({
    username: z.string().trim().min(1).max(50, 'Username must be at most 50 characters.'),
    password: z
      .string()
      .min(1)
      .max(PASSWORD_MAX_LENGTH, 'Password must be at most 200 characters.'),
  });

  const platformLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  router.use(platformLimiter);

  router.post('/auth/login', (req, res) => {
    const { username, password } = loginSchema.parse(req.body);
    const clientIp = normalizeClientIp(req.socket.remoteAddress);
    const { user, token } = authenticateUser(ctx.db, username, password, clientIp);
    if (user.role === 'admin') {
      scheduleAutoBackupCheck(ctx, user.username);
    }
    res.json({ user, token });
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
      requiresSetupCode: !activeSetupGuard.hasApiSecret,
    });
  });

  const firstRunSetupSchema = z.object({
    username: z.string().min(2).max(50),
    fullName: z.string().min(1).max(100),
    password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
    loadDemoData: z.boolean().optional(),
    setupCode: z.string().optional(),
  });

  router.post('/auth/setup', (req, res) => {
    if (!needsFirstRunSetup(ctx.db)) {
      throw conflict('Initial administrator account already exists.');
    }

    if (!activeSetupGuard.hasApiSecret) {
      const headerCode =
        typeof req.headers[SETUP_CODE_HEADER] === 'string'
          ? req.headers[SETUP_CODE_HEADER]
          : undefined;
      const bodyCode = typeof req.body?.setupCode === 'string' ? req.body.setupCode : undefined;
      if (!activeSetupGuard.verify(headerCode ?? bodyCode)) {
        throw forbidden(
          'Invalid or missing one-time setup code. Enter the code printed in the server console.'
        );
      }
    }

    const data = firstRunSetupSchema.parse(req.body);
    const { user, token } = createFirstAdmin(ctx.db, {
      username: data.username,
      fullName: data.fullName,
      password: data.password,
    });
    activeSetupGuard.consume();
    if (data.loadDemoData) {
      seedDemoDataIfEmpty(ctx.db);
    }
    res.status(201).json({ user, token });
  });

  const firstRunRestoreSchema = z.object({
    filePath: z.string().min(1).optional(),
    fileBase64: z.string().min(1).optional(),
    recoveryCode: z.string().max(512).optional(),
    setupCode: z.string().optional(),
  });

  router.post('/auth/setup-restore', (req, res) => {
    if (!needsFirstRunSetup(ctx.db)) {
      throw conflict('Initial administrator account already exists.');
    }

    if (!activeSetupGuard.hasApiSecret) {
      const headerCode =
        typeof req.headers[SETUP_CODE_HEADER] === 'string'
          ? req.headers[SETUP_CODE_HEADER]
          : undefined;
      const bodyCode = typeof req.body?.setupCode === 'string' ? req.body.setupCode : undefined;
      if (!activeSetupGuard.verify(headerCode ?? bodyCode)) {
        throw forbidden(
          'Invalid or missing one-time setup code. Enter the code printed in the server console.'
        );
      }
    }

    const data = firstRunRestoreSchema.parse(req.body ?? {});
    if (!data.filePath && !data.fileBase64) {
      throw badRequest('Select a backup .db/.sqlite file to restore.');
    }

    let result: ReturnType<typeof restoreBackup>;
    let tempUploadPath: string | null = null;
    try {
      if (data.filePath) {
        const safePath = assertAllowedBackupFile(ctx, data.filePath);
        result = restoreBackup(ctx, safePath, 'first-run-restore');
      } else {
        const cleaned = data.fileBase64!.replace(/^data:[^;]+;base64,/i, '').trim();
        const buf = Buffer.from(cleaned, 'base64');
        if (buf.length < 100 || buf.subarray(0, 16).toString('utf8') !== 'SQLite format 3\0') {
          throw badRequest('Uploaded file is not a valid SQLite (.db) backup.');
        }
        fs.mkdirSync(ctx.paths.backupsDir, { recursive: true });
        tempUploadPath = path.join(ctx.paths.backupsDir, `first-run-upload-${Date.now()}.db`);
        fs.writeFileSync(tempUploadPath, buf);
        result = restoreBackup(ctx, tempUploadPath, 'first-run-restore');
      }

      if (data.recoveryCode?.trim()) {
        importRecoveryKeyForAdmin(
          ctx,
          { recoveryCode: data.recoveryCode.trim() },
          'first-run-restore'
        );
        const refreshedCheck = checkEncryptedColumnsReadable(ctx.db, ctx.paths.keyPath);
        result = {
          ...result,
          decryptionCheck: refreshedCheck,
          warning: refreshedCheck.ok
            ? null
            : `${refreshedCheck.warnings.join(' ')} Bank details remain preserved; import the matching Recovery Key in Backup & Data.`,
        };
      }
    } finally {
      if (tempUploadPath && fs.existsSync(tempUploadPath)) {
        try {
          fs.unlinkSync(tempUploadPath);
        } catch {
          // ignore temp upload cleanup
        }
        const paired = getPairedKeyFilePath(tempUploadPath);
        if (fs.existsSync(paired)) {
          try {
            fs.unlinkSync(paired);
          } catch {
            // ignore paired key cleanup
          }
        }
      }
    }

    const stillNeedsSetup = needsFirstRunSetup(ctx.db);
    if (!stillNeedsSetup) {
      activeSetupGuard.consume();
    }

    res.json({
      restored: true,
      needsSetup: stillNeedsSetup,
      result,
    });
  });

  const changePasswordSchema = z.object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
  });

  router.post('/auth/change-password', requireAuth, (req, res) => {
    const data = changePasswordSchema.parse(req.body);
    const user = changeOwnPassword(
      ctx.db,
      req.authUser!.id,
      data.currentPassword,
      data.newPassword,
      req.authToken
    );
    res.json({ user });
  });

  const updateProfileSchema = z.object({
    fullName: z.string().trim().min(1).max(120).optional(),
    avatarData: z.string().max(400_000).nullable().optional(),
  });

  router.put('/auth/profile', requireAuth, (req, res) => {
    const data = updateProfileSchema.parse(req.body ?? {});
    const user = updateOwnProfile(ctx.db, req.authUser!.id, data);
    res.json({ user });
  });

  const setPinSchema = z.object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    pin: z.string().regex(PIN_REGEX, 'Quick PIN must be 4 to 8 digits.'),
  });

  router.post('/auth/pin', requireAuth, (req, res) => {
    const data = setPinSchema.parse(req.body ?? {});
    const user = setUserPin(ctx.db, req.authUser!.id, data.currentPassword, data.pin);
    res.json({ user });
  });

  const clearPinSchema = z.object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  });

  router.delete('/auth/pin', requireAuth, (req, res) => {
    const data = clearPinSchema.parse(req.body ?? {});
    const user = clearUserPin(ctx.db, req.authUser!.id, data.currentPassword);
    res.json({ user });
  });

  const unlockSchema = z.object({
    pin: z.string().regex(PIN_REGEX, 'PIN must be 4 to 8 digits.').optional(),
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH).optional(),
  });

  router.post('/auth/unlock', requireAuth, (req, res) => {
    const data = unlockSchema.parse(req.body ?? {});
    const clientIp = normalizeClientIp(req.socket.remoteAddress);
    const user = verifySessionUnlock(ctx.db, req.authUser!.id, data, clientIp);
    res.json({ ok: true, user });
  });

  const enforcePasskeyLimit = (req: express.Request, endpointTag: string) => {
    const clientIp = normalizeClientIp(req.socket.remoteAddress);
    const check = checkPasskeyEndpointRateLimit(ctx.db, clientIp, endpointTag);
    if (!check.allowed) {
      throw tooManyRequests(
        'Too many biometric verification requests. Please wait a few minutes and try again.',
        'WEBAUTHN_RATE_LIMITED',
        { retryAfterSec: check.retryAfterSec }
      );
    }
  };

  // WebAuthn / Biometric Passkey routes
  router.get('/auth/webauthn/status', (req, res) => {
    enforcePasskeyLimit(req, 'status');
    const username = typeof req.query.username === 'string' ? req.query.username : undefined;
    res.json(getPasskeyStatus(ctx.db, username));
  });

  router.post('/auth/webauthn/login/options', async (req, res) => {
    enforcePasskeyLimit(req, 'login_options');
    const username =
      typeof req.body?.username === 'string' ? req.body.username.slice(0, 50) : undefined;
    const payload = await beginPasskeyAuthentication(ctx.db, req, username, webauthnConfig);
    res.json(payload);
  });

  router.post('/auth/webauthn/login/verify', async (req, res) => {
    enforcePasskeyLimit(req, 'login_verify');
    const challengeId = String(req.body?.challengeId || '');
    const response = req.body?.response;
    if (!challengeId || !response) {
      throw badRequest('challengeId and WebAuthn response are required.');
    }
    const { user, token } = await finishPasskeyAuthentication(ctx.db, challengeId, response);
    if (user.role === 'admin') {
      scheduleAutoBackupCheck(ctx, user.username);
    }
    res.json({ user, token });
  });

  router.post('/auth/webauthn/unlock/options', requireAuth, async (req, res) => {
    enforcePasskeyLimit(req, 'unlock_options');
    res.json(await beginPasskeyUnlock(ctx.db, req.authUser!, req, webauthnConfig));
  });

  router.post('/auth/webauthn/unlock/verify', requireAuth, async (req, res) => {
    enforcePasskeyLimit(req, 'unlock_verify');
    const challengeId = String(req.body?.challengeId || '');
    const response = req.body?.response;
    if (!challengeId || !response) {
      throw badRequest('challengeId and WebAuthn response are required.');
    }
    const user = await finishPasskeyUnlock(ctx.db, req.authUser!.id, challengeId, response);
    res.json({ ok: true, user });
  });

  router.get('/auth/webauthn/credentials', requireAuth, (req, res) => {
    res.json({ credentials: listUserPasskeys(ctx.db, req.authUser!.id) });
  });

  router.post('/auth/webauthn/register/options', requireAuth, async (req, res) => {
    const payload = await beginPasskeyRegistration(ctx.db, req.authUser!, req, webauthnConfig);
    res.json(payload);
  });

  router.post('/auth/webauthn/register/verify', requireAuth, async (req, res) => {
    const challengeId = String(req.body?.challengeId || '');
    const response = req.body?.response;
    const deviceName = typeof req.body?.deviceName === 'string' ? req.body.deviceName : undefined;
    if (!challengeId || !response) {
      throw badRequest('challengeId and WebAuthn response are required.');
    }
    const credential = await finishPasskeyRegistration(
      ctx.db,
      req.authUser!,
      challengeId,
      response,
      deviceName
    );
    res.status(201).json({ credential });
  });

  router.delete('/auth/webauthn/credentials/:credentialId', requireAuth, (req, res) => {
    const rawId = Array.isArray(req.params.credentialId)
      ? req.params.credentialId[0]
      : req.params.credentialId;
    const removed = removeUserPasskey(ctx.db, req.authUser!, rawId);
    if (!removed) {
      throw notFound('Biometric credential not found.');
    }
    res.json({ ok: true });
  });

  router.post('/demo/load', requireAdmin, (_req, res) => {
    const bizCount = (
      ctx.db.prepare('SELECT COUNT(*) AS cnt FROM businesses').get() as { cnt: number }
    ).cnt;
    if (bizCount > 0) {
      throw badRequest('Sample data can only be loaded into an empty workspace.');
    }
    seedDemoDataIfEmpty(ctx.db);
    res.status(201).json({ ok: true });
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
    password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
    role: z.enum(['admin', 'accountant', 'viewer']),
    accessScope: z.enum(['ALL', 'SELECTED']).optional(),
    mustChangePassword: z.boolean().optional(),
  });

  router.post('/users', requireAdmin, (req, res) => {
    const data = createUserSchema.parse(req.body);
    const user = createUser(ctx.db, data, req.authUser!.username);
    res.status(201).json({ user });
  });

  const updateUserSchema = z.object({
    fullName: z.string().min(1).max(100).optional(),
    role: z.enum(['admin', 'accountant', 'viewer']).optional(),
    accessScope: z.enum(['ALL', 'SELECTED']).optional(),
    isActive: z.boolean().optional(),
    newPassword: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH).optional(),
    mustChangePassword: z.boolean().optional(),
  });

  router.put('/users/:userId', requireAdmin, (req, res) => {
    const id = Number(req.params.userId);
    if (!Number.isInteger(id) || id <= 0) {
      throw badRequest('Invalid user ID');
    }
    const data = updateUserSchema.parse(req.body);
    const user = updateUser(ctx.db, { id, ...data }, req.authUser!.username);
    res.json({ user });
  });

  router.delete('/users/:userId', requireAdmin, (req, res) => {
    const id = Number(req.params.userId);
    if (!Number.isInteger(id) || id <= 0) {
      throw badRequest('Invalid user ID');
    }
    const result = deleteUserAccount(ctx.db, id, req.authUser!);
    res.json({ ok: true, ...result });
  });

  router.post('/users/:userId/revoke-sessions', requireAdmin, (req, res) => {
    const id = Number(req.params.userId);
    if (!Number.isInteger(id) || id <= 0) {
      throw badRequest('Invalid user ID');
    }
    const result = revokeUserSessions(ctx.db, id, req.authUser!.username);
    res.json({ ok: true, ...result });
  });

  router.get('/users/:userId/access', requireAdmin, (req, res) => {
    const id = Number(req.params.userId);
    if (!Number.isInteger(id) || id <= 0) {
      throw badRequest('Invalid user ID');
    }
    const accessScope = getUserAccessScope(ctx.db, id);
    const assignments = listUserTenantAccess(ctx.db, id);
    res.json({ accessScope, assignments });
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
    const id = Number(req.params.userId);
    if (!Number.isInteger(id) || id <= 0) {
      throw badRequest('Invalid user ID');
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
    autoLockMinutes: z.number().int().min(0).max(480).optional(),
  });

  router.put('/settings', requireAdmin, (req, res) => {
    const data = settingsPatchSchema.parse(req.body);
    const settings = updateAppSettings(ctx.db, ctx.paths, data, req.authUser!.username);
    res.json({ settings });
  });

  // =========================================================================
  // BACKUP & RESTORE
  // =========================================================================
  router.get('/backups', requireAdmin, (_req, res) => {
    let activeKid: string | null;
    try {
      activeKid = getActiveMasterKeyId();
    } catch {
      activeKid = null;
    }
    res.json({
      backups: listBackups(ctx),
      status: getBackupStatus(ctx),
      paths: ctx.paths,
      integrity: getCachedDatabaseIntegrity(ctx),
      keyProtected: isMasterKeyProtectedOnDisk(),
      activeKid,
    });
  });

  router.post('/backups/rotate-key', requireAdmin, (req, res) => {
    const result = rotateMasterKey(ctx, req.authUser!.username);
    res.json({ ok: true, ...result });
  });

  const exportRecoverySchema = z.object({
    passphrase: z.string().min(10, 'Recovery passphrase must be at least 10 characters.'),
  });

  router.post('/backups/recovery-key/export', requireAdmin, (req, res) => {
    const { passphrase } = exportRecoverySchema.parse(req.body);
    const exported = exportRecoveryKeyForAdmin(ctx, passphrase, req.authUser!.username);
    res.json(exported);
  });

  router.get('/backups/recovery-code', requireAdmin, (req, res) => {
    const code = getPrintableRecoveryCodeForAdmin(ctx, req.authUser!.username);
    res.json(code);
  });

  const importRecoverySchema = z.object({
    bundleJson: z.string().optional(),
    passphrase: z.string().optional(),
    recoveryCode: z.string().optional(),
  });

  router.post('/backups/recovery-key/import', requireAdmin, (req, res) => {
    const data = importRecoverySchema.parse(req.body);
    const imported = importRecoveryKeyForAdmin(ctx, data, req.authUser!.username);
    res.json({ ok: true, ...imported });
  });

  router.post('/backups/verify', requireAdmin, (req, res) => {
    const filePath = assertAllowedBackupFile(ctx, z.string().min(1).parse(req.body?.filePath));
    const verification = verifyBackupFile(ctx, filePath);
    res.json({ verification });
  });

  router.get('/backups/integrity', requireAdmin, (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    res.json({ integrity: getCachedDatabaseIntegrity(ctx, { forceRefresh }) });
  });

  router.post('/backups/create', requireAdmin, (req, res) => {
    const rawTargetDir = typeof req.body?.targetDir === 'string' ? req.body.targetDir : undefined;
    const targetDir = rawTargetDir?.trim() ? assertAllowedBackupDir(ctx, rawTargetDir) : undefined;
    const backup = createBackup(ctx, false, req.authUser!.username, targetDir);
    res.status(201).json({ backup });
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
    const data = archiveBackupsSchema.parse(req.body ?? {});
    if (data.filePath) {
      data.filePath = assertAllowedBackupFile(ctx, data.filePath);
    }
    const result = archiveBackupsByMonth(ctx, req.authUser!.username, data);
    res.status(data.mode === 'create_snapshot' ? 201 : 200).json(result);
  });

  router.post('/backups/restore', requireAdmin, (req, res) => {
    const filePath = assertAllowedBackupFile(ctx, z.string().min(1).parse(req.body?.filePath));
    const result = restoreBackup(ctx, filePath, req.authUser!.username);
    res.json(result);
  });

  router.get('/backups/export-db', requireAdmin, (req, res) => {
    const tempDest = path.join(ctx.paths.backupsDir, `export-${Date.now()}.db`);
    exportDatabaseSnapshot(ctx, tempDest, req.authUser!.username);
    res.download(tempDest, `lekhyra-backup-${new Date().toISOString().slice(0, 10)}.db`, () => {
      try {
        if (fs.existsSync(tempDest)) fs.unlinkSync(tempDest);
      } catch {
        // ignore cleanup
      }
    });
  });

  router.get('/backups/fs/browse', requireAdmin, (req, res) => {
    const rawPath = typeof req.query.path === 'string' ? req.query.path : undefined;
    const mode = req.query.mode === 'file' ? 'file' : 'directory';
    res.json(browseFilesystem(ctx, rawPath, mode));
  });

  const createFolderSchema = z.object({
    parentPath: z.string().min(1),
    folderName: z.string().min(1).max(120),
  });

  router.post('/backups/fs/mkdir', requireAdmin, (req, res) => {
    const { parentPath, folderName } = createFolderSchema.parse(req.body ?? {});
    const createdPath = createSubdirectory(parentPath, folderName);
    res.status(201).json({ createdPath });
  });

  const approveFsSchema = z.object({
    kind: z.enum(['directory', 'file']),
    targetPath: z.string().min(1),
  });

  router.post('/backups/fs/approve', requireAdmin, (req, res) => {
    const { kind, targetPath } = approveFsSchema.parse(req.body ?? {});
    const approvedPath = approveSelectedFsTarget(kind, targetPath);
    res.json({ approvedPath });
  });

  const openPathSchema = z.object({
    targetPath: z.string().min(1),
  });

  router.post('/backups/open-path', requireAdmin, (req, res) => {
    const { targetPath } = openPathSchema.parse(req.body ?? {});
    const openedPath = openPathInLocalExplorer(ctx, targetPath, req.socket.remoteAddress);
    res.json({ ok: true, openedPath });
  });

  router.get('/audit-logs', requireAuth, (req, res) => {
    const rawPage = Number(req.query.page || 1);
    const rawSize = Number(req.query.pageSize || 25);
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.trunc(rawPage)) : 1;
    const pageSize = Number.isFinite(rawSize)
      ? Math.min(100, Math.max(1, Math.trunc(rawSize)))
      : 25;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const whereClauses: string[] = [];
    const params: Array<string | number> = [];
    const isAdmin = req.authUser!.role === 'admin';
    if (!isAdmin) {
      whereClauses.push('changed_by = ?');
      params.push(req.authUser!.username);
    }
    if (search) {
      const escapedSearch = search.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const pattern = `%${escapedSearch}%`;
      whereClauses.push(
        "(changed_by LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\' OR entity_type LIKE ? ESCAPE '\\' OR COALESCE(reason, '') LIKE ? ESCAPE '\\' OR COALESCE(new_values_json, '') LIKE ? ESCAPE '\\')"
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

    const chainStatus = isAdmin ? verifyAuditLogChain(ctx.db) : undefined;
    res.json({ logs, total, page: safePage, pageSize, ...(chainStatus ? { chainStatus } : {}) });
  });

  router.get('/updates/check', requireAuth, async (_req, res) => {
    const result = await checkLatestRelease();
    res.json({ update: result });
  });

  router.get('/updates/version', (_req, res) => {
    res.json({ currentVersion: getCurrentAppVersion() });
  });

  const verifySealSchema = z.object({
    proofJson: z.string().max(512_000).optional(),
    pdfBase64: z.string().max(15_000_000).optional(),
  });

  // Public offline-style seal verifier: validates using ONLY embedded publicKeyPem & payloadJson
  router.post('/verify-seal', (req, res) => {
    const data = verifySealSchema.parse(req.body ?? {});
    if (!data.proofJson && !data.pdfBase64) {
      throw badRequest('Provide either a .lekhyra-seal.json proof or a signed PDF file.');
    }

    if (data.pdfBase64) {
      const cleaned = data.pdfBase64.replace(/^data:application\/pdf;base64,/i, '').trim();
      const buf = Buffer.from(cleaned, 'base64');
      const extracted = extractSealProofFromPdfBuffer(buf);
      if (!extracted) {
        return res.json({
          valid: false,
          reason: 'No embedded Lekhyra integrity seal (LEKHYRA_SEAL_V1) found in this PDF.',
        });
      }
      return res.json(verifyStandaloneSealProof(extracted));
    }

    let parsedProof: any;
    try {
      parsedProof = JSON.parse(data.proofJson!);
    } catch {
      return res.json({ valid: false, reason: 'Invalid JSON in seal proof file.' });
    }
    return res.json(verifyStandaloneSealProof(parsedProof));
  });

  return router;
}
