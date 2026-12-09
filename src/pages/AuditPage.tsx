import { useEffect, useMemo, useState } from 'react';
import { ScrollText, ShieldCheck, ShieldAlert, RefreshCw, Loader2 } from 'lucide-react';
import { readAuditLog, verifyAuditChain } from '@/lib/api';
import { formatDate, type AuditEntry, type ChainVerification } from '@/lib/types';
import { Alert, EmptyState, Spinner } from '@/components/ui';

const ACTION_STYLES: Record<string, { badge: string; label: string }> = {
  'auth.login': { badge: 'tv-badge-emerald', label: 'Login' },
  'auth.login_failed': { badge: 'tv-badge-rose', label: 'Failed login' },
  'auth.logout': { badge: 'tv-badge-slate', label: 'Logout' },
  signup: { badge: 'tv-badge-cyan', label: 'Signup' },
  'document.viewed': { badge: 'tv-badge-cyan', label: 'Document viewed' },
  'document.downloaded': { badge: 'tv-badge-cyan', label: 'Document downloaded' },
  'document.deleted': { badge: 'tv-badge-amber', label: 'Document deleted' },
  'share.created': { badge: 'tv-badge-emerald', label: 'Share granted' },
  'share.updated': { badge: 'tv-badge-amber', label: 'Share updated' },
  'share.revoked': { badge: 'tv-badge-rose', label: 'Share revoked' },
  'access.denied': { badge: 'tv-badge-rose', label: 'Access denied' },
};

function actionStyle(action: string) {
  return ACTION_STYLES[action] ?? { badge: 'tv-badge-slate', label: action };
}

export default function AuditPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [verification, setVerification] = useState<ChainVerification[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const [log, chain] = await Promise.all([
        readAuditLog(200, 0),
        verifyAuditChain(500, 0),
      ]);
      setEntries(log);
      setVerification(chain);
    } catch {
      setError('Could not load the audit log. Please refresh.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleVerify() {
    setVerifying(true);
    setError(null);
    try {
      const chain = await verifyAuditChain(500, 0);
      setVerification(chain);
    } catch {
      setError('Could not verify the audit chain. Please try again.');
    } finally {
      setVerifying(false);
    }
  }

  const invalid = useMemo(
    () => (verification ?? []).filter((v) => !v.valid),
    [verification],
  );
  const verifiedCount = verification?.length ?? 0;

  return (
    <div className="space-y-6 tv-animate-in">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Audit log
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Every security-relevant action, chained with HMAC-SHA256 hashes.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={handleVerify} className="tv-btn tv-btn-secondary text-xs" disabled={verifying}>
            {verifying ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
            Verify chain
          </button>
          <button onClick={load} className="tv-btn tv-btn-secondary text-xs">
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {verification && (
        <div
          className={`tv-card p-5 flex items-start gap-3 ${
            invalid.length === 0
              ? 'border-[rgba(16,185,129,0.35)]'
              : 'border-[rgba(244,63,94,0.45)]'
          }`}
        >
          {invalid.length === 0 ? (
            <>
              <ShieldCheck size={20} className="text-[var(--accent-emerald)] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Audit chain intact
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {verifiedCount} entries verified. Each entry's hash matches its content and
                  links to the previous entry — the log has not been altered.
                </p>
              </div>
            </>
          ) : (
            <>
              <ShieldAlert size={20} className="text-[var(--accent-rose)] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Chain integrity failure detected
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {invalid.length} of {verifiedCount} entries failed verification. The log may
                  have been tampered with. Affected entry IDs:{' '}
                  <span className="font-mono">{invalid.map((v) => v.id).join(', ')}</span>
                </p>
              </div>
            </>
          )}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="text-[var(--accent-cyan)]" />
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="No audit entries yet"
          description="Actions like uploads, shares, logins and downloads will be recorded here."
        />
      ) : (
        <div className="tv-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-xs text-[var(--text-secondary)]">
                  <th className="px-5 py-3 font-medium">#</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Detail</th>
                  <th className="px-4 py-3 font-medium">When</th>
                  <th className="px-4 py-3 font-medium">Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-xs">
                {entries.map((e) => {
                  const style = actionStyle(e.action);
                  const v = verification?.find((c) => c.id === e.id);
                  return (
                    <tr key={e.id} className="hover:bg-[var(--bg-hover)] transition-colors">
                      <td className="px-5 py-2.5 text-[var(--text-muted)]">{e.id}</td>
                      <td className="px-4 py-2.5">
                        <span className={`tv-badge ${style.badge} font-sans`}>{style.label}</span>
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-secondary)] max-w-[280px] truncate">
                        {e.detail ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-secondary)] whitespace-nowrap font-sans">
                        {formatDate(e.created_at)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 ${
                            v && !v.valid ? 'text-[var(--accent-rose)]' : 'text-[var(--text-muted)]'
                          }`}
                          title={v && !v.valid ? 'Verification FAILED' : 'Verified'}
                        >
                          {v && !v.valid ? (
                            <ShieldAlert size={12} />
                          ) : (
                            <ShieldCheck size={12} className="text-[var(--accent-emerald)]" />
                          )}
                          {e.entry_hash.slice(0, 10)}…
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
