import React, { useEffect, useState } from 'react';
import {
  Upload,
  FileText,
  Lock,
  Share2,
  Eye,
  Download,
  Trash2,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { AuditVerification, OwnedDocument, SharedDocument } from '../types';

interface DashboardPageProps {
  initialTab: 'owned' | 'shared';
  onOpenDocument: (id: string) => void;
  onOpenShareToken: (token: string) => void;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DashboardPage({
  initialTab,
  onOpenDocument,
  onOpenShareToken,
}: DashboardPageProps) {
  const [tab, setTab] = useState<'owned' | 'shared'>(initialTab);
  const [owned, setOwned] = useState<OwnedDocument[]>([]);
  const [sharedWithMe, setSharedWithMe] = useState<SharedDocument[]>([]);
  const [verification, setVerification] = useState<AuditVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [docs, verify] = await Promise.all([api.listDocuments(), api.verifyAuditChain()]);
      setOwned(docs.owned);
      setSharedWithMe(docs.sharedWithMe);
      setVerification(verify);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Choose a file to upload.');
      return;
    }
    setError('');
    setNotice('');
    setUploading(true);
    try {
      const res = await api.uploadDocument(file, title);
      setNotice(`Uploaded "${res.document.title}" — private to you by default.`);
      setFile(null);
      setTitle('');
      const input = document.getElementById('file-upload-input') as HTMLInputElement | null;
      if (input) input.value = '';
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(doc: OwnedDocument) {
    if (!window.confirm(`Delete "${doc.title}"? All active shares will be revoked immediately.`)) {
      return;
    }
    setError('');
    setNotice('');
    try {
      await api.deleteDocument(doc.id);
      setNotice(`Deleted "${doc.title}" and revoked all access.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Delete failed');
    }
  }

  const totalActiveShares = owned.reduce((sum, d) => sum + d.activeShareCount, 0);

  return (
    <div>
      <div className="grid-stats">
        <div className="stat-card">
          <div>
            <div className="stat-label">Owned Documents</div>
            <div className="stat-value">{owned.length}</div>
          </div>
          <div className="stat-icon" style={{ background: 'var(--accent-cyan-soft)', color: 'var(--accent-cyan)' }}>
            <FileText size={20} />
          </div>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Active Outgoing Shares</div>
            <div className="stat-value">{totalActiveShares}</div>
          </div>
          <div className="stat-icon" style={{ background: 'var(--accent-indigo-soft)', color: 'var(--accent-indigo)' }}>
            <Share2 size={20} />
          </div>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Shared With Me</div>
            <div className="stat-value">{sharedWithMe.length}</div>
          </div>
          <div className="stat-icon" style={{ background: 'var(--accent-amber-soft)', color: 'var(--accent-amber)' }}>
            <Users size={20} />
          </div>
        </div>

        <div className="stat-card">
          <div>
            <div className="stat-label">Audit Chain Integrity</div>
            <div
              className="stat-value"
              style={{
                fontSize: '1.1rem',
                color: verification?.valid ? 'var(--accent-emerald)' : 'var(--accent-rose)',
              }}
            >
              {verification ? (verification.valid ? 'Verified' : 'Tamper Detected') : 'Checking...'}
            </div>
          </div>
          <div
            className="stat-icon"
            style={{
              background: verification?.valid ? 'var(--accent-emerald-soft)' : 'var(--accent-rose-soft)',
              color: verification?.valid ? 'var(--accent-emerald)' : 'var(--accent-rose)',
            }}
          >
            <ShieldCheck size={20} />
          </div>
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

      {tab === 'owned' && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div className="card-header">
            <div>
              <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Upload Confidential Document</h2>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                Private by default — unreachable by any other user until you explicitly grant access.
              </div>
            </div>
            <span className="badge badge-emerald">
              <Lock size={12} /> Private Default
            </span>
          </div>
          <div className="card-body">
            <form onSubmit={handleUpload} className="upload-zone">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '0.85rem', alignItems: 'end' }}>
                <div>
                  <label className="label" htmlFor="doc-title">
                    Document Title (optional)
                  </label>
                  <input
                    id="doc-title"
                    className="input"
                    type="text"
                    placeholder="e.g. Q4 Security Architecture"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="file-upload-input">
                    Select File (max 15 MB)
                  </label>
                  <input
                    id="file-upload-input"
                    className="input"
                    type="file"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    required
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={uploading}>
                  <Upload size={16} />
                  {uploading ? 'Uploading...' : 'Upload to Vault'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${tab === 'owned' ? 'active' : ''}`}
              onClick={() => setTab('owned')}
            >
              My Documents ({owned.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${tab === 'shared' ? 'active' : ''}`}
              onClick={() => setTab('shared')}
            >
              Shared With Me ({sharedWithMe.length})
            </button>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => void loadData()}>
            Refresh
          </button>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="empty-state">Loading encrypted vault index...</div>
          ) : tab === 'owned' ? (
            owned.length === 0 ? (
              <div className="empty-state">
                No documents uploaded yet. Upload your first confidential file above.
              </div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Size</th>
                    <th>Access Status</th>
                    <th>Uploaded</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {owned.map((doc) => (
                    <tr key={doc.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{doc.title}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {doc.originalFilename} · <span className="mono">{doc.id.slice(0, 8)}</span>
                        </div>
                      </td>
                      <td>{formatBytes(doc.sizeBytes)}</td>
                      <td>
                        {doc.activeShareCount === 0 ? (
                          <span className="badge badge-slate">
                            <Lock size={12} /> Private Only
                          </span>
                        ) : (
                          <span className="badge badge-cyan">
                            <Users size={12} /> {doc.activeShareCount} active share
                            {doc.activeShareCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                        {new Date(doc.createdAt).toLocaleString()}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.45rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onOpenDocument(doc.id)}
                          >
                            <Share2 size={14} /> Open &amp; Share
                          </button>
                          <a
                            className="btn btn-sm"
                            href={`/api/documents/${doc.id}/download`}
                          >
                            <Download size={14} /> Download
                          </a>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => void handleDelete(doc)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : sharedWithMe.length === 0 ? (
            <div className="empty-state">
              No documents have been shared with you yet.
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Owner</th>
                  <th>Permission</th>
                  <th>Shared On</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sharedWithMe.map((doc) => (
                  <tr key={doc.shareId}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{doc.title}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {doc.originalFilename} · {formatBytes(doc.sizeBytes)}
                      </div>
                    </td>
                    <td>
                      <div>{doc.ownerName}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {doc.ownerEmail}
                      </div>
                    </td>
                    <td>
                      {doc.permission === 'download' ? (
                        <span className="badge badge-emerald">
                          <Download size={12} /> View &amp; Download
                        </span>
                      ) : (
                        <span className="badge badge-amber">
                          <Eye size={12} /> View Only
                        </span>
                      )}
                    </td>
                    <td style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                      {new Date(doc.sharedAt).toLocaleString()}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.45rem', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOpenShareToken(doc.shareToken)}
                        >
                          <Eye size={14} /> View
                        </button>
                        {doc.permission === 'download' ? (
                          <a
                            className="btn btn-sm btn-primary"
                            href={`/api/shares/token/${doc.shareToken}/download`}
                          >
                            <Download size={14} /> Download
                          </a>
                        ) : (
                          <span className="badge badge-slate" title="Owner restricted this share to view-only">
                            <Lock size={12} /> No Download
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
