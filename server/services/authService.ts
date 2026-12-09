import type { DatabaseSync } from 'node:sqlite';
import type {
  UserAccessScope,
  UserBusinessAccessDTO,
  UserDTO,
  UserRole,
  UserTenantAssignmentDTO,
} from '../../shared/types.js';
import { logAudit, withTransaction } from '../db/database.js';
import type { CountRow, UserRow } from '../db/rowTypes.js';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../utils/crypto.js';
import { badRequest, conflict, notFound, tooManyRequests, unauthorized } from '../utils/errors.js';
import { checkLoginAllowed, clearLoginFailures, recordLoginFailure } from '../utils/rateLimiter.js';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;
export const PIN_REGEX = /^\d{4,8}$/;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7-day sliding window
export const SESSION_SLIDE_THRESHOLD_MS = 6 * 24 * 60 * 60 * 1000;

// Constant scrypt hash used to equalize login timing for unknown and deactivated accounts
const DUMMY_PASSWORD_HASH = hashPassword('__lekhyra_timing_padding_secret__');

export function toUserDTO(row: UserRow): UserDTO {
  const role = row.role as UserRole;
  const accessScope: UserAccessScope =
    role === 'admin' || row.access_scope === 'ALL' ? 'ALL' : 'SELECTED';
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role,
    accessScope,
    isActive: row.is_active === 1,
    mustChangePassword: row.must_change_password === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
    hasPin: Boolean(row.pin_hash),
    avatarData: row.avatar_data ?? null,
  };
}

const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function updateOwnProfile(
  db: DatabaseSync,
  userId: number,
  input: { fullName?: string; avatarData?: string | null }
): UserDTO {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    UserRow | undefined;
  if (!existing) throw notFound('User not found.');

  let nextFullName = existing.full_name;
  if (input.fullName !== undefined) {
    const trimmed = input.fullName.trim();
    if (!trimmed || trimmed.length > 120) {
      throw badRequest('Full name must be 1 to 120 characters.');
    }
    nextFullName = trimmed;
  }

  let nextAvatar = existing.avatar_data ?? null;
  if (input.avatarData !== undefined) {
    if (input.avatarData === null || input.avatarData === '') {
      nextAvatar = null;
    } else {
      if (!SAFE_AVATAR_DATA_URL_RE.test(input.avatarData) || input.avatarData.length > 400_000) {
        throw badRequest('Profile picture must be a valid PNG/JPEG/WebP/GIF image under 300 KB.');
      }
      nextAvatar = input.avatarData;
    }
  }

  db.prepare('UPDATE users SET full_name = ?, avatar_data = ? WHERE id = ?').run(
    nextFullName,
    nextAvatar,
    userId
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
  return toUserDTO(updated);
}

export function needsFirstRunSetup(db: DatabaseSync): boolean {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as unknown as CountRow;
  return row.cnt === 0;
}

export function createFirstAdmin(
  db: DatabaseSync,
  input: { username: string; fullName: string; password: string }
): { user: UserDTO; token: string } {
  const normalized = input.username.trim().toLowerCase();
  if (!normalized || normalized.length < 2) {
    throw badRequest('Username must be at least 2 characters.');
  }
  if (!input.password || input.password.length < PASSWORD_MIN_LENGTH) {
    throw badRequest(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  const hash = hashPassword(input.password);
  const fullName = input.fullName.trim();

  return withTransaction(db, () => {
    if (!needsFirstRunSetup(db)) {
      throw conflict('Initial administrator account already exists.');
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO users (username, full_name, password_hash, role, access_scope, is_active, must_change_password, created_at)
         VALUES (?, ?, ?, 'admin', 'ALL', 1, 0, ?)`
      )
      .run(normalized, fullName, hash, now);
    const userId = Number(info.lastInsertRowid);

    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userId);
    db.prepare(
      'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
    ).run(tokenHash, userId, now, expiresAt);

    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: userId,
      action: 'FIRST_RUN_ADMIN_CREATED',
      changedBy: normalized,
      newValues: { username: normalized, role: 'admin' },
    });

    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
    return { user: toUserDTO(row), token };
  });
}

export function changeOwnPassword(
  db: DatabaseSync,
  userId: number,
  currentPassword: string,
  newPassword: string,
  currentSessionToken?: string | null
): UserDTO {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as
    UserRow | undefined;
  if (!row) {
    throw notFound('User not found.');
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    throw badRequest('Current password is incorrect.');
  }
  if (
    !newPassword ||
    newPassword.length < PASSWORD_MIN_LENGTH ||
    newPassword.length > PASSWORD_MAX_LENGTH
  ) {
    throw badRequest(
      `New password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`
    );
  }
  if (newPassword === currentPassword) {
    throw badRequest('New password must differ from current password.');
  }
  const nextHash = hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
    nextHash,
    userId
  );

  // Revoke all other active sessions for this user when they change their own password
  if (currentSessionToken) {
    const keepHash = hashSessionToken(currentSessionToken);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(userId, keepHash);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userId,
    action: 'PASSWORD_CHANGED',
    changedBy: row.username,
    newValues: { otherSessionsRevoked: true },
  });
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
  return toUserDTO(updated);
}

export function setUserPin(
  db: DatabaseSync,
  userId: number,
  currentPassword: string,
  pin: string
): UserDTO {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as
    UserRow | undefined;
  if (!row) {
    throw notFound('User not found.');
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    throw badRequest('Current password is incorrect.');
  }
  const normalizedPin = pin.trim();
  if (!PIN_REGEX.test(normalizedPin)) {
    throw badRequest('Quick PIN must be 4 to 8 digits.');
  }
  const pinHash = hashPassword(normalizedPin);
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET pin_hash = ?, pin_updated_at = ? WHERE id = ?').run(
    pinHash,
    now,
    userId
  );
  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userId,
    action: 'PIN_CONFIGURED',
    changedBy: row.username,
  });
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
  return toUserDTO(updated);
}

export function clearUserPin(db: DatabaseSync, userId: number, currentPassword: string): UserDTO {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as
    UserRow | undefined;
  if (!row) {
    throw notFound('User not found.');
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    throw badRequest('Current password is incorrect.');
  }
  db.prepare('UPDATE users SET pin_hash = NULL, pin_updated_at = NULL WHERE id = ?').run(userId);
  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userId,
    action: 'PIN_REMOVED',
    changedBy: row.username,
  });
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
  return toUserDTO(updated);
}

export function verifySessionUnlock(
  db: DatabaseSync,
  userId: number,
  input: { pin?: string; password?: string },
  clientIp = '127.0.0.1'
): UserDTO {
  const rateKey = `unlock:${userId}`;
  const allowed = checkLoginAllowed(db, rateKey, clientIp);
  if (!allowed.allowed) {
    const mins = Math.max(1, Math.ceil(allowed.retryAfterSec / 60));
    throw tooManyRequests(
      `Too many failed unlock attempts. Try again in ${mins} minute(s).`,
      'UNLOCK_LOCKED_OUT',
      { retryAfterSec: allowed.retryAfterSec }
    );
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as
    UserRow | undefined;
  if (!row || row.is_active !== 1) {
    throw unauthorized('Active user session not found.');
  }

  let matched: boolean;
  let method: 'pin' | 'password' = 'password';
  if (input.pin !== undefined) {
    method = 'pin';
    if (!row.pin_hash) {
      throw badRequest('Quick PIN is not configured for this account.');
    }
    matched = verifyPassword(input.pin.trim(), row.pin_hash);
  } else if (input.password !== undefined) {
    matched = verifyPassword(input.password, row.password_hash);
  } else {
    throw badRequest('Provide a PIN or password to unlock.');
  }

  if (!matched) {
    recordLoginFailure(db, rateKey, clientIp);
    throw unauthorized(method === 'pin' ? 'Incorrect PIN.' : 'Incorrect password.');
  }

  clearLoginFailures(db, rateKey, clientIp);
  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userId,
    action: 'SCREEN_UNLOCKED',
    changedBy: row.username,
    newValues: { method },
  });
  return toUserDTO(row);
}

export function issueUserSession(
  db: DatabaseSync,
  userRow: UserRow,
  action = 'AUTH_LOGIN_SUCCESS'
): { user: UserDTO; token: string } {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);

  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userRow.id);
  db.prepare(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userRow.id, now, expiresAt);

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userRow.id,
    action,
    changedBy: userRow.username,
  });

  return {
    user: toUserDTO({ ...userRow, last_login_at: now }),
    token,
  };
}

export function authenticateUser(
  db: DatabaseSync,
  username: string,
  password: string,
  clientIp = '127.0.0.1'
): { user: UserDTO; token: string } {
  const normalized = username.trim().toLowerCase().slice(0, 50);
  const safeAuditActor = normalized || 'anonymous';

  const allowed = checkLoginAllowed(db, normalized, clientIp);
  if (!allowed.allowed) {
    const mins = Math.max(1, Math.ceil(allowed.retryAfterSec / 60));
    throw tooManyRequests(
      `Too many failed login attempts. Try again in ${mins} minute(s).`,
      'LOGIN_LOCKED_OUT',
      { retryAfterSec: allowed.retryAfterSec }
    );
  }

  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(normalized) as unknown as
    UserRow | undefined;

  if (!row) {
    // Run scrypt dummy check to match real-user login timing
    verifyPassword(password, DUMMY_PASSWORD_HASH);
    recordLoginFailure(db, normalized, clientIp);
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: 0,
      action: 'AUTH_LOGIN_FAILED',
      changedBy: safeAuditActor,
      reason: 'Authentication failed',
    });
    throw unauthorized('Invalid username or password.');
  }

  if (row.is_active !== 1) {
    // Run scrypt dummy check and return the same 401 message as unknown users
    verifyPassword(password, DUMMY_PASSWORD_HASH);
    recordLoginFailure(db, normalized, clientIp);
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: row.id,
      action: 'AUTH_LOGIN_BLOCKED',
      changedBy: row.username,
      reason: 'Account deactivated',
    });
    throw unauthorized('Invalid username or password.');
  }

  if (!verifyPassword(password, row.password_hash)) {
    recordLoginFailure(db, normalized, clientIp);
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: row.id,
      action: 'AUTH_LOGIN_FAILED',
      changedBy: row.username,
      reason: 'Incorrect password',
    });
    throw unauthorized('Invalid username or password.');
  }

  clearLoginFailures(db, normalized, clientIp);
  return issueUserSession(db, row, 'AUTH_LOGIN_SUCCESS');
}

export function getSessionUser(db: DatabaseSync, token?: string | null): UserDTO | null {
  if (!token) return null;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tokenHash = hashSessionToken(token);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at AS session_expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ? AND u.is_active = 1`
    )
    .get(tokenHash, nowIso) as unknown as (UserRow & { session_expires_at: string }) | undefined;
  if (!row) return null;

  const expiresMs = Date.parse(row.session_expires_at);
  if (Number.isFinite(expiresMs) && expiresMs - nowMs < SESSION_SLIDE_THRESHOLD_MS) {
    const nextExpiry = new Date(nowMs + SESSION_TTL_MS).toISOString();
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(nextExpiry, tokenHash);
  }
  return toUserDTO(row);
}

export function pruneExpiredSessions(db: DatabaseSync): number {
  const res = db
    .prepare('DELETE FROM sessions WHERE expires_at <= ?')
    .run(new Date().toISOString());
  return Number(res.changes || 0);
}

export function logoutSession(db: DatabaseSync, token?: string | null): void {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(hashSessionToken(token));
}

export function listUsers(db: DatabaseSync): UserDTO[] {
  const rows = db
    .prepare(
      `SELECT u.*,
              (SELECT COUNT(*) FROM user_business_access uba WHERE uba.user_id = u.id) AS business_count,
              (SELECT COUNT(*) FROM webauthn_credentials wc WHERE wc.user_id = u.id) AS passkey_count
       FROM users u
       ORDER BY u.id ASC`
    )
    .all() as unknown as Array<UserRow & { business_count: number; passkey_count: number }>;
  return rows.map((row) => ({
    ...toUserDTO(row),
    businessCount: Number(row.business_count || 0),
    passkeyCount: Number(row.passkey_count || 0),
  }));
}

export function createUser(
  db: DatabaseSync,
  input: {
    username: string;
    fullName: string;
    password: string;
    role: UserRole;
    accessScope?: UserAccessScope;
    mustChangePassword?: boolean;
  },
  actorUsername: string
): UserDTO {
  const normalized = input.username.trim().toLowerCase();
  if (!normalized || normalized.length < 2) {
    throw badRequest('Username must be at least 2 characters.');
  }
  if (!input.password || input.password.length < PASSWORD_MIN_LENGTH) {
    throw badRequest(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(normalized);
  if (existing) {
    throw conflict(`Username "${normalized}" already exists.`);
  }

  const hash = hashPassword(input.password);
  const now = new Date().toISOString();
  const mustChange = input.mustChangePassword ? 1 : 0;
  const resolvedScope: UserAccessScope =
    input.role === 'admin' ? 'ALL' : input.accessScope === 'ALL' ? 'ALL' : 'SELECTED';
  const info = db
    .prepare(
      `INSERT INTO users (username, full_name, password_hash, role, access_scope, is_active, must_change_password, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(normalized, input.fullName.trim(), hash, input.role, resolvedScope, mustChange, now);
  const newId = Number(info.lastInsertRowid);

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: newId,
    action: 'USER_CREATED',
    changedBy: actorUsername,
    newValues: { username: normalized, role: input.role, accessScope: resolvedScope },
  });

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(newId) as unknown as UserRow;
  return toUserDTO(row);
}

export function updateUser(
  db: DatabaseSync,
  input: {
    id: number;
    fullName?: string;
    role?: UserRole;
    accessScope?: UserAccessScope;
    isActive?: boolean;
    newPassword?: string;
    mustChangePassword?: boolean;
  },
  actorUsername: string
): UserDTO {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(input.id) as unknown as
    UserRow | undefined;
  if (!existing) {
    throw notFound('User not found.');
  }

  // Protect the last active administrator
  if (
    existing.role === 'admin' &&
    (input.isActive === false || (input.role && input.role !== 'admin'))
  ) {
    const otherActiveAdmins = db
      .prepare("SELECT id FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?")
      .all(existing.id);
    if (otherActiveAdmins.length === 0) {
      throw badRequest('Cannot disable or demote the last active administrator.');
    }
  }

  if (input.newPassword && input.newPassword.length < PASSWORD_MIN_LENGTH) {
    throw badRequest(`New password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }

  const nextFullName = input.fullName !== undefined ? input.fullName.trim() : existing.full_name;
  const nextRole = input.role ?? existing.role;
  const nextScope: UserAccessScope =
    nextRole === 'admin'
      ? 'ALL'
      : input.accessScope !== undefined
        ? input.accessScope
        : existing.role === 'admin'
          ? 'SELECTED'
          : existing.access_scope === 'ALL'
            ? 'ALL'
            : 'SELECTED';
  const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active;
  const nextHash = input.newPassword ? hashPassword(input.newPassword) : existing.password_hash;
  const nextMustChange =
    input.mustChangePassword !== undefined
      ? input.mustChangePassword
        ? 1
        : 0
      : input.newPassword
        ? 1
        : existing.must_change_password;

  db.prepare(
    `UPDATE users SET full_name = ?, role = ?, access_scope = ?, is_active = ?, password_hash = ?, must_change_password = ? WHERE id = ?`
  ).run(nextFullName, nextRole, nextScope, nextActive, nextHash, nextMustChange, existing.id);

  let passkeysCleared = 0;
  if (nextActive === 0 || input.newPassword) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    const pkRes = db.prepare('DELETE FROM webauthn_credentials WHERE user_id = ?').run(existing.id);
    passkeysCleared = Number(pkRes.changes || 0);
  }

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: existing.id,
    action: 'USER_UPDATED',
    changedBy: actorUsername,
    newValues: {
      role: nextRole,
      accessScope: nextScope,
      isActive: nextActive === 1,
      passwordChanged: Boolean(input.newPassword),
      ...(passkeysCleared > 0 ? { passkeysCleared } : {}),
    },
  });

  const updated = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(existing.id) as unknown as UserRow;
  return toUserDTO(updated);
}

export function deleteUserAccount(
  db: DatabaseSync,
  userId: number,
  actorUser: UserDTO
): { deletedUsername: string } {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as
    UserRow | undefined;
  if (!existing) {
    throw notFound('User not found.');
  }
  if (existing.id === actorUser.id) {
    throw badRequest('You cannot delete your own signed-in user account.');
  }
  if (existing.role === 'admin' && existing.is_active === 1) {
    const otherActiveAdmins = db
      .prepare("SELECT id FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?")
      .all(existing.id);
    if (otherActiveAdmins.length === 0) {
      throw badRequest('Cannot delete the last active administrator.');
    }
  }

  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(existing.id);

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: existing.id,
    action: 'USER_DELETED',
    changedBy: actorUser.username,
    oldValues: { username: existing.username, role: existing.role },
  });

  return { deletedUsername: String(existing.username) };
}

export function revokeUserSessions(
  db: DatabaseSync,
  userId: number,
  actorUsername: string
): { revokedCount: number; username: string } {
  const existing = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId) as
    { id: number; username: string } | undefined;
  if (!existing) {
    throw notFound('User not found.');
  }
  const res = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
  const revokedCount = Number(res.changes || 0);

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: existing.id,
    action: 'USER_SESSIONS_REVOKED',
    changedBy: actorUsername,
    newValues: { username: existing.username, revokedCount },
  });

  return { revokedCount, username: existing.username };
}

export function listUserTenantAccess(db: DatabaseSync, userId: number): UserTenantAssignmentDTO[] {
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
  if (!user) {
    throw notFound('User not found.');
  }
  const rows = db
    .prepare(
      `SELECT b.id AS business_id, b.name AS business_name, uba.role AS assigned_role
       FROM user_business_access uba
       INNER JOIN businesses b
         ON b.id = uba.business_id AND b.is_active = 1 AND b.deleted_at IS NULL
       WHERE uba.user_id = ?
       ORDER BY b.is_default DESC, b.name ASC, b.id ASC`
    )
    .all(userId) as Array<{
    business_id: number;
    business_name: string;
    assigned_role: UserRole;
  }>;

  return rows.map((r) => ({
    businessId: r.business_id,
    businessName: r.business_name,
    role: r.assigned_role,
  }));
}

export function getUserAccessScope(db: DatabaseSync, userId: number): UserAccessScope {
  const row = db.prepare('SELECT role, access_scope FROM users WHERE id = ?').get(userId) as
    { role: UserRole; access_scope: string } | undefined;
  if (!row) {
    throw notFound('User not found.');
  }
  return row.role === 'admin' || row.access_scope === 'ALL' ? 'ALL' : 'SELECTED';
}

export function setUserTenantAccess(
  db: DatabaseSync,
  userId: number,
  assignments: Array<{ businessId: number; role: UserRole }>,
  actorUsername: string,
  accessScope?: UserAccessScope
): { accessScope: UserAccessScope; assignments: UserTenantAssignmentDTO[] } {
  const user = db
    .prepare('SELECT id, username, role, access_scope FROM users WHERE id = ?')
    .get(userId) as
    { id: number; username: string; role: UserRole; access_scope: string } | undefined;
  if (!user) {
    throw notFound('User not found.');
  }

  const nextScope: UserAccessScope =
    user.role === 'admin'
      ? 'ALL'
      : accessScope !== undefined
        ? accessScope
        : user.access_scope === 'ALL'
          ? 'ALL'
          : 'SELECTED';

  db.exec('BEGIN IMMEDIATE');
  try {
    if (accessScope !== undefined && user.role !== 'admin') {
      db.prepare('UPDATE users SET access_scope = ? WHERE id = ?').run(nextScope, userId);
    }
    if (nextScope === 'SELECTED' || accessScope === undefined) {
      db.prepare('DELETE FROM user_business_access WHERE user_id = ?').run(userId);
      const ins = db.prepare(
        'INSERT INTO user_business_access (user_id, business_id, role) VALUES (?, ?, ?)'
      );
      for (const a of assignments) {
        ins.run(userId, a.businessId, a.role);
      }
    }
    logAudit(db, {
      businessId: null,
      entityType: 'user_access',
      entityId: userId,
      action: 'USER_TENANT_ACCESS_UPDATED',
      changedBy: actorUsername,
      newValues: { username: user.username, accessScope: nextScope, assignments },
    });
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  return {
    accessScope: nextScope,
    assignments: listUserTenantAccess(db, userId),
  };
}

export function userCanAccessBusiness(
  db: DatabaseSync,
  user: UserDTO,
  businessId: number
): { allowed: boolean; effectiveRole: UserRole } {
  if (user.role === 'admin') {
    return { allowed: true, effectiveRole: 'admin' };
  }
  if (user.accessScope === 'ALL') {
    return { allowed: true, effectiveRole: user.role };
  }
  const row = db
    .prepare('SELECT role FROM user_business_access WHERE user_id = ? AND business_id = ?')
    .get(user.id, businessId) as { role: UserRole } | undefined;
  if (!row) {
    return { allowed: false, effectiveRole: 'viewer' };
  }
  return { allowed: true, effectiveRole: row.role };
}

export function listBusinessAccess(db: DatabaseSync, businessId: number): UserBusinessAccessDTO[] {
  const rows = db
    .prepare(
      `SELECT u.id AS user_id, u.username, u.full_name, u.role AS global_role,
              uba.role AS business_role
       FROM user_business_access uba
       JOIN users u ON u.id = uba.user_id
       WHERE uba.business_id = ?
       ORDER BY u.id ASC`
    )
    .all(businessId) as unknown as Array<{
    user_id: number;
    username: string;
    full_name: string;
    global_role: UserRole;
    business_role: UserRole;
  }>;
  return rows.map((r) => ({
    userId: r.user_id,
    username: r.username,
    fullName: r.full_name,
    globalRole: r.global_role,
    businessRole: r.business_role,
  }));
}

export function setBusinessAccess(
  db: DatabaseSync,
  businessId: number,
  assignments: Array<{ userId: number; role: UserRole }>,
  actorUsername: string
): UserBusinessAccessDTO[] {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM user_business_access WHERE business_id = ?').run(businessId);
    const ins = db.prepare(
      'INSERT INTO user_business_access (user_id, business_id, role) VALUES (?, ?, ?)'
    );
    for (const a of assignments) {
      ins.run(a.userId, businessId, a.role);
    }
    logAudit(db, {
      businessId,
      entityType: 'business_access',
      entityId: businessId,
      action: 'ACCESS_UPDATED',
      changedBy: actorUsername,
      newValues: assignments,
    });
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
  return listBusinessAccess(db, businessId);
}
