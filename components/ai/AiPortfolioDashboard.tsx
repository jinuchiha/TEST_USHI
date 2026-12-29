import React, { useState, useEffect } from 'react';
import { aiApi, PortfolioInsights } from '../../src/api';
import RecoveryScoreBadge from './RecoveryScoreBadge';
import { EnrichedCase } from '../../types';
import { formatCurrency } from '../../utils';

interface AiPortfolioDashboardProps {
  allCases: EnrichedCase[];
  onSelectCase?: (caseId: string) => void;
}

const AiPortfolioDashboard: React.FC<AiPortfolioDashboardProps> = ({
  allCases,
  onSelectCase,
}) => {
  const [insights, setInsights] = useState<PortfolioInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    setLoading(true);
    setHasError(false);
    aiApi.getPortfolioInsights()
      .then(r => { if (isCurrent) setInsights(r.data); })
      .catch(() => { if (isCurrent) setHasError(true); })
      .finally(() => { if (isCurrent) setLoading(false); });
    return () => { isCurrent = false; };
  }, [allCases.length]);

  if (loading) {
    return <div className="py-8 text-center text-sm text-text-secondary">Loading portfolio insights</div>;
  }
  if (hasError || !insights) {
    return (
      <div role="alert" className="panel p-6 text-sm text-text-secondary">
        Portfolio insights could not be loaded. Nothing is shown rather than an estimate.
      </div>
    );
  }

  const recoveryPct = insights.totalExposure > 0
    ? Math.round((insights.predictedRecovery / insights.totalExposure) * 100)
    : 0;

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* AI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="panel p-4">
          <p className="text-xs text-text-tertiary uppercase font-medium">Total Exposure</p>
          <p className="text-2xl font-bold text-text-primary mt-1">
            {formatCurrency(insights.totalExposure, 'AED')}
          </p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-text-tertiary uppercase font-medium">AI Predicted Recovery</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">
            {formatCurrency(insights.predictedRecovery, 'AED')}
          </p>
          <p className="text-xs text-text-tertiary">{recoveryPct}% of exposure</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-text-tertiary uppercase font-medium">High Risk Cases</p>
          <p className="text-2xl font-bold text-red-600 mt-1">{insights.highRiskCount}</p>
          <p className="text-xs text-text-tertiary">Require attention</p>
        </div>
        <div className="panel p-4">
          <p className="text-xs text-text-tertiary uppercase font-medium">Active Cases</p>
          <p className="text-2xl font-bold text-text-primary mt-1">
            {insights.riskDistribution.veryHigh + insights.riskDistribution.high +
             insights.riskDistribution.medium + insights.riskDistribution.low +
             insights.riskDistribution.veryLow}
          </p>
        </div>
      </div>

      {/* Risk Distribution */}
      <div className="panel p-5">
        <h3 className="text-sm font-bold text-text-primary mb-4">AI Risk Distribution</h3>
        <div className="flex items-end gap-1 h-24">
          {[
            { label: 'Very High', count: insights.riskDistribution.veryHigh, color: 'bg-red-500' },
            { label: 'High', count: insights.riskDistribution.high, color: 'bg-orange-500' },
            { label: 'Medium', count: insights.riskDistribution.medium, color: 'bg-amber-500' },
            { label: 'Low', count: insights.riskDistribution.low, color: 'bg-blue-500' },
            { label: 'Very Low', count: insights.riskDistribution.veryLow, color: 'bg-emerald-500' },
          ].map(item => {
            const total = Object.values(insights.riskDistribution).reduce((a: number, b: number) => a + b, 0);
            const pct = total > 0 ? (item.count / total) * 100 : 0;
            return (
              <div key={item.label} className="flex-1 flex flex-col items-center gap-1">
                <span className="text-[10px] text-text-tertiary font-medium">{item.count}</span>
                <div
                  className={`w-full rounded-t ${item.color} transition-all duration-500`}
                  style={{ height: `${Math.max(4, pct)}%` }}
                />
                <span className="text-[9px] text-text-tertiary text-center leading-tight">{item.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top Opportunities */}
      <div className="panel p-5">
        <h3 className="text-sm font-bold text-text-primary mb-3">Top Recovery Opportunities</h3>
        <div className="space-y-2">
          {insights.topOpportunities.slice(0, 8).map((opp, i) => (
            <div
              key={opp.caseId}
              onClick={() => onSelectCase?.(opp.caseId)}
              className="flex items-center justify-between p-2.5 rounded-lg hover:bg-[var(--color-bg-tertiary)] cursor-pointer transition"
            >
              <div className="flex items-center gap-3">
                <span className="text-xs text-text-tertiary w-5">{i + 1}.</span>
                <div>
                  <p className="text-sm font-medium text-text-primary">{opp.debtorName}</p>
                  <p className="text-xs text-text-tertiary">{formatCurrency(opp.balance, 'AED')} outstanding</p>
                </div>
              </div>
              <RecoveryScoreBadge score={opp.score} size="sm" showLabel={false} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default AiPortfolioDashboard;
