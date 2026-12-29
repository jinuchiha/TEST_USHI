import React, { useMemo, useState } from 'react';
import { EnrichedCase, User, ActionType, SubStatus, CRMStatus } from '../../types';
import { formatCurrency, convertToAED, formatAxisNumber } from '../../utils';
import { ICONS } from '../../constants';
import Avatar from '../shared/Avatar';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';


interface TeamPerformanceReportProps {
  cases: EnrichedCase[];
  coordinators: User[];
  date: string;
  setDate: (date: string) => void;
  onSelectOfficer?: (officerId: string) => void;
  onBack?: () => void;
  getDailySummaryAI?: (notes: string) => Promise<string>;
  onSelectCase: (caseId: string) => void;
}

/** Working days used to turn an officer's monthly target into a daily one. */
const WORKING_DAYS_PER_MONTH = 22;
const WORKING_DAYS_PER_WEEK = 5;
const CASES_TABLE_PREVIEW_ROWS = 10;

// ─── Shared classes ─────────────────────────────────────────────────────────────
const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const PANEL_HEAD_CLASS = 'flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3';
const PANEL_TITLE_CLASS = 'text-[13px] font-medium text-text-primary';
const PANEL_NOTE_CLASS = 'text-[12px] text-text-tertiary';
const TH_CLASS = 'px-4 py-2 text-left text-[12px] font-medium text-text-tertiary bg-[var(--color-bg-tertiary)]';
const TD_CLASS = 'px-4 py-2 whitespace-nowrap text-[13px] text-text-primary';
const ROW_CLASS = 'cursor-pointer hover:bg-[var(--color-bg-tertiary)]';
const EMPTY_CLASS = 'px-4 py-8 text-center text-[13px] text-text-secondary';
const FIELD_CLASS = 'h-9 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 text-[13px] text-text-primary focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';
const TRACK_CLASS = 'h-1.5 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]';

const plural = (count: number, noun: string): string => `${count} ${noun}${count !== 1 ? 's' : ''}`;

// ─── Chart tooltip ──────────────────────────────────────────────────────────────
const CustomActivityTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-3 py-2">
        <p className="text-[13px] text-text-primary">{payload[0].payload.status || payload[0].payload.name}</p>
        <p className="mt-0.5 text-[12px] text-text-secondary">{payload[0].name}: <span className="font-mono text-text-primary">{payload[0].value}</span></p>
      </div>
    );
  }
  return null;
};

// ─── Helper: Format time from ISO string ────────────────────────────────────────
const formatTime = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  } catch { return '--:--'; }
};

const getHourBucket = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    const h = d.getHours();
    if (h < 10) return 'Before 10 AM';
    if (h < 12) return '10 AM - 12 PM';
    if (h < 14) return '12 PM - 2 PM';
    if (h < 16) return '2 PM - 4 PM';
    if (h < 18) return '4 PM - 6 PM';
    return 'After 6 PM';
  } catch { return 'Unknown'; }
};

const HOUR_BUCKET_ORDER = ['Before 10 AM', '10 AM - 12 PM', '12 PM - 2 PM', '2 PM - 4 PM', '4 PM - 6 PM', 'After 6 PM'];

// ─── Day against targets ────────────────────────────────────────────────────────
// Targets come from the officer records only. A target that is not set stays 0 and the
// screen says "not set"; no default target is assumed.
interface DayTargets {
  casesWorked: number;
  caseTarget: number;
  contactCount: number;
  contactAttempts: number;
  collected: number;
  collectionTarget: number;
}

// ─── Day summary (fixed rules over the day's case activity, no model) ───────────
interface CaseNote { id: string; debtorName: string; account: string; reason: string }

interface DaySummary {
  summary: string;
  collectionMessage: string;
  contactRateLine: string;
  ptpFollowUps: number;
  staleCasesCount: number;
  withdrawalRiskCases: CaseNote[];
  priorityCases: CaseNote[];
}

const NEXT_ACTION_LABELS: Record<'call' | 'email' | 'legal' | 'settlement', string> = {
  call: 'Call',
  email: 'Email',
  legal: 'Review for legal action',
  settlement: 'Discuss settlement',
};

const WITHDRAWAL_LIST_LIMIT = 5;
const PRIORITY_LIST_LIMIT = 3;

function buildDaySummary(
  casesWorked: number,
  callsMade: number,
  ptpsSet: number,
  ptpTotalAmount: number,
  collected: number,
  contactCount: number,
  contactAttempts: number,
  ptpFollowUps: number,
  staleCases: EnrichedCase[],
  withdrawalRiskCases: EnrichedCase[],
  priorityCases: EnrichedCase[],
): DaySummary {
  const summary = `${plural(casesWorked, 'case')} worked, ${plural(callsMade, 'call')} made, ${plural(ptpsSet, 'PTP')} set${ptpTotalAmount > 0 ? `. Promised amounts logged: ${formatCurrency(ptpTotalAmount, 'AED')}` : ''}.`;

  const collectionMessage = collected > 0
    ? `${formatCurrency(collected, 'AED')} collected on this date.`
    : 'No payments were recorded on this date.';

  const contactRateLine = contactAttempts > 0
    ? `${contactCount} of ${plural(contactAttempts, 'worked case')} ${contactAttempts !== 1 ? 'are' : 'is'} marked as contact (${((contactCount / contactAttempts) * 100).toFixed(1)}%).`
    : 'No cases were worked on this date.';

  const withdrawalRisk = withdrawalRiskCases.slice(0, WITHDRAWAL_LIST_LIMIT).map(c => ({
    id: c.id,
    debtorName: c.debtor.name,
    account: c.loan.accountNumber,
    reason: c.crmStatus === CRMStatus.WDS ? 'Marked for withdrawal' :
            c.crmStatus === CRMStatus.EXPIRE ? 'Case expired' :
            'No contact for 7 days or more, balance above 10,000',
  }));

  const priority = priorityCases.slice(0, PRIORITY_LIST_LIMIT).map(c => {
    let reason = 'Largest open balance';
    if (c.crmStatus === CRMStatus.PTP) reason = 'Open PTP: confirm the payment';
    else if (c.crmStatus === CRMStatus.UNDER_NEGO) reason = 'Under negotiation';
    else if (c.crmStatus === CRMStatus.CB) reason = 'Callback status';
    return { id: c.id, debtorName: c.debtor.name, account: c.loan.accountNumber, reason };
  });

  return {
    summary,
    collectionMessage,
    contactRateLine,
    ptpFollowUps,
    staleCasesCount: staleCases.length,
    withdrawalRiskCases: withdrawalRisk,
    priorityCases: priority,
  };
}

// ─── Progress row ───────────────────────────────────────────────────────────────
const ProgressRow: React.FC<{ label: string; detail: React.ReactNode; percent: number | null; unsetNote: string }> = ({ label, detail, percent, unsetNote }) => (
  <div>
    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px]">
      <span className="text-text-secondary">{label}</span>
      <span className="font-mono text-text-primary">{detail}</span>
    </div>
    {percent === null ? (
      <p className={PANEL_NOTE_CLASS}>{unsetNote}</p>
    ) : (
      <div className={TRACK_CLASS}>
        <div className="h-full bg-[var(--color-primary)]" style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }} />
      </div>
    )}
  </div>
);

// ─── Day against targets panel ──────────────────────────────────────────────────
const DayTargetsPanel: React.FC<{ targets: DayTargets }> = ({ targets }) => {
  const hasCaseTarget = targets.caseTarget > 0;
  const hasCollectionTarget = targets.collectionTarget > 0;
  const hasAttempts = targets.contactAttempts > 0;

  return (
    <section className={PANEL_CLASS} aria-labelledby="day-targets-title">
      <div className={PANEL_HEAD_CLASS}>
        <h2 id="day-targets-title" className={PANEL_TITLE_CLASS}>Day against targets</h2>
      </div>
      <div className="space-y-4 p-4">
        <ProgressRow
          label="Cases worked"
          detail={hasCaseTarget ? `${targets.casesWorked} / ${targets.caseTarget}` : targets.casesWorked}
          percent={hasCaseTarget ? (targets.casesWorked / targets.caseTarget) * 100 : null}
          unsetNote="Daily case target not set."
        />
        <ProgressRow
          label="Collected"
          detail={hasCollectionTarget
            ? `${formatCurrency(targets.collected, 'AED')} / ${formatCurrency(targets.collectionTarget, 'AED')}`
            : formatCurrency(targets.collected, 'AED')}
          percent={hasCollectionTarget ? (targets.collected / targets.collectionTarget) * 100 : null}
          unsetNote="Monthly collection target not set."
        />
        <ProgressRow
          label="Worked cases marked as contact"
          detail={hasAttempts ? `${targets.contactCount} / ${targets.contactAttempts}` : '—'}
          percent={hasAttempts ? (targets.contactCount / targets.contactAttempts) * 100 : null}
          unsetNote="No cases were worked on this date."
        />
        <p className={PANEL_NOTE_CLASS}>
          Daily collection target is the monthly target divided by {WORKING_DAYS_PER_MONTH} working days.
        </p>
      </div>
    </section>
  );
};

// ─── Case note list ─────────────────────────────────────────────────────────────
const CaseNoteList: React.FC<{ title: string; items: CaseNote[]; onSelectCase: (id: string) => void }> = ({ title, items, onSelectCase }) => (
  <div>
    <h3 className="mb-1.5 text-[12px] font-medium text-text-secondary">{title}</h3>
    <ul className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
      {items.map(c => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onSelectCase(c.id)}
            className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-left hover:bg-[var(--color-bg-tertiary)]"
          >
            <span className="text-[13px] text-text-primary">
              {c.debtorName} <span className="font-mono text-[12px] text-text-tertiary">{c.account}</span>
            </span>
            <span className="text-[12px] text-text-secondary">{c.reason}</span>
          </button>
        </li>
      ))}
    </ul>
  </div>
);

// ─── Day summary panel ──────────────────────────────────────────────────────────
const DaySummaryPanel: React.FC<{ analysis: DaySummary; onSelectCase: (id: string) => void }> = ({ analysis, onSelectCase }) => (
  <section className={PANEL_CLASS} aria-labelledby="day-summary-title">
    <div className={PANEL_HEAD_CLASS}>
      <h2 id="day-summary-title" className={PANEL_TITLE_CLASS}>Day summary</h2>
      <span className={PANEL_NOTE_CLASS}>Worked out by fixed rules from the case records. Not a model.</span>
    </div>
    <div className="space-y-4 p-4">
      <div className="space-y-1 text-[13px] leading-relaxed text-text-secondary">
        <p className="text-text-primary">{analysis.summary}</p>
        <p>{analysis.collectionMessage}</p>
        <p>{analysis.contactRateLine}</p>
      </div>

      <div className={`${KPI_GRID_CLASS} grid-cols-2`}>
        <KpiCell
          label="Open PTPs with follow-up due"
          value={analysis.ptpFollowUps}
          sub="Follow-up date on or before this date"
          tone={analysis.ptpFollowUps > 0 ? 'warn' : undefined}
        />
        <KpiCell
          label="No contact for 3 days or more"
          value={analysis.staleCasesCount}
          sub="Open cases, by last contact date"
          tone={analysis.staleCasesCount > 0 ? 'warn' : undefined}
        />
      </div>

      {analysis.withdrawalRiskCases.length > 0 && (
        <CaseNoteList title="Withdrawal watch" items={analysis.withdrawalRiskCases} onSelectCase={onSelectCase} />
      )}
      {analysis.priorityCases.length > 0 && (
        <CaseNoteList title="First cases for the next working day" items={analysis.priorityCases} onSelectCase={onSelectCase} />
      )}
    </div>
  </section>
);

// ─── Officer card (team view) ───────────────────────────────────────────────────
const OfficerPerformanceSnapshot: React.FC<{ data: any; onSelect?: () => void }> = ({ data, onSelect }) => {
  const hasTarget = data.target > 0;
  const dailyTarget = data.target / WORKING_DAYS_PER_MONTH;

  return (
    <article className={PANEL_CLASS}>
      <div className="flex items-center gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <Avatar name={data.name} />
        <h3 className="min-w-0 flex-grow truncate text-[14px] font-medium text-text-primary">{data.name}</h3>
        {onSelect && (
          <button type="button" onClick={onSelect} className="text-[12px] text-text-secondary underline-offset-2 hover:text-text-primary hover:underline">
            View report
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-px bg-[var(--color-border)] md:grid-cols-4">
        <KpiCell label="Cases worked" value={data.dailyDOE} />
        <KpiCell label="Calls made" value={data.dailyCalls} />
        <KpiCell label="PTPs set" value={data.dailyPTPsCreated} />
        <KpiCell label="Collected" value={formatCurrency(data.dailyPaid, 'AED')} />
      </div>
      <div className="space-y-3 border-t border-[var(--color-border)] p-4">
        <ProgressRow
          label="Daily target"
          detail={hasTarget ? `${formatCurrency(data.dailyPaid, 'AED')} / ${formatCurrency(dailyTarget, 'AED')}` : '—'}
          percent={hasTarget ? (data.dailyPaid / dailyTarget) * 100 : null}
          unsetNote="Monthly target not set."
        />
        {hasTarget && (
          <ProgressRow
            label="Monthly target, month to date"
            detail={`${formatCurrency(data.monthlyPaid, 'AED')} / ${formatCurrency(data.target, 'AED')}`}
            percent={(data.monthlyPaid / data.target) * 100}
            unsetNote=""
          />
        )}
      </div>
    </article>
  );
};

// ─── Filtered cases view (drill-down) ───────────────────────────────────────────
const FilteredCasesView: React.FC<{
  status: string;
  cases: EnrichedCase[];
  onBack: () => void;
  onSelectCase: (caseId: string) => void;
}> = ({ status, cases, onBack, onSelectCase }) => (
  <div className="flex min-h-full flex-col">
    <PageHeader
      eyebrow="Day-end report"
      title={`Cases now in ${status}`}
      meta={`${plural(cases.length, 'case')} worked on the selected date`}
      actions={<HeaderButton onClick={onBack}>{ICONS.arrow('h-4 w-4')} Back to report</HeaderButton>}
    />
    <div className="pt-5">
      <section className={PANEL_CLASS}>
        {cases.length === 0 ? (
          <p className={EMPTY_CLASS}>No cases found for this status on the selected date.</p>
        ) : (
          <div className="overflow-auto">
            <table className="min-w-full">
              <thead>
                <tr>
                  <th scope="col" className={TH_CLASS}>Debtor</th>
                  <th scope="col" className={TH_CLASS}>Account</th>
                  <th scope="col" className={TH_CLASS}>Bank</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Outstanding balance</th>
                  <th scope="col" className={TH_CLASS}>Coordinator</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {cases.map(c => (
                  <tr key={c.id} onClick={() => onSelectCase(c.id)} className={ROW_CLASS}>
                    <td className={TD_CLASS}>{c.debtor.name}</td>
                    <td className={`${TD_CLASS} font-mono text-[12px]`}>{c.loan.accountNumber}</td>
                    <td className={TD_CLASS}>{c.loan.bank}</td>
                    <td className={`${TD_CLASS} text-right font-mono`}>{formatCurrency(c.loan.currentBalance, c.loan.currency)}</td>
                    <td className={TD_CLASS}>{c.officer.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  </div>
);


// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════
const TeamPerformanceReport: React.FC<TeamPerformanceReportProps> = ({
  cases, coordinators, date, setDate, onSelectOfficer, onBack, getDailySummaryAI, onSelectCase
}) => {
  const [selectedCrmStatus, setSelectedCrmStatus] = useState<string | null>(null);
  const [selectedOfficerFilter, setSelectedOfficerFilter] = useState<string>('all');
  const [casesTableExpanded, setCasesTableExpanded] = useState(false);

  const isTeamView = coordinators.length > 1;

  // Determine the active coordinators (all, or filtered by officer selector)
  const activeCoordinators = useMemo(() => {
    if (!isTeamView || selectedOfficerFilter === 'all') return coordinators;
    return coordinators.filter(c => c.id === selectedOfficerFilter);
  }, [coordinators, isTeamView, selectedOfficerFilter]);

  // ─── Core Data Computation ──────────────────────────────────────────────────
  const computedData = useMemo(() => {
    const relevantCaseIds = new Set(activeCoordinators.map(c => c.id));
    const relevantCases = cases.filter(c => relevantCaseIds.has(c.assignedOfficerId));

    // Daily actions
    const dailyActions = relevantCases.flatMap(c =>
      c.history
        .filter(h => (h.attributionDate || h.timestamp).startsWith(date))
        .map(h => ({ ...h, caseData: c }))
    );

    // Monthly actions
    const firstDayOfMonth = new Date(new Date(date).getFullYear(), new Date(date).getMonth(), 1);
    const monthlyActions = relevantCases.flatMap(c =>
      c.history
        .filter(h => new Date(h.attributionDate || h.timestamp) >= firstDayOfMonth)
        .map(h => ({ ...h, caseData: c }))
    );

    // ── Team Totals ──
    const casesWorkedSet = new Set(dailyActions.map(a => a.caseId));
    const dailyPaid = dailyActions
      .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid)
      .reduce((sum, a) => sum + convertToAED(a.amountPaid!, a.caseData.loan.currency), 0);
    const dailyCalls = dailyActions.filter(a => a.type === ActionType.SOFT_CALL).length;
    const dailyEmails = dailyActions.filter(a => a.type === ActionType.EMAIL_NOTICE).length;
    const casesWorkedCount = casesWorkedSet.size;

    // ── PTPs ──
    const todaysPTPs = new Set<string>();
    const ptpTotalAmount = { value: 0 };
    relevantCases.forEach(c => {
      c.auditLog.forEach(log => {
        if (log.details.includes("Status changed to PTP") && log.timestamp.startsWith(date)) {
          todaysPTPs.add(c.id);
        }
      });
    });
    // Also count from actions with promised amounts
    dailyActions.forEach(a => {
      if (a.promisedAmount) ptpTotalAmount.value += convertToAED(a.promisedAmount, a.caseData.loan.currency);
    });
    const dailyPTPsCreated = todaysPTPs.size;

    // ── Contact vs Non-Contact ──
    let contactCount = 0;
    let nonContactCount = 0;
    const caseContactMap = new Map<string, boolean>();
    dailyActions.forEach(a => {
      if (!caseContactMap.has(a.caseId)) {
        const isContact = a.caseData.contactStatus === 'Contact';
        caseContactMap.set(a.caseId, isContact);
        if (isContact) contactCount++; else nonContactCount++;
      }
    });

    // ── PTP Follow-ups Pending ──
    const ptpFollowUps = relevantCases.filter(c =>
      c.crmStatus === CRMStatus.PTP &&
      c.history.some(h => h.nextFollowUp && new Date(h.nextFollowUp) <= new Date(date + 'T23:59:59'))
    ).length;

    // ── Stale Cases (no contact in 3+ days) ──
    const threeDaysAgo = new Date(date);
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    const staleCases = relevantCases.filter(c => {
      if (c.crmStatus === CRMStatus.CLOSED || c.crmStatus === CRMStatus.WITHDRAWN) return false;
      const lastContact = c.lastContactDate ? new Date(c.lastContactDate) : null;
      return !lastContact || lastContact < threeDaysAgo;
    });

    // ── Withdrawal Risk ──
    const withdrawalRiskCases = relevantCases.filter(c =>
      c.crmStatus === CRMStatus.WDS ||
      c.crmStatus === CRMStatus.EXPIRE ||
      (c.crmStatus !== CRMStatus.CLOSED && c.crmStatus !== CRMStatus.WITHDRAWN && (() => {
        const lastContact = c.lastContactDate ? new Date(c.lastContactDate) : null;
        const sevenDaysAgo = new Date(date);
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        return (!lastContact || lastContact < sevenDaysAgo) && c.loan.currentBalance > 10000;
      })())
    );

    // ── Priority Cases for Tomorrow ──
    const priorityCases = relevantCases
      .filter(c =>
        c.crmStatus !== CRMStatus.CLOSED &&
        c.crmStatus !== CRMStatus.WITHDRAWN &&
        c.crmStatus !== CRMStatus.NIP
      )
      .sort((a, b) => {
        // PTP first, then UNDER_NEGO, then CB, then by balance
        const statusPriority: Record<string, number> = {
          [CRMStatus.PTP]: 1,
          [CRMStatus.UNDER_NEGO]: 2,
          [CRMStatus.CB]: 3,
        };
        const pa = statusPriority[a.crmStatus] || 10;
        const pb = statusPriority[b.crmStatus] || 10;
        if (pa !== pb) return pa - pb;
        return convertToAED(b.loan.currentBalance, b.loan.currency) - convertToAED(a.loan.currentBalance, a.loan.currency);
      });

    // ── Officer Snapshots (for team view) ──
    const snapshots = coordinators.map(coordinator => {
      const officerDailyActions = dailyActions.filter(a => a.officerId === coordinator.id);
      const officerDailyPaid = officerDailyActions
        .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid)
        .reduce((s, a) => s + convertToAED(a.amountPaid!, a.caseData.loan.currency), 0);
      const officerDailyDOE = new Set(officerDailyActions.map(a => a.caseId)).size;
      const officerDailyCalls = officerDailyActions.filter(a => a.type === ActionType.SOFT_CALL).length;

      const officerPTPs = new Set<string>();
      relevantCases.forEach(c => {
        c.auditLog.forEach(log => {
          if (log.details.includes("Status changed to PTP") && log.timestamp.startsWith(date) && log.userId === coordinator.id) {
            officerPTPs.add(c.id);
          }
        });
      });

      const monthlyPaid = monthlyActions
        .filter(a => a.officerId === coordinator.id && a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid)
        .reduce((sum, a) => sum + convertToAED(a.amountPaid!, a.caseData.loan.currency), 0);

      return {
        id: coordinator.id,
        name: coordinator.name,
        monthlyPaid,
        target: coordinator.target || 0,
        dailyPaid: officerDailyPaid,
        dailyDOE: officerDailyDOE,
        dailyCalls: officerDailyCalls,
        dailyPTPsCreated: officerPTPs.size,
        contribution: dailyPaid > 0 ? (officerDailyPaid / dailyPaid) * 100 : 0,
      };
    }).sort((a, b) => b.dailyPaid - a.dailyPaid);

    // ── Status Breakdowns ──
    const caseStatusesAfterWork: Record<string, { crmStatus: CRMStatus; subStatus: SubStatus }> = {};
    dailyActions.forEach(action => {
      caseStatusesAfterWork[action.caseId] = {
        crmStatus: action.caseData.crmStatus,
        subStatus: action.caseData.subStatus,
      };
    });
    const finalStatuses = Object.values(caseStatusesAfterWork);

    const crmStatusCounts = finalStatuses.reduce((acc, { crmStatus }) => {
      acc[crmStatus] = (acc[crmStatus] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const subStatusCounts = finalStatuses.reduce((acc, { subStatus }) => {
      acc[subStatus] = (acc[subStatus] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const crmStatusBreakdown = Object.entries(crmStatusCounts).map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count);
    const subStatusBreakdown = Object.entries(subStatusCounts).map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count);

    // ── Activity Timeline (hour-by-hour) ──
    const hourBucketCounts: Record<string, number> = {};
    dailyActions.forEach(a => {
      const bucket = getHourBucket(a.timestamp);
      hourBucketCounts[bucket] = (hourBucketCounts[bucket] || 0) + 1;
    });
    const activityTimeline = HOUR_BUCKET_ORDER
      .map(bucket => ({ name: bucket, count: hourBucketCounts[bucket] || 0 }))
      .filter(b => b.count > 0 || dailyActions.length > 0);

    // ── Payments Breakdown ──
    const payments = dailyActions
      .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid)
      .map(a => ({
        caseId: a.caseId,
        debtor: a.caseData.debtor.name,
        account: a.caseData.loan.accountNumber,
        bank: a.caseData.loan.bank,
        amount: a.amountPaid!,
        currency: a.caseData.loan.currency,
        amountAED: convertToAED(a.amountPaid!, a.caseData.loan.currency),
        type: a.paymentType || 'Payment',
        method: a.confirmationMethod || '--',
        time: formatTime(a.timestamp),
      }));

    // ── Cases Worked Detail ──
    const casesWorkedDetail: {
      caseId: string; debtor: string; account: string; bank: string;
      fromStatus: string; toStatus: string; actionType: string; notes: string; time: string;
    }[] = [];

    const caseActionMap = new Map<string, typeof dailyActions>();
    dailyActions.forEach(a => {
      if (!caseActionMap.has(a.caseId)) caseActionMap.set(a.caseId, []);
      caseActionMap.get(a.caseId)!.push(a);
    });

    caseActionMap.forEach((actions, caseId) => {
      const sorted = [...actions].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      const lastAction = sorted[sorted.length - 1];
      const firstAction = sorted[0];

      // Try to find status transitions from audit log
      const caseObj = lastAction.caseData;
      const relevantAuditLogs = caseObj.auditLog.filter(l => l.timestamp.startsWith(date));
      const statusChangeLog = relevantAuditLogs.find(l => l.details.includes('Status changed'));
      let fromStatus = caseObj.crmStatus;
      let toStatus = caseObj.crmStatus;
      if (statusChangeLog) {
        const match = statusChangeLog.details.match(/from (\S+) to (\S+)/);
        if (match) {
          fromStatus = match[1] as CRMStatus;
          toStatus = match[2] as CRMStatus;
        }
      }

      casesWorkedDetail.push({
        caseId,
        debtor: caseObj.debtor.name,
        account: caseObj.loan.accountNumber,
        bank: caseObj.loan.bank,
        fromStatus: String(fromStatus),
        toStatus: String(toStatus),
        actionType: sorted.map(a => a.type).filter((v, i, arr) => arr.indexOf(v) === i).join(', '),
        notes: lastAction.notes ? (lastAction.notes.length > 80 ? lastAction.notes.substring(0, 80) + '...' : lastAction.notes) : '--',
        time: formatTime(lastAction.timestamp),
      });
    });

    // ── Day against targets ──
    // Only targets that are set on the officer records count. No default target is assumed.
    const caseTarget = activeCoordinators.reduce((sum, c) => sum + (c.dailyTarget || 0), 0);
    const collectionTarget = activeCoordinators.reduce((sum, c) => sum + (c.target || 0) / WORKING_DAYS_PER_MONTH, 0);
    const contactAttempts = contactCount + nonContactCount;

    const dayTargets: DayTargets = {
      casesWorked: casesWorkedCount,
      caseTarget,
      contactCount,
      contactAttempts,
      collected: dailyPaid,
      collectionTarget,
    };

    // ── Day summary ──
    const daySummary = buildDaySummary(
      casesWorkedCount,
      dailyCalls,
      dailyPTPsCreated,
      ptpTotalAmount.value,
      dailyPaid,
      contactCount,
      contactAttempts,
      ptpFollowUps,
      staleCases,
      withdrawalRiskCases,
      priorityCases,
    );

    // ── Cases to work next: top 5 open cases by balance weighted by status ──
    // The weights only order the list. They are not recovery probabilities and are never shown.
    const nextCases = relevantCases
      .filter(c =>
        c.crmStatus !== CRMStatus.CLOSED &&
        c.crmStatus !== CRMStatus.WITHDRAWN &&
        c.crmStatus !== CRMStatus.NIP &&
        c.loan.currentBalance > 0
      )
      .map(c => {
        const balanceAED = convertToAED(c.loan.currentBalance, c.loan.currency);
        let statusWeight = 0.1;
        if (c.crmStatus === CRMStatus.PTP) statusWeight = 0.7;
        else if (c.crmStatus === CRMStatus.UNDER_NEGO) statusWeight = 0.5;
        else if (c.crmStatus === CRMStatus.CB) statusWeight = 0.4;
        else if (c.crmStatus === CRMStatus.RTP) statusWeight = 0.6;
        else if (c.crmStatus === CRMStatus.WIP) statusWeight = 0.35;
        else if (c.crmStatus === CRMStatus.FIP) statusWeight = 0.3;
        else if (c.crmStatus === CRMStatus.NEW) statusWeight = 0.2;
        else if (c.crmStatus === CRMStatus.DISPUTE) statusWeight = 0.15;
        else if (c.crmStatus === CRMStatus.NCC) statusWeight = 0.05;

        // Determine recommended action
        let action: 'call' | 'email' | 'legal' | 'settlement' = 'call';
        if (c.crmStatus === CRMStatus.PTP) action = 'call';
        else if (c.crmStatus === CRMStatus.UNDER_NEGO) action = 'settlement';
        else if (balanceAED > 50000 && statusWeight < 0.2) action = 'legal';
        else if (c.contactStatus === 'Non Contact') action = 'email';

        return {
          id: c.id,
          debtorName: c.debtor.name,
          account: c.loan.accountNumber,
          balanceAED,
          score: balanceAED * statusWeight,
          action,
          crmStatus: c.crmStatus,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    // Weekly target gap calculation
    const weeklyTarget = collectionTarget * WORKING_DAYS_PER_WEEK;
    const weeklyCollected = monthlyActions
      .filter(a => {
        const actionDate = new Date(a.attributionDate || a.timestamp);
        const reportDate = new Date(date);
        const startOfWeek = new Date(reportDate);
        startOfWeek.setDate(reportDate.getDate() - reportDate.getDay() + 1); // Monday
        return actionDate >= startOfWeek && actionDate <= reportDate;
      })
      .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid)
      .reduce((sum, a) => sum + convertToAED(a.amountPaid!, a.caseData.loan.currency), 0);
    const weeklyGap = Math.max(weeklyTarget - weeklyCollected, 0);

    const teamContactRate = (contactCount + nonContactCount) > 0
      ? (contactCount / (contactCount + nonContactCount)) * 100 : 0;

    // Best and worst performing officers
    const sortedByCollection = [...snapshots].sort((a, b) => b.dailyPaid - a.dailyPaid);
    const bestOfficer = sortedByCollection.length > 0 ? sortedByCollection[0] : null;
    const worstOfficer = sortedByCollection.length > 1 ? sortedByCollection[sortedByCollection.length - 1] : null;

    // ── Rule-based notes ──
    // 1. Focus Area: status with most stale cases
    const statusStaleCounts: Record<string, number> = {};
    staleCases.forEach(c => {
      statusStaleCounts[c.crmStatus] = (statusStaleCounts[c.crmStatus] || 0) + 1;
    });
    const focusAreaEntries = Object.entries(statusStaleCounts).sort((a, b) => b[1] - a[1]);
    const focusArea = focusAreaEntries.length > 0
      ? `${focusAreaEntries[0][0]} has ${focusAreaEntries[0][1]} open case${focusAreaEntries[0][1] !== 1 ? 's' : ''} with no contact for 3 days or more, the most of any status.`
      : 'Every open case has a contact logged in the last 3 days.';

    // 2. Quick Wins: cases close to settlement (UNDER_NEGO with moderate balance)
    const quickWinCases = relevantCases
      .filter(c => c.crmStatus === CRMStatus.UNDER_NEGO || c.crmStatus === CRMStatus.PTP)
      .sort((a, b) => convertToAED(a.loan.currentBalance, a.loan.currency) - convertToAED(b.loan.currentBalance, b.loan.currency))
      .slice(0, 3);
    const largestQuickWin = quickWinCases[quickWinCases.length - 1];
    const quickWins = largestQuickWin
      ? `${plural(quickWinCases.length, 'case')} in negotiation or PTP with the smallest balances, up to ${formatCurrency(convertToAED(largestQuickWin.loan.currentBalance, largestQuickWin.loan.currency), 'AED')}.`
      : 'No cases are in negotiation or PTP status.';

    // 3. Risk Alert: high-value cases with no contact in 5+ days
    const fiveDaysAgo = new Date(date);
    fiveDaysAgo.setDate(fiveDaysAgo.getDate() - 5);
    const riskAlertCases = relevantCases.filter(c => {
      if (c.crmStatus === CRMStatus.CLOSED || c.crmStatus === CRMStatus.WITHDRAWN) return false;
      const balanceAED = convertToAED(c.loan.currentBalance, c.loan.currency);
      if (balanceAED < 10000) return false;
      const lastContact = c.lastContactDate ? new Date(c.lastContactDate) : null;
      return !lastContact || lastContact < fiveDaysAgo;
    });
    const riskAlert = riskAlertCases.length > 0
      ? `${riskAlertCases.length} open case${riskAlertCases.length !== 1 ? 's' : ''} with a balance of AED 10,000 or more and no contact for 5 days or more. Combined balance: ${formatCurrency(riskAlertCases.reduce((s, c) => s + convertToAED(c.loan.currentBalance, c.loan.currency), 0), 'AED')}.`
      : 'Every open case with a balance of AED 10,000 or more has a contact logged in the last 5 days.';

    // 4. Resource Suggestion
    const officerCaseCounts = snapshots.map(s => ({ name: s.name, cases: s.dailyDOE, id: s.id })).sort((a, b) => a.cases - b.cases);
    const resourceSuggestion = officerCaseCounts.length >= 2 && officerCaseCounts[0].cases < officerCaseCounts[officerCaseCounts.length - 1].cases * 0.5
      ? `${officerCaseCounts[officerCaseCounts.length - 1].name} worked ${officerCaseCounts[officerCaseCounts.length - 1].cases} cases and ${officerCaseCounts[0].name} worked ${officerCaseCounts[0].cases}, less than half as many.`
      : officerCaseCounts.length >= 2
        ? 'No officer worked fewer than half the cases of the busiest officer.'
        : 'One officer selected, so there is no workload comparison.';

    return {
      teamTotal: { dailyPaid, dailyDOE: casesWorkedCount, dailyCalls, dailyEmails },
      snapshots,
      activityBreakdown: { crm: crmStatusBreakdown, sub: subStatusBreakdown },
      activityTimeline,
      payments,
      casesWorkedDetail,
      dayTargets,
      daySummary,
      nextCases,
      weeklyGap,
      weeklyCollected,
      weeklyTarget,
      teamContactRate,
      bestOfficer,
      worstOfficer,
      notes: { focusArea, quickWins, riskAlert, resourceSuggestion },
    };
  }, [cases, coordinators, activeCoordinators, date]);

  // ─── Drill-down for CRM status ────────────────────────────────────────────────
  const casesForSelectedStatus = useMemo(() => {
    if (!selectedCrmStatus) return [];
    const relevantCaseIds = new Set(activeCoordinators.map(c => c.id));
    const relevantCases = cases.filter(c => relevantCaseIds.has(c.assignedOfficerId));
    const dailyActions = relevantCases.flatMap(c =>
      c.history
        .filter(h => (h.attributionDate || h.timestamp).startsWith(date))
        .map(h => ({ ...h, caseData: c }))
    );
    const lastStatusMap = new Map<string, EnrichedCase>();
    for (const action of dailyActions) {
      lastStatusMap.set(action.caseId, action.caseData);
    }
    return Array.from(lastStatusMap.values()).filter(c => c.crmStatus === selectedCrmStatus);
  }, [selectedCrmStatus, cases, date, activeCoordinators]);

  // ─── Render: Filtered View ────────────────────────────────────────────────────
  if (selectedCrmStatus) {
    return (
      <FilteredCasesView
        status={selectedCrmStatus}
        cases={casesForSelectedStatus}
        onBack={() => setSelectedCrmStatus(null)}
        onSelectCase={onSelectCase}
      />
    );
  }

  const { teamTotal, dayTargets, nextCases, payments, casesWorkedDetail, notes } = computedData;
  const isWholeTeam = isTeamView && selectedOfficerFilter === 'all';
  const hasCollections = teamTotal.dailyPaid > 0;
  const hasWeeklyTarget = computedData.weeklyTarget > 0;
  const visibleCaseRows = casesTableExpanded ? casesWorkedDetail : casesWorkedDetail.slice(0, CASES_TABLE_PREVIEW_ROWS);
  const paymentsTotalAED = payments.reduce((s, p) => s + p.amountAED, 0);
  const metaLine = isTeamView
    ? 'Team activity for the selected date'
    : `${coordinators[0]?.name || 'Officer'}: activity for the selected date`;

  // ─── Render: Main Report ──────────────────────────────────────────────────────
  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="Day-end report"
        meta={metaLine}
        actions={
          <>
            {onBack && coordinators.length === 1 && (
              <HeaderButton onClick={onBack} aria-label="Back">
                {ICONS.arrow('h-4 w-4')} Back
              </HeaderButton>
            )}
            {isTeamView && (
              <label className="flex items-center gap-2 text-[12px] text-text-secondary">
                Officer
                <select
                  value={selectedOfficerFilter}
                  onChange={e => setSelectedOfficerFilter(e.target.value)}
                  className={FIELD_CLASS}
                >
                  <option value="all">All officers</option>
                  {coordinators.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label htmlFor="report-date" className="flex items-center gap-2 text-[12px] text-text-secondary">
              Date
              <input
                type="date"
                id="report-date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className={FIELD_CLASS}
              />
            </label>
          </>
        }
      />

      <div className="flex-1 space-y-5 py-5">
        {/* ── Day figures ── */}
        <div className={`${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-5`}>
          <KpiCell label="Collected" value={formatCurrency(teamTotal.dailyPaid, 'AED')} />
          <KpiCell label="Cases worked" value={teamTotal.dailyDOE.toLocaleString()} />
          <KpiCell label="Calls made" value={teamTotal.dailyCalls.toLocaleString()} />
          <KpiCell label="Emails sent" value={teamTotal.dailyEmails.toLocaleString()} />
          <KpiCell
            label="Worked cases marked as contact"
            value={dayTargets.contactAttempts > 0 ? `${computedData.teamContactRate.toFixed(1)}%` : '—'}
            sub={dayTargets.contactAttempts > 0 ? `${dayTargets.contactCount} of ${dayTargets.contactAttempts}` : 'No cases worked'}
          />
        </div>

        {isWholeTeam && hasCollections && computedData.bestOfficer && (
          <p className="text-[13px] text-text-secondary">
            Highest collection on this date: <span className="text-text-primary">{computedData.bestOfficer.name}</span>{' '}
            (<span className="font-mono text-text-primary">{formatCurrency(computedData.bestOfficer.dailyPaid, 'AED')}</span>).
            {computedData.worstOfficer && (
              <>
                {' '}Lowest: <span className="text-text-primary">{computedData.worstOfficer.name}</span>{' '}
                (<span className="font-mono text-text-primary">{formatCurrency(computedData.worstOfficer.dailyPaid, 'AED')}</span>).
              </>
            )}
          </p>
        )}

        {/* ── Day summary and targets ── */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DaySummaryPanel analysis={computedData.daySummary} onSelectCase={onSelectCase} />
          </div>
          <DayTargetsPanel targets={dayTargets} />
        </div>

        {/* ── Cases to work next ── */}
        <section className={PANEL_CLASS} aria-labelledby="next-cases-title">
          <div className={PANEL_HEAD_CLASS}>
            <h2 id="next-cases-title" className={PANEL_TITLE_CLASS}>Open cases to work next</h2>
            <span className={PANEL_NOTE_CLASS}>
              Top 5 open cases, ranked by balance weighted by case status (fixed weights, not a prediction).
            </span>
          </div>
          <div className="border-b border-[var(--color-border)] px-4 py-3 text-[13px] text-text-secondary">
            {!hasWeeklyTarget ? (
              <p>Weekly target gap is not shown because no monthly collection target is set.</p>
            ) : computedData.weeklyGap > 0 ? (
              <p>
                Collected this week: <span className="font-mono text-text-primary">{formatCurrency(computedData.weeklyCollected, 'AED')}</span> of{' '}
                <span className="font-mono text-text-primary">{formatCurrency(computedData.weeklyTarget, 'AED')}</span>.{' '}
                <span className="text-[var(--color-warning)]">
                  <span className="font-mono">{formatCurrency(computedData.weeklyGap, 'AED')}</span> short of the weekly target.
                </span>
              </p>
            ) : (
              <p>
                Collected this week: <span className="font-mono text-text-primary">{formatCurrency(computedData.weeklyCollected, 'AED')}</span> of{' '}
                <span className="font-mono text-text-primary">{formatCurrency(computedData.weeklyTarget, 'AED')}</span>.{' '}
                <span className="text-[var(--color-success)]">Weekly target met.</span>
              </p>
            )}
            {hasWeeklyTarget && (
              <p className={`mt-1 ${PANEL_NOTE_CLASS}`}>
                Weekly target is {WORKING_DAYS_PER_WEEK} daily targets. The week runs from Monday to the selected date, within the current month.
              </p>
            )}
          </div>
          {nextCases.length > 0 ? (
            <div className="overflow-auto">
              <table className="min-w-full">
                <thead>
                  <tr>
                    <th scope="col" className={`${TH_CLASS} text-right`}>No.</th>
                    <th scope="col" className={TH_CLASS}>Debtor</th>
                    <th scope="col" className={TH_CLASS}>Account</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Balance (AED)</th>
                    <th scope="col" className={TH_CLASS}>Status</th>
                    <th scope="col" className={TH_CLASS}>Suggested action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {nextCases.map((rc, i) => (
                    <tr key={rc.id} onClick={() => onSelectCase(rc.id)} className={ROW_CLASS}>
                      <td className={`${TD_CLASS} text-right font-mono text-text-tertiary`}>{i + 1}</td>
                      <td className={TD_CLASS}>{rc.debtorName}</td>
                      <td className={`${TD_CLASS} font-mono text-[12px]`}>{rc.account}</td>
                      <td className={`${TD_CLASS} text-right font-mono`}>{formatCurrency(rc.balanceAED, 'AED')}</td>
                      <td className={`${TD_CLASS} text-text-secondary`}>{rc.crmStatus}</td>
                      <td className={`${TD_CLASS} text-text-secondary`}>{NEXT_ACTION_LABELS[rc.action]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={EMPTY_CLASS}>No open cases with a balance.</p>
          )}
        </section>

        {/* ── Payments ── */}
        <section className={PANEL_CLASS} aria-labelledby="payments-title">
          <div className={PANEL_HEAD_CLASS}>
            <h2 id="payments-title" className={PANEL_TITLE_CLASS}>Payments</h2>
            {payments.length > 0 && (
              <span className="text-[12px] text-text-secondary">
                Total in AED: <span className="font-mono text-text-primary">{formatCurrency(paymentsTotalAED, 'AED')}</span>
              </span>
            )}
          </div>
          {payments.length > 0 ? (
            <div className="overflow-auto">
              <table className="min-w-full">
                <thead>
                  <tr>
                    <th scope="col" className={TH_CLASS}>Debtor</th>
                    <th scope="col" className={TH_CLASS}>Account</th>
                    <th scope="col" className={TH_CLASS}>Bank</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Amount</th>
                    <th scope="col" className={TH_CLASS}>Type</th>
                    <th scope="col" className={TH_CLASS}>Method</th>
                    <th scope="col" className={TH_CLASS}>Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {payments.map((p, i) => (
                    <tr key={i} onClick={() => onSelectCase(p.caseId)} className={ROW_CLASS}>
                      <td className={TD_CLASS}>{p.debtor}</td>
                      <td className={`${TD_CLASS} font-mono text-[12px]`}>{p.account}</td>
                      <td className={TD_CLASS}>{p.bank}</td>
                      <td className={`${TD_CLASS} text-right font-mono`}>{formatCurrency(p.amount, p.currency)}</td>
                      <td className={`${TD_CLASS} text-text-secondary`}>{p.type}</td>
                      <td className={`${TD_CLASS} text-text-secondary`}>{p.method}</td>
                      <td className={`${TD_CLASS} font-mono text-[12px] text-text-secondary`}>{p.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={EMPTY_CLASS}>No payments recorded on this date.</p>
          )}
        </section>

        {/* ── Charts ── */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className={PANEL_CLASS} aria-labelledby="crm-status-title">
            <div className={PANEL_HEAD_CLASS}>
              <h2 id="crm-status-title" className={PANEL_TITLE_CLASS}>Worked cases by CRM status</h2>
              <span className={PANEL_NOTE_CLASS}>Select a bar to list the cases</span>
            </div>
            {computedData.activityBreakdown.crm.length > 0 ? (
              <div className="p-4" style={{ height: `${Math.max(computedData.activityBreakdown.crm.length * 28 + 30, 120)}px` }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={computedData.activityBreakdown.crm} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--color-border)" />
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="status" stroke="var(--color-text-secondary)" className="text-xs" width={100} interval={0} />
                    <Tooltip content={<CustomActivityTooltip />} cursor={{ fill: 'var(--color-bg-tertiary)' }} />
                    <Bar dataKey="count" name="Cases" barSize={14} fill="var(--color-primary)" className="cursor-pointer" onClick={(data: any) => setSelectedCrmStatus(data.payload.status)} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <p className={EMPTY_CLASS}>No activity recorded on this date.</p>}
          </section>

          <section className={PANEL_CLASS} aria-labelledby="sub-status-title">
            <div className={PANEL_HEAD_CLASS}>
              <h2 id="sub-status-title" className={PANEL_TITLE_CLASS}>Worked cases by sub-status</h2>
            </div>
            {computedData.activityBreakdown.sub.length > 0 ? (
              <div className="p-4" style={{ height: `${Math.max(computedData.activityBreakdown.sub.length * 28 + 30, 120)}px` }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={computedData.activityBreakdown.sub} layout="vertical" margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--color-border)" />
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="status" stroke="var(--color-text-secondary)" className="text-xs" width={130} interval={0} />
                    <Tooltip content={<CustomActivityTooltip />} cursor={{ fill: 'var(--color-bg-tertiary)' }} />
                    <Bar dataKey="count" name="Cases" barSize={14} fill="var(--color-primary)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <p className={EMPTY_CLASS}>No activity recorded on this date.</p>}
          </section>

          <section className={`${PANEL_CLASS} lg:col-span-2`} aria-labelledby="timeline-title">
            <div className={PANEL_HEAD_CLASS}>
              <h2 id="timeline-title" className={PANEL_TITLE_CLASS}>Actions by time of day</h2>
              <span className={PANEL_NOTE_CLASS}>By the time each action was logged</span>
            </div>
            {computedData.activityTimeline.some(t => t.count > 0) ? (
              <div className="p-4" style={{ height: '250px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={computedData.activityTimeline} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                    <XAxis dataKey="name" className="text-xs" stroke="var(--color-text-secondary)" tick={{ fontSize: 11 }} />
                    <YAxis className="text-xs" stroke="var(--color-text-secondary)" allowDecimals={false} tickFormatter={formatAxisNumber} />
                    <Tooltip content={<CustomActivityTooltip />} cursor={{ fill: 'var(--color-bg-tertiary)' }} />
                    <Bar dataKey="count" name="Actions" barSize={32} fill="var(--color-primary)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <p className={EMPTY_CLASS}>No actions logged on this date.</p>}
          </section>
        </div>

        {/* ── Cases worked ── */}
        <section className={PANEL_CLASS} aria-labelledby="cases-worked-title">
          <div className={PANEL_HEAD_CLASS}>
            <h2 id="cases-worked-title" className={PANEL_TITLE_CLASS}>
              Cases worked <span className="ml-1 font-mono text-[12px] text-text-tertiary">{casesWorkedDetail.length}</span>
            </h2>
            {casesWorkedDetail.length > CASES_TABLE_PREVIEW_ROWS && (
              <button
                type="button"
                onClick={() => setCasesTableExpanded(!casesTableExpanded)}
                className="text-[12px] text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
              >
                {casesTableExpanded ? 'Show fewer' : `Show all ${casesWorkedDetail.length}`}
              </button>
            )}
          </div>
          {casesWorkedDetail.length > 0 ? (
            <div className="overflow-auto">
              <table className="min-w-full">
                <thead>
                  <tr>
                    <th scope="col" className={TH_CLASS}>Debtor</th>
                    <th scope="col" className={TH_CLASS}>Account</th>
                    <th scope="col" className={TH_CLASS}>Bank</th>
                    <th scope="col" className={TH_CLASS}>Status change</th>
                    <th scope="col" className={TH_CLASS}>Action type</th>
                    <th scope="col" className={TH_CLASS}>Notes</th>
                    <th scope="col" className={TH_CLASS}>Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {visibleCaseRows.map((row, i) => (
                    <tr key={i} onClick={() => onSelectCase(row.caseId)} className={ROW_CLASS}>
                      <td className={TD_CLASS}>{row.debtor}</td>
                      <td className={`${TD_CLASS} font-mono text-[12px]`}>{row.account}</td>
                      <td className={TD_CLASS}>{row.bank}</td>
                      <td className={`${TD_CLASS} text-[12px]`}>
                        {row.fromStatus === row.toStatus ? (
                          <span className="text-text-secondary">{row.toStatus}</span>
                        ) : (
                          <>
                            <span className="text-text-secondary">{row.fromStatus}</span>
                            <span className="mx-1 text-text-tertiary">to</span>
                            <span className="text-text-primary">{row.toStatus}</span>
                          </>
                        )}
                      </td>
                      <td className={`${TD_CLASS} text-[12px] text-text-secondary`}>{row.actionType}</td>
                      <td className={`${TD_CLASS} max-w-[220px] truncate text-[12px] text-text-secondary`} title={row.notes}>{row.notes}</td>
                      <td className={`${TD_CLASS} font-mono text-[12px] text-text-secondary`}>{row.time}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)]">
                    <td colSpan={3} className="px-4 py-2.5 text-[13px] font-medium text-text-primary">
                      Total: {plural(casesWorkedDetail.length, 'case')} worked
                    </td>
                    <td colSpan={4} className="px-4 py-2.5 text-right text-[13px] text-text-secondary">
                      {plural(teamTotal.dailyCalls, 'call')}, {plural(teamTotal.dailyEmails, 'email')}, collected{' '}
                      <span className="font-mono text-text-primary">{formatCurrency(teamTotal.dailyPaid, 'AED')}</span>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <p className={EMPTY_CLASS}>No cases were worked on the selected date.</p>
          )}
        </section>

        {/* ── Officer snapshots (team view) ── */}
        {isWholeTeam && (
          <section aria-labelledby="officers-title">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 id="officers-title" className={PANEL_TITLE_CLASS}>Officers</h2>
              <span className={PANEL_NOTE_CLASS}>{plural(computedData.snapshots.length, 'officer')}</span>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {computedData.snapshots.map(data => (
                <OfficerPerformanceSnapshot
                  key={data.id}
                  data={data}
                  onSelect={onSelectOfficer ? () => onSelectOfficer(data.id) : undefined}
                />
              ))}
            </div>
          </section>
        )}

        {/* ── Rule-based notes ── */}
        <section className={PANEL_CLASS} aria-labelledby="notes-title">
          <div className={PANEL_HEAD_CLASS}>
            <h2 id="notes-title" className={PANEL_TITLE_CLASS}>Rule-based notes</h2>
            <span className={PANEL_NOTE_CLASS}>Fixed checks on last-contact dates, balances and workload. Not a model.</span>
          </div>
          <dl className="divide-y divide-[var(--color-border)]">
            {[
              { title: 'Cases gone quiet', body: notes.focusArea },
              { title: 'Smallest balances in negotiation or PTP', body: notes.quickWins },
              { title: 'Large balances without contact', body: notes.riskAlert },
              { title: 'Workload', body: notes.resourceSuggestion },
            ].map(note => (
              <div key={note.title} className="grid gap-1 px-4 py-3 sm:grid-cols-[220px_1fr] sm:gap-4">
                <dt className="text-[13px] text-text-primary">{note.title}</dt>
                <dd className="text-[13px] leading-relaxed text-text-secondary">{note.body}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
};

export default TeamPerformanceReport;
