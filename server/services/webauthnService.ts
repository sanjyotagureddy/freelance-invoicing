import crypto from 'node:crypto';
import type { Request } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { UserDTO } from '../../shared/types.js';
import { logAudit } from '../db/database.js';
import { badRequest, conflict, unauthorized } from '../utils/errors.js';
import type { UserRow } from '../db/rowTypes.js';
import { issueUserSession, toUserDTO } from './authService.js';

export interface PasskeySummaryDTO {
  id: string;
  deviceName: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface WebAuthnServerConfig {
  pinnedOrigins?: string[];
  rpId?: string;
}

function isIpLiteralHostname(hostname: string): boolean {
  const cleaned = hostname.replace(/^\[|\]$/g, '');
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(cleaned) || cleaned.includes(':');
}

export function resolveWebAuthnOrigin(
  req: Request,
  config?: WebAuthnServerConfig
): { rpID: string; origin: string } {
  // Never trust arbitrary client Origin/Host headers; select only from server-configured origins.
  const envOrigin = process.env.WEBAUTHN_ORIGIN?.trim();
  if (envOrigin) {
    try {
      const parsedEnv = new URL(envOrigin);
      if (!isIpLiteralHostname(parsedEnv.hostname)) {
        return {
          rpID: config?.rpId || parsedEnv.hostname,
          origin: parsedEnv.origin,
        };
      }
    } catch {
      // ignore invalid WEBAUTHN_ORIGIN
    }
  }

  const boundPort =
    typeof req.socket?.localPort === 'number' && req.socket.localPort > 0
      ? req.socket.localPort
      : Number(process.env.PORT || 3001);
  const canonicalOrigin = `http://localhost:${boundPort}`;
  const allowedOriginSet = new Set<string>([canonicalOrigin]);

  for (const candidate of config?.pinnedOrigins ?? []) {
    try {
      const parsed = new URL(candidate);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        !isIpLiteralHostname(parsed.hostname)
      ) {
        allowedOriginSet.add(parsed.origin);
      }
    } catch {
      // ignore malformed entry
    }
  }

  const requestOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const selectedOrigin = allowedOriginSet.has(requestOrigin) ? requestOrigin : canonicalOrigin;
  const parsedSelected = new URL(selectedOrigin);
  return {
    rpID: config?.rpId || parsedSelected.hostname,
    origin: parsedSelected.origin,
  };
}

function pruneExpiredChallenges(db: DatabaseSync): void {
  db.prepare('DELETE FROM webauthn_challenges WHERE expires_at <= ?').run(new Date().toISOString());
}

function parseTransports(raw: string | null): AuthenticatorTransport[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AuthenticatorTransport[]) : undefined;
  } catch {
    return undefined;
  }
}

export function listUserPasskeys(db: DatabaseSync, userId: number): PasskeySummaryDTO[] {
  const rows = db
    .prepare(
      `SELECT id, device_name, created_at, last_used_at
       FROM webauthn_credentials
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(userId) as Array<Record<string, any>>;
  return rows.map((r) => ({
    id: r.id,
    deviceName: r.device_name,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at ?? null,
  }));
}

export function removeUserPasskey(db: DatabaseSync, user: UserDTO, credentialId: string): boolean {
  const res = db
    .prepare('DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?')
    .run(credentialId, user.id);
  if (Number(res.changes) > 0) {
    logAudit(db, {
      businessId: null,
      entityType: 'user',
      entityId: user.id,
      action: 'PASSKEY_REMOVED',
      changedBy: user.username,
      oldValues: { credentialId },
    });
    return true;
  }
  return false;
}

export function getPasskeyStatus(
  db: DatabaseSync,
  _username?: string
): { enrolledCount: number; hasUserPasskeys: boolean } {
  const totalRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM webauthn_credentials wc
       JOIN users u ON u.id = wc.user_id
       WHERE u.is_active = 1`
    )
    .get() as { cnt: number };

  const enrolledCount = Number(totalRow.cnt || 0);
  // Uniform workspace-level response prevents probing whether arbitrary usernames exist or have passkeys
  return { enrolledCount, hasUserPasskeys: enrolledCount > 0 };
}

export async function beginPasskeyRegistration(
  db: DatabaseSync,
  user: UserDTO,
  req: Request,
  config?: WebAuthnServerConfig
) {
  pruneExpiredChallenges(db);
  const { rpID, origin } = resolveWebAuthnOrigin(req, config);
  const existing = db
    .prepare('SELECT id, transports_json FROM webauthn_credentials WHERE user_id = ?')
    .all(user.id) as Array<{ id: string; transports_json: string | null }>;

  const options = await generateRegistrationOptions({
    rpName: 'Lekhyra',
    rpID,
    userName: user.username,
    userDisplayName: user.fullName,
    userID: Buffer.from(`lekhyra-user-${user.id}`, 'utf8'),
    attestationType: 'none',
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      userVerification: 'required',
      residentKey: 'preferred',
    },
    excludeCredentials: existing.map((c) => ({
      id: c.id,
      transports: parseTransports(c.transports_json),
    })),
  });

  const challengeId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO webauthn_challenges (id, user_id, kind, challenge, rp_id, origin, expires_at)
     VALUES (?, ?, 'register', ?, ?, ?, ?)`
  ).run(challengeId, user.id, options.challenge, rpID, origin, expiresAt);

  return { challengeId, options };
}

export async function finishPasskeyRegistration(
  db: DatabaseSync,
  user: UserDTO,
  challengeId: string,
  response: RegistrationResponseJSON,
  deviceName?: string
): Promise<PasskeySummaryDTO> {
  pruneExpiredChallenges(db);
  const chRow = db
    .prepare(
      `SELECT * FROM webauthn_challenges
       WHERE id = ? AND kind = 'register' AND user_id = ?`
    )
    .get(challengeId, user.id) as Record<string, any> | undefined;

  if (!chRow || chRow.expires_at <= new Date().toISOString()) {
    throw badRequest('Biometric registration challenge expired or invalid.');
  }
  db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').run(challengeId);

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: chRow.challenge,
      expectedOrigin: chRow.origin,
      expectedRPID: chRow.rp_id,
      requireUserVerification: true,
    });
  } catch {
    throw badRequest('Invalid biometric registration response.');
  }

  if (!verification.verified || !verification.registrationInfo) {
    throw badRequest('Unable to verify biometric credential.');
  }

  const { credential } = verification.registrationInfo;
  const publicKeyB64 = Buffer.from(credential.publicKey).toString('base64');
  const label = (deviceName || 'Biometric Device').trim().slice(0, 60) || 'Biometric Device';

  const existingCred = db
    .prepare('SELECT id FROM webauthn_credentials WHERE id = ?')
    .get(credential.id);
  if (existingCred) {
    throw conflict('This biometric credential is already registered.');
  }

  try {
    db.prepare(
      `INSERT INTO webauthn_credentials (
        id, user_id, public_key_b64, counter, transports_json, device_name
      ) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      credential.id,
      user.id,
      publicKeyB64,
      credential.counter,
      JSON.stringify(credential.transports || ['internal']),
      label
    );
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (typeof code === 'string' && code.startsWith('SQLITE_CONSTRAINT')) {
      throw conflict('This biometric credential is already registered.');
    }
    throw err;
  }

  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: user.id,
    action: 'PASSKEY_REGISTERED',
    changedBy: user.username,
    newValues: { credentialId: credential.id, deviceName: label },
  });

  const saved = db
    .prepare(
      'SELECT id, device_name, created_at, last_used_at FROM webauthn_credentials WHERE id = ?'
    )
    .get(credential.id) as Record<string, any>;

  return {
    id: saved.id,
    deviceName: saved.device_name,
    createdAt: saved.created_at,
    lastUsedAt: saved.last_used_at ?? null,
  };
}

export async function beginPasskeyAuthentication(
  db: DatabaseSync,
  req: Request,
  username?: string,
  config?: WebAuthnServerConfig
) {
  pruneExpiredChallenges(db);
  const { rpID, origin } = resolveWebAuthnOrigin(req, config);

  const allActiveCreds = db
    .prepare(
      `SELECT wc.id, wc.transports_json
       FROM webauthn_credentials wc
       JOIN users u ON u.id = wc.user_id
       WHERE u.is_active = 1`
    )
    .all() as Array<{ id: string; transports_json: string | null }>;

  if (allActiveCreds.length === 0) {
    throw badRequest(
      'No biometric passkey is enrolled yet. Sign in with password and enroll in Settings.'
    );
  }

  let credRows: Array<{ id: string; transports_json: string | null }>;
  let targetUserId: number | null = null;
  if (username && username.trim()) {
    const cleanUsername = username.trim().toLowerCase().slice(0, 50);
    const userRow = db
      .prepare('SELECT id FROM users WHERE username = ? AND is_active = 1')
      .get(cleanUsername) as { id: number } | undefined;
    const matchedCreds = userRow
      ? (db
          .prepare('SELECT id, transports_json FROM webauthn_credentials WHERE user_id = ?')
          .all(userRow.id) as Array<{ id: string; transports_json: string | null }>)
      : [];

    if (userRow && matchedCreds.length > 0) {
      targetUserId = userRow.id;
      credRows = matchedCreds;
    } else {
      // Uniform non-enumerating dummy credential ID (never matches any stored credential row)
      const pseudoId = crypto
        .createHmac('sha256', 'lekhyra-webauthn-non-enumerable-v1')
        .update(cleanUsername)
        .digest('base64url');
      credRows = [{ id: pseudoId, transports_json: '["internal"]' }];
    }
  } else {
    credRows = allActiveCreds;
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'required',
    allowCredentials: credRows.map((c) => ({
      id: c.id,
      transports: parseTransports(c.transports_json),
    })),
  });

  const challengeId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO webauthn_challenges (id, user_id, kind, challenge, rp_id, origin, expires_at)
     VALUES (?, ?, 'authenticate', ?, ?, ?, ?)`
  ).run(challengeId, targetUserId, options.challenge, rpID, origin, expiresAt);

  return { challengeId, options };
}

export async function beginPasskeyUnlock(
  db: DatabaseSync,
  user: UserDTO,
  req: Request,
  config?: WebAuthnServerConfig
) {
  pruneExpiredChallenges(db);
  const { rpID, origin } = resolveWebAuthnOrigin(req, config);
  const creds = db
    .prepare('SELECT id, transports_json FROM webauthn_credentials WHERE user_id = ?')
    .all(user.id) as Array<{ id: string; transports_json: string | null }>;
  if (creds.length === 0) {
    throw badRequest('No biometric passkey is enrolled for this account.');
  }

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'required',
    allowCredentials: creds.map((c) => ({
      id: c.id,
      transports: parseTransports(c.transports_json),
    })),
  });

  const challengeId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO webauthn_challenges (id, user_id, kind, challenge, rp_id, origin, expires_at)
     VALUES (?, ?, 'authenticate', ?, ?, ?, ?)`
  ).run(challengeId, user.id, options.challenge, rpID, origin, expiresAt);

  return { challengeId, options };
}

export async function finishPasskeyUnlock(
  db: DatabaseSync,
  userId: number,
  challengeId: string,
  response: AuthenticationResponseJSON
): Promise<UserDTO> {
  const userRow = await verifyPasskeyAssertion(db, challengeId, response, userId);
  logAudit(db, {
    businessId: null,
    entityType: 'user',
    entityId: userId,
    action: 'SCREEN_UNLOCKED',
    changedBy: userRow.username,
    newValues: { method: 'biometric' },
  });
  return toUserDTO(userRow);
}

export async function finishPasskeyAuthentication(
  db: DatabaseSync,
  challengeId: string,
  response: AuthenticationResponseJSON
): Promise<{ user: UserDTO; token: string }> {
  const userRow = await verifyPasskeyAssertion(db, challengeId, response);
  return issueUserSession(db, userRow, 'AUTH_LOGIN_WEBAUTHN');
}

async function verifyPasskeyAssertion(
  db: DatabaseSync,
  challengeId: string,
  response: AuthenticationResponseJSON,
  requiredUserId?: number
): Promise<UserRow> {
  pruneExpiredChallenges(db);
  const chRow = db
    .prepare("SELECT * FROM webauthn_challenges WHERE id = ? AND kind = 'authenticate'")
    .get(challengeId) as Record<string, any> | undefined;

  if (!chRow || chRow.expires_at <= new Date().toISOString()) {
    throw unauthorized('Biometric sign-in challenge expired or invalid.');
  }
  db.prepare('DELETE FROM webauthn_challenges WHERE id = ?').run(challengeId);

  const credRow = db.prepare('SELECT * FROM webauthn_credentials WHERE id = ?').get(response.id) as
    Record<string, any> | undefined;
  if (!credRow) {
    throw unauthorized('Recognized biometric passkey not found.');
  }
  if (chRow.user_id !== null && chRow.user_id !== credRow.user_id) {
    throw unauthorized('Biometric credential does not belong to the requested user.');
  }
  if (
    requiredUserId !== undefined &&
    (chRow.user_id !== requiredUserId || credRow.user_id !== requiredUserId)
  ) {
    throw unauthorized('Biometric credential does not belong to the signed-in user.');
  }

  const userRow = db
    .prepare('SELECT * FROM users WHERE id = ? AND is_active = 1')
    .get(credRow.user_id) as unknown as UserRow | undefined;
  if (!userRow) {
    throw unauthorized('Associated user account is inactive or missing.');
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: chRow.challenge,
      expectedOrigin: chRow.origin,
      expectedRPID: chRow.rp_id,
      requireUserVerification: true,
      credential: {
        id: credRow.id,
        publicKey: new Uint8Array(Buffer.from(credRow.public_key_b64, 'base64')),
        counter: Number(credRow.counter || 0),
        transports: parseTransports(credRow.transports_json),
      },
    });
  } catch {
    throw unauthorized('Biometric verification failed.');
  }

  if (!verification.verified) {
    throw unauthorized('Biometric verification failed.');
  }

  db.prepare('UPDATE webauthn_credentials SET counter = ?, last_used_at = ? WHERE id = ?').run(
    verification.authenticationInfo.newCounter,
    new Date().toISOString(),
    credRow.id
  );

  return userRow;
}
