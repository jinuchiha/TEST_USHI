import React, { useCallback, useEffect, useState } from 'react';
import { Role, type User } from '../../types';
import { reconciliationApi, type BankStatement, type LineStatus, type StatementDetail, type StatementLine, type StatementSummary } from '../../src/api';
import { Icon, Eyebrow, formatAmount } from '../import/importUi';
import { ConfirmDialog, LineRow, MissingPayments, SummaryStrip, money } from './ReconciliationParts';

interface ReconciliationViewProps {
  currentUser: User;
  /** Called after payments were verified, so the app can reload loan balances. */
  onBalancesChanged?: () => void;
}

type StatementListItem = BankStatement & { summary: StatementSummary };
type Banner = { tone: 'error' | 'info'; text: string } | null;
type Filter = 'all' | LineStatus;

const VIEW_ROLES = [Role.FINANCE, Role.ADMIN, Role.MANAGER, Role.CEO];
const MAPPING_FIELDS: { key: string; label: string }[] = [
  { key: 'date', label: 'Date' },
  { key: 'credit', label: 'Credit' },
  { key: 'amount', label: 'Amount' },
  { key: 'reference', label: 'Reference' },
  { key: 'description', label: 'Description' },
  { key: 'accountRef', label: 'Account no.' },
];
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'auto_matched', label: 'Auto-matched' },
  { key: 'suggested', label: 'Suggested' },
  { key: 'unmatched', label: 'Unmatched' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'ignored', label: 'Ignored' },
];

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message) || fallback;
const statementCurrency = (d: StatementDetail) => d.lines.find(l => l.currency)?.currency ?? 'AED';

const ReconciliationView: React.FC<ReconciliationViewProps> = ({ currentUser, onBalancesChanged }) => {
  const [statements, setStatements] = useState<StatementListItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [detail, setDetail] = useState<StatementDetail | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [uploading, setUploading] = useState(false);
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [askConfirmAll, setAskConfirmAll] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const canView = VIEW_ROLES.includes(currentUser.role);
  const canConfirm = currentUser.role === Role.FINANCE;

  const loadStatements = useCallback(async () => {
    try {
      setStatements((await reconciliationApi.list()).data);
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not load statements') });
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (canView) loadStatements();
  }, [canView, loadStatements]);

  if (!canView) {
    return (
      <div className="panel p-12 text-center">
        <p className="text-text-secondary">Only Finance / Manager / Admin / CEO can reconcile payments.</p>
      </div>
    );
  }

  const fail = (err: unknown, fallback: string) => setBanner({ tone: 'error', text: errorMessage(err, fallback) });

  const openStatement = async (id: string) => {
    setBanner(null);
    try {
      setDetail((await reconciliationApi.get(id)).data);
      setFilter('all');
    } catch (err) {
      fail(err, 'Could not open the statement');
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setBanner({ tone: 'error', text: 'Upload the statement as .csv. In Excel use Save As → CSV UTF-8.' });
      return;
    }
    setBanner(null);
    setUploading(true);
    try {
      const cleanMapping = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]));
      const { data } = await reconciliationApi.upload(file, cleanMapping);
      setDetail(data);
      setFilter('all');
      setBanner({ tone: 'info', text: `${file.name}: ${data.summary.lines} credit lines, ${data.summary.autoMatched} auto-matched, ${data.summary.suggested} suggested. Nothing is verified until you confirm.` });
      loadStatements();
    } catch (err) {
      fail(err, 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const replaceLine = (line: StatementLine) => {
    setDetail(d => (d ? { ...d, lines: d.lines.map(l => (l.id === line.id ? line : l)) } : d));
  };

  /** Refresh counts and the missing-payments list from the server after a change. */
  const refreshDetail = async (id: string) => {
    try {
      setDetail((await reconciliationApi.get(id)).data);
    } catch {
      // the per-line state is already updated locally; the next open refreshes the summary
    }
  };

  const handleConfirm = async (line: StatementLine, actionId: string) => {
    setBanner(null);
    setBusyLineId(line.id);
    try {
      const { data } = await reconciliationApi.confirmLine(line.id, actionId);
      replaceLine(data.line);
      setBanner({ tone: 'info', text: `Line ${line.lineNo} confirmed. Payment verified${data.loanBalance !== null ? `; loan balance now ${formatAmount(data.loanBalance)}` : ''}.` });
      onBalancesChanged?.();
      await refreshDetail(line.statementId);
    } catch (err) {
      fail(err, 'Could not confirm the line');
    } finally {
      setBusyLineId(null);
    }
  };

  const handleIgnore = async (line: StatementLine) => {
    setBanner(null);
    setBusyLineId(line.id);
    try {
      replaceLine((await reconciliationApi.ignoreLine(line.id)).data);
      await refreshDetail(line.statementId);
    } catch (err) {
      fail(err, 'Could not ignore the line');
    } finally {
      setBusyLineId(null);
    }
  };

  const handleConfirmAll = async () => {
    if (!detail) return;
    setConfirmingAll(true);
    try {
      const { data } = await reconciliationApi.confirmAutoMatched(detail.statement.id);
      setDetail(data.detail);
      setAskConfirmAll(false);
      const failedText = data.failed.length ? ` ${data.failed.length} failed: ${data.failed.map(f => `line ${f.lineNo} (${f.error})`).join('; ')}.` : '';
      setBanner({ tone: data.failed.length ? 'error' : 'info', text: `${data.confirmed} payments verified (${money(data.confirmedAmount, statementCurrency(detail))}).${failedText}` });
      if (data.confirmed) onBalancesChanged?.();
      loadStatements();
    } catch (err) {
      setAskConfirmAll(false);
      fail(err, 'Could not confirm the auto-matched lines');
    } finally {
      setConfirmingAll(false);
    }
  };

  const currency = detail ? statementCurrency(detail) : 'AED';
  const visibleLines = detail ? detail.lines.filter(l => filter === 'all' || l.matchStatus === filter) : [];
  const pendingAuto = detail?.summary.autoMatched ?? 0;

  return (
    <div className="space-y-6 animate-page-enter">
      <header className="relative overflow-hidden rounded-2xl bg-[var(--color-sidebar-bg)] px-6 py-6 text-white shadow-floating">
        <div className="pointer-events-none absolute inset-0 opacity-[0.15] bg-[radial-gradient(circle,rgba(255,255,255,0.5)_1px,transparent_1px)] [background-size:18px_18px]" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[var(--color-accent)] opacity-25 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-accent-light)]">Finance operations</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Payment Reconciliation</h1>
            <p className="mt-1 text-sm text-white/60 max-w-xl">
              Upload the collection account statement. Credits are matched to payments officers logged; a loan balance only drops when Finance confirms.
            </p>
          </div>
          {detail && (
            <button onClick={() => { setDetail(null); setBanner(null); }} className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold hover:bg-white/10">
              <Icon.arrowLeft className="w-4 h-4" /> All statements
            </button>
          )}
        </div>
      </header>

      {banner && (
        <div role={banner.tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${banner.tone === 'error' ? 'border-[var(--color-danger)]/30 bg-[var(--color-danger-light)] text-[var(--color-danger)]' : 'border-[var(--color-info)]/30 bg-[var(--color-info-light)] text-[var(--color-info)]'}`}>
          {banner.tone === 'error' ? <Icon.alert className="w-4 h-4 mt-0.5 shrink-0" /> : <Icon.check className="w-4 h-4 mt-0.5 shrink-0" />}
          <p className="text-xs font-semibold flex-1">{banner.text}</p>
          <button onClick={() => setBanner(null)} aria-label="Dismiss" className="opacity-70 hover:opacity-100"><Icon.x className="w-4 h-4" /></button>
        </div>
      )}

      {!detail && (
        <>
          <section className="panel p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Icon.upload className="w-4 h-4 text-[var(--color-accent)]" />
              <h2 className="text-sm font-bold text-text-primary">Upload a bank statement</h2>
            </div>
            <label className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--color-border-strong)] px-6 py-8 text-center cursor-pointer hover:border-[var(--color-accent)] ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
              <Icon.sheet className="w-6 h-6 text-text-tertiary" />
              <span className="text-sm font-semibold text-text-primary">{uploading ? 'Matching…' : 'Choose statement CSV'}</span>
              <span className="text-[11px] text-text-tertiary">Date, Credit (or Amount), Reference / Narration, optional Account no. · up to 20 MB</span>
              <input type="file" accept=".csv,.txt" className="sr-only" aria-label="Bank statement CSV" onChange={handleFile} disabled={uploading} />
            </label>
            <details className="text-xs">
              <summary className="cursor-pointer font-semibold text-text-secondary">Column names (only if auto-detect misses them)</summary>
              <div className="mt-3 grid grid-cols-2 md:grid-cols-3 gap-2">
                {MAPPING_FIELDS.map(f => (
                  <label key={f.key} className="flex flex-col gap-1">
                    <Eyebrow>{f.label}</Eyebrow>
                    <input
                      value={mapping[f.key] ?? ''}
                      onChange={e => setMapping(m => ({ ...m, [f.key]: e.target.value }))}
                      placeholder="header in the file"
                      aria-label={`${f.label} column`}
                      className="h-9 rounded-lg px-2 text-xs"
                    />
                  </label>
                ))}
              </div>
            </details>
          </section>

          <section className="panel p-5">
            <h2 className="text-sm font-bold text-text-primary mb-3">Statements</h2>
            {!loaded ? (
              <p className="text-xs text-text-tertiary">Loading…</p>
            ) : !statements.length ? (
              <p className="text-xs text-text-tertiary">No statements uploaded yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--color-border)]">
                {statements.map(s => (
                  <li key={s.id}>
                    <button type="button" onClick={() => openStatement(s.id)} className="w-full flex items-center justify-between gap-4 py-3 text-left hover:bg-[var(--color-bg-muted)] rounded-lg px-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-text-primary truncate">{s.fileName}</p>
                        <p className="text-[11px] text-text-tertiary">
                          {s.periodFrom ?? '?'} → {s.periodTo ?? '?'} · {s.summary.lines} lines · uploaded by {s.uploadedByName ?? 'unknown'} {new Date(s.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-semibold whitespace-nowrap">
                        {s.summary.autoMatched > 0 && <span className="text-[var(--color-info)]">{s.summary.autoMatched} to confirm</span>}
                        {s.summary.suggested > 0 && <span className="text-[var(--color-warning)]">{s.summary.suggested} suggested</span>}
                        {s.summary.unmatched > 0 && <span className="text-[var(--color-danger)]">{s.summary.unmatched} unmatched</span>}
                        <span className="text-[var(--color-success)]">{s.summary.confirmed} confirmed</span>
                        <span className="tabular-nums text-text-primary">{formatAmount(s.creditTotal)}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {detail && (
        <>
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <Eyebrow>Statement</Eyebrow>
              <h2 className="text-lg font-bold text-text-primary">{detail.statement.fileName}</h2>
              <p className="text-[11px] text-text-tertiary">
                {detail.statement.periodFrom ?? '?'} → {detail.statement.periodTo ?? '?'} · {detail.statement.skippedRows} debit/blank rows skipped
              </p>
            </div>
            {canConfirm && pendingAuto > 0 && (
              <button onClick={() => setAskConfirmAll(true)} className="btn-accent px-4 py-2 text-xs inline-flex items-center gap-2">
                <Icon.check className="w-4 h-4" /> Confirm all auto-matched ({pendingAuto}, {money(detail.summary.autoMatchedAmount, currency)})
              </button>
            )}
          </div>

          <SummaryStrip summary={detail.summary} missingCount={detail.missingPayments.length} missingAmount={detail.missingAmount} currency={currency} />

          {!canConfirm && (
            <p className="text-xs text-text-tertiary">Read-only: only Finance can confirm lines, because confirming verifies the payment and reduces the loan balance.</p>
          )}

          <section className="panel p-0 overflow-hidden">
            <div className="flex flex-wrap gap-1 border-b border-[var(--color-border)] px-3 py-2" role="group" aria-label="Filter lines">
              {FILTERS.map(f => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={filter === f.key}
                  onClick={() => setFilter(f.key)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold ${filter === f.key ? 'bg-[var(--color-accent)] text-white' : 'text-text-secondary hover:bg-[var(--color-bg-muted)]'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wider text-text-tertiary">
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Reference</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Match</th>
                    <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleLines.map(line => (
                    <LineRow
                      key={`${line.id}:${line.matchStatus}`}
                      line={line}
                      currency={currency}
                      canConfirm={canConfirm}
                      busy={busyLineId === line.id || confirmingAll}
                      onConfirm={handleConfirm}
                      onIgnore={handleIgnore}
                    />
                  ))}
                </tbody>
              </table>
              {!visibleLines.length && <p className="px-4 py-6 text-xs text-text-tertiary">No lines with this status.</p>}
            </div>
          </section>

          <section className="panel p-5">
            <h2 className="text-sm font-bold text-text-primary">Logged payments missing from this statement</h2>
            <p className="text-[11px] text-text-tertiary mb-3">Unverified payments officers logged between {detail.statement.periodFrom ?? '?'} and {detail.statement.periodTo ?? '?'} that no line accounts for.</p>
            <MissingPayments payments={detail.missingPayments} currency={currency} />
          </section>
        </>
      )}

      {askConfirmAll && detail && (
        <ConfirmDialog
          title={`Verify ${pendingAuto} auto-matched payments?`}
          body={<>Each payment is verified and its loan balance reduced by the logged amount ({money(detail.summary.autoMatchedAmount, currency)} in total). Every confirmation is recorded in the compliance trail.</>}
          confirmLabel={`Confirm ${pendingAuto}`}
          busy={confirmingAll}
          onConfirm={handleConfirmAll}
          onCancel={() => setAskConfirmAll(false)}
        />
      )}
    </div>
  );
};

export default ReconciliationView;
