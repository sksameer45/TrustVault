import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, RefreshCw, Lock } from 'lucide-react';
import { api, ApiError } from '../api';
import type { AuditEntry, AuditVerification } from '../types';

function actionBadgeClass(action: string): string {
  switch (action) {
    case 'upload':
    case 'register':
    case 'login':
      return 'badge-emerald';
    case 'share':
    case 'download':
      return 'badge-cyan';
    case 'view':
      return 'badge-amber';
    case 'revoke':
    case 'delete':
    case 'access_denied':
    case 'login_failed':
      return 'badge-rose';
    default:
      return 'badge-slate';
  }
}

export function AuditLogPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [verification, setVerification] = useState<AuditVerification | null>(null);
  const [actionFilter, setActionFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadAudit(filter: string) {
    setLoading(true);
    setError('');
    try {
      const [logRes, verifyRes] = await Promise.all([
        api.getAuditLog(filter),
        api.verifyAuditChain(),
      ]);
      setEntries(logRes.entries);
      setVerification(verifyRes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load audit log');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAudit(actionFilter);
  }, [actionFilter]);

  return (
    <div>
      {verification && (
        <div
          className={`alert ${verification.valid ? 'alert-success' : 'alert-error'}`}
          style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            {verification.valid ? <ShieldCheck size={20} /> : <ShieldAlert size={20} />}
            <div>
              <div style={{ fontWeight: 600 }}>
                {verification.valid
                  ? `HMAC-SHA256 Audit Chain Verified (${verification.totalEntries} immutable entries)`
                  : `Audit Chain Tampering Detected at seq #${verification.brokenAtSeq}: ${verification.reason}`}
              </div>
              <div style={{ fontSize: '0.76rem', opacity: 0.9 }}>
                Head hash: <span className="mono">{verification.lastHash.slice(0, 28)}...</span> ·
                Database triggers enforce append-only writes (UPDATE/DELETE blocked).
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void loadAudit(actionFilter)}
          >
            <RefreshCw size={13} /> Re-verify Chain
          </button>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div>
            <h1 style={{ margin: 0, fontSize: '1.15rem' }}>Security Audit Trail</h1>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Showing events for documents you own and your account activity. Append-only: cannot be edited or deleted.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span className="badge badge-slate">
              <Lock size={12} /> Read-Only
            </span>
            <select
              className="select"
              style={{ width: 170 }}
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            >
              <option value="all">All Actions</option>
              <option value="upload">upload</option>
              <option value="share">share</option>
              <option value="revoke">revoke</option>
              <option value="view">view</option>
              <option value="download">download</option>
              <option value="delete">delete</option>
              <option value="login">login</option>
              <option value="login_failed">login_failed</option>
              <option value="access_denied">access_denied</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="empty-state">Loading audit trail...</div>
          ) : entries.length === 0 ? (
            <div className="empty-state">No audit entries match this filter.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Document</th>
                  <th>Details</th>
                  <th>Entry Hash</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="mono" style={{ color: 'var(--text-muted)' }}>
                      {entry.seq}
                    </td>
                    <td style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td>{entry.actorEmail}</td>
                    <td>
                      <span className={`badge ${actionBadgeClass(entry.action)}`}>
                        {entry.action}
                      </span>
                    </td>
                    <td>
                      {entry.documentTitle ? (
                        <div>
                          <div style={{ fontWeight: 500 }}>{entry.documentTitle}</div>
                          <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {entry.documentId?.slice(0, 8)}
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>—</span>
                      )}
                    </td>
                    <td style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {entry.targetEmail && <span>target: {entry.targetEmail} · </span>}
                      {Object.keys(entry.details).length > 0 && (
                        <span className="mono">{JSON.stringify(entry.details)}</span>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: '0.74rem', color: 'var(--accent-emerald)' }}>
                      {entry.entryHash.slice(0, 14)}...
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
