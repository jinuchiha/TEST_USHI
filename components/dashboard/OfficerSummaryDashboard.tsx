import React, { useMemo } from 'react';
import { EnrichedCase, User, CRMStatus, ActionType } from '../../types';
import { convertToAED, formatCurrency } from '../../utils';
import PerformanceLeaderboard from '../reports/PerformanceLeaderboard';

interface OfficerSummaryDashboardProps {
  coordinators: User[];
  cases: EnrichedCase[];
}

const computeMonthlyCollected = (cases: EnrichedCase[]): number => {
  const now = new Date();
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let total = 0;
  for (const c of cases) {
    for (const h of c.history) {
      if (h.type !== ActionType.PAYMENT_RECEIVED || !h.amountPaid) continue;
      const t = new Date(h.attributionDate || h.timestamp).getTime();
      if (t >= firstOfMonth) total += convertToAED(h.amountPaid, c.loan.currency);
    }
  }
  return total;
};

const OfficerSummaryDashboard: React.FC<OfficerSummaryDashboardProps> = ({ coordinators, cases }) => {
  const stats = useMemo(() => {
    const activeOfficers = coordinators.length;
    const activeCases = cases.filter(c => c.crmStatus !== CRMStatus.CLOSED && c.crmStatus !== CRMStatus.WITHDRAWN).length;
    const ptpCases = cases.filter(c => c.crmStatus === CRMStatus.PTP).length;
    const collectedAED = computeMonthlyCollected(cases);
    return { activeOfficers, activeCases, ptpCases, collectedAED };
  }, [coordinators, cases]);

  return (
    <div className="min-h-full flex flex-col" style={{ background: 'var(--color-bg-primary)' }}>
      <div style={{ background: 'linear-gradient(135deg, #06111F 0%, #0D1F3C 60%, #1B2A4A 100%)', flexShrink: 0 }}>
        <div className="px-6 pt-5 pb-5 flex items-end justify-between flex-wrap gap-4">
          <div>
            <p className="text-[10px] font-black tracking-[0.25em] uppercase mb-1" style={{ color: '#F28C28' }}>PERFORMANCE</p>
            <h1 className="text-4xl font-black text-white leading-none tracking-tight">Officer Leaderboard</h1>
            <p className="text-[12px] text-white/60 mt-2">Live ranking of all active coordinators by month-to-date collections.</p>
          </div>
          <div className="flex items-center gap-5">
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wider text-white/50">Officers</p>
              <p className="text-2xl font-black text-white">{stats.activeOfficers}</p>
            </div>
            <div className="w-px h-9 bg-white/15" />
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wider text-white/50">Active Cases</p>
              <p className="text-2xl font-black text-white">{stats.activeCases.toLocaleString()}</p>
            </div>
            <div className="w-px h-9 bg-white/15" />
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wider text-white/50">Active PTPs</p>
              <p className="text-2xl font-black" style={{ color: '#F28C28' }}>{stats.ptpCases.toLocaleString()}</p>
            </div>
            <div className="w-px h-9 bg-white/15" />
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-wider text-white/50">Collected (MTD)</p>
              <p className="text-2xl font-black text-emerald-400">{formatCurrency(stats.collectedAED, 'AED')}</p>
            </div>
          </div>
        </div>
      </div>
      <div className="p-4 md:p-6 flex-1">
        <PerformanceLeaderboard coordinators={coordinators} cases={cases} />
      </div>
    </div>
  );
};

export default OfficerSummaryDashboard;
