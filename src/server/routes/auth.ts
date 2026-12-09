import crypto from 'node:crypto';
import { Router } from 'express';
import type { DbClient } from '../db/index.js';
import type { AppConfig } from '../config.js';
import {
  createSession,
  hashPassword,
  normalizeEmail,
  revokeSessionById,
  SESSION_COOKIE_NAME,
  toPublicUser,
  verifyPassword,
  type UserRecord,
} from '../services/auth.js';
import { appendAuditLog } from '../services/audit.js';
import { createRequireAuth, getClientIp } from '../middleware/requireAuth.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createAuthRouter(db: DbClient, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  function setSessionCookie(res: import('express').Response, rawToken: string, expiresAt: Date): void {
    res.cookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      path: '/',
      expires: expiresAt,
    });
  }

  router.post('/register', async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const email = normalizeEmail(rawEmail);

      if (!name || name.length > 100) {
        res.status(400).json({ error: 'Name is required (max 100 characters)' });
        return;
      }
      if (!EMAIL_REGEX.test(email) || email.length > 200) {
        res.status(400).json({ error: 'Valid email address is required' });
        return;
      }
      if (password.length < 8 || password.length > 200) {
        res.status(400).json({ error: 'Password must be between 8 and 200 characters' });
        return;
      }

      const existing = await db.queryOne<{ id: string }>(
        'SELECT id FROM users WHERE email = ?',
        [email]
      );
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists' });
        return;
      }

      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const passwordHash = hashPassword(password);

      // Role is always forced to 'user' server-side to prevent privilege escalation
      await db.execute(
        `INSERT INTO users (id, email, name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, 'user', ?)`,
        [id, email, name, passwordHash, createdAt]
      );

      const user = await db.queryOne<UserRecord>('SELECT * FROM users WHERE id = ?', [id]);
      if (!user) {
        throw new Error('Failed to create user');
      }

      const { rawToken, expiresAt } = await createSession(db, user.id, config.sessionTtlHours);
      setSessionCookie(res, rawToken, expiresAt);

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: user.id,
        actorEmail: user.email,
        action: 'register',
        ipAddress: getClientIp(req),
        details: { role: 'user' },
      });

      res.status(201).json({ user: toPublicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const email = normalizeEmail(rawEmail);

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required' });
        return;
      }

      const user = await db.queryOne<UserRecord>('SELECT * FROM users WHERE email = ?', [email]);
      const valid = user ? verifyPassword(password, user.password_hash) : false;

      if (!user || !valid) {
        await appendAuditLog(db, config.auditHmacSecret, {
          actorId: user?.id ?? null,
          actorEmail: email,
          action: 'login_failed',
          ipAddress: getClientIp(req),
          details: { reason: user ? 'invalid_password' : 'unknown_account' },
        });
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const { rawToken, expiresAt } = await createSession(db, user.id, config.sessionTtlHours);
      setSessionCookie(res, rawToken, expiresAt);

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: user.id,
        actorEmail: user.email,
        action: 'login',
        ipAddress: getClientIp(req),
        details: { role: user.role },
      });

      res.json({ user: toPublicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, async (req, res, next) => {
    try {
      if (req.sessionId) {
        await revokeSessionById(db, req.sessionId);
      }
      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProduction,
        path: '/',
      });

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'logout',
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
