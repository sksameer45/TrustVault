export type UserRole = 'user' | 'admin';
export type SharePermission = 'view' | 'download';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface OwnedDocument {
  id: string;
  ownerId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash: string;
  createdAt: string;
  activeShareCount: number;
}

export interface SharedDocument {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash: string;
  createdAt: string;
  shareId: string;
  permission: SharePermission;
  shareToken: string;
  sharedAt: string;
}

export interface DocumentShareItem {
  id: string;
  sharedWithUserId: string;
  sharedWithName: string;
  sharedWithEmail: string;
  permission: SharePermission;
  shareToken: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface DocumentDetailResponse {
  document: {
    id: string;
    ownerId: string;
    ownerName: string;
    ownerEmail: string;
    title: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    sha256Hash: string;
    createdAt: string;
  };
  roleForDoc: 'owner' | 'admin' | 'shared';
  effectivePermission: 'owner' | 'admin' | SharePermission;
  shares?: DocumentShareItem[];
}

export interface AuditEntry {
  seq: number;
  id: string;
  actorId: string | null;
  actorEmail: string;
  action: string;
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

export interface AuditVerification {
  valid: boolean;
  totalEntries: number;
  lastHash: string;
  brokenAtSeq?: number;
  reason?: string;
}
