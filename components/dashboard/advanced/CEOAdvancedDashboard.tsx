import React, { useState, useEffect } from 'react';
import { useAuth } from '../../../src/contexts/AuthContext';
import { apiClient } from '../../../src/api/client';
import { EnrichedCase, User, ActionType } from '../../../types';
import { formatCurrency, convertToAED } from '../../../utils';
import { usePortfolioSummary } from '../../../hooks/usePortfolioSummary';
import SummarySourceBadge from '../SummarySourceBadge';
import { PageHeader } from '../../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../../shared/KpiCell';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';

/**
 * Fallback for "Closed This Month": a case counts when it is Closed now and its latest Status Update
 * (the one that closed it) happened this calendar month — same rule as the server's closedInPeriod.
 */
export function countClosedThisMonth(cases: EnrichedCase[], now: Date = new Date()): number {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  return cases.filter(c => {
    if (c.crmStatus !== 'Closed') return false;
    const lastUpdate = (c.history || [])
      .filter(h => h.type === ActionType.STATUS_UPDATE)
      .reduce((max, h) => Math.max(max, new Date(h.timestamp).getTime() || 0), 0);
    return lastUpdate >= monthStart && lastUpdate < nextMonthStart;
  }).length;
}

interface Props {
  allCases: EnrichedCase[];
  coordinators: User[];
  onSelectCase?: (caseId: string) => void;
}

const CEOAdvancedDashboard: React.FC<Props> = ({ allCases, coordinators }) => {
  const { useApi } = useAuth();
  const [attendanceSnapshot, setAttendanceSnapshot] = useState<any>(null);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [forecastSummary, setForecastSummary] = useState<any>(null);

  useEffect(() => {
    if (useApi) {
      apiClient.get<any>('/api/hr/attendance/today').then(r => setAttendanceSnapshot(r.data)).catch(() => {});
      apiClient.get<any>('/api/productivity/leaderboard?period=week').then(r => setLeaderboard(r.data || [])).catch(() => {});
      apiClient.get<any>('/api/ai/forecast').then(r => setForecastSummary(r.data)).catch(() => {});
    } else {
      // Offline: no attendance source, so show nothing. Leaderboard is computed from
      // payments actually recorded on cases in the last 7 days.
      setAttendanceSnapshot(null);
      const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const rows = coordinators.map(u => ({
        officerName: u.name, agentCode: u.agentCode,
        totalCollected: Math.round(allCases
          .filter(c => c.assignedOfficerId === u.id)
          .flatMap(c => (c.history || [])
            .filter(h => h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid && new Date(h.timestamp).getTime() >= weekAgo)
            .map(h => convertToAED(h.amountPaid!, c.loan?.currency || 'AED')))
          .reduce((s, v) => s + v, 0)),
      }))
        .filter(r => r.totalCollected > 0)
        .sort((a, b) => b.totalCollected - a.totalCollected)
        .slice(0, 5)
        .map((r, i) => ({ ...r, rank: i + 1 }));
      setLeaderboard(rows);
    }
  }, [useApi, coordinators, allCases]);


  const activeCases = allCases.filter(c => !['Closed', 'Withdrawn'].includes(c.crmStatus));
  const ptpCases = activeCases.filter(c => c.crmStatus === 'PTP');
  const closedCases = allCases.filter(c => c.crmStatus === 'Closed').length;

  // Headline tiles come from the server's SQL aggregates (current month, reporting time zone). The values
  // below are the in-browser fallback shown greyed while loading and marked "offline estimate" on error.
  const summary = usePortfolioSummary();
  const server = summary.data;
  const kpiPending = !server && summary.isLoading;
  const fallbackExposure = activeCases.reduce((s, c) => s + convertToAED(c.loan?.currentBalance || 0, c.loan?.currency || 'AED'), 0);
  const totalExposure = server?.outstanding.aed ?? fallbackExposure;
  const activeCount = server?.cases.active ?? activeCases.length;
  const ptpCount = server?.cases.ptp ?? ptpCases.length;
  const closedThisMonth = server?.cases.closedInPeriod ?? countClosedThisMonth(allCases);

  // Case stages (cases loaded in this browser, all-time)
  const funnel = [
    { stage: 'All cases', count: allCases.length },
    { stage: 'Contacted', count: allCases.filter(c => c.contactStatus === 'Contact').length },
    { stage: 'Open promise to pay', count: ptpCases.length },
    { stage: 'Closed', count: closedCases },
  ];

  // Status grouping: a fixed mapping from CRM status to three groups. Not a risk model.
  const riskDist = { high: 0, medium: 0, low: 0 };
  activeCases.forEach(c => {
    const score = (['PTP', 'UNDER NEGO', 'FIP'].includes(c.crmStatus)) ? 60 : (['CB', 'WIP'].includes(c.crmStatus)) ? 40 : 20;
    if (score >= 60) riskDist.low++;
    else if (score >= 30) riskDist.medium++;
    else riskDist.high++;
  });
  const riskTotal = riskDist.high + riskDist.medium + riskDist.low;
  const statusGroups = [
    { label: 'Promise or negotiation', hint: 'PTP, Under nego, FIP', count: riskDist.low },
    { label: 'Being worked', hint: 'CB, WIP', count: riskDist.medium },
    { label: 'Other statuses', hint: 'Everything else', count: riskDist.high },
  ];

  const annualPredicted = forecastSummary?.annualForecast?.predicted;
  const hasProjection = typeof annualPredicted === 'number' && Number.isFinite(annualPredicted);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Dashboard"
        title="Headline figures"
        meta={<SummarySourceBadge isLoading={kpiPending} isEstimate={!server && !!summary.error} />}
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 ${attendanceSnapshot ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
          <KpiCell label="Total exposure" value={formatCurrency(totalExposure, 'AED')} pending={kpiPending} />
          <KpiCell label="Active cases" value={activeCount} pending={kpiPending} />
          <KpiCell label="PTP cases" value={ptpCount} pending={kpiPending} />
          <KpiCell label="Closed this month" value={closedThisMonth} pending={kpiPending} />
          {attendanceSnapshot && (
            <KpiCell
              label="Attendance today"
              value={`${attendanceSnapshot.present}/${attendanceSnapshot.totalEmployees}`}
              sub={`${attendanceSnapshot.onLeave} on leave`}
            />
          )}
        </div>
      </PageHeader>

      <div className="grid flex-1 grid-cols-1 content-start gap-4 pt-5 lg:grid-cols-3">
        {/* Case stages */}
        <section className={`${PANEL_CLASS} p-4`} aria-labelledby="ceo-stages-title">
          <h2 id="ceo-stages-title" className="text-[13px] font-medium text-text-primary">Case stages</h2>
          <p className="mb-3 mt-0.5 text-[12px] text-text-tertiary">Counted from the cases loaded in this browser, all time.</p>
          {allCases.length === 0 ? (
            <p className="text-[13px] text-text-secondary">No cases loaded.</p>
          ) : (
            <div className="space-y-3">
              {funnel.map(f => (
                <div key={f.stage}>
                  <div className="mb-1 flex justify-between text-[12px]">
                    <span className="text-text-secondary">{f.stage}</span>
                    <span className="font-mono text-text-primary">{f.count.toLocaleString()}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
                    <div className="h-full bg-[var(--color-primary)]" style={{ width: `${(f.count / funnel[0].count) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Status grouping + projection */}
        <section className={`${PANEL_CLASS} p-4`} aria-labelledby="ceo-groups-title">
          <h2 id="ceo-groups-title" className="text-[13px] font-medium text-text-primary">Active cases by status group</h2>
          <p className="mb-3 mt-0.5 text-[12px] text-text-tertiary">A fixed grouping of CRM statuses. Not a risk score.</p>
          {riskTotal === 0 ? (
            <p className="text-[13px] text-text-secondary">No active cases.</p>
          ) : (
            <dl className="divide-y divide-[var(--color-border)]">
              {statusGroups.map(g => (
                <div key={g.label} className="flex items-baseline justify-between gap-3 py-2">
                  <dt className="min-w-0">
                    <span className="block text-[13px] text-text-primary">{g.label}</span>
                    <span className="block text-[11px] text-text-tertiary">{g.hint}</span>
                  </dt>
                  <dd className="whitespace-nowrap font-mono text-[13px] text-text-primary">
                    {g.count.toLocaleString()} <span className="text-text-tertiary">({Math.round((g.count / riskTotal) * 100)}%)</span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {hasProjection && (
            <div className="mt-3 border-t border-[var(--color-border)] pt-3">
              <p className="flex items-baseline justify-between gap-3 text-[13px] text-text-secondary">
                Projected monthly collection
                <span className="font-mono text-text-primary">{formatCurrency(annualPredicted / 12, 'AED')}</span>
              </p>
              <p className="mt-1 text-[11px] text-text-tertiary">
                Rule-based estimate: smoothed trend of past monthly collections with fixed seasonal and pipeline factors, averaged over the next 12 months.
              </p>
            </div>
          )}
        </section>

        {/* Top collectors */}
        <section className={`${PANEL_CLASS} p-4`} aria-labelledby="ceo-top-title">
          <h2 id="ceo-top-title" className="mb-3 text-[13px] font-medium text-text-primary">Top collectors this week</h2>
          {leaderboard.length === 0 ? (
            <p className="text-[13px] text-text-secondary">No payments recorded this week.</p>
          ) : (
            <ol className="divide-y divide-[var(--color-border)]">
              {leaderboard.slice(0, 5).map((o: any) => (
                <li key={o.officerName} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-4 font-mono text-[12px] text-text-tertiary">{o.rank}</span>
                    <span className="truncate text-text-primary">{o.officerName}</span>
                  </span>
                  <span className="whitespace-nowrap font-mono text-text-primary">{formatCurrency(o.totalCollected, 'AED')}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
};

export default CEOAdvancedDashboard;
