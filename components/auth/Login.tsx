import React, { useState } from 'react';
import { useAuth } from '../../src/contexts/AuthContext';

interface LoginProps {
  onLogin: (userName: string, password?: string) => boolean;
}

const Mark = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c1.85 0 3.58-.5 5.07-1.38" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path d="M8 12l3 3 8-8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Wordmark = () => (
  <div className="flex items-center gap-2.5">
    <span className="grid h-8 w-8 place-items-center rounded-md bg-[var(--color-accent)] text-[var(--color-on-accent)]">
      <Mark className="h-[18px] w-[18px]" />
    </span>
    <span className="text-[19px] font-semibold tracking-tight text-text-primary">RecoVantage</span>
  </div>
);

/** Statements about the product that are true of the system as built. No marketing figures. */
const LEDGER_NOTES = [
  ['Audit trail', 'Every action on a case is recorded against the user who made it.'],
  ['Access', 'You see the cases and screens your role allows, nothing more.'],
  ['Session', 'Your sign-in is held in memory and a secure cookie, never in browser storage.'],
] as const;

const FIELD_CLASS =
  'h-11 w-full rounded-md border border-[var(--color-border-strong)] bg-white px-3 text-[15px] text-text-primary placeholder:text-text-tertiary';

const WarningIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
  </svg>
);

const Login: React.FC<LoginProps> = () => {
  const { login: apiLogin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await apiLogin(email, password);
    setLoading(false);
    if (result === true) return;
    if (typeof result === 'string') {
      setError(result);
    } else {
      setError('Invalid email or password.');
    }
  };

  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

  return (
    <div className="grid min-h-[100dvh] bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Sign-in column */}
      <main className="flex flex-col px-6 py-8 sm:px-12 lg:px-16 xl:px-24">
        <Wordmark />

        <div className="flex flex-1 items-center">
          <div className="w-full max-w-[380px] py-12">
            <h1 className="text-[32px] font-semibold leading-[1.1] tracking-tight text-text-primary">Sign in</h1>
            <p className="mt-2 text-[15px] text-text-secondary">Use the work account your administrator gave you.</p>

            <form onSubmit={handleLogin} className="mt-9 space-y-5" noValidate={false}>
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border-l-2 border-[var(--color-danger)] bg-[var(--color-danger-light)] px-3 py-2.5"
                >
                  <WarningIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-danger)]" />
                  <span className="text-sm text-[var(--color-danger)]">{error}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-[13px] font-medium text-text-secondary">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={FIELD_CLASS}
                  placeholder="name@company.com"
                  autoComplete="email"
                  autoFocus
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="block text-[13px] font-medium text-text-secondary">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={FIELD_CLASS}
                  autoComplete="current-password"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[var(--color-action)] text-[15px] font-medium text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading && (
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                )}
                {loading ? 'Signing in' : 'Sign in'}
              </button>
            </form>

            <p className="mt-6 text-[13px] text-text-tertiary">Forgotten password? Your administrator can reset it.</p>
          </div>
        </div>

        <p className="text-xs text-text-tertiary">&copy; {new Date().getFullYear()} RecoVantage Pvt Ltd</p>
      </main>

      {/* Ledger panel: ink, ruled lines, plain statements */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-[var(--color-sidebar-bg)] px-14 py-10 text-[var(--color-sidebar-text-active)] lg:flex xl:px-20">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          aria-hidden="true"
          style={{ backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0 39px, var(--color-sidebar-text-active) 39px 40px)' }}
        />
        <div
          className="pointer-events-none absolute inset-y-0 left-10 w-px bg-[var(--color-accent-light)] opacity-40 xl:left-14"
          aria-hidden="true"
        />

        <p className="relative font-mono text-xs tracking-[0.04em] text-white/50">{today}</p>

        <div className="relative max-w-[520px]">
          <p className="text-[44px] font-semibold leading-[1.05] tracking-[-0.03em] xl:text-[56px]">
            Every rupee and dirham,
            <br />
            <span className="text-[var(--color-accent-light)]">accounted for.</span>
          </p>

          <dl className="mt-12 border-t border-white/15">
            {LEDGER_NOTES.map(([term, detail]) => (
              <div key={term} className="grid grid-cols-[112px_1fr] gap-4 border-b border-white/15 py-3.5">
                <dt className="font-mono text-xs tracking-[0.04em] text-white/50">{term}</dt>
                <dd className="text-sm leading-relaxed text-white/85">{detail}</dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="relative font-mono text-xs tracking-[0.04em] text-white/40">Debt recovery case management</p>
      </aside>
    </div>
  );
};

export default Login;
