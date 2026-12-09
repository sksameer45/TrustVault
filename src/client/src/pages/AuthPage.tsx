import React, { useState } from 'react';
import { Shield, Lock, Zap, Eye, FileCheck2, AlertCircle } from 'lucide-react';
import { api, ApiError } from '../api';
import type { User } from '../types';

interface AuthPageProps {
  onAuthenticated: (user: User) => void;
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.register({ name, email, password });
      onAuthenticated(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-grid">
      <div>
        <div className="badge badge-emerald" style={{ marginBottom: '0.9rem' }}>
          <Shield size={13} />
          Zero-Trust Server Authorization
        </div>
        <h1 style={{ fontSize: '2.15rem', lineHeight: 1.15, margin: '0 0 0.85rem' }}>
          Confidential sharing where{' '}
          <span style={{ color: 'var(--accent-cyan)' }}>revoked means gone</span>.
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', lineHeight: 1.6, margin: 0 }}>
          Every document is private by default. Every view, download, share, and revocation is
          checked server-side on every request and sealed into a tamper-evident audit chain.
        </p>

        <div className="feature-list">
          <div className="feature-item">
            <Lock size={19} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>Private by Default</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                Direct IDs, share links, and API endpoints reject unshared users with 403 Forbidden.
              </div>
            </div>
          </div>

          <div className="feature-item">
            <Zap size={19} color="#38bdf8" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>Instant Revocation</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                Revoking access invalidates both document IDs and share tokens immediately with no-store caching.
              </div>
            </div>
          </div>

          <div className="feature-item">
            <Eye size={19} color="#fbbf24" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>View vs Download Separation</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                View-only recipients can preview inline, while server download routes block them.
              </div>
            </div>
          </div>

          <div className="feature-item">
            <FileCheck2 size={19} color="#818cf8" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>Append-Only Hash Chain</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                HMAC-SHA256 chained events + database immutability triggers prevent silent edits.
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              Create Account
            </button>
          </div>
          <span className="badge badge-slate">HttpOnly Session</span>
        </div>

        <div className="card-body">
          {error && (
            <div className="alert alert-error" role="alert">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '1rem' }}>
            {mode === 'register' && (
              <div>
                <label className="label" htmlFor="auth-name">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  className="input"
                  type="text"
                  placeholder="Alex Rivera"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
            )}

            <div>
              <label className="label" htmlFor="auth-email">
                Work Email
              </label>
              <input
                id="auth-email"
                className="input"
                type="email"
                placeholder="alex@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="label" htmlFor="auth-password">
                Password
              </label>
              <input
                id="auth-password"
                className="input"
                type="password"
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? 'Authenticating...'
                : mode === 'login'
                  ? 'Sign In to Vault'
                  : 'Create Secure Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
