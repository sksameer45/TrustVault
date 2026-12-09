import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Files,
  Share2,
  ScrollText,
  LogOut,
  ShieldCheck,
  Menu,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Footer } from '@/components/ui';
import { logAudit } from '@/lib/api';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/documents', label: 'My Documents', icon: Files },
  { to: '/shared', label: 'Shared With Me', icon: Share2 },
  { to: '/audit', label: 'Audit Log', icon: ScrollText },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  async function handleSignOut() {
    await logAudit('auth.logout', 'signed out');
    await signOut();
  }

  const nav = (
    <nav className="flex flex-col gap-1">
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
        const active = location.pathname === to;
        return (
          <Link
            key={to}
            to={to}
            onClick={() => setMenuOpen(false)}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
              active
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] font-medium'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-transparent'
            }`}
          >
            <Icon size={16} className={active ? 'text-[var(--accent-cyan)]' : ''} />
            {label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[rgba(6,10,19,0.85)] backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="flex items-center gap-2 min-w-0">
              <ShieldCheck size={20} className="text-[var(--accent-emerald)] shrink-0" />
              <span className="font-semibold tracking-tight text-[var(--text-primary)]">
                TrustVault
              </span>
            </Link>
          </div>

          <div className="hidden md:flex items-center gap-3">
            <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <div className="w-6 h-6 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-[10px] font-semibold text-[var(--accent-cyan)]">
                {(profile?.display_name || profile?.email || '?').charAt(0).toUpperCase()}
              </div>
              <div className="leading-tight">
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  {profile?.display_name || 'User'}
                </p>
                <p className="text-[10px] text-[var(--text-muted)]">{profile?.email}</p>
              </div>
            </div>
            <button
              onClick={handleSignOut}
              className="tv-btn tv-btn-secondary !py-1.5 !px-3 text-xs"
            >
              <LogOut size={14} />
              Sign out
            </button>
          </div>

          <button
            className="md:hidden p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Toggle menu"
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        {menuOpen && (
          <div className="md:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 space-y-3">
            {nav}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
              <div className="leading-tight min-w-0">
                <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                  {profile?.display_name || 'User'}
                </p>
                <p className="text-[10px] text-[var(--text-muted)] truncate">{profile?.email}</p>
              </div>
              <button onClick={handleSignOut} className="tv-btn tv-btn-secondary !py-1.5 !px-3 text-xs">
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          </div>
        )}
      </header>

      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex gap-6">
        <aside className="hidden md:block w-52 shrink-0">
          <div className="sticky top-20">{nav}</div>
        </aside>
        <main className="flex-1 min-w-0">{children}</main>
      </div>

      <Footer />
    </div>
  );
}
