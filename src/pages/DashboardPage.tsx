import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Files,
  Share2,
  Clock,
  Upload,
  FileText,
  Eye,
  Download,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { listMyDocuments, listSharedWithMe } from '@/lib/api';
import type { DocumentWithAccess } from '@/lib/types';
import { formatBytes, formatDate } from '@/lib/types';
import { EmptyState, Spinner } from '@/components/ui';

export default function DashboardPage() {
  const { session, profile } = useAuth();
  const [mine, setMine] = useState<DocumentWithAccess[]>([]);
  const [shared, setShared] = useState<DocumentWithAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.user) return;
    let cancelled = false;
    (async () => {
      try {
        const [mineRes, sharedRes] = await Promise.all([
          listMyDocuments(session.user.id),
          listSharedWithMe(session.user.id),
        ]);
        if (!cancelled) {
          setMine(mineRes);
          setShared(sharedRes);
        }
      } catch {
        if (!cancelled) setError('Could not load your dashboard. Please refresh.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  const recent = [...mine, ...shared]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 5);

  const stats = [
    {
      label: 'My documents',
      value: mine.length,
      icon: Files,
      accent: 'text-[var(--accent-emerald)]',
    },
    {
      label: 'Shared with me',
      value: shared.length,
      icon: Share2,
      accent: 'text-[var(--accent-cyan)]',
    },
    {
      label: 'Storage used',
      value: formatBytes(mine.reduce((sum, d) => sum + d.size_bytes, 0)),
      icon: Upload,
      accent: 'text-[var(--accent-indigo)]',
    },
  ];

  return (
    <div className="space-y-6 tv-animate-in">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          Welcome back, {profile?.display_name || 'User'}
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Your secure vault at a glance.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-[rgba(244,63,94,0.35)] bg-[rgba(244,63,94,0.08)] px-4 py-3 text-sm text-[#fb7185]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="text-[var(--accent-cyan)]" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {stats.map(({ label, value, icon: Icon, accent }) => (
              <div key={label} className="tv-card p-5 flex items-center gap-4">
                <div
                  className={`rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-2.5 ${accent}`}
                >
                  <Icon size={18} />
                </div>
                <div>
                  <p className="text-2xl font-semibold text-[var(--text-primary)] leading-tight">
                    {value}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">{label}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="tv-card">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2">
                <Clock size={15} className="text-[var(--accent-cyan)]" />
                <h2 className="text-sm font-medium text-[var(--text-primary)]">Recent documents</h2>
              </div>
              <Link to="/documents" className="text-xs text-[var(--accent-cyan)] hover:underline">
                View all
              </Link>
            </div>

            {recent.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={FileText}
                  title="No documents yet"
                  description="Upload your first document to start using TrustVault."
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {recent.map((d) => (
                  <li key={d.id} className="px-5 py-3 flex items-center gap-3 hover:bg-[var(--bg-hover)] transition-colors">
                    <FileText size={16} className="text-[var(--text-muted)] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-[var(--text-primary)] truncate">{d.name}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {formatDate(d.created_at)} · {formatBytes(d.size_bytes)}
                      </p>
                    </div>
                    {d.permission === 'owner' ? (
                      <span className="tv-badge tv-badge-emerald">Owner</span>
                    ) : d.permission === 'download' ? (
                      <span className="tv-badge tv-badge-cyan">
                        <Download size={10} /> Shared · download
                      </span>
                    ) : (
                      <span className="tv-badge tv-badge-amber">
                        <Eye size={10} /> Shared · view only
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
