import React from 'react';
import { ShieldCheck, FolderLock, Users, ScrollText, LogOut } from 'lucide-react';
import type { User } from '../types';

export type ActiveNav = 'owned' | 'shared' | 'audit' | 'detail' | 'auth';

interface LayoutProps {
  user: User | null;
  activeNav: ActiveNav;
  onNavigate: (path: string) => void;
  onLogout?: () => void;
  children: React.ReactNode;
}

export function Layout({ user, activeNav, onNavigate, onLogout, children }: LayoutProps) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand" onClick={() => onNavigate(user ? '/' : '/login')}>
            <div className="brand-icon">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="brand-title">TrustVault</div>
              <div className="brand-subtitle">Server-Enforced Document Vault</div>
            </div>
          </div>

          {user && (
            <>
              <nav className="nav-links" aria-label="Primary Navigation">
                <button
                  type="button"
                  className={`nav-btn ${activeNav === 'owned' ? 'active' : ''}`}
                  onClick={() => onNavigate('/')}
                >
                  <FolderLock size={16} />
                  My Documents
                </button>
                <button
                  type="button"
                  className={`nav-btn ${activeNav === 'shared' ? 'active' : ''}`}
                  onClick={() => onNavigate('/shared-with-me')}
                >
                  <Users size={16} />
                  Shared With Me
                </button>
                <button
                  type="button"
                  className={`nav-btn ${activeNav === 'audit' ? 'active' : ''}`}
                  onClick={() => onNavigate('/audit')}
                >
                  <ScrollText size={16} />
                  Audit Trail
                </button>
              </nav>

              <div className="user-pill">
                <div className="user-badge">
                  <span>{user.name}</span>
                  <span className={`role-tag ${user.role === 'admin' ? 'admin' : ''}`}>
                    {user.role}
                  </span>
                </div>
                {onLogout && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={onLogout}
                    title="Sign out"
                  >
                    <LogOut size={14} />
                    Sign out
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      <main className="main-container">{children}</main>

      <footer className="footer">
        <div className="footer-inner">
          <span>TrustVault · Zero-Trust Server Authorization &amp; Tamper-Evident Audit Log</span>
          <span className="footer-credit">developed by sameer2026</span>
        </div>
      </footer>
    </div>
  );
}
