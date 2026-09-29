import React from 'react';

/** Small shared UI pieces for the Import Center: icons, switch, status dot, time helpers. */

type IconProps = { className?: string };
const svg = (path: React.ReactNode) => ({ className = 'w-4 h-4' }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {path}
  </svg>
);

export const Icon = {
  sheet: svg(<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M10 3v18" /></>),
  link: svg(<><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" /></>),
  sync: svg(<><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" /><path d="M20 20v-4h-4" /></>),
  columns: svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 4v16" /></>),
  external: svg(<><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>),
  trash: svg(<><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></>),
  upload: svg(<><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></>),
  check: svg(<path d="M5 12l5 5 9-10" />),
  alert: svg(<><path d="M12 3l9.5 17h-19z" /><path d="M12 10v4M12 17.5v.01" /></>),
  clock: svg(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  users: svg(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" /></>),
  spark: svg(<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" />),
  arrowLeft: svg(<path d="M19 12H5M11 6l-6 6 6 6" />),
  x: svg(<path d="M6 6l12 12M18 6L6 18" />),
  trend: svg(<><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>),
};

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 min-h-0 w-9 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] ${checked ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-border-strong)]'}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ${checked ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
    </button>
  );
}

export type Health = 'ok' | 'error' | 'syncing' | 'idle';

const HEALTH_STYLE: Record<Health, { dot: string; text: string; label: string }> = {
  ok: { dot: 'bg-[var(--color-success)]', text: 'text-[var(--color-success)]', label: 'Healthy' },
  error: { dot: 'bg-[var(--color-danger)]', text: 'text-[var(--color-danger)]', label: 'Needs attention' },
  syncing: { dot: 'bg-[var(--color-accent)]', text: 'text-[var(--color-accent)]', label: 'Syncing' },
  idle: { dot: 'bg-[var(--color-text-tertiary)]', text: 'text-text-tertiary', label: 'Not synced yet' },
};

export function StatusDot({ health }: { health: Health }) {
  const s = HEALTH_STYLE[health];
  const pulse = health === 'syncing' || health === 'error';
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${s.text}`}>
      <span className="relative flex h-2 w-2">
        {pulse && <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 animate-ping ${s.dot}`} />}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${s.dot}`} />
      </span>
      {s.label}
    </span>
  );
}

export function timeAgo(iso: string | null): string {
  if (!iso) return 'never';
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return new Date(iso).toLocaleDateString();
}

/** Server checks due sheets every 5 minutes, so this is an estimate. */
export function nextSyncLabel(lastSyncAt: string | null, intervalMinutes: number): string {
  if (!lastSyncAt) return 'within 5m';
  const dueIn = Math.round((new Date(lastSyncAt).getTime() + intervalMinutes * 60_000 - Date.now()) / 60_000);
  if (dueIn <= 0) return 'within 5m';
  if (dueIn < 60) return `in ~${dueIn}m`;
  return `in ~${Math.round(dueIn / 60)}h`;
}

export const formatAmount = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Mono uppercase eyebrow label used across the console. */
export function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-text-tertiary">{children}</p>;
}
