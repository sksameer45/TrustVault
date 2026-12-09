import type { NextFunction, Request, Response } from 'express';
import type { DbClient } from '../db/index.js';
import { resolveSession, SESSION_COOKIE_NAME, type PublicUser } from '../services/auth.js';

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
      sessionId?: string;
    }
  }
}

export function createRequireAuth(db: DbClient) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = await resolveSession(db, token);
      if (!session) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      req.user = session.user;
      req.sessionId = session.sessionId;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}
