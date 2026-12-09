import { Router } from 'express';
import type { DbClient } from '../db/index.js';
import type { AppConfig } from '../config.js';
import { createRequireAuth, getClientIp } from '../middleware/requireAuth.js';
import { appendAuditLog } from '../services/audit.js';
import { authorizeShareTokenAction } from '../services/authz.js';
import { FileStorage, safeInlineMimeType, sanitizeFilename } from '../services/storage.js';

export function createSharesRouter(
  db: DbClient,
  config: AppConfig,
  storage: FileStorage
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  router.use(requireAuth);

  router.get('/token/:token', async (req, res, next) => {
    try {
      const decision = await authorizeShareTokenAction(db, req.user!, req.params.token, 'view');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'token_metadata', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const owner = await db.queryOne<{ name: string; email: string }>(
        'SELECT name, email FROM users WHERE id = ?',
        [decision.document.owner_id]
      );

      res.json({
        document: {
          id: decision.document.id,
          ownerId: decision.document.owner_id,
          ownerName: owner?.name ?? 'Unknown',
          ownerEmail: owner?.email ?? '',
          title: decision.document.title,
          originalFilename: decision.document.original_filename,
          mimeType: decision.document.mime_type,
          sizeBytes: Number(decision.document.size_bytes),
          sha256Hash: decision.document.sha256_hash,
          createdAt: decision.document.created_at,
        },
        roleForDoc: decision.roleForDoc,
        effectivePermission: decision.effectivePermission,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/token/:token/view', async (req, res, next) => {
    try {
      const decision = await authorizeShareTokenAction(db, req.user!, req.params.token, 'view');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'token_view', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const fileBuffer = await storage.readFile(decision.document.storage_key);

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'view',
        documentId: decision.document.id,
        documentTitle: decision.document.title,
        ipAddress: getClientIp(req),
        details: {
          via: 'share_token',
          effectivePermission: decision.effectivePermission,
        },
      });

      const safeMime = safeInlineMimeType(decision.document.mime_type);
      const safeName = sanitizeFilename(decision.document.original_filename);

      res.setHeader('Content-Type', safeMime);
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox"
      );
      res.send(fileBuffer);
    } catch (err) {
      next(err);
    }
  });

  router.get('/token/:token/download', async (req, res, next) => {
    try {
      const decision = await authorizeShareTokenAction(db, req.user!, req.params.token, 'download');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'token_download', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const fileBuffer = await storage.readFile(decision.document.storage_key);

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'download',
        documentId: decision.document.id,
        documentTitle: decision.document.title,
        ipAddress: getClientIp(req),
        details: {
          via: 'share_token',
          effectivePermission: decision.effectivePermission,
        },
      });

      const safeName = sanitizeFilename(decision.document.original_filename);
      res.setHeader('Content-Type', decision.document.mime_type || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.send(fileBuffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
