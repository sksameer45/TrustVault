import crypto from 'node:crypto';
import type { DbClient } from '../db/index.js';

export type UserRole = 'user' | 'admin';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface SessionWithUser {
  sessionId: string;
  user: PublicUser;
}

export const SESSION_COOKIE_NAME = 'tv_session';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createSession(
  db: DbClient,
  userId: string,
  ttlHours: number
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);

  await db.execute(
    `INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, NULL)`,
    [id, tokenHash, userId, now.toISOString(), expiresAt.toISOString()]
  );

  return { rawToken, expiresAt };
}

export async function resolveSession(
  db: DbClient,
  rawToken: string | undefined
): Promise<SessionWithUser | null> {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 32) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const row = await db.queryOne<{
    session_id: string;
    expires_at: string;
    revoked_at: string | null;
    user_id: string;
    email: string;
    name: string;
    role: UserRole;
    created_at: string;
  }>(
    `SELECT
       s.id AS session_id,
       s.expires_at,
       s.revoked_at,
       u.id AS user_id,
       u.email,
       u.name,
       u.role,
       u.created_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    [tokenHash]
  );

  if (!row) return null;
  if (row.revoked_at !== null) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;

  return {
    sessionId: row.session_id,
    user: {
      id: row.user_id,
      email: row.email,
      name: row.name,
      role: row.role,
      createdAt: row.created_at,
    },
  };
}

export async function revokeSessionById(db: DbClient, sessionId: string): Promise<void> {
  await db.execute(
    'UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
    [new Date().toISOString(), sessionId]
  );
}

export function toPublicUser(row: UserRecord): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
}
