import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import type { DbClient } from '../db/index.js';
import type { AppConfig } from '../config.js';
import { createRequireAuth, getClientIp } from '../middleware/requireAuth.js';
import { appendAuditLog, formatAuditRecord, type AuditRecord } from '../services/audit.js';
import { normalizeEmail } from '../services/auth.js';
import {
  authorizeDocumentAction,
  type SharePermission,
  type ShareRecord,
} from '../services/authz.js';
import { FileStorage, safeInlineMimeType, sanitizeFilename } from '../services/storage.js';

export function createDocumentsRouter(
  db: DbClient,
  config: AppConfig,
  storage: FileStorage
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes },
  });

  router.use(requireAuth);

  // List owned documents and documents actively shared with the current user
  router.get('/', async (req, res, next) => {
    try {
      const userId = req.user!.id;

      const owned = await db.query<{
        id: string;
        owner_id: string;
        title: string;
        original_filename: string;
        mime_type: string;
        size_bytes: number;
        sha256_hash: string;
        created_at: string;
        active_share_count: number;
      }>(
        `SELECT
           d.id, d.owner_id, d.title, d.original_filename, d.mime_type,
           d.size_bytes, d.sha256_hash, d.created_at,
           (SELECT COUNT(*) FROM document_shares s WHERE s.document_id = d.id AND s.revoked_at IS NULL) AS active_share_count
         FROM documents d
         WHERE d.owner_id = ? AND d.deleted_at IS NULL
         ORDER BY d.created_at DESC`,
        [userId]
      );

      const sharedWithMe = await db.query<{
        id: string;
        owner_id: string;
        owner_name: string;
        owner_email: string;
        title: string;
        original_filename: string;
        mime_type: string;
        size_bytes: number;
        sha256_hash: string;
        created_at: string;
        share_id: string;
        permission: SharePermission;
        share_token: string;
        shared_at: string;
      }>(
        `SELECT
           d.id, d.owner_id, u.name AS owner_name, u.email AS owner_email,
           d.title, d.original_filename, d.mime_type, d.size_bytes, d.sha256_hash,
           d.created_at, s.id AS share_id, s.permission, s.share_token, s.created_at AS shared_at
         FROM document_shares s
         JOIN documents d ON d.id = s.document_id
         JOIN users u ON u.id = d.owner_id
         WHERE s.shared_with_user_id = ?
           AND s.revoked_at IS NULL
           AND d.deleted_at IS NULL
         ORDER BY s.created_at DESC`,
        [userId]
      );

      res.json({
        owned: owned.map((row) => ({
          id: row.id,
          ownerId: row.owner_id,
          title: row.title,
          originalFilename: row.original_filename,
          mimeType: row.mime_type,
          sizeBytes: Number(row.size_bytes),
          sha256Hash: row.sha256_hash,
          createdAt: row.created_at,
          activeShareCount: Number(row.active_share_count),
        })),
        sharedWithMe: sharedWithMe.map((row) => ({
          id: row.id,
          ownerId: row.owner_id,
          ownerName: row.owner_name,
          ownerEmail: row.owner_email,
          title: row.title,
          originalFilename: row.original_filename,
          mimeType: row.mime_type,
          sizeBytes: Number(row.size_bytes),
          sha256Hash: row.sha256_hash,
          createdAt: row.created_at,
          shareId: row.share_id,
          permission: row.permission,
          shareToken: row.share_token,
          sharedAt: row.shared_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Upload a new document (private by default)
  router.post('/', upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'A file upload is required' });
        return;
      }

      const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const safeOriginalName = sanitizeFilename(req.file.originalname);
      const title = rawTitle ? rawTitle.slice(0, 180) : safeOriginalName;
      const mimeType = req.file.mimetype || 'application/octet-stream';

      const saved = await storage.saveBuffer(req.file.buffer);
      const docId = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      await db.execute(
        `INSERT INTO documents (
           id, owner_id, title, original_filename, mime_type,
           size_bytes, sha256_hash, storage_key, created_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          docId,
          req.user!.id,
          title,
          safeOriginalName,
          mimeType,
          saved.sizeBytes,
          saved.sha256Hash,
          saved.storageKey,
          createdAt,
        ]
      );

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'upload',
        documentId: docId,
        documentTitle: title,
        ipAddress: getClientIp(req),
        details: {
          originalFilename: safeOriginalName,
          mimeType,
          sizeBytes: saved.sizeBytes,
          sha256Hash: saved.sha256Hash,
        },
      });

      res.status(201).json({
        document: {
          id: docId,
          ownerId: req.user!.id,
          title,
          originalFilename: safeOriginalName,
          mimeType,
          sizeBytes: saved.sizeBytes,
          sha256Hash: saved.sha256Hash,
          createdAt,
          activeShareCount: 0,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Get document metadata (requires view access, or admin/owner)
  router.get('/:id', async (req, res, next) => {
    try {
      const decision = await authorizeDocumentAction(db, req.user!, req.params.id, 'view');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'metadata', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const owner = await db.queryOne<{ name: string; email: string }>(
        'SELECT name, email FROM users WHERE id = ?',
        [decision.document.owner_id]
      );

      let shares: Array<{
        id: string;
        sharedWithUserId: string;
        sharedWithName: string;
        sharedWithEmail: string;
        permission: SharePermission;
        shareToken: string;
        createdAt: string;
        revokedAt: string | null;
      }> = [];

      if (decision.roleForDoc === 'owner' || req.user!.role === 'admin') {
        const shareRows = await db.query<{
          id: string;
          shared_with_user_id: string;
          shared_with_name: string;
          shared_with_email: string;
          permission: SharePermission;
          share_token: string;
          created_at: string;
          revoked_at: string | null;
        }>(
          `SELECT
             s.id, s.shared_with_user_id, u.name AS shared_with_name, u.email AS shared_with_email,
             s.permission, s.share_token, s.created_at, s.revoked_at
           FROM document_shares s
           JOIN users u ON u.id = s.shared_with_user_id
           WHERE s.document_id = ?
           ORDER BY s.created_at DESC`,
          [decision.document.id]
        );
        shares = shareRows.map((s) => ({
          id: s.id,
          sharedWithUserId: s.shared_with_user_id,
          sharedWithName: s.shared_with_name,
          sharedWithEmail: s.shared_with_email,
          permission: s.permission,
          shareToken: s.share_token,
          createdAt: s.created_at,
          revokedAt: s.revoked_at,
        }));
      }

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
        shares,
      });
    } catch (err) {
      next(err);
    }
  });

  // View document content inline (logs 'view' audit entry; refuses unauthorized/revoked users)
  router.get('/:id/view', async (req, res, next) => {
    try {
      const decision = await authorizeDocumentAction(db, req.user!, req.params.id, 'view');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'view', reason: decision.reason },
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
          roleForDoc: decision.roleForDoc,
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

  // Download document (strictly requires 'download' permission or ownership; view-only users get 403)
  router.get('/:id/download', async (req, res, next) => {
    try {
      const decision = await authorizeDocumentAction(db, req.user!, req.params.id, 'download');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'download', reason: decision.reason },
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
          roleForDoc: decision.roleForDoc,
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

  // List shares for a document (owner or admin only - G4)
  router.get('/:id/shares', async (req, res, next) => {
    try {
      const decision = await authorizeDocumentAction(db, req.user!, req.params.id, 'manage');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'list_shares', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const rows = await db.query<{
        id: string;
        shared_with_user_id: string;
        shared_with_name: string;
        shared_with_email: string;
        permission: SharePermission;
        share_token: string;
        created_at: string;
        revoked_at: string | null;
      }>(
        `SELECT
           s.id, s.shared_with_user_id, u.name AS shared_with_name, u.email AS shared_with_email,
           s.permission, s.share_token, s.created_at, s.revoked_at
         FROM document_shares s
         JOIN users u ON u.id = s.shared_with_user_id
         WHERE s.document_id = ?
         ORDER BY s.created_at DESC`,
        [decision.document.id]
      );

      res.json({
        shares: rows.map((s) => ({
          id: s.id,
          sharedWithUserId: s.shared_with_user_id,
          sharedWithName: s.shared_with_name,
          sharedWithEmail: s.shared_with_email,
          permission: s.permission,
          shareToken: s.share_token,
          createdAt: s.created_at,
          revokedAt: s.revoked_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Share a document with a user at 'view' or 'download' level (owner or admin only - G4)
  router.post('/:id/shares', async (req, res, next) => {
    try {
      const decision = await authorizeDocumentAction(db, req.user!, req.params.id, 'manage');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'share', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const email = normalizeEmail(typeof req.body?.email === 'string' ? req.body.email : '');
      const permission = req.body?.permission;

      if (!email) {
        res.status(400).json({ error: 'Recipient email is required' });
        return;
      }
      if (permission !== 'view' && permission !== 'download') {
        res.status(400).json({ error: 'Permission must be "view" or "download"' });
        return;
      }

      const recipient = await db.queryOne<{ id: string; email: string; name: string }>(
        'SELECT id, email, name FROM users WHERE email = ?',
        [email]
      );
      if (!recipient) {
        res.status(404).json({ error: 'No registered user found with that email address' });
        return;
      }

      if (recipient.id === decision.document.owner_id) {
        res.status(400).json({ error: 'Cannot share a document with its own owner' });
        return;
      }

      const shareId = crypto.randomUUID();
      const shareToken = crypto.randomBytes(24).toString('hex');
      const now = new Date().toISOString();

      await db.transaction(async (tx) => {
        // Supersede any existing active share for this user so old tokens cannot retain stale permissions
        await tx.execute(
          `UPDATE document_shares
           SET revoked_at = ?
           WHERE document_id = ? AND shared_with_user_id = ? AND revoked_at IS NULL`,
          [now, decision.document.id, recipient.id]
        );

        await tx.execute(
          `INSERT INTO document_shares (
             id, document_id, shared_with_user_id, granted_by_user_id,
             permission, share_token, created_at, revoked_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
          [
            shareId,
            decision.document.id,
            recipient.id,
            req.user!.id,
            permission,
            shareToken,
            now,
          ]
        );
      });

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'share',
        documentId: decision.document.id,
        documentTitle: decision.document.title,
        targetUserId: recipient.id,
        targetEmail: recipient.email,
        ipAddress: getClientIp(req),
        details: { permission, shareId },
      });

      res.status(201).json({
        share: {
          id: shareId,
          documentId: decision.document.id,
          sharedWithUserId: recipient.id,
          sharedWithName: recipient.name,
          sharedWithEmail: recipient.email,
          permission,
          shareToken,
          createdAt: now,
          revokedAt: null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  async function handleRevokeShare(
    req: import('express').Request,
    res: import('express').Response,
    next: import('express').NextFunction
  ): Promise<void> {
    try {
      const docId = String(req.params.id);
      const shareId = String(req.params.shareId);
      const decision = await authorizeDocumentAction(db, req.user!, docId, 'manage');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'revoke', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const share = await db.queryOne<ShareRecord & { target_email: string }>(
        `SELECT s.*, u.email AS target_email
         FROM document_shares s
         JOIN users u ON u.id = s.shared_with_user_id
         WHERE s.id = ? AND s.document_id = ?`,
        [shareId, decision.document.id]
      );

      if (!share) {
        res.status(404).json({ error: 'Share record not found' });
        return;
      }

      if (share.revoked_at !== null) {
        res.json({ ok: true, alreadyRevoked: true });
        return;
      }

      const now = new Date().toISOString();
      await db.execute(
        'UPDATE document_shares SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
        [now, share.id]
      );

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'revoke',
        documentId: decision.document.id,
        documentTitle: decision.document.title,
        targetUserId: share.shared_with_user_id,
        targetEmail: share.target_email,
        ipAddress: getClientIp(req),
        details: { shareId: share.id, previousPermission: share.permission },
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }

  router.post('/:id/shares/:shareId/revoke', handleRevokeShare);
  router.delete('/:id/shares/:shareId', handleRevokeShare);

  // Delete document (owner or admin only - G4)
  router.delete('/:id', async (req, res, next) => {
    try {
      const decision = await authorizeDocumentAction(db, req.user!, req.params.id, 'manage');
      if (!decision.allowed) {
        if (decision.document) {
          await appendAuditLog(db, config.auditHmacSecret, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'access_denied',
            documentId: decision.document.id,
            documentTitle: decision.document.title,
            ipAddress: getClientIp(req),
            details: { attemptedAction: 'delete', reason: decision.reason },
          });
        }
        res.status(decision.status).json({ error: decision.reason });
        return;
      }

      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        await tx.execute('UPDATE documents SET deleted_at = ? WHERE id = ?', [
          now,
          decision.document.id,
        ]);
        await tx.execute(
          'UPDATE document_shares SET revoked_at = ? WHERE document_id = ? AND revoked_at IS NULL',
          [now, decision.document.id]
        );
      });

      await storage.deleteFile(decision.document.storage_key);

      await appendAuditLog(db, config.auditHmacSecret, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'delete',
        documentId: decision.document.id,
        documentTitle: decision.document.title,
        ipAddress: getClientIp(req),
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Document-specific audit log (owner or admin only - G4)
  router.get('/:id/audit', async (req, res, next) => {
    try {
      // Allow owner/admin even if doc was soft-deleted so owner can review deletion audit!
      const doc = await db.queryOne<{ id: string; owner_id: string; title: string }>(
        'SELECT id, owner_id, title FROM documents WHERE id = ?',
        [req.params.id]
      );
      if (!doc) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      if (doc.owner_id !== req.user!.id && req.user!.role !== 'admin') {
        await appendAuditLog(db, config.auditHmacSecret, {
          actorId: req.user!.id,
          actorEmail: req.user!.email,
          action: 'access_denied',
          documentId: doc.id,
          documentTitle: doc.title,
          ipAddress: getClientIp(req),
          details: { attemptedAction: 'view_document_audit' },
        });
        res.status(403).json({ error: 'Only the document owner or an admin can read this audit log' });
        return;
      }

      const entries = await db.query<AuditRecord>(
        'SELECT * FROM audit_logs WHERE document_id = ? ORDER BY seq DESC LIMIT 500',
        [doc.id]
      );

      res.json({ entries: entries.map(formatAuditRecord) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
