import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Eye,
  Lock,
  Share2,
  ShieldAlert,
  UserPlus,
  Ban,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  ScrollText,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { AuditEntry, DocumentDetailResponse, SharePermission } from '../types';
import { formatBytes } from './DashboardPage';

interface DocumentDetailPageProps {
  documentId?: string;
  shareToken?: string;
  onBack: () => void;
}

export function DocumentDetailPage({
  documentId,
  shareToken,
  onBack,
}: DocumentDetailPageProps) {
  const [detail, setDetail] = useState<DocumentDetailResponse | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [previewKind, setPreviewKind] = useState<'text' | 'image' | 'pdf' | 'binary' | null>(null);
  const [previewText, setPreviewText] = useState('');
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);

  const [shareEmail, setShareEmail] = useState('');
  const [sharePermission, setSharePermission] = useState<SharePermission>('view');
  const [sharing, setSharing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadedPreviewKey = useRef<string | null>(null);
  const activeBlobUrl = useRef<string | null>(null);

  const targetKey = documentId ? `doc:${documentId}` : `token:${shareToken ?? ''}`;

  async function refreshMetadata() {
    if (documentId) {
      const data = await api.getDocument(documentId);
      setDetail(data);
      if (data.roleForDoc === 'owner' || data.roleForDoc === 'admin') {
        const auditRes = await api.getDocumentAudit(documentId);
        setAuditEntries(auditRes.entries);
      }
      return data;
    }
    if (shareToken) {
      const data = await api.getDocumentByToken(shareToken);
      setDetail(data);
      return data;
    }
    throw new Error('Missing document reference');
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const data = await refreshMetadata();
        if (cancelled) return;

        // Guard ensures exactly ONE /view request (and one audit entry) per open
        if (loadedPreviewKey.current !== targetKey) {
          loadedPreviewKey.current = targetKey;
          const viewUrl = documentId
            ? `/api/documents/${documentId}/view`
            : `/api/shares/token/${shareToken}/view`;

          const res = await fetch(viewUrl, {
            credentials: 'include',
            cache: 'no-store',
          });

          if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            throw new ApiError(res.status, errBody.error || 'Access denied');
          }

          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (
            contentType.startsWith('text/') ||
            contentType.includes('json') ||
            contentType.includes('csv') ||
            contentType.includes('markdown')
          ) {
            const text = await res.text();
            if (!cancelled) {
              setPreviewKind('text');
              setPreviewText(text);
            }
          } else if (contentType.startsWith('image/') && !contentType.includes('svg')) {
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            activeBlobUrl.current = url;
            if (!cancelled) {
              setPreviewKind('image');
              setPreviewBlobUrl(url);
            }
          } else if (contentType.includes('application/pdf')) {
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            activeBlobUrl.current = url;
            if (!cancelled) {
              setPreviewKind('pdf');
              setPreviewBlobUrl(url);
            }
          } else {
            if (!cancelled) {
              setPreviewKind('binary');
            }
          }

          // Refresh audit log after view so owner sees the latest view event immediately
          if (documentId && (data.roleForDoc === 'owner' || data.roleForDoc === 'admin')) {
            const auditRes = await api.getDocumentAudit(documentId);
            if (!cancelled) setAuditEntries(auditRes.entries);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to access document');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
      if (activeBlobUrl.current) {
        URL.revokeObjectURL(activeBlobUrl.current);
        activeBlobUrl.current = null;
      }
    };
  }, [targetKey]);

  async function handleShare(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setError('');
    setNotice('');
    setSharing(true);
    try {
      await api.shareDocument(detail.document.id, shareEmail, sharePermission);
      setNotice(`Granted "${sharePermission}" access to ${shareEmail}.`);
      setShareEmail('');
      await refreshMetadata();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to share document');
    } finally {
      setSharing(false);
    }
  }

  async function handleRevoke(shareId: string, recipientEmail: string) {
    if (!detail) return;
    setError('');
    setNotice('');
    try {
      await api.revokeShare(detail.document.id, shareId);
      setNotice(`Revoked access for ${recipientEmail}. All links and IDs are now refused.`);
      await refreshMetadata();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to revoke access');
    }
  }

  async function copyShareLink(token: string, shareId: string) {
    const link = `${window.location.origin}/shared/${token}`;
    await navigator.clipboard.writeText(link);
    setCopiedId(shareId);
    setTimeout(() => setCopiedId(null), 1800);
  }

  if (loading) {
    return (
      <div className="card">
        <div className="empty-state">Verifying server-side authorization and loading document...</div>
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div>
        <button type="button" className="btn btn-sm" onClick={onBack} style={{ marginBottom: '1rem' }}>
          <ArrowLeft size={14} /> Back to Vault
        </button>
        <div className="card">
          <div className="empty-state">
            <ShieldAlert size={40} color="#f43f5e" style={{ marginBottom: '0.75rem' }} />
            <h2 style={{ margin: '0 0 0.4rem' }}>Access Refused</h2>
            <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!detail) return null;

  const canManage = detail.roleForDoc === 'owner' || detail.roleForDoc === 'admin';
  const canDownload =
    detail.effectivePermission === 'owner' || detail.effectivePermission === 'download';
  const downloadHref = documentId
    ? `/api/documents/${documentId}/download`
    : `/api/shares/token/${shareToken}/download`;

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', gap: '1rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-sm" onClick={onBack}>
          <ArrowLeft size={14} /> Back to Documents
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          {detail.effectivePermission === 'owner' && (
            <span className="badge badge-emerald">Owner · Full Control</span>
          )}
          {detail.effectivePermission === 'download' && (
            <span className="badge badge-emerald">
              <Download size={12} /> View &amp; Download
            </span>
          )}
          {detail.effectivePermission === 'view' && (
            <span className="badge badge-amber">
              <Eye size={12} /> View Only (Download Blocked)
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertCircle size={17} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="alert alert-success">
          <CheckCircle2 size={17} style={{ flexShrink: 0 }} />
          <span>{notice}</span>
        </div>
      )}

      <div className={canManage ? 'split-2' : ''}>
        <div className="card" style={{ marginBottom: '1.25rem' }}>
          <div className="card-header">
            <div>
              <h1 style={{ margin: 0, fontSize: '1.2rem' }}>{detail.document.title}</h1>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                {detail.document.originalFilename} · {formatBytes(detail.document.sizeBytes)} · Owner:{' '}
                {detail.document.ownerName} ({detail.document.ownerEmail})
              </div>
            </div>

            {canDownload ? (
              <a
                className="btn btn-primary btn-sm"
                href={downloadHref}
                onClick={() => {
                  if (canManage) {
                    setTimeout(() => void refreshMetadata(), 500);
                  }
                }}
              >
                <Download size={15} /> Download File
              </a>
            ) : (
              <span className="badge badge-slate">
                <Lock size={12} /> Download Disabled by Owner
              </span>
            )}
          </div>

          <div className="card-body">
            <div className="preview-box">
              {previewKind === 'text' && <pre className="preview-text">{previewText}</pre>}
              {previewKind === 'image' && previewBlobUrl && (
                <img
                  src={previewBlobUrl}
                  alt={detail.document.title}
                  style={{ maxWidth: '100%', maxHeight: 540, objectFit: 'contain' }}
                />
              )}
              {previewKind === 'pdf' && previewBlobUrl && (
                <iframe
                  title={detail.document.title}
                  src={canDownload ? previewBlobUrl : `${previewBlobUrl}#toolbar=0&navpanes=0`}
                  style={{ width: '100%', height: 540, border: 'none' }}
                />
              )}
              {previewKind === 'binary' && (
                <div className="empty-state">
                  <p>Inline preview is not available for MIME type `{detail.document.mimeType}`.</p>
                  {!canDownload && (
                    <p style={{ color: 'var(--accent-amber)', fontSize: '0.84rem' }}>
                      Your share is View Only — downloading this binary file is refused on the server.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div
              style={{
                marginTop: '0.85rem',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: '0.5rem',
                flexWrap: 'wrap',
              }}
            >
              <span>
                SHA-256: <span className="mono">{detail.document.sha256Hash.slice(0, 24)}...</span>
              </span>
              <span>
                Document ID: <span className="mono">{detail.document.id}</span>
              </span>
            </div>
          </div>
        </div>

        {canManage && (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            <div className="card">
              <div className="card-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Share2 size={17} color="#38bdf8" />
                  <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Share &amp; Revoke Access</h2>
                </div>
              </div>
              <div className="card-body">
                <form onSubmit={handleShare} style={{ display: 'grid', gap: '0.75rem', marginBottom: '1.25rem' }}>
                  <div>
                    <label className="label" htmlFor="share-email">
                      Colleague Email
                    </label>
                    <input
                      id="share-email"
                      className="input"
                      type="email"
                      placeholder="colleague@company.com"
                      value={shareEmail}
                      onChange={(e) => setShareEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.65rem', alignItems: 'end' }}>
                    <div>
                      <label className="label" htmlFor="share-perm">
                        Permission Level
                      </label>
                      <select
                        id="share-perm"
                        className="select"
                        value={sharePermission}
                        onChange={(e) => setSharePermission(e.target.value as SharePermission)}
                      >
                        <option value="view">View Only (cannot download)</option>
                        <option value="download">View &amp; Download</option>
                      </select>
                    </div>
                    <button type="submit" className="btn btn-primary" disabled={sharing}>
                      <UserPlus size={15} />
                      {sharing ? 'Granting...' : 'Grant Access'}
                    </button>
                  </div>
                </form>

                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.6rem' }}>
                  Access Roster ({detail.shares?.length ?? 0})
                </div>

                {!detail.shares || detail.shares.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                    Not shared with anyone yet. Only you can access this document.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: '0.6rem' }}>
                    {detail.shares.map((s) => (
                      <div
                        key={s.id}
                        style={{
                          padding: '0.75rem',
                          borderRadius: 'var(--radius-sm)',
                          background: '#080d18',
                          border: '1px solid var(--border-subtle)',
                          display: 'grid',
                          gap: '0.5rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{s.sharedWithName}</div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              {s.sharedWithEmail}
                            </div>
                          </div>
                          {s.revokedAt ? (
                            <span className="badge badge-rose">Revoked</span>
                          ) : s.permission === 'download' ? (
                            <span className="badge badge-emerald">Download</span>
                          ) : (
                            <span className="badge badge-amber">View Only</span>
                          )}
                        </div>

                        {!s.revokedAt && (
                          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void copyShareLink(s.shareToken, s.id)}
                            >
                              {copiedId === s.id ? <Check size={13} /> : <Copy size={13} />}
                              {copiedId === s.id ? 'Copied Link' : 'Copy Share Link'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => void handleRevoke(s.id, s.sharedWithEmail)}
                            >
                              <Ban size={13} /> Revoke Immediately
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <ScrollText size={17} color="#10b981" />
                  <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Document Audit Log</h2>
                </div>
                <span className="badge badge-emerald">Append-Only</span>
              </div>
              <div className="table-wrap">
                {auditEntries.length === 0 ? (
                  <div className="empty-state">No events recorded yet.</div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Action</th>
                        <th>Actor</th>
                        <th>When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditEntries.map((entry) => (
                        <tr key={entry.id}>
                          <td>
                            <span className="badge badge-slate">{entry.action}</span>
                            {entry.targetEmail && (
                              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                                target: {entry.targetEmail}
                              </div>
                            )}
                          </td>
                          <td style={{ fontSize: '0.8rem' }}>{entry.actorEmail}</td>
                          <td style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                            {new Date(entry.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
