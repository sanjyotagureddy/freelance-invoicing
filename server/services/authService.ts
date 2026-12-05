import type { DatabaseSync } from 'node:sqlite';
import type { UserBusinessAccessDTO, UserDTO, UserRole } from '../../shared/types.js';
import { logAudit } from '../db/database.js';
import { generateSessionToken, hashPassword, verifyPassword } from '../utils/crypto.js';

export const PASSWORD_MIN_LENGTH = 10;

function toUserDTO(row: Record<string, any>): UserDTO {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role as UserRole,
    isActive: row.is_active === 1,
    mustChangePassword: row.must_change_password === 1,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
  };
}

export function needsFirstRunSetup(db: DatabaseSync): boolean {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  return row.cnt === 0;
}

export function createFirstAdmin(
  db: DatabaseSync,
  input: { username: string; fullName: string; password: string }
): { user: UserDTO; token: string } {
  if (!needsFirstRunSetup(db)) {
    throw new Error('Initial administrator account already exists.');
  }
  const normalized = input.username.trim().toLowerCase();
  if (!normalized || normalized.length < 2) {
    throw new Error('Username must be at least 2 characters.');
  }
  if (!input.password || input.password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  const hash = hashPassword(input.password);
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active, must_change_password, created_at)
       VALUES (?, ?, ?, 'admin', 1, 0, ?)`
    )
    .run(normalized, input.fullName.trim(), hash, now);
  const userId = Number(info.lastInsertRowid);

  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const token = generateSessionToken();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userId);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now,
    expiresAt
  );

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userId,
    action: 'FIRST_RUN_ADMIN_CREATED',
    changedBy: normalized,
    newValues: { username: normalized, role: 'admin' },
  });

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, any>;
  return { user: toUserDTO(row), token };
}

export function changeOwnPassword(
  db: DatabaseSync,
  userId: number,
  currentPassword: string,
  newPassword: string
): UserDTO {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, any>
    | undefined;
  if (!row) {
    throw new Error('User not found.');
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    throw new Error('Current password is incorrect.');
  }
  if (!newPassword || newPassword.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`New password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (newPassword === currentPassword) {
    throw new Error('New password must differ from current password.');
  }
  const nextHash = hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
    nextHash,
    userId
  );
  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userId,
    action: 'PASSWORD_CHANGED',
    changedBy: row.username,
  });
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, any>;
  return toUserDTO(updated);
}

export function issueUserSession(
  db: DatabaseSync,
  userRow: Record<string, any>,
  action = 'AUTH_LOGIN_SUCCESS'
): { user: UserDTO; token: string } {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const token = generateSessionToken();

  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, userRow.id);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userRow.id,
    now,
    expiresAt
  );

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
  password: string
): { user: UserDTO; token: string } {
  const normalized = username.trim().toLowerCase();
  const row = db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(normalized) as Record<string, any> | undefined;

  if (!row) {
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: 0,
      action: 'AUTH_LOGIN_FAILED',
      changedBy: normalized || 'anonymous',
      reason: 'User not found',
    });
    throw new Error('Invalid username or password.');
  }

  if (row.is_active !== 1) {
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: row.id,
      action: 'AUTH_LOGIN_BLOCKED',
      changedBy: row.username,
      reason: 'Account deactivated',
    });
    throw new Error('This user account is deactivated. Contact an administrator.');
  }

  if (!verifyPassword(password, row.password_hash)) {
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: row.id,
      action: 'AUTH_LOGIN_FAILED',
      changedBy: row.username,
      reason: 'Incorrect password',
    });
    throw new Error('Invalid username or password.');
  }

  return issueUserSession(db, row, 'AUTH_LOGIN_SUCCESS');
}

export function getSessionUser(db: DatabaseSync, token?: string | null): UserDTO | null {
  if (!token) return null;
  const now = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ? AND u.is_active = 1`
    )
    .get(token, now) as Record<string, any> | undefined;
  return row ? toUserDTO(row) : null;
}

export function logoutSession(db: DatabaseSync, token?: string | null): void {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function listUsers(db: DatabaseSync): UserDTO[] {
  const rows = db.prepare('SELECT * FROM users ORDER BY id ASC').all() as Record<string, any>[];
  return rows.map(toUserDTO);
}

export function createUser(
  db: DatabaseSync,
  input: {
    username: string;
    fullName: string;
    password: string;
    role: UserRole;
    mustChangePassword?: boolean;
  },
  actorUsername: string
): UserDTO {
  const normalized = input.username.trim().toLowerCase();
  if (!normalized || normalized.length < 2) {
    throw new Error('Username must be at least 2 characters.');
  }
  if (!input.password || input.password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(normalized);
  if (existing) {
    throw new Error(`Username "${normalized}" already exists.`);
  }

  const hash = hashPassword(input.password);
  const now = new Date().toISOString();
  const mustChange = input.mustChangePassword ? 1 : 0;
  const info = db
    .prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active, must_change_password, created_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`
    )
    .run(normalized, input.fullName.trim(), hash, input.role, mustChange, now);
  const newId = Number(info.lastInsertRowid);

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: newId,
    action: 'USER_CREATED',
    changedBy: actorUsername,
    newValues: { username: normalized, role: input.role },
  });

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(newId) as Record<string, any>;
  return toUserDTO(row);
}

export function updateUser(
  db: DatabaseSync,
  input: {
    id: number;
    fullName?: string;
    role?: UserRole;
    isActive?: boolean;
    newPassword?: string;
  },
  actorUsername: string
): UserDTO {
  const existing = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(input.id) as Record<string, any> | undefined;
  if (!existing) {
    throw new Error('User not found.');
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
      throw new Error('Cannot disable or demote the last active administrator.');
    }
  }

  if (input.newPassword && input.newPassword.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`New password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }

  const nextFullName = input.fullName !== undefined ? input.fullName.trim() : existing.full_name;
  const nextRole = input.role ?? existing.role;
  const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active;
  const nextHash = input.newPassword ? hashPassword(input.newPassword) : existing.password_hash;
  const nextMustChange = input.newPassword ? 1 : existing.must_change_password;

  db.prepare(
    `UPDATE users SET full_name = ?, role = ?, is_active = ?, password_hash = ?, must_change_password = ? WHERE id = ?`
  ).run(nextFullName, nextRole, nextActive, nextHash, nextMustChange, existing.id);

  if (nextActive === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
  }

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: existing.id,
    action: 'USER_UPDATED',
    changedBy: actorUsername,
    newValues: {
      role: nextRole,
      isActive: nextActive === 1,
      passwordChanged: Boolean(input.newPassword),
    },
  });

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id) as Record<
    string,
    any
  >;
  return toUserDTO(updated);
}

export function userCanAccessBusiness(
  db: DatabaseSync,
  user: UserDTO,
  businessId: number
): { allowed: boolean; effectiveRole: UserRole } {
  if (user.role === 'admin') {
    return { allowed: true, effectiveRole: 'admin' };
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
    .all(businessId) as Record<string, any>[];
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
