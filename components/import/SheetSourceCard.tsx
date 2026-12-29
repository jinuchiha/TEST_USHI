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
      <p className={`font-mono text-[16px] font-medium leading-tight ${tone ?? 'text-text-primary'}`}>{value}</p>
      <p className="truncate text-[12px] text-text-tertiary">{label}</p>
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
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--color-border)] text-text-secondary hover:border-[var(--color-border-strong)] hover:bg-[var(--color-bg-tertiary)] disabled:opacity-40 ${danger ? 'hover:text-[var(--color-danger)]' : 'hover:text-text-primary'}`}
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
      className={`relative flex flex-col gap-4 overflow-hidden rounded-lg border bg-[var(--color-bg-secondary)] p-4 ${health === 'error' ? 'border-[var(--color-danger)]' : 'border-[var(--color-border)]'}`}
      aria-busy={isSyncing}
    >
      {isSyncing && (
        <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden">
          <div className="h-full w-1/3 bg-[var(--color-accent)] animate-[importbar_1.2s_ease-in-out_infinite]" />
        </div>
      )}

      <header className="flex items-start gap-3">
        <Icon.sheet className="mt-0.5 h-5 w-5 shrink-0 text-text-tertiary" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-semibold text-text-primary" title={source.name}>{source.name}</h3>
          <div className="mt-0.5 flex items-center gap-3 flex-wrap">
            <StatusDot health={health} />
            <span className="inline-flex items-center gap-1 font-mono text-[12px] text-text-tertiary">
              <Icon.clock className="h-3 w-3" /> {timeAgo(source.lastSyncAt)}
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
        <div className="flex gap-2 rounded-md border border-[var(--color-danger)] px-3 py-2 text-[12px] text-[var(--color-danger)]">
          <Icon.alert className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span>{source.lastError}</span>
        </div>
      )}

      <div className="grid grid-cols-4 gap-3 rounded-md bg-[var(--color-bg-tertiary)] px-3 py-2.5">
        {r?.unchanged ? (
          <p className="col-span-4 flex items-center gap-2 py-1.5 text-[13px] text-text-secondary">
            <Icon.check className="h-4 w-4 text-[var(--color-success)]" />
            Up to date. Sheet unchanged (<span className="font-mono">{r.rowCount.toLocaleString()}</span> rows)
          </p>
        ) : (
          <>
            <Metric value={r ? r.imported.toLocaleString() : '—'} label="New cases" />
            <Metric value={r ? r.balanceChanges.toLocaleString() : '—'} label="O/S changed" tone={r?.balanceChanges ? 'text-[var(--color-warning)]' : undefined} />
            <Metric value={r ? r.skipped.toLocaleString() : '—'} label="Skipped" />
            <Metric value={r ? r.rowCount.toLocaleString() : '—'} label="Rows" />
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
            className="h-8 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-2 text-[13px] text-text-primary disabled:opacity-50"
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
            className="h-8 w-full min-w-0 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-2 text-[13px] text-text-primary disabled:opacity-50"
            title={officer ? `New cases go to ${officer.name} unless the sheet names an officer` : 'Officer column decides, else the importer'}
          >
            <option value="">Officer column</option>
            {officers.map(o => <option key={o.id} value={o.id}>{o.agentCode ? `${o.agentCode} · ` : ''}{o.name}</option>)}
          </select>
        </label>
        <button type="button" onClick={onSync} disabled={isDisabled} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50">
          <Icon.sync className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          {isSyncing ? 'Syncing' : 'Sync'}
        </button>
      </footer>

      {source.autoSync && !isSyncing && (
        <p className="-mt-2 text-[12px] text-text-tertiary">Next auto-sync <span className="font-mono">{nextSyncLabel(source.lastSyncAt, source.intervalMinutes)}</span> (estimate)</p>
      )}
    </article>
  );
}
