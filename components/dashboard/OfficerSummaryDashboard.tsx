import React, { useMemo } from 'react';
import { EnrichedCase, User, CRMStatus, ActionType } from '../../types';
import { convertToAED, formatCurrency } from '../../utils';
import PerformanceLeaderboard from '../reports/PerformanceLeaderboard';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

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
    <div className="min-h-full flex flex-col">
      <PageHeader
        eyebrow="Performance"
        title="Officer ranking"
        meta="Active coordinators ranked by collections this month."
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 lg:grid-cols-4`}>
          <KpiCell label="Officers" value={stats.activeOfficers} />
          <KpiCell label="Active cases" value={stats.activeCases.toLocaleString()} />
          <KpiCell label="Active PTPs" value={stats.ptpCases.toLocaleString()} />
          <KpiCell label="Collected this month" value={formatCurrency(stats.collectedAED, 'AED')} />
        </div>
      </PageHeader>
      <div className="flex-1 pt-5">
        <PerformanceLeaderboard coordinators={coordinators} cases={cases} />
      </div>
    </div>
  );
};

export default OfficerSummaryDashboard;
