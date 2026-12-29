import React, { useMemo, useState } from 'react';
import { EnrichedCase, User, Role, ActionType, CRMStatus } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KPI_GRID_CLASS } from '../shared/KpiCell';

// Daily focus: a rule-based worklist. Each case is matched against fixed rules (promise due,
// callback due, days since contact, case age) in priority order. No model or prediction is involved.

type FocusReason =
  | 'ptp_today'
  | 'ptp_overdue'
  | 'ptp_at_risk'         // due in 1-2 days, last contact > 5 days
  | 'callback_today'      // explicit callback scheduled
  | 'callback_overdue'    // missed callback
  | 'fresh_high_value'    // new case, high balance, never contacted
  | 'reachable'           // known good contact + been silent
  | 'silent_alert'        // 14+ days no contact, was responsive earlier
  | 'aged_settlement'     // 180+ day case eligible for settlement push
  | 'just_engaged';       // recent positive contact, follow up

interface FocusItem {
  case: EnrichedCase;
  reason: FocusReason;
  priority: number;       // higher = act first
  badge: string;
  description: string;
  suggestedAction: string;
}

const daysSince = (iso?: string | null): number => {
  if (!iso) return 9999;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 9999;
  return Math.floor((Date.now() - t) / 86400000);
};

const daysUntil = (iso?: string | null): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((t - Date.now()) / 86400000);
};

function buildFocus(c: EnrichedCase): FocusItem | null {
  // Skip closed cases
  if ([CRMStatus.CLOSED, CRMStatus.WITHDRAWN, CRMStatus.WDS, CRMStatus.EXPIRE].includes(c.crmStatus)) return null;
  if (c.cyber === 'Yes') return null; // skip cyber flagged

  const history = c.history || [];
  const sinceContact = daysSince(c.lastContactDate);
  const ptp = history.filter(a => a.promisedAmount && a.promisedDate).sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
  const ptpDue = ptp?.promisedDate ? daysUntil(ptp.promisedDate) : null;

  // Has PTP been paid?
  const ptpPaid = ptp ? history.some(h =>
    h.type === ActionType.PAYMENT_RECEIVED &&
    h.amountPaid &&
    new Date(h.timestamp).getTime() >= new Date(ptp.timestamp).getTime()
  ) : false;

  // Callbacks
  const callbacks = history.filter(a => a.nextFollowUp);
  const lastCallback = callbacks.sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
  const callbackDue = lastCallback?.nextFollowUp ? daysUntil(lastCallback.nextFollowUp) : null;

  const totalPayments = history.filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid).length;
  const caseAge = daysSince(c.creationDate);

  // ── Priority: PTP today (act NOW) ────────────────────────────────
  if (ptp && !ptpPaid && ptpDue === 0) {
    return {
      case: c, reason: 'ptp_today', priority: 100,
      badge: 'Promise due today',
      description: `${formatCurrency(ptp.promisedAmount!, c.loan.currency)} promised today`,
      suggestedAction: 'Call to confirm the payment and ask for the bank reference number.',
    };
  }

  // ── PTP overdue ──────────────────────────────────────────────────
  if (ptp && !ptpPaid && ptpDue !== null && ptpDue < 0) {
    return {
      case: c, reason: 'ptp_overdue', priority: 95,
      badge: 'Promise overdue',
      description: `Promise to pay missed ${Math.abs(ptpDue)}d ago, no payment logged since`,
      suggestedAction: 'Call about the missed promise and agree a new dated commitment, or escalate.',
    };
  }

  // ── Callback today ───────────────────────────────────────────────
  if (lastCallback && callbackDue === 0) {
    return {
      case: c, reason: 'callback_today', priority: 90,
      badge: 'Callback today',
      description: 'A callback is scheduled for today',
      suggestedAction: 'Make the scheduled call.',
    };
  }

  // ── Callback overdue ─────────────────────────────────────────────
  if (lastCallback && callbackDue !== null && callbackDue < 0 && callbackDue > -7) {
    return {
      case: c, reason: 'callback_overdue', priority: 85,
      badge: 'Missed callback',
      description: `Callback was due ${Math.abs(callbackDue)}d ago`,
      suggestedAction: 'Call now or set a new callback date.',
    };
  }

  // ── PTP at risk (due in 1-2 days, debtor went silent) ────────────
  if (ptp && !ptpPaid && ptpDue !== null && ptpDue >= 1 && ptpDue <= 2 && sinceContact > 5) {
    return {
      case: c, reason: 'ptp_at_risk', priority: 75,
      badge: 'Promise due soon, no recent contact',
      description: `${formatCurrency(ptp.promisedAmount!, c.loan.currency)} due in ${ptpDue}d, last contact ${sinceContact}d ago`,
      suggestedAction: 'Call to confirm the promised payment is still planned.',
    };
  }

  // ── Fresh high-value case (never contacted) ──────────────────────
  if (caseAge < 14 && history.length === 0 && c.loan.currentBalance > 30000) {
    return {
      case: c, reason: 'fresh_high_value', priority: 70,
      badge: 'New case, not contacted',
      description: `${formatCurrency(c.loan.currentBalance, c.loan.currency)}, no actions logged`,
      suggestedAction: 'Make the first contact.',
    };
  }

  // ── Just engaged (recent positive contact) ───────────────────────
  if (sinceContact <= 3 && c.contactStatus === 'Contact' && totalPayments === 0) {
    return {
      case: c, reason: 'just_engaged', priority: 60,
      badge: 'Recently in contact',
      description: `Last contact ${sinceContact}d ago, no payment logged yet`,
      suggestedAction: 'Follow up and ask for a dated promise to pay.',
    };
  }

  // ── Aged settlement candidate ────────────────────────────────────
  if (caseAge > 180 && totalPayments === 0 && sinceContact < 30) {
    return {
      case: c, reason: 'aged_settlement', priority: 50,
      badge: 'Old case, no payments',
      description: `${caseAge}d old, no payments logged`,
      suggestedAction: 'Review for a settlement offer under the bank\'s approved terms.',
    };
  }

  // ── Silent alert (was reachable, gone quiet) ─────────────────────
  if (c.contactStatus === 'Contact' && sinceContact > 14 && sinceContact < 60) {
    return {
      case: c, reason: 'silent_alert', priority: 40,
      badge: 'No recent contact',
      description: `Marked as contactable, last contact ${sinceContact}d ago`,
      suggestedAction: 'Try the other numbers on file.',
    };
  }

  return null;
}

interface DailyFocusProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

/** Overdue and due-today rows carry a real state; everything else is drawn in ink. */
const REASON_TONE: Partial<Record<FocusReason, string>> = {
  ptp_overdue: 'text-[var(--color-danger)]',
  callback_overdue: 'text-[var(--color-danger)]',
  ptp_today: 'text-[var(--color-warning)]',
  callback_today: 'text-[var(--color-warning)]',
  ptp_at_risk: 'text-[var(--color-warning)]',
};

const DailyFocus: React.FC<DailyFocusProps> = ({ cases, currentUser, onSelectCase }) => {
  const [filter, setFilter] = useState<'all' | FocusReason>('all');

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const focusList = useMemo(() => {
    return myCases
      .map(buildFocus)
      .filter((x): x is FocusItem => x !== null)
      .sort((a, b) => b.priority - a.priority);
  }, [myCases]);

  const filtered = useMemo(() => {
    if (filter === 'all') return focusList;
    return focusList.filter(f => f.reason === filter);
  }, [focusList, filter]);

  const stats = useMemo(() => {
    const count = (reason: FocusReason) => focusList.filter(f => f.reason === reason).length;
    // Balances are kept per currency: amounts in different currencies are never added together.
    const balanceByCurrency: Record<string, number> = {};
    focusList.forEach(f => {
      const currency = f.case.loan.currency || 'AED';
      balanceByCurrency[currency] = (balanceByCurrency[currency] || 0) + f.case.loan.currentBalance;
    });
    return { total: focusList.length, count, balanceByCurrency };
  }, [focusList]);

  const filterCells: { label: string; value: number; filter: 'all' | FocusReason; tone?: string }[] = [
    { label: 'All', value: stats.total, filter: 'all' },
    { label: 'Promise due today', value: stats.count('ptp_today'), filter: 'ptp_today' },
    { label: 'Promise overdue', value: stats.count('ptp_overdue'), filter: 'ptp_overdue', tone: 'text-[var(--color-danger)]' },
    { label: 'Callback today', value: stats.count('callback_today'), filter: 'callback_today' },
    { label: 'Missed callback', value: stats.count('callback_overdue'), filter: 'callback_overdue', tone: 'text-[var(--color-danger)]' },
    { label: 'New, not contacted', value: stats.count('fresh_high_value'), filter: 'fresh_high_value' },
    { label: 'Recently in contact', value: stats.count('just_engaged'), filter: 'just_engaged' },
    { label: 'Old, no payments', value: stats.count('aged_settlement'), filter: 'aged_settlement' },
  ];

  const balanceEntries = Object.entries(stats.balanceByCurrency);

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Today's focus"
        meta={
          currentUser.role === Role.OFFICER
            ? 'Your open cases that match a follow-up rule, most urgent first.'
            : 'Open cases across the team that match a follow-up rule, most urgent first.'
        }
      />

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-4 lg:grid-cols-8`}>
        {filterCells.map(k => {
          const isActive = filter === k.filter;
          return (
            <button
              key={k.label}
              type="button"
              aria-pressed={isActive}
              onClick={() => setFilter(k.filter)}
              className={`flex min-w-0 flex-col px-3.5 py-3 text-left hover:bg-[var(--color-bg-tertiary)] ${
                isActive ? 'bg-[var(--color-bg-tertiary)]' : 'bg-[var(--color-bg-secondary)]'
              }`}
            >
              <span className="truncate text-[12px] text-text-tertiary">{k.label}</span>
              <span className={`mt-1 font-mono text-[19px] font-medium leading-tight ${k.value > 0 && k.tone ? k.tone : 'text-text-primary'}`}>
                {k.value}
              </span>
            </button>
          );
        })}
      </div>

      {balanceEntries.length > 0 && (
        <p className="text-[13px] text-text-secondary">
          Outstanding balance on listed cases:{' '}
          <span className="font-mono text-text-primary">
            {balanceEntries.map(([currency, amount]) => formatCurrency(amount, currency)).join(' · ')}
          </span>
        </p>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-12 text-center">
          <p className="text-[13px] text-text-secondary">
            {focusList.length === 0 ? 'No cases match a follow-up rule today.' : 'No cases in this group.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
          {filtered.slice(0, 50).map(f => (
            <button
              key={f.case.id}
              type="button"
              onClick={() => onSelectCase(f.case.id)}
              className="block w-full border-b border-[var(--color-border)] px-4 py-3 text-left last:border-b-0 hover:bg-[var(--color-bg-tertiary)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-[14px] font-medium text-text-primary">{f.case.debtor.name}</span>
                    <span className="text-[12px] text-text-tertiary">
                      {f.case.loan.bank} · <span className="font-mono">{f.case.loan.accountNumber}</span>
                    </span>
                  </div>
                  <p className="mt-1 text-[13px]">
                    <span className={`font-medium ${REASON_TONE[f.reason] || 'text-text-primary'}`}>{f.badge}</span>
                    <span className="text-text-secondary"> · {f.description}</span>
                  </p>
                  <p className="mt-0.5 text-[12px] text-text-tertiary">Suggested: {f.suggestedAction}</p>
                </div>
                <span className="shrink-0 font-mono text-[14px] text-text-primary">
                  {formatCurrency(f.case.loan.currentBalance, f.case.loan.currency)}
                </span>
              </div>
            </button>
          ))}
          {filtered.length > 50 && (
            <p className="border-t border-[var(--color-border)] px-4 py-2.5 text-center text-[12px] text-text-tertiary">
              Showing the first 50 of {filtered.length}.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default DailyFocus;
