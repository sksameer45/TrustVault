import type {
  AuditEntry,
  AuditVerification,
  DocumentDetailResponse,
  DocumentShareItem,
  OwnedDocument,
  SharePermission,
  SharedDocument,
  User,
} from './types';

class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init.headers ?? {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  me: () => requestJson<{ user: User }>('/api/auth/me'),

  register: (payload: { name: string; email: string; password: string }) =>
    requestJson<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    requestJson<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  listDocuments: () =>
    requestJson<{ owned: OwnedDocument[]; sharedWithMe: SharedDocument[] }>('/api/documents'),

  uploadDocument: (file: File, title?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (title && title.trim()) {
      form.append('title', title.trim());
    }
    return requestJson<{ document: OwnedDocument }>('/api/documents', {
      method: 'POST',
      body: form,
    });
  },

  getDocument: (id: string) => requestJson<DocumentDetailResponse>(`/api/documents/${id}`),

  getDocumentByToken: (token: string) =>
    requestJson<DocumentDetailResponse>(`/api/shares/token/${token}`),

  shareDocument: (id: string, email: string, permission: SharePermission) =>
    requestJson<{ share: DocumentShareItem }>(`/api/documents/${id}/shares`, {
      method: 'POST',
      body: JSON.stringify({ email, permission }),
    }),

  revokeShare: (documentId: string, shareId: string) =>
    requestJson<{ ok: boolean }>(`/api/documents/${documentId}/shares/${shareId}/revoke`, {
      method: 'POST',
    }),

  deleteDocument: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/documents/${id}`, { method: 'DELETE' }),

  getDocumentAudit: (id: string) =>
    requestJson<{ entries: AuditEntry[] }>(`/api/documents/${id}/audit`),

  getAuditLog: (action?: string) => {
    const q = action && action !== 'all' ? `?action=${encodeURIComponent(action)}` : '';
    return requestJson<{ entries: AuditEntry[] }>(`/api/audit${q}`);
  },

  verifyAuditChain: () => requestJson<AuditVerification>('/api/audit/verify'),
};

export { ApiError };
