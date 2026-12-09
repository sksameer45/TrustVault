import type { DbClient } from '../db/index.js';
import type { PublicUser } from './auth.js';

export type SharePermission = 'view' | 'download';
export type DocumentAction = 'view' | 'download' | 'manage' | 'audit';

export interface DocumentRecord {
  id: string;
  owner_id: string;
  title: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_hash: string;
  storage_key: string;
  created_at: string;
  deleted_at: string | null;
}

export interface ShareRecord {
  id: string;
  document_id: string;
  shared_with_user_id: string;
  granted_by_user_id: string;
  permission: SharePermission;
  share_token: string;
  created_at: string;
  revoked_at: string | null;
}

export type AuthzDecision =
  | {
      allowed: true;
      document: DocumentRecord;
      roleForDoc: 'owner' | 'admin' | 'shared';
      effectivePermission: 'owner' | 'admin' | SharePermission;
      share?: ShareRecord;
    }
  | {
      allowed: false;
      status: 403 | 404;
      reason: string;
      document?: DocumentRecord;
    };

/**
 * Single centralized server-side authorization gate for all document operations (G1, G2, G3, G4).
 * Every access check queries live database state so revocation takes effect immediately.
 */
export async function authorizeDocumentAction(
  db: DbClient,
  user: PublicUser,
  documentId: string,
  action: DocumentAction
): Promise<AuthzDecision> {
  const doc = await db.queryOne<DocumentRecord>(
    'SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL',
    [documentId]
  );

  if (!doc) {
    return { allowed: false, status: 404, reason: 'Document not found' };
  }

  // Owner has full access across view, download, manage, and audit
  if (doc.owner_id === user.id) {
    return {
      allowed: true,
      document: doc,
      roleForDoc: 'owner',
      effectivePermission: 'owner',
    };
  }

  // Admin can manage (share/revoke/delete) and inspect audit logs per G4,
  // while document content access still requires ownership or explicit share.
  if (user.role === 'admin' && (action === 'manage' || action === 'audit')) {
    return {
      allowed: true,
      document: doc,
      roleForDoc: 'admin',
      effectivePermission: 'admin',
    };
  }

  // Non-owners (and non-admins) can NEVER manage or read audit logs (G4)
  if (action === 'manage' || action === 'audit') {
    return {
      allowed: false,
      status: 403,
      reason: 'Only the document owner or an admin can perform this action',
      document: doc,
    };
  }

  // Check for an active (unrevoked) share for this exact authenticated user (G1, G2)
  const share = await db.queryOne<ShareRecord>(
    `SELECT * FROM document_shares
     WHERE document_id = ? AND shared_with_user_id = ? AND revoked_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [documentId, user.id]
  );

  if (!share) {
    return {
      allowed: false,
      status: 403,
      reason: 'Access denied',
      document: doc,
    };
  }

  // Permission-level enforcement (G3): 'view' cannot download
  if (action === 'download' && share.permission !== 'download') {
    return {
      allowed: false,
      status: 403,
      reason: 'Download permission required; you only have view access',
      document: doc,
    };
  }

  return {
    allowed: true,
    document: doc,
    roleForDoc: 'shared',
    effectivePermission: share.permission,
    share,
  };
}

/**
 * Resolves a share token ONLY for the authenticated user it was granted to,
 * and ONLY while the share is unrevoked and the document is not deleted (G1, G2, G3).
 */
export async function authorizeShareTokenAction(
  db: DbClient,
  user: PublicUser,
  shareToken: string,
  action: 'view' | 'download'
): Promise<AuthzDecision> {
  const share = await db.queryOne<ShareRecord>(
    'SELECT * FROM document_shares WHERE share_token = ?',
    [shareToken]
  );

  if (!share) {
    return { allowed: false, status: 403, reason: 'Access denied' };
  }

  if (share.revoked_at !== null) {
    return { allowed: false, status: 403, reason: 'Access has been revoked' };
  }

  // A share token is bound to its intended recipient (or the document owner)
  const doc = await db.queryOne<DocumentRecord>(
    'SELECT * FROM documents WHERE id = ? AND deleted_at IS NULL',
    [share.document_id]
  );

  if (!doc) {
    return { allowed: false, status: 404, reason: 'Document not found' };
  }

  if (doc.owner_id === user.id) {
    return {
      allowed: true,
      document: doc,
      roleForDoc: 'owner',
      effectivePermission: 'owner',
      share,
    };
  }

  if (share.shared_with_user_id !== user.id) {
    return {
      allowed: false,
      status: 403,
      reason: 'Access denied',
      document: doc,
    };
  }

  if (action === 'download' && share.permission !== 'download') {
    return {
      allowed: false,
      status: 403,
      reason: 'Download permission required; you only have view access',
      document: doc,
    };
  }

  return {
    allowed: true,
    document: doc,
    roleForDoc: 'shared',
    effectivePermission: share.permission,
    share,
  };
}
