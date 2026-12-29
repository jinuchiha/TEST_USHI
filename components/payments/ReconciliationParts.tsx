import React, { useEffect, useRef, useState } from 'react';
import type { LineCandidate, LineStatus, MissingPayment, StatementLine, StatementSummary } from '../../src/api';
import { Icon, formatAmount } from '../import/importUi';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

/** Presentational pieces of the Payment Reconciliation view. */

/** Colour only where the line still needs someone: suggested (check it) and unmatched (no payment found). */
const STATUS_STYLE: Record<LineStatus, { label: string; cls: string }> = {
  auto_matched: { label: 'Auto-matched', cls: 'text-text-secondary' },
  suggested: { label: 'Suggested', cls: 'text-[var(--color-warning)]' },
  unmatched: { label: 'Unmatched', cls: 'text-[var(--color-danger)]' },
  confirmed: { label: 'Confirmed', cls: 'text-[var(--color-success)]' },
  ignored: { label: 'Ignored', cls: 'text-text-tertiary' },
};

export function StatusChip({ status }: { status: LineStatus }) {
  const s = STATUS_STYLE[status];
  return <span className={`whitespace-nowrap text-[12px] font-medium ${s.cls}`}>{s.label}</span>;
}

export const money = (n: number, currency = 'AED') => `${currency} ${formatAmount(n)}`;

export function SummaryStrip({ summary, missingCount, missingAmount, currency }: {
  summary: StatementSummary; missingCount: number; missingAmount: number; currency: string;
}) {
  return (
    <section aria-label="Statement summary" className={`${KPI_GRID_CLASS} grid-cols-2 md:grid-cols-3 xl:grid-cols-6`}>
      <KpiCell label="Lines" value={summary.lines} sub={money(summary.totalAmount, currency)} />
      <KpiCell label="Auto-matched" value={summary.autoMatched} sub={`${money(summary.autoMatchedAmount, currency)} · awaiting confirm`} />
      <KpiCell label="Suggested" value={summary.suggested} sub={money(summary.suggestedAmount, currency)} tone={summary.suggested > 0 ? 'warn' : undefined} />
      <KpiCell label="Unmatched" value={summary.unmatched} sub={money(summary.unmatchedAmount, currency)} tone={summary.unmatched > 0 ? 'bad' : undefined} />
      <KpiCell label="Confirmed" value={summary.confirmed} sub={`${money(summary.confirmedAmount, currency)} verified`} />
      <KpiCell label="Logged, not in statement" value={missingCount} sub={money(missingAmount, currency)} tone={missingCount > 0 ? 'warn' : undefined} />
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
      <td className="px-3 py-3 font-mono text-[12px] text-text-tertiary">{line.lineNo}</td>
      <td className="px-3 py-3 text-[13px] text-text-secondary whitespace-nowrap">{line.txnDate ?? '—'}</td>
      <td className="px-3 py-3 text-[13px] font-mono text-text-primary whitespace-nowrap text-right">{money(line.amount, lineCurrency)}</td>
      <td className="px-3 py-3 text-[13px] max-w-[22rem]">
        <p className="text-text-primary break-words">{line.reference || <span className="text-text-tertiary">no reference</span>}</p>
        {line.accountRef && <p className="font-mono text-[12px] text-text-tertiary mt-0.5">A/C {line.accountRef}</p>}
      </td>
      <td className="px-3 py-3"><StatusChip status={line.matchStatus} /></td>
      <td className="px-3 py-3 text-[13px] max-w-[26rem]">
        {matched && <p className="font-medium text-text-primary"><CandidateLabel c={matched} currency={lineCurrency} /></p>}
        {line.matchStatus === 'suggested' && candidates.length > 0 && (
          <label className="block">
            <span className="sr-only">Candidate payment for line {line.lineNo}</span>
            <select value={picked} onChange={e => setPicked(e.target.value)} disabled={!canConfirm || busy} className="w-full h-9 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none">
              {candidates.map(c => (
                <option key={c.actionId} value={c.actionId}>
                  {`${c.debtorName ?? 'Unknown'} · ${c.accountNumber ?? '—'} · ${money(c.amount, lineCurrency)} · score ${c.score}`}
                </option>
              ))}
            </select>
          </label>
        )}
        {line.matchReason && <p className="mt-1 text-[12px] text-text-tertiary">{line.matchReason}</p>}
      </td>
      <td className="px-3 py-3 whitespace-nowrap text-right">
        {open && (
          <div className="inline-flex gap-2">
            {canConfirm && (line.matchStatus === 'auto_matched' || (line.matchStatus === 'suggested' && picked)) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onConfirm(line, line.matchStatus === 'auto_matched' ? line.matchedActionId! : picked)}
                className="inline-flex h-8 items-center gap-1 rounded-md bg-[var(--color-action)] px-3 text-[12px] font-medium text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={`Confirm line ${line.lineNo}`}
              >
                <Icon.check className="w-3.5 h-3.5" /> Confirm
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => onIgnore(line)} className="h-8 rounded-md border border-[var(--color-border-strong)] px-3 text-[12px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] disabled:cursor-not-allowed disabled:opacity-50" aria-label={`Ignore line ${line.lineNo}`}>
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
    return <p className="text-[13px] text-text-tertiary">Every payment logged in this period appears in the statement.</p>;
  }
  return (
    <ul className="divide-y divide-[var(--color-border)]">
      {payments.map(p => (
        <li key={p.actionId} className="flex items-center justify-between gap-3 py-2 text-[13px]">
          <div className="min-w-0">
            <p className="font-medium text-text-primary truncate">{p.debtorName ?? 'Unknown debtor'} <span className="font-mono font-normal text-text-tertiary">{p.accountNumber ?? ''}</span></p>
            <p className="text-[12px] text-text-tertiary">
              Logged {new Date(p.loggedAt).toLocaleDateString()}{p.attributionDate ? ` · paid ${p.attributionDate}` : ''}
              {p.suggestedOnLine !== null && ` · suggested on line ${p.suggestedOnLine}`}
            </p>
          </div>
          <span className="font-mono text-text-primary whitespace-nowrap">{money(p.amount, p.currency ?? currency)}</span>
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--color-scrim)] p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="recon-dialog-title" className="max-w-md w-full space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-6">
        <div className="flex items-start gap-3">
          <Icon.alert className="w-5 h-5 text-[var(--color-warning)] mt-0.5 shrink-0" />
          <div>
            <h2 id="recon-dialog-title" className="text-[15px] font-semibold text-text-primary">{title}</h2>
            <div className="mt-1 text-[13px] text-text-secondary">{body}</div>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy} className="h-9 rounded-md border border-[var(--color-border-strong)] px-4 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:opacity-50">Cancel</button>
          <button type="button" onClick={onConfirm} disabled={busy} className="h-9 rounded-md bg-[var(--color-action)] px-4 text-[13px] font-medium text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)] disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Confirming…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
