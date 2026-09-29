import React, { useCallback, useEffect, useState } from 'react';
import type { User } from '../../types';
import { complianceApi } from '../../src/api';
import type { ChainHead, ChainVerification, ComplianceEvent, ComplianceFilters, ComplianceOutcome, CompliancePage } from '../../src/api';
import { Eyebrow, Icon } from '../import/importUi';

interface ComplianceTrailViewProps {
  users: User[];
  onSelectCase: (caseId: string) => void;
}

interface FilterDraft {
  actorId: string;
  caseId: string;
  action: string;
  outcome: ComplianceOutcome | '';
  fromDate: string; // yyyy-mm-dd (local)
  toDate: string;
}

type VerifyState = { status: 'idle' } | { status: 'running' } | { status: 'done'; result: ChainVerification } | { status: 'error'; message: string };

const PAGE_SIZE = 25;
const EMPTY_DRAFT: FilterDraft = { actorId: '', caseId: '', action: '', outcome: '', fromDate: '', toDate: '' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTCOMES: ComplianceOutcome[] = ['success', 'failed', 'blocked', 'denied'];

const OUTCOME_STYLE: Record<ComplianceOutcome, string> = {
  success: 'bg-[var(--color-success-light)] text-[var(--color-success)]',
  failed: 'bg-[var(--color-warning-light)] text-[var(--color-warning)]',
  blocked: 'bg-[var(--color-info-light)] text-[var(--color-info)]',
  denied: 'bg-[var(--color-danger-light)] text-[var(--color-danger)]',
};

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message) || fallback;

/** Date inputs are local days; the API wants instants covering the whole day. */
function toFilters(d: FilterDraft): ComplianceFilters {
  return {
    actorId: d.actorId || undefined,
    caseId: d.caseId.trim() || undefined,
    action: d.action.trim() || undefined,
    outcome: d.outcome || undefined,
    from: d.fromDate ? new Date(`${d.fromDate}T00:00:00`).toISOString() : undefined,
    to: d.toDate ? new Date(`${d.toDate}T23:59:59.999`).toISOString() : undefined,
  };
}

export function OutcomeChip({ outcome }: { outcome: ComplianceOutcome }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${OUTCOME_STYLE[outcome] ?? 'bg-[var(--color-bg-muted)] text-text-secondary'}`}>
      {outcome}
    </span>
  );
}

function VerifyBanner({ state }: { state: VerifyState }) {
  if (state.status === 'idle' || state.status === 'running') return null;
  if (state.status === 'error') {
    return <p role="alert" className="rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-light)] px-4 py-3 text-sm font-semibold text-[var(--color-danger)]">Verification could not run: {state.message}</p>;
  }
  const { result } = state;
  return result.ok ? (
    <div role="status" className="flex items-center gap-3 rounded-xl border border-[var(--color-success)]/30 bg-[var(--color-success-light)] px-4 py-3 text-[var(--color-success)]">
      <Icon.check className="w-5 h-5 shrink-0" />
      <p className="text-sm font-bold">✓ Chain intact ({result.checked.toLocaleString()} events)</p>
    </div>
  ) : (
    <div role="alert" className="flex items-start gap-3 rounded-xl border-2 border-[var(--color-danger)] bg-[var(--color-danger-light)] px-4 py-3 text-[var(--color-danger)]">
      <Icon.alert className="w-5 h-5 shrink-0 mt-0.5" />
      <div>
        <p className="text-sm font-bold">✗ Tampering detected at seq {result.brokenAtSeq}{result.reason ? ` (${result.reason})` : ''}</p>
        <p className="text-xs mt-0.5 opacity-80">{result.checked.toLocaleString()} events before it verified. Preserve the database as-is and escalate.</p>
      </div>
    </div>
  );
}

function SkeletonRows() {
  return (
    <div className="divide-y divide-[var(--color-border)]" aria-label="Loading events">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex gap-4 px-4 py-3 animate-pulse">
          <div className="h-3 w-28 rounded bg-[var(--color-bg-tertiary)]" />
          <div className="h-3 w-24 rounded bg-[var(--color-bg-tertiary)]" />
          <div className="h-3 flex-1 rounded bg-[var(--color-bg-tertiary)]" />
          <div className="h-3 w-16 rounded bg-[var(--color-bg-tertiary)]" />
        </div>
      ))}
    </div>
  );
}

function EventRow({ event, actorLabel, expanded, onToggle, onSelectCase }: {
  event: ComplianceEvent; actorLabel: string; expanded: boolean; onToggle: () => void; onSelectCase: (id: string) => void;
}) {
  return (
    <>
      <tr className="border-t border-[var(--color-border)] hover:bg-[var(--color-bg-muted)]">
        <td className="px-4 py-2.5 whitespace-nowrap text-xs tabular-nums text-text-secondary">{new Date(event.occurredAt).toLocaleString()}</td>
        <td className="px-4 py-2.5 text-xs">
          <p className="font-semibold text-text-primary">{actorLabel}</p>
          {event.actorRole && <p className="text-[11px] text-text-tertiary">{event.actorRole}</p>}
        </td>
        <td className="px-4 py-2.5 font-mono text-xs text-text-primary break-all">{event.action}</td>
        <td className="px-4 py-2.5"><OutcomeChip outcome={event.outcome} /></td>
        <td className="px-4 py-2.5 text-xs">
          {event.caseId ? (
            <button type="button" onClick={() => onSelectCase(event.caseId!)} className="font-mono text-[var(--color-accent)] hover:underline" title={event.caseId}>
              {event.caseId.slice(0, 8)}…
            </button>
          ) : <span className="text-text-tertiary">—</span>}
        </td>
        <td className="px-4 py-2.5 font-mono text-[11px] text-text-secondary">{event.ip ?? '—'}</td>
        <td className="px-4 py-2.5 text-right">
          <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={`Details for event ${event.seq}`} className="rounded-md px-2 py-1 text-[11px] font-semibold text-text-secondary hover:bg-[var(--color-bg-tertiary)]">
            {expanded ? 'Hide' : 'Details'}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="bg-[var(--color-bg-muted)]">
          <td colSpan={7} className="px-4 py-3">
            <div className="grid gap-2 text-[11px] text-text-secondary md:grid-cols-3">
              <p><span className="font-semibold">Seq</span> <span className="font-mono">#{event.seq}</span></p>
              <p className="md:col-span-2 break-all"><span className="font-semibold">Hash</span> <span className="font-mono">{event.hash}</span></p>
              {event.entityType && <p><span className="font-semibold">Entity</span> {event.entityType}{event.entityId ? ` / ${event.entityId}` : ''}</p>}
              {event.userAgent && <p className="md:col-span-2 truncate" title={event.userAgent}><span className="font-semibold">Agent</span> {event.userAgent}</p>}
            </div>
            <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-[var(--color-bg-secondary)] p-3 font-mono text-[11px] text-text-primary">{JSON.stringify(event.details ?? {}, null, 2)}</pre>
          </td>
        </tr>
      )}
    </>
  );
}

const ComplianceTrailView: React.FC<ComplianceTrailViewProps> = ({ users, onSelectCase }) => {
  const [draft, setDraft] = useState<FilterDraft>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<ComplianceFilters>({});
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<CompliancePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [verify, setVerify] = useState<VerifyState>({ status: 'idle' });
  const [head, setHead] = useState<ChainHead | null>(null);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError(null);
    complianceApi.events({ ...applied, page, limit: PAGE_SIZE })
      .then(res => { if (!stale) setResult(res); })
      .catch(err => { if (!stale) setError(errorMessage(err, 'Could not load the compliance trail')); })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [applied, page, reloadKey]);

  const loadHead = useCallback(() => {
    complianceApi.head().then(res => setHead(res.data)).catch(() => setHead(null));
  }, []);
  useEffect(loadHead, [loadHead]);

  const set = <K extends keyof FilterDraft>(key: K, value: FilterDraft[K]) => setDraft(d => ({ ...d, [key]: value }));

  const applyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    if (draft.caseId.trim() && !UUID.test(draft.caseId.trim())) {
      setFilterError('Case ID must be the full case UUID');
      return;
    }
    if (draft.fromDate && draft.toDate && draft.fromDate > draft.toDate) {
      setFilterError('"From" must be on or before "To"');
      return;
    }
    setFilterError(null);
    setExpanded(null);
    setPage(1);
    setApplied(toFilters(draft));
  };

  const resetFilters = () => {
    setDraft(EMPTY_DRAFT);
    setFilterError(null);
    setPage(1);
    setApplied({});
  };

  const runVerify = async () => {
    setVerify({ status: 'running' });
    try {
      const { data } = await complianceApi.verify();
      setVerify({ status: 'done', result: data });
      loadHead();
    } catch (err) {
      setVerify({ status: 'error', message: errorMessage(err, 'unknown error') });
    }
  };

  const copyHead = async () => {
    if (!head) return;
    try {
      await navigator.clipboard.writeText(`seq ${head.seq} hash ${head.hash}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard unavailable — select the hash and copy it manually');
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await complianceApi.exportCsv(applied);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename ?? `compliance-trail-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorMessage(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const actorLabel = (e: ComplianceEvent) => e.actorName || users.find(u => u.id === e.actorId)?.name || (e.actorId ? 'Unknown user' : 'Anonymous');
  const meta = result?.meta;
  const events = result?.data ?? [];
  const inputCls = 'h-10 w-full rounded-xl px-3 text-sm';

  return (
    <div className="space-y-6 animate-page-enter">
      <header className="relative overflow-hidden rounded-2xl bg-[var(--color-sidebar-bg)] px-6 py-6 text-white shadow-floating">
        <div className="pointer-events-none absolute inset-0 opacity-[0.15] bg-[radial-gradient(circle,rgba(255,255,255,0.5)_1px,transparent_1px)] [background-size:18px_18px]" aria-hidden="true" />
        <div className="relative flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-accent-light)]">Compliance</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Compliance Trail</h1>
            <p className="mt-1 text-sm text-white/60 max-w-xl">Append-only, hash-chained record of every change and every look at debtor data. Any edit, deletion or reordering breaks the chain.</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button type="button" onClick={runVerify} disabled={verify.status === 'running'} className="btn-accent px-4 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50">
              <Icon.sync className={`w-4 h-4 ${verify.status === 'running' ? 'animate-spin' : ''}`} /> {verify.status === 'running' ? 'Verifying…' : 'Verify integrity'}
            </button>
            <button type="button" onClick={exportCsv} disabled={exporting} className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold hover:bg-white/10 disabled:opacity-50">
              <Icon.upload className="w-4 h-4 rotate-180" /> {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </div>
        </div>
        <div className="relative mt-5 rounded-xl bg-white/[0.06] px-4 py-3 flex items-center gap-3 flex-wrap">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">Chain head</p>
          {head ? (
            <>
              <span className="font-mono text-xs">#{head.seq}</span>
              <code className="font-mono text-xs text-white/80 break-all" data-testid="head-hash">{head.hash}</code>
              <button type="button" onClick={copyHead} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-white/10">
                {copied ? <><Icon.check className="w-3.5 h-3.5" /> Copied</> : <><Icon.link className="w-3.5 h-3.5" /> Copy</>}
              </button>
              <p className="w-full text-[11px] text-white/50">Copy this off-system (ticket, email) regularly: deleting the newest events leaves a valid-looking chain, and only a saved head proves they existed.</p>
            </>
          ) : <span className="text-xs text-white/50">unavailable</span>}
        </div>
      </header>

      <VerifyBanner state={verify} />

      <form onSubmit={applyFilters} className="panel p-5 space-y-3" aria-label="Filter events">
        <Eyebrow>Filters</Eyebrow>
        <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
          <div className="space-y-1"><label htmlFor="ct-actor" className="block text-xs font-semibold text-text-secondary">Actor</label>
            <select id="ct-actor" value={draft.actorId} onChange={e => set('actorId', e.target.value)} className={inputCls}>
              <option value="">Anyone</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
            </select>
          </div>
          <div className="space-y-1"><label htmlFor="ct-case" className="block text-xs font-semibold text-text-secondary">Case ID</label>
            <input id="ct-case" value={draft.caseId} onChange={e => set('caseId', e.target.value)} placeholder="case UUID" className={`${inputCls} font-mono`} />
          </div>
          <div className="space-y-1"><label htmlFor="ct-action" className="block text-xs font-semibold text-text-secondary">Action</label>
            <input id="ct-action" value={draft.action} onChange={e => set('action', e.target.value)} placeholder="e.g. case.view" className={`${inputCls} font-mono`} />
          </div>
          <div className="space-y-1"><label htmlFor="ct-outcome" className="block text-xs font-semibold text-text-secondary">Outcome</label>
            <select id="ct-outcome" value={draft.outcome} onChange={e => set('outcome', e.target.value as FilterDraft['outcome'])} className={inputCls}>
              <option value="">Any</option>
              {OUTCOMES.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div className="space-y-1"><label htmlFor="ct-from" className="block text-xs font-semibold text-text-secondary">From</label>
            <input id="ct-from" type="date" value={draft.fromDate} onChange={e => set('fromDate', e.target.value)} className={inputCls} />
          </div>
          <div className="space-y-1"><label htmlFor="ct-to" className="block text-xs font-semibold text-text-secondary">To</label>
            <input id="ct-to" type="date" value={draft.toDate} onChange={e => set('toDate', e.target.value)} className={inputCls} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="submit" className="btn-primary px-4 py-2 text-xs">Apply filters</button>
          <button type="button" onClick={resetFilters} className="btn-secondary px-4 py-2 text-xs">Reset</button>
          {filterError && <p role="alert" className="text-xs font-semibold text-[var(--color-danger)]">{filterError}</p>}
        </div>
      </form>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-light)] px-4 py-3 text-[var(--color-danger)]">
          <Icon.alert className="w-4 h-4 mt-0.5 shrink-0" />
          <p className="text-xs font-semibold flex-1">{error}</p>
          <button type="button" onClick={() => setReloadKey(k => k + 1)} className="text-xs font-semibold underline">Retry</button>
        </div>
      )}

      <section className="panel overflow-hidden">
        {loading && !result ? <SkeletonRows /> : !events.length ? (
          <div className="p-12 text-center">
            <Icon.clock className="w-8 h-8 mx-auto text-text-tertiary" />
            <p className="mt-2 text-sm font-semibold text-text-primary">No events match these filters</p>
            <p className="text-xs text-text-tertiary">Widen the date range or clear the filters.</p>
          </div>
        ) : (
          <div className={`overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
            <table className="w-full text-left">
              <thead className="bg-[var(--color-bg-muted)]">
                <tr className="font-mono text-[10px] uppercase tracking-[0.12em] text-text-tertiary">
                  <th className="px-4 py-2 font-medium">Time</th>
                  <th className="px-4 py-2 font-medium">Actor</th>
                  <th className="px-4 py-2 font-medium">Action</th>
                  <th className="px-4 py-2 font-medium">Outcome</th>
                  <th className="px-4 py-2 font-medium">Case</th>
                  <th className="px-4 py-2 font-medium">IP</th>
                  <th className="px-4 py-2"><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                {events.map(ev => (
                  <EventRow key={ev.id} event={ev} actorLabel={actorLabel(ev)} expanded={expanded === ev.id}
                    onToggle={() => setExpanded(x => (x === ev.id ? null : ev.id))} onSelectCase={onSelectCase} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && meta.total > 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-3 text-xs text-text-secondary">
            <p>Page {meta.page} of {Math.max(1, meta.totalPages)} · {meta.total.toLocaleString()} events</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setPage(p => p - 1)} disabled={page <= 1 || loading} className="btn-secondary px-3 py-1.5 text-xs disabled:opacity-40">Previous</button>
              <button type="button" onClick={() => setPage(p => p + 1)} disabled={page >= meta.totalPages || loading} className="btn-secondary px-3 py-1.5 text-xs disabled:opacity-40">Next</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default ComplianceTrailView;
