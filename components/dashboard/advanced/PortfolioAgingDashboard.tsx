import React, { useState, useEffect } from 'react';
import { useAuth } from '../../../src/contexts/AuthContext';
import { apiClient } from '../../../src/api/client';
import { EnrichedCase } from '../../../types';
import { formatCurrency, convertToAED } from '../../../utils';
import { PageHeader } from '../../shared/PageHeader';
import { KPI_GRID_CLASS } from '../../shared/KpiCell';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
/** The server adds this tip to every response regardless of the data, with an acceptance rate it does not measure. */
const CANNED_RECOMMENDATION_CATEGORY = 'Settlement Strategy';
/** Write-off urgency is a real state: days left before the write-off date on the loan. */
const URGENCY_TEXT_CLASS: Record<string, string> = {
  critical: 'text-[var(--color-danger)]',
  high: 'text-[var(--color-warning)]',
};
const URGENCY_LABEL: Record<string, string> = { critical: '14 days or less', high: '30 days or less', medium: '90 days or less' };

interface Props { allCases: EnrichedCase[]; }

const PortfolioAgingDashboard: React.FC<Props> = ({ allCases }) => {
  const { useApi } = useAuth();
  const [agingData, setAgingData] = useState<any>(null);
  const [dobInsights, setDobInsights] = useState<any[]>([]);
  const [writeOffAlerts, setWriteOffAlerts] = useState<any[]>([]);
  const [recommendations, setRecommendations] = useState<any[]>([]);

  useEffect(() => {
    if (useApi) {
      apiClient.get<any>('/api/ai/intelligence/aging').then(r => setAgingData(r.data)).catch(() => {});
      apiClient.get<any>('/api/ai/intelligence/dob-insights').then(r => setDobInsights(r.data || [])).catch(() => {});
      apiClient.get<any>('/api/ai/intelligence/write-off-alerts').then(r => setWriteOffAlerts(r.data || [])).catch(() => {});
      apiClient.get<any>('/api/ai/intelligence/portfolio-recommendations').then(r => setRecommendations(r.data || [])).catch(() => {});
    } else {
      // Offline: aging buckets computed from real cases (DPD from last payment date).
      // No recovery probabilities, age-group insights, write-off alerts or
      // "historical" recommendations are shown — there is no real source for them.
      const active = allCases.filter(c => !['Closed','Withdrawn'].includes(c.crmStatus));
      const now = Date.now();
      const defs = [
        { label: '0-30 Days', min: 0, max: 30, recommendation: 'Focus: Quick resolution through active negotiation' },
        { label: '31-60 Days', min: 31, max: 60, recommendation: 'Priority: Settlement offers and payment plans' },
        { label: '61-90 Days', min: 61, max: 90, recommendation: 'Escalate: Consider legal notices' },
        { label: '91-180 Days', min: 91, max: 180, recommendation: 'Legal: Initiate formal proceedings' },
        { label: '180+ Days', min: 181, max: Infinity, recommendation: 'Review: Assess for write-off' },
      ];
      const withDpd = active.filter(c => c.loan?.lpd).map(c => ({
        c, dpd: Math.max(0, Math.floor((now - new Date(c.loan.lpd as string).getTime()) / 86400000)),
      })).filter(x => !isNaN(x.dpd));
      const buckets = defs.map(d => {
        const inBucket = withDpd.filter(x => x.dpd >= d.min && x.dpd <= d.max);
        return {
          label: d.label, caseCount: inBucket.length,
          totalBalance: Math.round(inBucket.reduce((s, x) => s + convertToAED(x.c.loan.currentBalance || 0, x.c.loan.currency || 'AED'), 0)),
          recoveryProbability: null, recommendation: d.recommendation,
        };
      });
      setAgingData({ buckets, totalCases: active.length });
      setDobInsights([]);
      setWriteOffAlerts([]);
      setRecommendations([]);
    }
  }, [useApi, allCases.length]);

  const buckets: any[] = agingData?.buckets || [];
  const hasBucketedCases = buckets.some(b => b.caseCount > 0);
  // Only suggestions that come from a count in the data are shown.
  const dataRecommendations = recommendations.filter((r: any) => r.category !== CANNED_RECOMMENDATION_CATEGORY);
  const agingBasis = useApi
    ? 'Days since the last payment date, or since the case was created when there is none. Balances are added as recorded on each loan.'
    : 'Days since the last payment date, counted in this browser. Cases with no payment date are left out.';

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Dashboard"
        title="Portfolio aging"
        meta="Active cases grouped by days since last payment. The suggestions are fixed rules, not a model."
      />

      <div className="flex-1 space-y-5 pt-5">
        {/* Aging buckets */}
        <section aria-labelledby="aging-buckets-title">
          <h2 id="aging-buckets-title" className="text-[13px] font-medium text-text-primary">Aging buckets</h2>
          <p className="mb-2 mt-0.5 text-[12px] text-text-tertiary">{agingBasis}</p>
          {!agingData ? (
            <p className={`${PANEL_CLASS} px-4 py-6 text-[13px] text-text-secondary`}>Aging figures are not available.</p>
          ) : !hasBucketedCases ? (
            <p className={`${PANEL_CLASS} px-4 py-6 text-[13px] text-text-secondary`}>No active cases to place in an aging bucket.</p>
          ) : (
            <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-5`}>
              {buckets.map((b: any) => (
                <div key={b.label} className="bg-[var(--color-bg-secondary)] px-3.5 py-3">
                  <p className="text-[12px] text-text-tertiary">{String(b.label).replace(' Days', ' days')}</p>
                  <p className="mt-1 font-mono text-[19px] font-medium leading-tight text-text-primary">{Number(b.caseCount).toLocaleString()}</p>
                  <p className="mt-0.5 font-mono text-[12px] text-text-primary">{formatCurrency(b.totalBalance, 'AED')}</p>
                  {b.recommendation && (
                    <p className="mt-1.5 text-[11px] text-text-tertiary">Rule for this bucket: {String(b.recommendation).split(':')[0].toLowerCase()}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Write-off alerts */}
        {writeOffAlerts.length > 0 && (
          <section className={PANEL_CLASS} aria-labelledby="aging-writeoff-title">
            <div className="border-b border-[var(--color-border)] px-3 py-2.5">
              <h2 id="aging-writeoff-title" className="text-[13px] font-medium text-text-primary">Write-off dates within 90 days</h2>
              <p className="mt-0.5 text-[12px] text-text-tertiary">From the write-off date on each loan. The action shown is a fixed rule by days left.</p>
            </div>
            <ul className="divide-y divide-[var(--color-border)]">
              {writeOffAlerts.map((a: any) => (
                <li key={a.caseId} className="flex items-start justify-between gap-4 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[13px] text-text-primary">
                      {a.debtorName}
                      <span className="ml-2 font-mono">{formatCurrency(a.balance, 'AED')}</span>
                    </p>
                    <p className="mt-0.5 text-[12px] text-text-secondary">{String(a.recommendation || '').replace(/^URGENT:\s*/, '')}</p>
                  </div>
                  <div className="whitespace-nowrap text-right">
                    <p className={`font-mono text-[15px] font-medium ${URGENCY_TEXT_CLASS[a.urgency] || 'text-text-primary'}`}>{a.daysUntilWriteOff} days</p>
                    <p className="text-[11px] text-text-tertiary">{URGENCY_LABEL[a.urgency] || a.urgency}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Debtor age groups: counts only */}
          {dobInsights.length > 0 && (
            <section className={PANEL_CLASS} aria-labelledby="aging-dob-title">
              <div className="border-b border-[var(--color-border)] px-3 py-2.5">
                <h2 id="aging-dob-title" className="text-[13px] font-medium text-text-primary">Active cases by debtor age</h2>
                <p className="mt-0.5 text-[12px] text-text-tertiary">Counted from dates of birth on file. Debtors with no date of birth are left out.</p>
              </div>
              <dl className="divide-y divide-[var(--color-border)]">
                {dobInsights.map((d: any) => (
                  <div key={d.ageGroup} className="flex items-baseline justify-between px-3 py-2 text-[13px]">
                    <dt className="text-text-secondary">Age {d.ageGroup}</dt>
                    <dd className="font-mono text-text-primary">{Number(d.caseCount).toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {/* Rule-based suggestions */}
          {dataRecommendations.length > 0 && (
            <section className={PANEL_CLASS} aria-labelledby="aging-reco-title">
              <div className="border-b border-[var(--color-border)] px-3 py-2.5">
                <h2 id="aging-reco-title" className="text-[13px] font-medium text-text-primary">Rule-based suggestions</h2>
                <p className="mt-0.5 text-[12px] text-text-tertiary">Each line appears when a case count passes a fixed threshold.</p>
              </div>
              <ul className="divide-y divide-[var(--color-border)]">
                {dataRecommendations.map((r: any, i: number) => (
                  <li key={i} className="px-3 py-2.5">
                    <p className="text-[12px] text-text-tertiary">
                      {r.category}
                      {r.priority === 'high' && <span className="ml-2 text-text-secondary">High priority</span>}
                    </p>
                    <p className="mt-0.5 text-[13px] text-text-secondary">{r.message}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default PortfolioAgingDashboard;
