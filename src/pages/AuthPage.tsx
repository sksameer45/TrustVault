import { useState, type FormEvent } from 'react';
import { ShieldCheck, Mail, Lock, User, Loader2, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Alert, Footer } from '@/components/ui';
import { logAudit } from '@/lib/api';

type Mode = 'login' | 'register';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthPage() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function validate(): string | null {
    if (!EMAIL_RE.test(email.trim())) return 'Please enter a valid email address.';
    if (password.length < 8) return 'Password must be at least 8 characters.';
    if (mode === 'register') {
      if (password.length > 72) return 'Password must be at most 72 characters.';
      if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        return 'Password must contain at least one letter and one number.';
      }
      if (password !== confirmPassword) return 'Passwords do not match.';
      if (displayName.trim().length < 2) return 'Please enter your name.';
    }
    return null;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const { error: err } = await signIn(email.trim(), password);
        if (err) {
          setError(err);
          await logAudit('auth.login_failed', 'failed sign-in attempt');
        } else {
          await logAudit('auth.login', 'signed in');
        }
      } else {
        const { error: err, needsConfirmation } = await signUp(
          email.trim(),
          password,
          displayName.trim(),
        );
        if (err) {
          setError(err);
        } else if (needsConfirmation) {
          setSuccess('Account created. Please check your email to confirm, then sign in.');
        } else {
          setSuccess('Account created — welcome to TrustVault.');
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setSuccess(null);
    setPassword('');
    setConfirmPassword('');
  }

  return (
    <div className="min-h-screen flex flex-col">
      <div className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md tv-animate-in">
          <div className="flex flex-col items-center gap-3 mb-8 text-center">
            <div className="rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-4">
              <ShieldCheck size={30} className="text-[var(--accent-emerald)]" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              TrustVault
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-xs">
              Secure document sharing with server-enforced permissions and a tamper-evident audit trail.
            </p>
          </div>

          <div className="tv-card p-6 sm:p-8">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] mb-6">
              {(['login', 'register'] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchMode(m)}
                  className={`py-2 text-sm rounded-md transition-colors ${
                    mode === m
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium border border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m === 'login' ? 'Sign in' : 'Create account'}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {mode === 'register' && (
                <div>
                  <label htmlFor="displayName" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Full name
                  </label>
                  <div className="relative">
                    <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      id="displayName"
                      type="text"
                      autoComplete="name"
                      className="tv-input pl-9"
                      placeholder="Jane Doe"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={80}
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Email
                </label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    className="tv-input pl-9"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    className="tv-input pl-9 pr-10"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {mode === 'register' && (
                <div>
                  <label htmlFor="confirmPassword" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Confirm password
                  </label>
                  <div className="relative">
                    <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      id="confirmPassword"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      className="tv-input pl-9"
                      placeholder="Repeat your password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {error && <Alert kind="error">{error}</Alert>}
              {success && <Alert kind="success">{success}</Alert>}

              <button type="submit" className="tv-btn tv-btn-primary w-full" disabled={submitting}>
                {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
                {mode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            </form>
          </div>

          <p className="text-[11px] text-[var(--text-muted)] text-center mt-5 leading-relaxed">
            Sessions are managed server-side. Every sign-in, share, view and download is
            recorded in a tamper-evident audit chain.
          </p>
        </div>
      </div>
      <Footer />
    </div>
  );
}
