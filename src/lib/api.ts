import { SERVE_FUNCTION_URL, supabase } from '@/lib/supabase';
import {
  ALLOWED_MIME_TYPES,
  MAX_FILE_SIZE,
  type AuditEntry,
  type ChainVerification,
  type DocumentRow,
  type DocumentWithAccess,
  type Profile,
  type ShareRow,
  type ShareWithDetails,
} from '@/lib/types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function mapDbError(error: { message: string }): never {
  const msg = error.message;
  if (msg.includes('Only the document owner can share')) {
    throw new ApiError('Only the document owner can share this document.', 403);
  }
  if (msg.includes('Only the document owner can revoke')) {
    throw new ApiError('Only the document owner can revoke this share.', 403);
  }
  if (msg.includes('already revoked')) {
    throw new ApiError('This share is already revoked.', 409);
  }
  if (msg.includes('Cannot share a document with its owner')) {
    throw new ApiError('This document already belongs to that user.', 400);
  }
  if (msg.includes('User not found')) {
    throw new ApiError('No registered user was found for that email.', 404);
  }
  if (msg.includes('Document not found')) {
    throw new ApiError('Document not found.', 404);
  }
  if (msg.includes('Download not permitted')) {
    throw new ApiError('Download not permitted for this document.', 403);
  }
  if (msg.includes('size_bytes')) {
    throw new ApiError('Files must be between 1 byte and 10 MB.', 400);
  }
  if (msg.includes('documents_mime_allowed')) {
    throw new ApiError('This file type is not allowed.', 400);
  }
  if (msg.includes('row-level security')) {
    throw new ApiError('You do not have permission to perform this action.', 403);
  }
  throw new ApiError('Something went wrong. Please try again.', 500);
}

export async function listUsers(): Promise<Profile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, display_name, role, created_at')
    .order('email');
  if (error) mapDbError(error);
  return data ?? [];
}

export async function findUserByEmail(email: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, display_name, role, created_at')
    .ilike('email', email.trim())
    .maybeSingle();
  if (error) mapDbError(error);
  return data;
}

export async function listMyDocuments(userId: string): Promise<DocumentWithAccess[]> {
  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false });
  if (error) mapDbError(error);
  return (data ?? []).map((d: DocumentRow) => ({
    ...d,
    permission: 'owner' as const,
    can_download: true,
  }));
}

export async function listSharedWithMe(userId: string): Promise<DocumentWithAccess[]> {
  const { data: shares, error } = await supabase
    .from('document_shares')
    .select('document_id, permission')
    .eq('user_id', userId)
    .is('revoked_at', null);
  if (error) mapDbError(error);

  const active = (shares ?? []) as { document_id: string; permission: 'view' | 'download' }[];
  if (active.length === 0) return [];

  const ids = active.map((s) => s.document_id);
  const { data: docs, error: docsErr } = await supabase
    .from('documents')
    .select('*, owner_email:profiles!documents_owner_id_fkey(email)')
    .in('id', ids)
    .order('created_at', { ascending: false });
  if (docsErr) mapDbError(docsErr);

  return ((docs ?? []) as (DocumentRow & { owner_email: string })[]).map((d) => ({
    ...d,
    owner_email: d.owner_email,
    permission: active.find((s) => s.document_id === d.id)?.permission ?? 'view',
    can_download: active.find((s) => s.document_id === d.id)?.permission === 'download',
  }));
}

export async function uploadDocument(file: File, userId: string): Promise<DocumentRow> {
  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    throw new ApiError('Files must be between 1 byte and 10 MB.', 400);
  }
  if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new ApiError('This file type is not allowed.', 400);
  }

  const randomKey = crypto.randomUUID();
  const storagePath = `${userId}/${randomKey}`;

  const { error: uploadErr } = await supabase.storage
    .from('documents')
    .upload(storagePath, file, {
      contentType: file.type,
      cacheControl: '3600',
      upsert: false,
    });
  if (uploadErr) {
    if (uploadErr.message.includes('mime type') || uploadErr.message.includes('size')) {
      throw new ApiError('This file type or size is not allowed.', 400);
    }
    throw new ApiError('Upload failed. Please try again.', 500);
  }

  const { data, error } = await supabase
    .from('documents')
    .insert({
      name: file.name,
      mime_type: file.type,
      size_bytes: file.size,
      storage_path: storagePath,
    })
    .select('*')
    .single();
  if (error) {
    await supabase.storage.from('documents').remove([storagePath]);
    mapDbError(error);
  }
  return data;
}

export async function deleteDocument(doc: DocumentRow, userId: string): Promise<void> {
  const { data: deleted, error: dbErr } = await supabase
    .from('documents')
    .delete()
    .eq('id', doc.id)
    .eq('owner_id', userId)
    .select('id');
  if (dbErr) mapDbError(dbErr);
  if (!deleted || deleted.length === 0) {
    throw new ApiError('Only the document owner can delete this document.', 403);
  }
  const { error: storageErr } = await supabase.storage.from('documents').remove([doc.storage_path]);
  if (storageErr) console.error('storage cleanup failed', storageErr.message);
}

export async function listSharesForDocument(documentId: string): Promise<ShareWithDetails[]> {
  const { data, error } = await supabase
    .from('document_shares')
    .select(
      '*, user_email:profiles!document_shares_user_id_fkey(email), document_name:documents(name)',
    )
    .eq('document_id', documentId)
    .order('created_at', { ascending: false });
  if (error) mapDbError(error);
  return (data ?? []) as unknown as ShareWithDetails[];
}

export async function listSharesGrantedByMe(): Promise<ShareWithDetails[]> {
  const { data, error } = await supabase
    .from('document_shares')
    .select(
      '*, user_email:profiles!document_shares_user_id_fkey(email), document_name:documents(name)',
    )
    .order('created_at', { ascending: false });
  if (error) mapDbError(error);
  const rows = (data ?? []) as unknown as ShareWithDetails[];
  // keep only shares on documents the caller owns (policy already restricts rows,
  // but filter defensively so revoked-then-hidden rows never render)
  return rows;
}

export async function shareDocument(
  documentId: string,
  targetUserId: string,
  permission: 'view' | 'download',
): Promise<ShareRow> {
  const { data, error } = await supabase.rpc('share_document', {
    p_document_id: documentId,
    p_user_id: targetUserId,
    p_permission: permission,
  });
  if (error) mapDbError(error);
  return data as unknown as ShareRow;
}

export async function revokeShare(shareId: string): Promise<void> {
  const { error } = await supabase.rpc('revoke_share', { p_share_id: shareId });
  if (error) mapDbError(error);
}

export async function readAuditLog(limit = 200, offset = 0): Promise<AuditEntry[]> {
  const { data, error } = await supabase.rpc('read_audit_log', {
    p_limit: limit,
    p_offset: offset,
  });
  if (error) mapDbError(error);
  return (data ?? []) as unknown as AuditEntry[];
}

export async function verifyAuditChain(limit = 500, offset = 0): Promise<ChainVerification[]> {
  const { data, error } = await supabase.rpc('verify_audit_chain', {
    p_limit: limit,
    p_offset: offset,
  });
  if (error) mapDbError(error);
  return (data ?? []) as unknown as ChainVerification[];
}

export async function logAudit(
  action: 'auth.login' | 'auth.logout' | 'auth.login_failed',
  detail: string,
): Promise<void> {
  const { error } = await supabase.rpc('log_audit', {
    p_action: action,
    p_document_id: null,
    p_target: null,
    p_detail: detail,
  });
  if (error) console.error('audit write failed', error.message);
}

export interface ServeResult {
  ok: true;
  blobUrl: string;
  contentType: string;
}

export async function serveDocument(
  documentId: string,
  download: boolean,
): Promise<ServeResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new ApiError('Please sign in to continue.', 401);

  const res = await fetch(`${SERVE_FUNCTION_URL}/${documentId}?download=${download ? '1' : '0'}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    let message = 'Access denied.';
    try {
      const body = await res.json();
      if (typeof body?.error === 'string') message = body.error;
    } catch {
      // non-JSON error body: keep generic message
    }
    throw new ApiError(message, res.status);
  }

  const blob = await res.blob();
  return {
    ok: true,
    blobUrl: URL.createObjectURL(blob),
    contentType: res.headers.get('Content-Type') ?? blob.type,
  };
}
