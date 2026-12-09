import { useEffect, useState } from 'react';
import { Share2, FileText, Eye, Download, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { listSharedWithMe, serveDocument } from '@/lib/api';
import { ApiError } from '@/lib/api';
import type { DocumentWithAccess } from '@/lib/types';
import { formatBytes, formatDate } from '@/lib/types';
import { Alert, EmptyState, Spinner } from '@/components/ui';

export default function SharedPage() {
  const { session } = useAuth();
  const [docs, setDocs] = useState<DocumentWithAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.user) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await listSharedWithMe(session.user.id);
        if (!cancelled) setDocs(data);
      } catch {
        if (!cancelled) setError('Could not load shared documents. Please refresh.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  async function handlePreview(doc: DocumentWithAccess) {
    setError(null);
    setBusyId(doc.id);
    try {
      const res = await serveDocument(doc.id, false);
      window.open(res.blobUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open the document.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownload(doc: DocumentWithAccess) {
    setError(null);
    setBusyId(doc.id);
    try {
      const res = await serveDocument(doc.id, true);
      const a = window.document.createElement('a');
      a.href = res.blobUrl;
      a.download = doc.name;
      a.click();
      URL.revokeObjectURL(res.blobUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not download the document.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6 tv-animate-in">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          Shared with me
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Documents other users have shared with you. Access can be revoked by the owner at any time.
        </p>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="text-[var(--accent-cyan)]" />
        </div>
      ) : docs.length === 0 ? (
        <EmptyState
          icon={Share2}
          title="Nothing shared with you yet"
          description="When another user shares a document with your account, it will appear here."
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {docs.map((d) => (
            <div key={d.id} className="tv-card p-5 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-2 text-[var(--accent-cyan)]">
                  <FileText size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate" title={d.name}>
                    {d.name}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    from {d.owner_email ?? 'unknown'} · {formatBytes(d.size_bytes)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {d.permission === 'download' ? (
                  <span className="tv-badge tv-badge-cyan">
                    <Download size={10} /> Can download
                  </span>
                ) : (
                  <span className="tv-badge tv-badge-amber">
                    <Eye size={10} /> View only
                  </span>
                )}
                <span className="text-[11px] text-[var(--text-muted)]">
                  {formatDate(d.created_at)}
                </span>
              </div>
              <div className="flex gap-2 mt-auto pt-1">
                <button
                  onClick={() => handlePreview(d)}
                  className="tv-btn tv-btn-secondary flex-1 !py-2 text-xs"
                  disabled={busyId === d.id}
                >
                  {busyId === d.id ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Eye size={13} />
                  )}
                  View
                </button>
                <button
                  onClick={() => handleDownload(d)}
                  className="tv-btn tv-btn-primary flex-1 !py-2 text-xs"
                  disabled={!d.can_download || busyId === d.id}
                  title={d.can_download ? 'Download' : 'Download not permitted (view only)'}
                >
                  <Download size={13} />
                  Download
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
