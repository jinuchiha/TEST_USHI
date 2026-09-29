import React, { useState, useEffect } from 'react';
import { useAuth } from '../../../src/contexts/AuthContext';
import { apiClient } from '../../../src/api/client';
import { EnrichedCase, User, Role, ActionType } from '../../../types';
import { formatCurrency, convertToAED } from '../../../utils';
import RecoveryScoreBadge from '../../ai/RecoveryScoreBadge';
import { usePortfolioSummary } from '../../../hooks/usePortfolioSummary';
import SummarySourceBadge from '../SummarySourceBadge';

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

const CEOAdvancedDashboard: React.FC<Props> = ({ allCases, coordinators, onSelectCase }) => {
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
  const tileStyle = kpiPending ? { opacity: 0.55 } : undefined;
  const fallbackExposure = activeCases.reduce((s, c) => s + convertToAED(c.loan?.currentBalance || 0, c.loan?.currency || 'AED'), 0);
  const totalExposure = server?.outstanding.aed ?? fallbackExposure;
  const activeCount = server?.cases.active ?? activeCases.length;
  const ptpCount = server?.cases.ptp ?? ptpCases.length;
  const closedThisMonth = server?.cases.closedInPeriod ?? countClosedThisMonth(allCases);

  // Recovery funnel (whole portfolio, all-time)
  const funnel = [
    { stage: 'Total Cases', count: allCases.length, color: 'bg-blue-500' },
    { stage: 'Contacted', count: allCases.filter(c => c.contactStatus === 'Contact').length, color: 'bg-indigo-500' },
    { stage: 'PTP', count: ptpCases.length, color: 'bg-amber-500' },
    { stage: 'Paid/Settled', count: closedCases, color: 'bg-emerald-500' },
  ];

  // Risk distribution
  const riskDist = { high: 0, medium: 0, low: 0 };
  activeCases.forEach(c => {
    const score = (['PTP', 'UNDER NEGO', 'FIP'].includes(c.crmStatus)) ? 60 : (['CB', 'WIP'].includes(c.crmStatus)) ? 40 : 20;
    if (score >= 60) riskDist.low++;
    else if (score >= 30) riskDist.medium++;
    else riskDist.high++;
  });
  const riskTotal = riskDist.high + riskDist.medium + riskDist.low;

  return (
    <div className="p-4 sm:p-6 space-y-6 animate-fade-in-up">
      <div className="flex items-center gap-2">
        <h2 className="text-xl font-bold text-text-primary">CEO Command Center</h2>
        <SummarySourceBadge isLoading={kpiPending} isEstimate={!server && !!summary.error} />
      </div>

      {/* Row 1: KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="panel p-4" style={tileStyle} aria-busy={kpiPending || undefined}>
          <p className="text-[10px] uppercase text-text-tertiary font-semibold">Total Exposure</p>
          <p className="text-xl font-bold text-text-primary mt-1">{formatCurrency(totalExposure, 'AED')}</p>
        </div>
        <div className="panel p-4" style={tileStyle} aria-busy={kpiPending || undefined}>
          <p className="text-[10px] uppercase text-text-tertiary font-semibold">Active Cases</p>
          <p className="text-xl font-bold text-primary mt-1">{activeCount}</p>
        </div>
        <div className="panel p-4" style={tileStyle} aria-busy={kpiPending || undefined}>
          <p className="text-[10px] uppercase text-text-tertiary font-semibold">PTP Cases</p>
          <p className="text-xl font-bold text-amber-600 mt-1">{ptpCount}</p>
        </div>
        <div className="panel p-4" style={tileStyle} aria-busy={kpiPending || undefined}>
          <p className="text-[10px] uppercase text-text-tertiary font-semibold">Closed This Month</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">{closedThisMonth}</p>
        </div>
        {attendanceSnapshot && (
          <div className="panel p-4">
            <p className="text-[10px] uppercase text-text-tertiary font-semibold">Attendance Today</p>
            <p className="text-xl font-bold text-text-primary mt-1">
              {attendanceSnapshot.present}/{attendanceSnapshot.totalEmployees}
            </p>
            <p className="text-[10px] text-text-tertiary">{attendanceSnapshot.onLeave} on leave</p>
          </div>
        )}
      </div>

      {/* Row 2: Funnel + Risk + Forecast */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recovery Funnel */}
        <div className="panel p-5">
          <h3 className="text-sm font-bold text-text-primary mb-4">Recovery Funnel</h3>
          <div className="space-y-3">
            {funnel.map((f, i) => (
              <div key={f.stage}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-text-secondary">{f.stage}</span>
                  <span className="font-semibold text-text-primary">{f.count}</span>
                </div>
                <div className="h-3 bg-[var(--color-bg-tertiary)] rounded-full overflow-hidden">
                  <div
                    className={`h-full ${f.color} rounded-full transition-all duration-700`}
                    style={{ width: `${funnel[0].count > 0 ? (f.count / funnel[0].count) * 100 : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Risk Distribution */}
        <div className="panel p-5">
          <h3 className="text-sm font-bold text-text-primary mb-4">AI Risk Distribution</h3>
          <div className="flex items-center justify-center gap-6">
            {[
              { label: 'High Risk', count: riskDist.high, pct: riskTotal > 0 ? Math.round((riskDist.high / riskTotal) * 100) : 0, color: 'text-red-600' },
              { label: 'Medium', count: riskDist.medium, pct: riskTotal > 0 ? Math.round((riskDist.medium / riskTotal) * 100) : 0, color: 'text-amber-600' },
              { label: 'Low Risk', count: riskDist.low, pct: riskTotal > 0 ? Math.round((riskDist.low / riskTotal) * 100) : 0, color: 'text-emerald-600' },
            ].map(r => (
              <div key={r.label} className="text-center">
                <p className={`text-2xl font-bold ${r.color}`}>{r.pct}%</p>
                <p className="text-xs text-text-tertiary">{r.label}</p>
                <p className="text-[10px] text-text-tertiary">{r.count} cases</p>
              </div>
            ))}
          </div>
          {forecastSummary && (
            <div className="mt-4 p-3 bg-primary/5 rounded-lg text-center">
              <p className="text-xs text-text-secondary">
                AI Forecast (monthly avg): <span className="font-bold text-primary">
                  {formatCurrency(forecastSummary.annualForecast?.predicted / 12 || 0, 'AED')}
                </span>
                {forecastSummary.annualForecast?.lower != null && forecastSummary.annualForecast?.upper != null && (
                  <span className="block text-[10px] text-text-tertiary">
                    Range: {formatCurrency(forecastSummary.annualForecast.lower / 12, 'AED')} - {formatCurrency(forecastSummary.annualForecast.upper / 12, 'AED')}
                  </span>
                )}
              </p>
            </div>
          )}
        </div>

        {/* Top Officer */}
        <div className="panel p-5">
          <h3 className="text-sm font-bold text-text-primary mb-4">Top Performers (This Week)</h3>
          <div className="space-y-2">
            {leaderboard.length === 0 && (
              <p className="text-xs text-text-tertiary">No payments recorded this week.</p>
            )}
            {leaderboard.slice(0, 5).map((o: any) => (
              <div key={o.officerName} className="flex items-center justify-between text-xs p-2 rounded-lg bg-[var(--color-bg-tertiary)]">
                <div className="flex items-center gap-2">
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    o.rank === 1 ? 'bg-amber-400 text-white' : o.rank === 2 ? 'bg-gray-300 text-gray-700' : 'bg-orange-300 text-white'
                  }`}>{o.rank}</span>
                  <span className="font-medium text-text-primary">{o.officerName}</span>
                </div>
                <span className="font-semibold text-emerald-600">{formatCurrency(o.totalCollected, 'AED')}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CEOAdvancedDashboard;
