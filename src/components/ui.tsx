import { ShieldCheck, Loader2 } from 'lucide-react';

export function Footer() {
  return (
    <footer className="border-t border-[var(--border-subtle)] py-4 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <span className="flex items-center gap-1.5">
          <ShieldCheck size={13} className="text-[var(--accent-emerald)]" />
          TrustVault — secure document sharing
        </span>
        <span>
          Developed by <span className="text-[var(--text-secondary)] font-medium">Sameer</span>
        </span>
      </div>
    </footer>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <Loader2 size={18} className={`animate-spin ${className}`} />;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }> | React.ForwardRefExoticComponent<any>;
  title: string;
  description: string;
}) {
  return (
    <div className="tv-card p-10 flex flex-col items-center text-center gap-2">
      <div className="rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-3">
        <Icon size={22} className="text-[var(--text-muted)]" />
      </div>
      <p className="text-sm font-medium text-[var(--text-primary)] mt-1">{title}</p>
      <p className="text-xs text-[var(--text-secondary)] max-w-xs">{description}</p>
    </div>
  );
}

export function Alert({
  kind,
  children,
}: {
  kind: 'success' | 'error' | 'info';
  children: React.ReactNode;
}) {
  const styles = {
    success: 'border-[rgba(16,185,129,0.35)] bg-[rgba(16,185,129,0.08)] text-[#34d399]',
    error: 'border-[rgba(244,63,94,0.35)] bg-[rgba(244,63,94,0.08)] text-[#fb7185]',
    info: 'border-[rgba(56,189,248,0.35)] bg-[rgba(56,189,248,0.08)] text-[#38bdf8]',
  }[kind];
  return (
    <div className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${styles}`}>
      {children}
    </div>
  );
}
