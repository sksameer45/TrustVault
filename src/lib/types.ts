export interface Profile {
  id: string;
  email: string;
  display_name: string;
  role: 'user' | 'admin';
  created_at: string;
}

export interface DocumentRow {
  id: string;
  owner_id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  created_at: string;
}

export interface DocumentWithAccess extends DocumentRow {
  owner_email?: string;
  permission: 'owner' | 'view' | 'download';
  can_download: boolean;
}

export interface ShareRow {
  id: string;
  document_id: string;
  user_id: string;
  permission: 'view' | 'download';
  granted_by: string;
  created_at: string;
  revoked_at: string | null;
}

export interface ShareWithDetails extends ShareRow {
  user_email?: string;
  document_name?: string;
}

export interface AuditEntry {
  id: number;
  actor_id: string | null;
  action: string;
  document_id: string | null;
  target_user_id: string | null;
  detail: string | null;
  created_at: string;
  prev_hash: string;
  entry_hash: string;
}

export interface ChainVerification {
  id: number;
  entry_hash: string;
  valid: boolean;
}

export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
] as const;

export const MAX_FILE_SIZE = 10 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
