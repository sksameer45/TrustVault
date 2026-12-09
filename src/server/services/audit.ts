import crypto from 'node:crypto';
import type { DbClient } from '../db/index.js';

export type AuditAction =
  | 'register'
  | 'login'
  | 'login_failed'
  | 'logout'
  | 'upload'
  | 'share'
  | 'revoke'
  | 'view'
  | 'download'
  | 'delete'
  | 'access_denied';

export interface AuditInput {
  actorId: string | null;
  actorEmail: string;
  action: AuditAction;
  documentId?: string | null;
  documentTitle?: string | null;
  targetUserId?: string | null;
  targetEmail?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}

export interface AuditRecord {
  seq: number;
  id: string;
  actor_id: string | null;
  actor_email: string;
  action: AuditAction;
  document_id: string | null;
  document_title: string | null;
  target_user_id: string | null;
  target_email: string | null;
  details_json: string;
  ip_address: string | null;
  created_at: string;
  prev_hash: string;
  entry_hash: string;
}

export interface FormattedAuditRecord {
  seq: number;
  id: string;
  actorId: string | null;
  actorEmail: string;
  action: AuditAction;
  documentId: string | null;
  documentTitle: string | null;
  targetUserId: string | null;
  targetEmail: string | null;
  details: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
  prevHash: string;
  entryHash: string;
}

export function formatAuditRecord(e: AuditRecord): FormattedAuditRecord {
  let details: Record<string, unknown> = {};
  try {
    details = JSON.parse(e.details_json) as Record<string, unknown>;
  } catch {
    details = {};
  }
  return {
    seq: Number(e.seq),
    id: e.id,
    actorId: e.actor_id,
    actorEmail: e.actor_email,
    action: e.action,
    documentId: e.document_id,
    documentTitle: e.document_title,
    targetUserId: e.target_user_id,
    targetEmail: e.target_email,
    details,
    ipAddress: e.ip_address,
    createdAt: e.created_at,
    prevHash: e.prev_hash,
    entryHash: e.entry_hash,
  };
}

export interface AuditVerificationResult {
  valid: boolean;
  totalEntries: number;
  lastHash: string;
  brokenAtSeq?: number;
  reason?: string;
}

export function computeEntryHash(
  secret: string,
  payload: {
    id: string;
    prev_hash: string;
    created_at: string;
    actor_id: string | null;
    actor_email: string;
    action: string;
    document_id: string | null;
    document_title: string | null;
    target_user_id: string | null;
    target_email: string | null;
    details_json: string;
    ip_address: string | null;
  }
): string {
  const canonical = JSON.stringify([
    payload.id,
    payload.prev_hash,
    payload.created_at,
    payload.actor_id,
    payload.actor_email,
    payload.action,
    payload.document_id,
    payload.document_title,
    payload.target_user_id,
    payload.target_email,
    payload.details_json,
    payload.ip_address,
  ]);
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

export async function appendAuditLog(
  db: DbClient,
  auditSecret: string,
  input: AuditInput
): Promise<AuditRecord> {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const detailsJson = JSON.stringify(input.details ?? {});

  return db.transaction(async (tx) => {
    const last = await tx.queryOne<{ entry_hash: string }>(
      'SELECT entry_hash FROM audit_logs ORDER BY seq DESC LIMIT 1'
    );
    const prevHash = last?.entry_hash ?? 'GENESIS';

    const entryHash = computeEntryHash(auditSecret, {
      id,
      prev_hash: prevHash,
      created_at: createdAt,
      actor_id: input.actorId,
      actor_email: input.actorEmail,
      action: input.action,
      document_id: input.documentId ?? null,
      document_title: input.documentTitle ?? null,
      target_user_id: input.targetUserId ?? null,
      target_email: input.targetEmail ?? null,
      details_json: detailsJson,
      ip_address: input.ipAddress ?? null,
    });

    await tx.execute(
      `INSERT INTO audit_logs (
        id, actor_id, actor_email, action, document_id, document_title,
        target_user_id, target_email, details_json, ip_address, created_at,
        prev_hash, entry_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.actorId,
        input.actorEmail,
        input.action,
        input.documentId ?? null,
        input.documentTitle ?? null,
        input.targetUserId ?? null,
        input.targetEmail ?? null,
        detailsJson,
        input.ipAddress ?? null,
        createdAt,
        prevHash,
        entryHash,
      ]
    );

    const inserted = await tx.queryOne<AuditRecord>(
      'SELECT * FROM audit_logs WHERE id = ?',
      [id]
    );
    if (!inserted) {
      throw new Error('Failed to read back inserted audit entry');
    }
    return inserted;
  });
}

export async function verifyAuditChain(
  db: DbClient,
  auditSecret: string
): Promise<AuditVerificationResult> {
  const rows = await db.query<AuditRecord>('SELECT * FROM audit_logs ORDER BY seq ASC');
  let expectedPrevHash = 'GENESIS';
  let expectedSeq = 1;

  for (const row of rows) {
    const seqNum = Number(row.seq);
    if (seqNum !== expectedSeq) {
      return {
        valid: false,
        totalEntries: rows.length,
        lastHash: expectedPrevHash,
        brokenAtSeq: seqNum,
        reason: `Sequence gap detected: expected seq ${expectedSeq}, found ${seqNum}`,
      };
    }

    if (row.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        lastHash: expectedPrevHash,
        brokenAtSeq: seqNum,
        reason: `Chain link mismatch at seq ${seqNum}`,
      };
    }

    const expectedHash = computeEntryHash(auditSecret, {
      id: row.id,
      prev_hash: row.prev_hash,
      created_at: row.created_at,
      actor_id: row.actor_id,
      actor_email: row.actor_email,
      action: row.action,
      document_id: row.document_id,
      document_title: row.document_title,
      target_user_id: row.target_user_id,
      target_email: row.target_email,
      details_json: row.details_json,
      ip_address: row.ip_address,
    });

    if (row.entry_hash !== expectedHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        lastHash: expectedPrevHash,
        brokenAtSeq: seqNum,
        reason: `Entry payload hash mismatch at seq ${seqNum}`,
      };
    }

    expectedPrevHash = row.entry_hash;
    expectedSeq++;
  }

  return {
    valid: true,
    totalEntries: rows.length,
    lastHash: expectedPrevHash,
  };
}
