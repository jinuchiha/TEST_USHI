import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role, ActionType, CRMStatus, SubStatus } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader, HeaderButton } from '../shared/PageHeader';

// ── 7-day outlook: fixed rules over promises, contact gaps and case age ─────
// Nothing here is a model or a probability. Each rule carries a fixed weight that only
// ranks how much attention a day needs; the weight is never shown as a likelihood.
type ForecastEvent =
  | 'likely_payment'
  | 'broken_ptp'
  | 'no_response'
  | 'escalation_trigger'
  | 'settlement_window'
  | 'aging_milestone'
  | 'auto_recall'
  | 'nothing';

interface DayForecast {
  date: string;
  dayLabel: string;
  events: { type: ForecastEvent; weight: number; description: string }[];
  recommendedActions: string[];
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
}

const daysSince = (iso?: string | null): number => {
  if (!iso) return 0;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
};

const daysUntil = (iso?: string | null): number | null => {
  if (!iso) return null;
  return Math.floor((new Date(iso).getTime() - Date.now()) / 86400000);
};

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const DIRECTION_LABEL: Record<'improving' | 'stable' | 'declining' | 'critical', string> = {
  improving: 'Paying and active',
  stable: 'Steady',
  declining: 'Gone quiet',
  critical: 'Write-off review',
};
/** A day needs attention when a rule about a due or missed promise, a contact gap or an age mark fires. */
const ATTENTION_LABEL: Record<DayForecast['riskLevel'], string> = {
  low: '',
  medium: 'Watch',
  high: 'Needs attention',
  critical: 'Priority',
};
const ATTENTION_TEXT_CLASS: Record<DayForecast['riskLevel'], string> = {
  low: 'text-text-tertiary',
  medium: 'text-[var(--color-warning)]',
  high: 'text-[var(--color-danger)]',
  critical: 'text-[var(--color-danger)]',
};

interface CrystalBallProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

const CrystalBall: React.FC<CrystalBallProps> = ({ cases, currentUser, onSelectCase }) => {
  const [selectedCaseId, setSelectedCaseId] = useState<string>('');
  const [search, setSearch] = useState('');

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const filteredCases = useMemo(() => {
    if (!search) return myCases.slice(0, 200);
    const q = search.toLowerCase();
    return myCases.filter(c =>
      c.debtor.name.toLowerCase().includes(q) ||
      c.loan.accountNumber.toLowerCase().includes(q),
    ).slice(0, 200);
  }, [myCases, search]);

  const selected = cases.find(c => c.id === selectedCaseId);

  // ── Rule triggers for the selected case over the next 7 days ────────────
  const forecast = useMemo<DayForecast[]>(() => {
    if (!selected) return [];

    const days: DayForecast[] = [];
    const history = selected.history || [];
    const sinceContact = daysSince(selected.lastContactDate);
    const caseAge = daysSince(selected.creationDate);
    const ptp = history.filter(a => a.promisedAmount && a.promisedDate).sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    const ptpDayDelta = ptp?.promisedDate ? daysUntil(ptp.promisedDate) : null;
    const recentActions = history.filter(a => daysSince(a.timestamp) <= 30).length;
    const totalPayments = history.filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid).length;

    for (let d = 0; d < 7; d++) {
      const date = new Date();
      date.setDate(date.getDate() + d);
      const iso = date.toISOString().split('T')[0];
      const dayLabel = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

      const events: DayForecast['events'] = [];
      const actions: string[] = [];

      // PTP-related events
      if (ptpDayDelta !== null) {
        if (ptpDayDelta === d) {
          events.push({
            type: 'broken_ptp',
            weight: totalPayments === 0 ? 75 : 50,
            description: `Promise to pay is due: ${ptp?.promisedAmount ? formatCurrency(ptp.promisedAmount, selected.loan.currency) : 'amount on record'}`,
          });
          actions.push('Call early in the day to confirm the promised payment');
        }
        if (ptpDayDelta === d - 1 && d > 0) {
          events.push({
            type: 'broken_ptp',
            weight: 70,
            description: 'Promise to pay was due the day before and is overdue if unpaid',
          });
          actions.push('Follow up on the missed promise');
        }
      }

      // No response decay
      if (sinceContact + d > 30 && d <= 3) {
        events.push({
          type: 'no_response',
          weight: 60 + d * 5,
          description: `${sinceContact + d} days without contact if nothing changes`,
        });
        actions.push('Try an alternate phone, WhatsApp or a family contact');
      }

      // Aging milestones
      if (caseAge + d === 90) {
        events.push({ type: 'aging_milestone', weight: 100, description: 'Case reaches 90 days since creation' });
      }
      if (caseAge + d === 180) {
        events.push({ type: 'aging_milestone', weight: 100, description: 'Case reaches 180 days since creation' });
        actions.push('Review the case for a settlement offer');
      }
      if (caseAge + d === 365) {
        events.push({ type: 'aging_milestone', weight: 100, description: 'Case reaches 365 days since creation' });
        actions.push('Decide between a final settlement offer and a write-off review');
      }

      // Settlement window
      if (caseAge + d > 180 && totalPayments === 0 && d <= 4) {
        events.push({
          type: 'settlement_window',
          weight: 55,
          description: 'Over 180 days old with no payment recorded',
        });
        if (d === 0) actions.push('Consider sending a settlement letter');
      }

      // Auto recall
      if (recentActions === 0 && sinceContact > 14 && d === 0) {
        events.push({ type: 'auto_recall', weight: 100, description: 'No action in the last 30 days and no contact for more than 14 days' });
        actions.push('Log an action today (call, SMS or note)');
      }

      // Escalation trigger
      if (selected.crmStatus === CRMStatus.DISPUTE && caseAge + d > 60) {
        events.push({ type: 'escalation_trigger', weight: 70, description: 'Dispute open on a case older than 60 days' });
        actions.push('Document the dispute and ask the bank for a resolution');
      }

      // Likely payment (if engaged + recent contact)
      if (sinceContact <= 7 && totalPayments > 0 && d >= 1 && d <= 3) {
        events.push({
          type: 'likely_payment',
          weight: 35,
          description: 'Has paid before and was contacted in the last 7 days',
        });
        if (d === 1) actions.push('Make a short follow-up call');
      }

      if (events.length === 0) events.push({ type: 'nothing', weight: 0, description: 'No rule triggers on this day' });

      // Attention level: the highest rule weight that fired on the day
      const maxProb = Math.max(...events.filter(e => e.type !== 'likely_payment' && e.type !== 'nothing').map(e => e.weight), 0);
      const riskLevel: DayForecast['riskLevel'] = maxProb >= 70 ? 'critical' : maxProb >= 50 ? 'high' : maxProb >= 25 ? 'medium' : 'low';

      days.push({ date: iso, dayLabel, events, recommendedActions: actions, riskLevel });
    }
    return days;
  }, [selected]);

  // ── Overall trajectory ──────────────────────────────────────────────────
  const trajectory = useMemo(() => {
    if (!selected) return null;
    const history = selected.history || [];
    const ptp = history.filter(a => a.promisedAmount).sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    const totalPayments = history.filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid).length;
    const recentActivity = history.filter(a => daysSince(a.timestamp) <= 14).length;

    let direction: 'improving' | 'stable' | 'declining' | 'critical';
    let summary: string;

    if (totalPayments > 0 && recentActivity > 0) {
      direction = 'improving';
      summary = 'Payment on record and activity in the last 14 days.';
    } else if (recentActivity > 0 && ptp) {
      direction = 'stable';
      summary = 'Activity in the last 14 days and a promise to pay on file. Check that it is kept.';
    } else if (daysSince(selected.lastContactDate) > 30) {
      direction = 'declining';
      summary = 'No contact for more than 30 days. Try other channels this week.';
    } else if (selected.cyber === 'Yes' || selected.subStatus === SubStatus.DC_DEATH_CERTIFICATE) {
      direction = 'critical';
      summary = 'Cyber flag or death certificate on file. Document the case for write-off review.';
    } else {
      direction = 'stable';
      summary = 'None of the other rules apply. Continue the standard follow-up.';
    }

    return { direction, summary };
  }, [selected]);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Cases"
        title="Seven-day case outlook"
        meta="Rule-based triggers from promises to pay, contact gaps and case age. Dates come from the case record. This is not a prediction model."
      />

      <div className="grid flex-1 grid-cols-1 gap-4 pt-5 lg:grid-cols-4">
        <section className={`${PANEL_CLASS} flex max-h-[calc(100vh-220px)] flex-col overflow-hidden`} aria-label="Cases">
          <div className="border-b border-[var(--color-border)] p-3">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name or account"
              aria-label="Search cases"
              className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 text-[13px] text-text-primary placeholder:text-text-tertiary"
            />
          </div>
          <div className="flex-1 divide-y divide-[var(--color-border)] overflow-y-auto">
            {filteredCases.length === 0 && (
              <p className="p-4 text-[13px] text-text-secondary">No cases match.</p>
            )}
            {filteredCases.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCaseId(c.id)}
                aria-pressed={selectedCaseId === c.id}
                className={`w-full border-l-2 p-3 text-left hover:bg-[var(--color-bg-tertiary)] ${selectedCaseId === c.id ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]' : 'border-transparent'}`}
              >
                <p className="truncate text-[13px] font-medium text-text-primary">{c.debtor.name}</p>
                <p className="truncate text-[12px] text-text-tertiary">{c.loan.bank} · <span className="font-mono">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</span></p>
              </button>
            ))}
          </div>
        </section>

        <div className="space-y-4 lg:col-span-3">
          {!selected || !trajectory ? (
            <div className={`${PANEL_CLASS} p-6`}>
              <p className="text-[13px] text-text-secondary">Pick a case to see its next seven days.</p>
            </div>
          ) : (
            <>
              <section className={`${PANEL_CLASS} p-4`} aria-label="Case reading">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] text-text-tertiary">Rule-based reading</p>
                    <p className="mt-0.5 text-[15px] font-medium text-text-primary">{DIRECTION_LABEL[trajectory.direction]}</p>
                    <p className="mt-0.5 text-[12px] text-text-tertiary">{selected.debtor.name} · {selected.loan.bank}</p>
                  </div>
                  <HeaderButton onClick={() => onSelectCase(selected.id)}>Open case</HeaderButton>
                </div>
                <p className="mt-3 text-[13px] leading-relaxed text-text-secondary">{trajectory.summary}</p>
              </section>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {forecast.map(day => (
                  <section key={day.date} className={`${PANEL_CLASS} p-3`} aria-label={day.dayLabel}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-[13px] font-medium text-text-primary">{day.dayLabel}</h2>
                      {day.riskLevel !== 'low' && (
                        <span className={`text-[12px] ${ATTENTION_TEXT_CLASS[day.riskLevel]}`}>{ATTENTION_LABEL[day.riskLevel]}</span>
                      )}
                    </div>
                    <ul className="mt-2 space-y-1.5">
                      {day.events.map((e, i) => (
                        <li key={i} className={`text-[12px] leading-snug ${e.type === 'nothing' ? 'text-text-tertiary' : 'text-text-secondary'}`}>{e.description}</li>
                      ))}
                    </ul>
                    {day.recommendedActions.length > 0 && (
                      <div className="mt-2 border-t border-[var(--color-border)] pt-2">
                        <p className="text-[11px] text-text-tertiary">Suggested</p>
                        <ul className="mt-0.5 space-y-0.5">
                          {day.recommendedActions.map((a, i) => (
                            <li key={i} className="text-[12px] text-text-primary">{a}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default CrystalBall;
