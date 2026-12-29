import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role, ActionType, CRMStatus } from '../../types';
import { formatCurrency, formatDate } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// Recall list: cases flagged by fixed rules over the case record (days since last action,
// promise dates, contact status, age). Rule-based; no model or prediction is involved.
type RecallReason =
  | 'no_action_7d'
  | 'no_action_14d'
  | 'no_action_30d'
  | 'broken_ptp_overdue'
  | 'ptp_due_today'
  | 'ptp_due_3d'
  | 'silent_60d'
  | 'aging_critical'
  | 'high_value_no_contact'
  | 'cb_no_progress';

interface FlaggedCase {
  case: EnrichedCase;
  reasons: { code: RecallReason; label: string; severity: 'urgent' | 'high' | 'medium'; detail: string }[];
  priority: number; // higher = more urgent
}

const REASON_META: Record<RecallReason, { label: string; severity: 'urgent' | 'high' | 'medium'; weight: number }> = {
  no_action_7d:           { label: 'No action 7+ days',           severity: 'medium', weight: 10 },
  no_action_14d:          { label: 'No action 14+ days',          severity: 'high',   weight: 25 },
  no_action_30d:          { label: 'No action 30+ days',          severity: 'urgent', weight: 50 },
  broken_ptp_overdue:     { label: 'PTP overdue',                  severity: 'urgent', weight: 60 },
  ptp_due_today:          { label: 'PTP due today',                severity: 'urgent', weight: 70 },
  ptp_due_3d:             { label: 'PTP due in 3 days',            severity: 'high',   weight: 30 },
  silent_60d:             { label: 'Debtor silent 60+ days',       severity: 'high',   weight: 35 },
  aging_critical:         { label: 'Case aging > 1 year',          severity: 'medium', weight: 15 },
  high_value_no_contact:  { label: 'High balance, non-contact',     severity: 'urgent', weight: 55 },
  cb_no_progress:         { label: 'CB status, no progress 14d',   severity: 'high',   weight: 30 },
};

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

function flagCase(c: EnrichedCase): FlaggedCase | null {
  const reasons: FlaggedCase['reasons'] = [];

  // Skip closed cases
  if ([CRMStatus.CLOSED, CRMStatus.WITHDRAWN, CRMStatus.WDS, CRMStatus.EXPIRE].includes(c.crmStatus)) return null;

  const lastAction = [...(c.history || [])].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
  const sinceLastAction = lastAction ? daysSince(lastAction.timestamp) : daysSince(c.creationDate);
  const sinceContact = daysSince(c.lastContactDate);

  // PTP / promise
  const ptp = (c.history || []).filter(a => a.promisedAmount && a.promisedDate).sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
  if (ptp?.promisedDate) {
    const du = daysUntil(ptp.promisedDate);
    if (du !== null) {
      const paid = (c.history || []).some(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid && new Date(a.timestamp).getTime() >= new Date(ptp.timestamp).getTime());
      if (!paid) {
        if (du < 0) reasons.push({ code: 'broken_ptp_overdue', label: REASON_META.broken_ptp_overdue.label, severity: 'urgent', detail: `Promised ${formatCurrency(ptp.promisedAmount!, c.loan.currency)} on ${formatDate(ptp.promisedDate)} , ${Math.abs(du)}d overdue` });
        else if (du === 0) reasons.push({ code: 'ptp_due_today', label: REASON_META.ptp_due_today.label, severity: 'urgent', detail: `${formatCurrency(ptp.promisedAmount!, c.loan.currency)} due today` });
        else if (du <= 3) reasons.push({ code: 'ptp_due_3d', label: REASON_META.ptp_due_3d.label, severity: 'high', detail: `${formatCurrency(ptp.promisedAmount!, c.loan.currency)} due in ${du}d` });
      }
    }
  }

  // No action staleness
  if (sinceLastAction >= 30) reasons.push({ code: 'no_action_30d', label: REASON_META.no_action_30d.label, severity: 'urgent', detail: `${sinceLastAction} days without a logged action` });
  else if (sinceLastAction >= 14) reasons.push({ code: 'no_action_14d', label: REASON_META.no_action_14d.label, severity: 'high', detail: `${sinceLastAction} days without a logged action` });
  else if (sinceLastAction >= 7) reasons.push({ code: 'no_action_7d', label: REASON_META.no_action_7d.label, severity: 'medium', detail: `${sinceLastAction} days without a logged action` });

  // Debtor silence
  if (sinceContact >= 60) reasons.push({ code: 'silent_60d', label: REASON_META.silent_60d.label, severity: 'high', detail: c.lastContactDate ? `Last contact ${sinceContact}d ago` : 'No contact date on record' });

  // High value + non-contact
  if (c.contactStatus === 'Non Contact' && c.loan.currentBalance > 50000) {
    reasons.push({ code: 'high_value_no_contact', label: REASON_META.high_value_no_contact.label, severity: 'urgent', detail: `${formatCurrency(c.loan.currentBalance, c.loan.currency)} balance, contact status Non Contact` });
  }

  // CB no progress
  if (c.crmStatus === CRMStatus.CB && sinceLastAction >= 14) {
    reasons.push({ code: 'cb_no_progress', label: REASON_META.cb_no_progress.label, severity: 'high', detail: `${sinceLastAction}d in CB without progress` });
  }

  // Aging critical
  const caseAge = daysSince(c.creationDate);
  if (caseAge > 365) reasons.push({ code: 'aging_critical', label: REASON_META.aging_critical.label, severity: 'medium', detail: `${caseAge}d old` });

  if (reasons.length === 0) return null;

  // Dedup — pick highest severity per code already done. Compute priority:
  const priority = reasons.reduce((s, r) => s + REASON_META[r.code].weight, 0);

  return { case: c, reasons, priority };
}

// ── Component ────────────────────────────────────────────────────────────────
interface RecallEngineProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

type Severity = 'urgent' | 'high' | 'medium';
type SeverityFilter = 'all' | Severity;

const SEVERITY_LABEL: Record<Severity, string> = { urgent: 'Urgent', high: 'High', medium: 'Medium' };
const SEVERITY_TEXT: Record<Severity, string> = {
  urgent: 'text-[var(--color-danger)]',
  high: 'text-[var(--color-warning)]',
  medium: 'text-text-secondary',
};
const SEVERITY_BAR: Record<Severity, string> = {
  urgent: 'bg-[var(--color-danger)]',
  high: 'bg-[var(--color-warning)]',
  medium: 'bg-[var(--color-border-strong)]',
};

const FIELD_CLASS =
  'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';

const topSeverityOf = (f: FlaggedCase): Severity =>
  f.reasons.some(r => r.severity === 'urgent') ? 'urgent' : f.reasons.some(r => r.severity === 'high') ? 'high' : 'medium';

const RecallEngine: React.FC<RecallEngineProps> = ({ cases, currentUser, onSelectCase }) => {
  const [filterSeverity, setFilterSeverity] = useState<SeverityFilter>('all');
  const [filterReason, setFilterReason] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [filterOfficerId, setFilterOfficerId] = useState<string>('all');

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const flagged = useMemo(() => {
    return myCases
      .map(flagCase)
      .filter((x): x is FlaggedCase => x !== null)
      .sort((a, b) => b.priority - a.priority);
  }, [myCases]);

  const filtered = useMemo(() => {
    return flagged.filter(f => {
      if (filterSeverity !== 'all' && !f.reasons.some(r => r.severity === filterSeverity)) return false;
      if (filterReason !== 'all' && !f.reasons.some(r => r.code === filterReason)) return false;
      if (filterOfficerId !== 'all' && f.case.assignedOfficerId !== filterOfficerId) return false;
      if (search) {
        const q = search.toLowerCase();
        if (!f.case.debtor.name.toLowerCase().includes(q) &&
            !f.case.loan.accountNumber.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [flagged, filterSeverity, filterReason, search, filterOfficerId]);

  const stats = useMemo(() => {
    const urgent = flagged.filter(f => f.reasons.some(r => r.severity === 'urgent')).length;
    const high = flagged.filter(f => f.reasons.some(r => r.severity === 'high') && !f.reasons.some(r => r.severity === 'urgent')).length;
    const medium = flagged.filter(f => f.reasons.every(r => r.severity === 'medium')).length;
    // Balances are kept per currency: amounts in different currencies are never added together.
    const balanceByCurrency: Record<string, number> = {};
    flagged.forEach(f => {
      const currency = f.case.loan.currency || 'AED';
      balanceByCurrency[currency] = (balanceByCurrency[currency] || 0) + f.case.loan.currentBalance;
    });
    const ptpToday = flagged.filter(f => f.reasons.some(r => r.code === 'ptp_due_today')).length;
    const overduePtp = flagged.filter(f => f.reasons.some(r => r.code === 'broken_ptp_overdue')).length;
    return { total: flagged.length, urgent, high, medium, balanceByCurrency, ptpToday, overduePtp };
  }, [flagged]);

  const officers = useMemo(() => {
    const ids = new Set(myCases.map(c => c.assignedOfficerId));
    return Array.from(ids);
  }, [myCases]);

  const balanceEntries = Object.entries(stats.balanceByCurrency);

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Recall list"
        meta="Open cases flagged by fixed rules: days without action, promise dates, contact status and case age."
      />

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`}>
        <KpiCell label="Flagged cases" value={stats.total} />
        <KpiCell label="Urgent" value={stats.urgent} tone={stats.urgent > 0 ? 'bad' : undefined} />
        <KpiCell label="High" value={stats.high} tone={stats.high > 0 ? 'warn' : undefined} />
        <KpiCell label="Medium" value={stats.medium} />
        <KpiCell label="PTP due today" value={stats.ptpToday} />
        <KpiCell label="PTP overdue" value={stats.overduePtp} tone={stats.overduePtp > 0 ? 'bad' : undefined} />
      </div>

      {balanceEntries.length > 0 && (
        <p className="text-[13px] text-text-secondary">
          Outstanding balance on flagged cases:{' '}
          <span className="font-mono text-text-primary">
            {balanceEntries.map(([currency, amount]) => formatCurrency(amount, currency)).join(' · ')}
          </span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search debtor or account"
          aria-label="Search debtor or account"
          className={`${FIELD_CLASS} min-w-[200px] flex-1`}
        />
        <select aria-label="Severity" value={filterSeverity} onChange={e => setFilterSeverity(e.target.value as SeverityFilter)} className={FIELD_CLASS}>
          <option value="all">All severities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
        </select>
        <select aria-label="Reason" value={filterReason} onChange={e => setFilterReason(e.target.value)} className={FIELD_CLASS}>
          <option value="all">All reasons</option>
          {Object.entries(REASON_META).map(([code, m]) => <option key={code} value={code}>{m.label}</option>)}
        </select>
        {currentUser.role !== Role.OFFICER && (
          <select aria-label="Officer" value={filterOfficerId} onChange={e => setFilterOfficerId(e.target.value)} className={FIELD_CLASS}>
            <option value="all">All officers</option>
            {officers.map(id => <option key={id} value={id}>{id}</option>)}
          </select>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-12 text-center">
          <p className="text-[13px] text-text-secondary">
            {flagged.length === 0 ? 'No open cases match a recall rule.' : 'No flagged cases match these filters.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
          {filtered.slice(0, 100).map(f => {
            const severity = topSeverityOf(f);
            return (
              <button
                key={f.case.id}
                type="button"
                onClick={() => onSelectCase(f.case.id)}
                className="flex w-full items-stretch gap-3 border-b border-[var(--color-border)] px-4 py-3 text-left last:border-b-0 hover:bg-[var(--color-bg-tertiary)]"
              >
                <span className={`w-0.5 shrink-0 rounded-full ${SEVERITY_BAR[severity]}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-text-primary">{f.case.debtor.name}</p>
                      <p className="text-[12px] text-text-tertiary">
                        {f.case.loan.bank} · <span className="font-mono">{f.case.loan.accountNumber}</span>
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-[14px] text-text-primary">{formatCurrency(f.case.loan.currentBalance, f.case.loan.currency)}</p>
                      <p className={`text-[12px] font-medium ${SEVERITY_TEXT[severity]}`}>{SEVERITY_LABEL[severity]}</p>
                    </div>
                  </div>
                  <ul className="mt-1.5 space-y-0.5">
                    {f.reasons.map((r, i) => (
                      <li key={i} className="text-[12px]">
                        <span className={`font-medium ${SEVERITY_TEXT[r.severity]}`}>{r.label}</span>
                        <span className="text-text-tertiary"> · {r.detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </button>
            );
          })}
          {filtered.length > 100 && (
            <p className="border-t border-[var(--color-border)] px-4 py-2.5 text-center text-[12px] text-text-tertiary">
              Showing the first 100 of {filtered.length}.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default RecallEngine;
