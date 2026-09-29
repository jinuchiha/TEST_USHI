import React, { useEffect, useRef, useState } from 'react';
import type { LineCandidate, LineStatus, MissingPayment, StatementLine, StatementSummary } from '../../src/api';
import { Icon, Eyebrow, formatAmount } from '../import/importUi';

/** Presentational pieces of the Payment Reconciliation view. */

const STATUS_STYLE: Record<LineStatus, { label: string; cls: string }> = {
  auto_matched: { label: 'Auto-matched', cls: 'bg-[var(--color-info-light)] text-[var(--color-info)] border-[var(--color-info)]/30' },
  suggested: { label: 'Suggested', cls: 'bg-[var(--color-warning-light)] text-[var(--color-warning)] border-[var(--color-warning)]/30' },
  unmatched: { label: 'Unmatched', cls: 'bg-[var(--color-danger-light)] text-[var(--color-danger)] border-[var(--color-danger)]/30' },
  confirmed: { label: 'Confirmed', cls: 'bg-[var(--color-success-light)] text-[var(--color-success)] border-[var(--color-success)]/30' },
  ignored: { label: 'Ignored', cls: 'bg-[var(--color-bg-muted)] text-text-tertiary border-[var(--color-border)]' },
};

export function StatusChip({ status }: { status: LineStatus }) {
  const s = STATUS_STYLE[status];
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${s.cls}`}>{s.label}</span>;
}

export const money = (n: number, currency = 'AED') => `${currency} ${formatAmount(n)}`;

function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-4 py-3">
      <Eyebrow>{label}</Eyebrow>
      <p className={`mt-1 text-xl font-bold tabular-nums leading-none ${tone ?? 'text-text-primary'}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-text-tertiary truncate">{hint}</p>}
    </div>
  );
}

export function SummaryStrip({ summary, missingCount, missingAmount, currency }: {
  summary: StatementSummary; missingCount: number; missingAmount: number; currency: string;
}) {
  return (
    <section aria-label="Statement summary" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      <Stat label="Lines" value={summary.lines} hint={money(summary.totalAmount, currency)} />
      <Stat label="Auto-matched" value={summary.autoMatched} hint={`${money(summary.autoMatchedAmount, currency)} · awaiting confirm`} tone="text-[var(--color-info)]" />
      <Stat label="Suggested" value={summary.suggested} hint={money(summary.suggestedAmount, currency)} tone="text-[var(--color-warning)]" />
      <Stat label="Unmatched" value={summary.unmatched} hint={money(summary.unmatchedAmount, currency)} tone="text-[var(--color-danger)]" />
      <Stat label="Confirmed" value={summary.confirmed} hint={`${money(summary.confirmedAmount, currency)} verified`} tone="text-[var(--color-success)]" />
      <Stat label="Logged, not in statement" value={missingCount} hint={money(missingAmount, currency)} />
    </section>
  );
}

function CandidateLabel({ c, currency }: { c: LineCandidate; currency: string }) {
  return (
    <>
      {c.debtorName ?? 'Unknown debtor'} · {c.accountNumber ?? 'no account'} · {money(c.amount, currency)} · score {c.score}
    </>
  );
}

interface LineRowProps {
  line: StatementLine;
  currency: string;
  canConfirm: boolean;
  busy: boolean;
  onConfirm: (line: StatementLine, actionId: string) => void;
  onIgnore: (line: StatementLine) => void;
}

export function LineRow({ line, currency, canConfirm, busy, onConfirm, onIgnore }: LineRowProps) {
  const candidates = line.candidates ?? [];
  const [picked, setPicked] = useState(line.matchedActionId ?? candidates[0]?.actionId ?? '');
  const matched = candidates.find(c => c.actionId === line.matchedActionId);
  const open = line.matchStatus !== 'confirmed' && line.matchStatus !== 'ignored';
  const lineCurrency = line.currency ?? currency;

  return (
    <tr className="border-t border-[var(--color-border)] align-top">
      <td className="px-3 py-3 font-mono text-[11px] text-text-tertiary">{line.lineNo}</td>
      <td className="px-3 py-3 text-xs whitespace-nowrap">{line.txnDate ?? '—'}</td>
      <td className="px-3 py-3 text-xs font-semibold tabular-nums whitespace-nowrap text-right">{money(line.amount, lineCurrency)}</td>
      <td className="px-3 py-3 text-xs max-w-[22rem]">
        <p className="text-text-primary break-words">{line.reference || <span className="text-text-tertiary">no reference</span>}</p>
        {line.accountRef && <p className="font-mono text-[10px] text-text-tertiary mt-0.5">A/C {line.accountRef}</p>}
      </td>
      <td className="px-3 py-3"><StatusChip status={line.matchStatus} /></td>
      <td className="px-3 py-3 text-xs max-w-[26rem]">
        {matched && <p className="font-semibold text-text-primary"><CandidateLabel c={matched} currency={lineCurrency} /></p>}
        {line.matchStatus === 'suggested' && candidates.length > 0 && (
          <label className="block">
            <span className="sr-only">Candidate payment for line {line.lineNo}</span>
            <select value={picked} onChange={e => setPicked(e.target.value)} disabled={!canConfirm || busy} className="w-full h-9 rounded-lg text-xs">
              {candidates.map(c => (
                <option key={c.actionId} value={c.actionId}>
                  {`${c.debtorName ?? 'Unknown'} · ${c.accountNumber ?? '—'} · ${money(c.amount, lineCurrency)} · score ${c.score}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {line.matchReason && <p className="mt-1 text-[11px] text-text-tertiary">{line.matchReason}</p>}
      </td>
      <td className="px-3 py-3 whitespace-nowrap text-right">
        {open && (
          <div className="inline-flex gap-2">
            {canConfirm && (line.matchStatus === 'auto_matched' || (line.matchStatus === 'suggested' && picked)) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onConfirm(line, line.matchStatus === 'auto_matched' ? line.matchedActionId! : picked)}
                className="btn-primary text-xs px-3 py-1.5 inline-flex items-center gap-1 disabled:opacity-50"
                aria-label={`Confirm line ${line.lineNo}`}
              >
                <Icon.check className="w-3.5 h-3.5" /> Confirm
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => onIgnore(line)} className="btn-secondary text-xs px-3 py-1.5 disabled:opacity-50" aria-label={`Ignore line ${line.lineNo}`}>
              Ignore
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

export function MissingPayments({ payments, currency }: { payments: MissingPayment[]; currency: string }) {
  if (!payments.length) {
    return <p className="text-xs text-text-tertiary">Every payment logged in this period appears in the statement.</p>;
  }
  return (
    <ul className="divide-y divide-[var(--color-border)]">
      {payments.map(p => (
        <li key={p.actionId} className="flex items-center justify-between gap-3 py-2 text-xs">
          <div className="min-w-0">
            <p className="font-semibold text-text-primary truncate">{p.debtorName ?? 'Unknown debtor'} <span className="font-mono font-normal text-text-tertiary">{p.accountNumber ?? ''}</span></p>
            <p className="text-[11px] text-text-tertiary">
              Logged {new Date(p.loggedAt).toLocaleDateString()}{p.attributionDate ? ` · paid ${p.attributionDate}` : ''}
              {p.suggestedOnLine !== null && ` · suggested on line ${p.suggestedOnLine}`}
            </p>
          </div>
          <span className="font-semibold tabular-nums whitespace-nowrap">{money(p.amount, p.currency ?? currency)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Blocking confirmation for money-moving bulk actions. */
export function ConfirmDialog({ title, body, confirmLabel, busy, onConfirm, onCancel }: {
  title: string; body: React.ReactNode; confirmLabel: string; busy: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="recon-dialog-title" className="panel max-w-md w-full p-6 space-y-4" style={{ background: 'var(--glass-bg)' }}>
        <div className="flex items-start gap-3">
          <Icon.alert className="w-5 h-5 text-[var(--color-warning)] mt-0.5 shrink-0" />
          <div>
            <h2 id="recon-dialog-title" className="text-base font-bold text-text-primary">{title}</h2>
            <div className="mt-1 text-sm text-text-secondary">{body}</div>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={onConfirm} disabled={busy} className="btn-accent px-4 py-2 text-sm disabled:opacity-50">{busy ? 'Confirming…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
