import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Upload,
  FileText,
  Trash2,
  Share2,
  Loader2,
  X,
  Eye,
  Download,
  Users,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  deleteDocument,
  findUserByEmail,
  listMyDocuments,
  listSharesForDocument,
  revokeShare,
  serveDocument,
  shareDocument,
  uploadDocument,
} from '@/lib/api';
import { ApiError } from '@/lib/api';
import {
  ALLOWED_MIME_TYPES,
  MAX_FILE_SIZE,
  formatBytes,
  formatDate,
  type DocumentRow,
  type DocumentWithAccess,
  type ShareWithDetails,
} from '@/lib/types';
import { Alert, EmptyState, Spinner } from '@/components/ui';

const ACCEPT_ATTR = ALLOWED_MIME_TYPES.join(',');

export default function DocumentsPage() {
  const { session } = useAuth();
  const [docs, setDocs] = useState<DocumentWithAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const [shareDoc, setShareDoc] = useState<DocumentRow | null>(null);

  async function refresh() {
    if (!session?.user) return;
    const data = await listMyDocuments(session.user.id);
    setDocs(data);
  }

  useEffect(() => {
    if (!session?.user) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await listMyDocuments(session.user.id);
        if (!cancelled) setDocs(data);
      } catch {
        if (!cancelled) setError('Could not load your documents. Please refresh.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    setUploadError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setUploadError('File is too large. The limit is 10 MB.');
      setSelectedFile(null);
      return;
    }
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) {
      setUploadError('This file type is not allowed.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile || !session?.user) return;
    setUploading(true);
    setUploadError(null);
    setNotice(null);
    try {
      await uploadDocument(selectedFile, session.user.id);
      setNotice(`"${selectedFile.name}" uploaded successfully.`);
      setSelectedFile(null);
      if (fileInput.current) fileInput.current.value = '';
      await refresh();
    } catch (err) {
      setUploadError(
        err instanceof ApiError ? err.message : 'Upload failed. Please try again.',
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(doc: DocumentRow) {
    if (!window.confirm(`Delete "${doc.name}"? Shared users will lose access immediately.`)) return;
    setError(null);
    try {
      await deleteDocument(doc, session!.user.id);
      setNotice(`"${doc.name}" deleted.`);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the document.');
    }
  }

  async function handlePreview(doc: DocumentRow) {
    setError(null);
    try {
      const res = await serveDocument(doc.id, false);
      window.open(res.blobUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open the document.');
    }
  }

  async function handleDownload(doc: DocumentRow) {
    setError(null);
    try {
      const res = await serveDocument(doc.id, true);
      const a = window.document.createElement('a');
      a.href = res.blobUrl;
      a.download = doc.name;
      a.click();
      URL.revokeObjectURL(res.blobUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not download the document.');
    }
  }

  return (
    <div className="space-y-6 tv-animate-in">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          My documents
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Documents you own. Private until you share them.
        </p>
      </div>

      <form onSubmit={handleUpload} className="tv-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Upload size={15} className="text-[var(--accent-emerald)]" />
          <h2 className="text-sm font-medium text-[var(--text-primary)]">Upload a document</h2>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <label className="flex-1">
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPT_ATTR}
              onChange={handleFileChange}
              className="block w-full text-sm text-[var(--text-secondary)]
                file:mr-4 file:py-2.5 file:px-4 file:rounded-lg file:border
                file:border-[var(--border-subtle)] file:bg-[var(--bg-elevated)]
                file:text-[var(--text-primary)] file:text-sm file:cursor-pointer
                hover:file:border-[var(--border-strong)] file:transition-colors
                cursor-pointer"
            />
          </label>
          <button type="submit" className="tv-btn tv-btn-primary" disabled={!selectedFile || uploading}>
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            {uploading ? 'Uploading…' : 'Upload'}
          </button>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          Max 10 MB. Allowed: PDF, images (PNG, JPEG, GIF, WebP), text, CSV, Markdown, JSON,
          Word, Excel, ZIP.
        </p>
        {uploadError && <Alert kind="error">{uploadError}</Alert>}
      </form>

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="text-[var(--accent-cyan)]" />
        </div>
      ) : docs.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No documents yet"
          description="Upload a file above and it will appear here, visible only to you."
        />
      ) : (
        <DocumentTable
          docs={docs}
          onDelete={handleDelete}
          onPreview={handlePreview}
          onDownload={handleDownload}
          onShare={(d) => setShareDoc(d)}
        />
      )}

      {shareDoc && (
        <ShareModal
          doc={shareDoc}
          onClose={() => setShareDoc(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function DocumentTable({
  docs,
  onDelete,
  onPreview,
  onDownload,
  onShare,
}: {
  docs: DocumentWithAccess[];
  onDelete: (d: DocumentRow) => void;
  onPreview: (d: DocumentRow) => void;
  onDownload: (d: DocumentRow) => void;
  onShare: (d: DocumentRow) => void;
}) {
  return (
    <div className="tv-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-left text-xs text-[var(--text-secondary)]">
              <th className="px-5 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Size</th>
              <th className="px-4 py-3 font-medium">Uploaded</th>
              <th className="px-4 py-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {docs.map((d) => (
              <tr key={d.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                <td className="px-5 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText size={15} className="text-[var(--text-muted)] shrink-0" />
                    <span className="truncate text-[var(--text-primary)] max-w-[240px]" title={d.name}>
                      {d.name}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3 text-[var(--text-secondary)] whitespace-nowrap">
                  {formatBytes(d.size_bytes)}
                </td>
                <td className="px-4 py-3 text-[var(--text-secondary)] whitespace-nowrap">
                  {formatDate(d.created_at)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      onClick={() => onPreview(d)}
                      className="tv-btn tv-btn-secondary !p-2"
                      title="Preview"
                    >
                      <Eye size={14} />
                    </button>
                    <button
                      onClick={() => onDownload(d)}
                      className="tv-btn tv-btn-secondary !p-2"
                      title="Download"
                    >
                      <Download size={14} />
                    </button>
                    <button
                      onClick={() => onShare(d)}
                      className="tv-btn tv-btn-secondary !p-2"
                      title="Share"
                    >
                      <Share2 size={14} />
                    </button>
                    <button
                      onClick={() => onDelete(d)}
                      className="tv-btn tv-btn-danger !p-2"
                      title="Delete"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ShareModal({
  doc,
  onClose,
  onChanged,
}: {
  doc: DocumentRow;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [shares, setShares] = useState<ShareWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [permission, setPermission] = useState<'view' | 'download'>('view');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    const data = await listSharesForDocument(doc.id);
    setShares(data);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refresh();
      } catch {
        if (!cancelled) setError('Could not load shares for this document.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc.id]);

  async function handleShare(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('Enter the email of the person to share with.');
      return;
    }
    setBusy(true);
    try {
      const user = await findUserByEmail(email);
      if (!user) {
        setError('No registered user was found with that email. Ask them to sign up first.');
        return;
      }
      await shareDocument(doc.id, user.id, permission);
      setNotice(`Shared with ${user.email} (${permission} access).`);
      setEmail('');
      await refresh();
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not share the document.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(share: ShareWithDetails) {
    setError(null);
    try {
      await revokeShare(share.id);
      setNotice(`Access revoked for ${share.user_email ?? 'user'}.`);
      await refresh();
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke access.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="tv-card w-full max-w-lg max-h-[85vh] overflow-y-auto tv-animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] sticky top-0 bg-[var(--bg-surface)]">
          <div className="flex items-center gap-2 min-w-0">
            <Users size={15} className="text-[var(--accent-cyan)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-[var(--text-primary)]">Manage sharing</h2>
              <p className="text-xs text-[var(--text-muted)] truncate">{doc.name}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <form onSubmit={handleShare} className="space-y-3">
            <div>
              <label htmlFor="shareEmail" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Share with user (email)
              </label>
              <input
                id="shareEmail"
                type="email"
                className="tv-input"
                placeholder="colleague@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {(['view', 'download'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPermission(p)}
                  className={`tv-btn !py-2 !px-3 text-xs ${
                    permission === p ? 'tv-btn-primary' : 'tv-btn-secondary'
                  }`}
                >
                  {p === 'view' ? <Eye size={13} /> : <Download size={13} />}
                  {p === 'view' ? 'View only' : 'View + download'}
                </button>
              ))}
            </div>
            <button type="submit" className="tv-btn tv-btn-primary w-full" disabled={busy}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Share2 size={15} />}
              Share document
            </button>
          </form>

          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}

          <div>
            <h3 className="text-xs font-medium text-[var(--text-secondary)] mb-2">Active shares</h3>
            {loading ? (
              <div className="flex justify-center py-6">
                <Spinner className="text-[var(--accent-cyan)]" />
              </div>
            ) : shares.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-3">
                This document is not shared with anyone yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {shares.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-[var(--text-primary)] truncate">
                        {s.user_email ?? 'Unknown user'}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {s.permission === 'download' ? 'View + download' : 'View only'} · granted{' '}
                        {formatDate(s.created_at)}
                      </p>
                    </div>
                    {s.revoked_at ? (
                      <span className="tv-badge tv-badge-rose shrink-0">Revoked</span>
                    ) : (
                      <button
                        onClick={() => handleRevoke(s)}
                        className="tv-btn tv-btn-danger !py-1.5 !px-2.5 text-xs shrink-0"
                      >
                        Revoke
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
