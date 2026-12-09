import { Router } from 'express';
import type { DbClient, SqlParam } from '../db/index.js';
import type { AppConfig } from '../config.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { formatAuditRecord, verifyAuditChain, type AuditRecord } from '../services/audit.js';

export function createAuditRouter(db: DbClient, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  router.use(requireAuth);

  // Read-only audit trail for owner's documents (or all entries for admin)
  router.get('/', async (req, res, next) => {
    try {
      const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
      const documentFilter =
        typeof req.query.documentId === 'string' ? req.query.documentId.trim() : '';
      const limit = Math.min(Math.max(Number(req.query.limit ?? 200) || 200, 1), 500);

      const conditions: string[] = [];
      const params: SqlParam[] = [];

      if (req.user!.role !== 'admin') {
        conditions.push('(d.owner_id = ? OR (a.document_id IS NULL AND a.actor_id = ?))');
        params.push(req.user!.id, req.user!.id);
      }

      if (actionFilter) {
        conditions.push('a.action = ?');
        params.push(actionFilter);
      }

      if (documentFilter) {
        conditions.push('a.document_id = ?');
        params.push(documentFilter);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      params.push(limit);

      const entries = await db.query<AuditRecord>(
        `SELECT a.*
         FROM audit_logs a
         LEFT JOIN documents d ON d.id = a.document_id
         ${whereClause}
         ORDER BY a.seq DESC
         LIMIT ?`,
        params
      );

      res.json({
        entries: entries.map(formatAuditRecord),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/verify', async (_req, res, next) => {
    try {
      const result = await verifyAuditChain(db, config.auditHmacSecret);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Explicitly refuse any mutation of the audit log (G5)
  const rejectMutation = (_req: import('express').Request, res: import('express').Response) => {
    res.status(405).json({ error: 'Audit trail is strictly append-only and cannot be modified or deleted' });
  };

  router.post('/', rejectMutation);
  router.put('/', rejectMutation);
  router.patch('/', rejectMutation);
  router.delete('/', rejectMutation);
  router.post('/:id', rejectMutation);
  router.put('/:id', rejectMutation);
  router.patch('/:id', rejectMutation);
  router.delete('/:id', rejectMutation);

  return router;
}
