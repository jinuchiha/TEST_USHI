import React from 'react';
import { User } from '../../types';
import type { SheetSource } from '../../src/api';
import { Icon, StatusDot, Switch, Health, timeAgo, nextSyncLabel } from './importUi';

export const SYNC_INTERVALS: { minutes: number; label: string }[] = [
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 180, label: '3 hours' },
  { minutes: 360, label: '6 hours' },
  { minutes: 720, label: '12 hours' },
  { minutes: 1440, label: 'Daily' },
];

type Props = {
  source: SheetSource;
  officers: User[];
  isSyncing: boolean;
  isDisabled: boolean;
  onSync: () => void;
  onEditMapping: () => void;
  onRemove: () => void;
  onChange: (patch: Partial<SheetSource>) => void;
};

function Metric({ value, label, tone }: { value: number | string; label: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <p className={`text-lg font-bold tabular-nums leading-tight ${tone ?? 'text-text-primary'}`}>{value}</p>
      <p className="text-[10px] text-text-tertiary truncate">{label}</p>
    </div>
  );
}

function IconButton({ label, onClick, disabled, children, danger }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] text-text-secondary transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-bg-tertiary)] disabled:opacity-40 ${danger ? 'hover:text-[var(--color-danger)]' : 'hover:text-text-primary'}`}
    >
      {children}
    </button>
  );
}

export function SheetSourceCard({ source, officers, isSyncing, isDisabled, onSync, onEditMapping, onRemove, onChange }: Props) {
  const r = source.lastResult;
  const health: Health = isSyncing ? 'syncing' : source.lastStatus === 'error' ? 'error' : source.lastStatus === 'ok' ? 'ok' : 'idle';
  const officer = officers.find(o => o.id === source.assignedOfficerId);

  return (
    <article
      className={`card-premium p-4 flex flex-col gap-4 transition-shadow hover:shadow-raised ${health === 'error' ? 'import-card-error' : ''}`}
      aria-busy={isSyncing}
    >
      {isSyncing && (
        <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden">
          <div className="h-full w-1/3 bg-[var(--color-accent)] animate-[importbar_1.2s_ease-in-out_infinite]" />
        </div>
      )}

      <header className="flex items-start gap-3">
        <div className="h-10 w-10 shrink-0 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
          <Icon.sheet className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-bold text-text-primary truncate" title={source.name}>{source.name}</h3>
          <div className="mt-0.5 flex items-center gap-3 flex-wrap">
            <StatusDot health={health} />
            <span className="inline-flex items-center gap-1 text-[11px] text-text-tertiary">
              <Icon.clock className="w-3 h-3" /> {timeAgo(source.lastSyncAt)}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <IconButton label="Open in Google Sheets" onClick={() => window.open(source.url, '_blank', 'noopener,noreferrer')}>
            <Icon.external />
          </IconButton>
          <IconButton label="Edit column mapping" onClick={onEditMapping} disabled={isDisabled}>
            <Icon.columns />
          </IconButton>
          <IconButton label={`Unlink ${source.name}`} onClick={onRemove} disabled={isDisabled} danger>
            <Icon.trash />
          </IconButton>
        </div>
      </header>

      {health === 'error' && source.lastError && (
        <div className="flex gap-2 rounded-lg bg-[var(--color-danger-light)] px-3 py-2 text-[11px] font-medium text-[var(--color-danger)]">
          <Icon.alert className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span>{source.lastError}</span>
        </div>
      )}

      <div className="grid grid-cols-4 gap-3 rounded-xl bg-[var(--color-bg-muted)] px-3 py-2.5">
        {r?.unchanged ? (
          <p className="col-span-4 text-xs text-text-secondary flex items-center gap-2 py-1.5">
            <Icon.check className="w-4 h-4 text-[var(--color-success)]" />
            Up to date — sheet unchanged ({r.rowCount.toLocaleString()} rows)
          </p>
        ) : (
          <>
            <Metric value={r ? r.imported.toLocaleString() : '—'} label="new cases" tone={r?.imported ? 'text-[var(--color-success)]' : undefined} />
            <Metric value={r ? r.balanceChanges.toLocaleString() : '—'} label="O/S changed" tone={r?.balanceChanges ? 'text-[var(--color-info)]' : undefined} />
            <Metric value={r ? r.skipped.toLocaleString() : '—'} label="skipped" />
            <Metric value={r ? r.rowCount.toLocaleString() : '—'} label="rows" />
          </>
        )}
      </div>

      <footer className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Switch checked={source.autoSync} onChange={v => onChange({ autoSync: v })} disabled={isDisabled} label={`Auto-sync ${source.name}`} />
          <select
            value={source.intervalMinutes}
            onChange={e => onChange({ intervalMinutes: Number(e.target.value) })}
            disabled={isDisabled || !source.autoSync}
            aria-label="Sync interval"
            className="h-8 px-2 text-xs rounded-lg text-text-primary disabled:opacity-50"
          >
            {SYNC_INTERVALS.map(i => <option key={i.minutes} value={i.minutes}>{i.label}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-1.5 min-w-0 flex-1">
          <Icon.users className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
          <select
            value={source.assignedOfficerId ?? ''}
            onChange={e => onChange({ assignedOfficerId: e.target.value || null })}
            disabled={isDisabled}
            aria-label="Default officer for new cases"
            className="h-8 px-2 text-xs rounded-lg min-w-0 w-full text-text-primary"
            title={officer ? `New cases go to ${officer.name} unless the sheet names an officer` : 'Officer column decides, else the importer'}
          >
            <option value="">Officer column</option>
            {officers.map(o => <option key={o.id} value={o.id}>{o.agentCode ? `${o.agentCode} · ` : ''}{o.name}</option>)}
          </select>
        </label>
        <button onClick={onSync} disabled={isDisabled} className="btn-accent h-8 px-3.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50">
          <Icon.sync className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          {isSyncing ? 'Syncing' : 'Sync'}
        </button>
      </footer>

      {source.autoSync && !isSyncing && (
        <p className="-mt-2 font-mono text-[10px] text-text-tertiary">next auto-sync {nextSyncLabel(source.lastSyncAt, source.intervalMinutes)}</p>
      )}
    </article>
  );
}
