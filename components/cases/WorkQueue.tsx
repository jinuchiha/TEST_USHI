import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { EnrichedCase, User, CRMStatus, Role } from '../../types';
import { formatCurrency, sumInAED } from '../../utils';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { TabBar } from '../shared/TabBar';

interface WorkQueueProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

type FilterType = 'all' | 'ptp_due' | 'high_value' | 'new_cases' | 'stale' | 'callbacks';

interface ScoredCase {
  caseData: EnrichedCase;
  score: number;
  reasons: string[];
}

const STORAGE_PREFIX = 'rv_queue_worked_';

const getWorkedKey = (): string => {
  const today = new Date();
  const dateStr = today.toISOString().split('T')[0];
  return `${STORAGE_PREFIX}${dateStr}`;
};

const getWorkedCases = (): Set<string> => {
  try {
    const raw = localStorage.getItem(getWorkedKey());
    if (raw) return new Set(JSON.parse(raw));
  } catch { /* ignore */ }
  return new Set();
};

const markCaseWorked = (caseId: string): void => {
  const worked = getWorkedCases();
  worked.add(caseId);
  try {
    localStorage.setItem(getWorkedKey(), JSON.stringify([...worked]));
  } catch { /* ignore */ }
};

const computePriorityScore = (c: EnrichedCase): { score: number; reasons: string[] } => {
  let score = 0;
  const reasons: string[] = [];
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // PTP due today/overdue: +40
  if (c.crmStatus === CRMStatus.PTP) {
    const ptpAction = [...(c.history || [])].reverse().find(
      a => a.promisedDate
    );
    if (ptpAction?.promisedDate) {
      const promisedDate = new Date(ptpAction.promisedDate);
      const promisedDay = new Date(promisedDate.getFullYear(), promisedDate.getMonth(), promisedDate.getDate());
      if (promisedDay <= today) {
        score += 40;
        reasons.push(promisedDay.getTime() === today.getTime() ? 'PTP Due Today' : 'PTP Overdue');
      }
    }
  }

  // High balance (>50K AED): +15
  const balance = c.loan?.currentBalance || 0;
  if (balance > 50000) {
    score += 15;
    reasons.push('High Value');
  }

  // No contact in 3+ days: +10
  if (c.lastContactDate) {
    const lastContact = new Date(c.lastContactDate);
    const daysSinceContact = Math.floor((now.getTime() - lastContact.getTime()) / (1000 * 60 * 60 * 24));
    if (daysSinceContact >= 3) {
      score += 10;
      reasons.push(`Stale ${daysSinceContact}d`);
    }
  } else {
    score += 10;
    reasons.push('No Contact');
  }

  // New/Re-assigned case: +12
  if (c.crmStatus === CRMStatus.NEW || c.crmStatus === CRMStatus.RTP) {
    score += 12;
    reasons.push('New Case');
  }

  // Contact status = Contact (previously reached): +8
  if (c.contactStatus === 'Contact') {
    score += 8;
    reasons.push('Contacted');
  }

  // DPD calculation from statusCode
  const dpd = parseInt(c.statusCode, 10) || 0;

  // Low DPD (<30): +5
  if (dpd > 0 && dpd < 30) {
    score += 5;
    reasons.push('Fresh DPD');
  }

  // High DPD (>180): +10
  if (dpd > 180) {
    score += 10;
    reasons.push('Urgent DPD');
  }

  // Case has callback scheduled: +15
  if (c.crmStatus === CRMStatus.CB) {
    const cbAction = [...(c.history || [])].reverse().find(a => a.nextFollowUp);
    if (cbAction?.nextFollowUp) {
      const followUpDate = new Date(cbAction.nextFollowUp);
      const followUpDay = new Date(followUpDate.getFullYear(), followUpDate.getMonth(), followUpDate.getDate());
      if (followUpDay <= today) {
        score += 15;
        reasons.push('Callback Due');
      }
    }
  }

  // FIP/Under Nego status: +8
  if (c.crmStatus === CRMStatus.FIP || c.crmStatus === CRMStatus.UNDER_NEGO) {
    score += 8;
    reasons.push('Active Negotiation');
  }

  return { score: Math.min(score, 100), reasons };
};

const WorkQueue: React.FC<WorkQueueProps> = ({ cases, currentUser, onSelectCase }) => {
  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  const [workedSet, setWorkedSet] = useState<Set<string>>(getWorkedCases);

  // Auto-refresh on tab focus
  useEffect(() => {
    const handleFocus = () => {
      setWorkedSet(getWorkedCases());
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, []);

  // Filter officer's cases, exclude Closed/Withdrawn
  const officerCases = useMemo(() => {
    return cases.filter(c =>
      c.assignedOfficerId === currentUser.id &&
      c.crmStatus !== CRMStatus.CLOSED &&
      c.crmStatus !== CRMStatus.WITHDRAWN
    );
  }, [cases, currentUser.id]);

  // Score and sort all officer cases
  const scoredCases = useMemo((): ScoredCase[] => {
    const scored = officerCases.map(c => {
      const { score, reasons } = computePriorityScore(c);
      return { caseData: c, score, reasons };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }, [officerCases]);

  // Apply quick filter
  const filteredCases = useMemo(() => {
    if (activeFilter === 'all') return scoredCases;

    return scoredCases.filter(({ caseData: c, reasons }) => {
      switch (activeFilter) {
        case 'ptp_due':
          return c.crmStatus === CRMStatus.PTP;
        case 'high_value':
          return (c.loan?.currentBalance || 0) > 50000;
        case 'new_cases':
          return c.crmStatus === CRMStatus.NEW || c.crmStatus === CRMStatus.RTP;
        case 'stale': {
          if (!c.lastContactDate) return true;
          const daysSince = Math.floor(
            (Date.now() - new Date(c.lastContactDate).getTime()) / (1000 * 60 * 60 * 24)
          );
          return daysSince >= 3;
        }
        case 'callbacks':
          return c.crmStatus === CRMStatus.CB;
        default:
          return true;
      }
    });
  }, [scoredCases, activeFilter]);

  const workedToday = useMemo(() => {
    return officerCases.filter(c => workedSet.has(c.id)).length;
  }, [officerCases, workedSet]);

  const remaining = officerCases.length - workedToday;

  const handleSelectCase = useCallback((caseId: string) => {
    markCaseWorked(caseId);
    setWorkedSet(prev => new Set([...prev, caseId]));
    onSelectCase(caseId);
  }, [onSelectCase]);

  const handleNextCase = useCallback(() => {
    if (filteredCases.length > 0) {
      handleSelectCase(filteredCases[0].caseData.id);
    }
  }, [filteredCases, handleSelectCase]);

  const getDPD = (c: EnrichedCase): number => parseInt(c.statusCode, 10) || 0;

  const getLastActionInfo = (c: EnrichedCase): { date: string; type: string } => {
    if (c.history && c.history.length > 0) {
      const lastAction = c.history[c.history.length - 1];
      const date = new Date(lastAction.timestamp);
      return {
        date: date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
        type: lastAction.type,
      };
    }
    return { date: 'N/A', type: 'None' };
  };

  const filters: { key: FilterType; label: string; count: number }[] = useMemo(() => [
    { key: 'all', label: 'All', count: scoredCases.length },
    { key: 'ptp_due', label: 'PTP due', count: scoredCases.filter(s => s.caseData.crmStatus === CRMStatus.PTP).length },
    { key: 'high_value', label: 'High value', count: scoredCases.filter(s => (s.caseData.loan?.currentBalance || 0) > 50000).length },
    { key: 'new_cases', label: 'New cases', count: scoredCases.filter(s => s.caseData.crmStatus === CRMStatus.NEW || s.caseData.crmStatus === CRMStatus.RTP).length },
    { key: 'stale', label: 'Stale', count: scoredCases.filter(s => {
      if (!s.caseData.lastContactDate) return true;
      return Math.floor((Date.now() - new Date(s.caseData.lastContactDate).getTime()) / 86400000) >= 3;
    }).length },
    { key: 'callbacks', label: 'Callbacks', count: scoredCases.filter(s => s.caseData.crmStatus === CRMStatus.CB).length },
  ], [scoredCases]);

  const tabs = filters.map(f => ({ id: f.key, label: f.label, count: f.count }));

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Cases"
        title="Work queue"
        meta="Your open cases, ranked by a rule-based priority score: promises due, callbacks, balance, days past due and time since last contact."
        actions={
          <HeaderButton primary onClick={handleNextCase} disabled={filteredCases.length === 0}>
            Next case
          </HeaderButton>
        }
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-3`}>
          <KpiCell label="In queue" value={officerCases.length} />
          <KpiCell label="Worked today" value={workedToday} />
          <KpiCell label="Remaining" value={remaining} />
        </div>
        <TabBar<FilterType> tabs={tabs} active={activeFilter} onChange={setActiveFilter} label="Queue filter" />
      </PageHeader>

      <div className="flex-1 pt-5">
        {filteredCases.length === 0 ? (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-14 text-center">
            <p className="text-sm font-medium text-text-primary">{scoredCases.length === 0 ? 'Your queue is empty' : 'No cases match this filter'}</p>
            <p className="mt-1 text-xs text-text-tertiary">{scoredCases.length === 0 ? 'Cases appear here once they are assigned to you.' : 'Try a different category.'}</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--color-border)] overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
            {filteredCases.map(({ caseData: c, score, reasons }, index) => {
              const isWorked = workedSet.has(c.id);
              const lastAction = getLastActionInfo(c);
              const dpd = getDPD(c);
              const dpdTone = dpd > 180 ? 'text-[var(--color-danger)]' : dpd > 90 ? 'text-[var(--color-warning)]' : 'text-text-secondary';

              return (
                <div
                  key={c.id}
                  onClick={() => handleSelectCase(c.id)}
                  className={`group flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-[var(--color-bg-tertiary)] ${isWorked ? 'opacity-60' : ''}`}
                >
                  {/* Rank */}
                  <span className="hidden w-6 flex-shrink-0 font-mono text-[11px] text-text-tertiary sm:block">{index + 1}</span>

                  {/* Score */}
                  <div className="w-11 flex-shrink-0 text-center" title="Priority score, out of 100">
                    <p className="font-mono text-[17px] font-medium leading-none text-text-primary">{score}</p>
                    <p className="mt-0.5 text-[10px] text-text-tertiary">score</p>
                  </div>

                  {/* Main info */}
                  <div className="min-w-0 flex-1">
                    <div className="mb-0.5 flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-text-primary">{c.debtor?.name || 'Unknown'}</span>
                      {isWorked && <span className="pill-success px-1.5 py-0.5 text-[10px]">Worked</span>}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-text-tertiary">
                      <span className="font-mono">{c.loan?.accountNumber || 'N/A'}</span>
                      <span>·</span>
                      <span>{c.loan?.bank || 'N/A'}</span>
                    </div>
                    {/* Reason tags */}
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {reasons.slice(0, 3).map((reason, i) => (
                        <span key={i} className="rounded-sm border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[10px] text-text-secondary">
                          {reason}
                        </span>
                      ))}
                      {reasons.length > 3 && <span className="text-[10px] text-text-tertiary">+{reasons.length - 3}</span>}
                    </div>
                  </div>

                  {/* Balance */}
                  <div className="hidden min-w-[100px] flex-shrink-0 text-right md:block">
                    <div className="font-mono text-sm font-medium text-text-primary">{formatCurrency(c.loan?.currentBalance, c.loan?.currency)}</div>
                    <div className="text-[11px] text-text-tertiary">Outstanding</div>
                  </div>

                  {/* Last action */}
                  <div className="hidden min-w-[80px] flex-shrink-0 text-right lg:block">
                    <div className="text-xs text-text-secondary">{lastAction.date}</div>
                    <div className="max-w-[80px] truncate text-[11px] text-text-tertiary">{lastAction.type}</div>
                  </div>

                  {/* Status and days past due */}
                  <div className="hidden flex-shrink-0 flex-col items-end gap-1 sm:flex">
                    <span className="pill-secondary px-2 py-0.5 text-[11px]">{c.crmStatus}</span>
                    {dpd > 0 && <span className={`font-mono text-[11px] ${dpdTone}`}>{dpd} DPD</span>}
                  </div>

                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4 flex-shrink-0 text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={2}
                    stroke="currentColor"
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                  </svg>
                </div>
              );
            })}
          </div>
        )}

        {/* Footer summary */}
        {filteredCases.length > 0 && (
          <div className="mt-3 flex items-center justify-between px-1 text-xs text-text-tertiary">
            <span>
              Showing <span className="font-mono text-text-secondary">{filteredCases.length}</span> of{' '}
              <span className="font-mono text-text-secondary">{officerCases.length}</span> cases
            </span>
            <span>
              Total outstanding (AED equivalent):{' '}
              <span className="font-mono text-text-primary">
                {formatCurrency(
                  sumInAED(filteredCases, s => s.caseData.loan?.currentBalance, s => s.caseData.loan?.currency),
                  'AED'
                )}
              </span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default WorkQueue;
