import React, { useState, useEffect } from 'react';
import { apiClient } from '../../src/api/client';
import { formatCurrency } from '../../utils';
import { EnrichedCase } from '../../types';
import { KpiCell, KPI_GRID_CLASS, type KpiTone } from '../shared/KpiCell';

interface ForecastData {
  monthly: Array<{
    month: string;
    predicted: number;
    lower: number;
    upper: number;
    isHistorical: boolean;
    actual?: number;
  }>;
  quarterlyForecast: Array<{
    quarter: string;
    predicted: number;
    lower: number;
    upper: number;
  }>;
  annualForecast: { predicted: number; lower: number; upper: number };
  trend: 'improving' | 'stable' | 'declining';
  trendPct: number;
  confidenceNote: string;
}

interface ForecastChartProps {
  allCases: EnrichedCase[];
}

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const MONTHS_SHOWN = 18;
/** The server compares the last 3 months with the 3 before them, so a trend needs 6 months. */
const MONTHS_NEEDED_FOR_TREND = 6;
const TREND_LABEL: Record<ForecastData['trend'], string> = {
  improving: 'Improving',
  stable: 'Stable',
  declining: 'Declining',
};
const TREND_TONE: Record<ForecastData['trend'], KpiTone | undefined> = {
  improving: 'good',
  stable: undefined,
  declining: 'bad',
};

const ForecastChart: React.FC<ForecastChartProps> = ({ allCases }) => {
  const [forecast, setForecast] = useState<ForecastData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    setLoading(true);
    setHasError(false);
    apiClient.get<{ data: ForecastData }>('/api/ai/forecast')
      .then(res => { if (isCurrent) setForecast(res.data); })
      .catch(() => { if (isCurrent) setHasError(true); })
      .finally(() => { if (isCurrent) setLoading(false); });
    return () => { isCurrent = false; };
  }, [allCases.length]);

  if (loading) return <div className="py-8 text-center text-sm text-text-secondary">Loading projection</div>;
  if (hasError || !forecast) {
    return (
      <div role="alert" className={`${PANEL_CLASS} p-6 text-sm text-text-secondary`}>
        The projection could not be loaded. Nothing is shown rather than an estimate.
      </div>
    );
  }

  const historyMonths = forecast.monthly.filter(m => m.isHistorical).length;
  // With no recorded collections the server falls back to pipeline balance times a fixed
  // assumed rate. That figure is not derived from anything collected, so it is not shown.
  if (historyMonths === 0) {
    return (
      <div className={`${PANEL_CLASS} p-6 text-sm text-text-secondary`}>
        No collections are recorded yet, so there is nothing to project from.
      </div>
    );
  }

  const hasTrend = historyMonths >= MONTHS_NEEDED_FOR_TREND;
  const shownMonths = forecast.monthly.slice(-MONTHS_SHOWN);
  const maxVal = Math.max(...shownMonths.map(x => x.upper || x.predicted));
  const trendSub = forecast.trendPct !== 0
    ? `${forecast.trendPct > 0 ? '+' : ''}${forecast.trendPct}% last 3 months vs the 3 before`
    : 'Last 3 months vs the 3 before';

  return (
    <div className="space-y-5">
      <p className="text-[12px] text-text-tertiary">
        Projection from {historyMonths} {historyMonths === 1 ? 'month' : 'months'} of recorded collections: a smoothed
        trend with fixed seasonal factors. The range is a fixed band that widens each month, not a statistical
        interval. This is arithmetic on past totals, not a trained model.
      </p>

      <div className={`${KPI_GRID_CLASS} grid-cols-1 sm:grid-cols-3`}>
        <KpiCell
          label="Projected next 12 months"
          value={formatCurrency(forecast.annualForecast.predicted, 'AED')}
          sub={`Range ${formatCurrency(forecast.annualForecast.lower, 'AED')} to ${formatCurrency(forecast.annualForecast.upper, 'AED')}`}
        />
        <KpiCell
          label="Collections trend"
          value={hasTrend ? TREND_LABEL[forecast.trend] : '\u2014'}
          tone={hasTrend ? TREND_TONE[forecast.trend] : undefined}
          sub={hasTrend ? trendSub : `Needs ${MONTHS_NEEDED_FOR_TREND} months of collections`}
        />
        <KpiCell label="Months of history used" value={historyMonths.toLocaleString()} />
      </div>

      <section className={`${PANEL_CLASS} p-4`} aria-labelledby="forecast-quarterly-title">
        <h3 id="forecast-quarterly-title" className="mb-3 text-[13px] font-medium text-text-primary">Projection by quarter</h3>
        {forecast.quarterlyForecast.length === 0 ? (
          <p className="text-[13px] text-text-secondary">No projected quarters to show.</p>
        ) : (
          <div className={`${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-4`}>
            {forecast.quarterlyForecast.map(q => (
              <KpiCell
                key={q.quarter}
                label={`${q.quarter} of the projection`}
                value={formatCurrency(q.predicted, 'AED')}
                sub={`${formatCurrency(q.lower, 'AED')} to ${formatCurrency(q.upper, 'AED')}`}
              />
            ))}
          </div>
        )}
      </section>

      <section className={`${PANEL_CLASS} p-4`} aria-labelledby="forecast-monthly-title">
        <h3 id="forecast-monthly-title" className="mb-3 text-[13px] font-medium text-text-primary">Collected and projected by month</h3>
        <div className="flex h-40 items-end gap-1 overflow-x-auto pb-6">
          {shownMonths.map(m => {
            const pct = maxVal > 0 ? (m.predicted / maxVal) * 100 : 0;
            const upperPct = maxVal > 0 ? (m.upper / maxVal) * 100 : 0;

            return (
              <div key={m.month} className="group relative flex h-full min-w-[28px] flex-1 flex-col items-center justify-end">
                <div className="absolute bottom-full z-20 mb-1 hidden whitespace-nowrap rounded-md border border-[var(--color-border)] bg-[var(--color-bg-elevated)] p-2 text-[12px] text-text-secondary group-hover:block">
                  <p className="font-medium text-text-primary">{m.month}</p>
                  <p>{m.isHistorical ? 'Collected' : 'Projected'}: <span className="font-mono text-text-primary">{formatCurrency(m.predicted, 'AED')}</span></p>
                  {!m.isHistorical && (
                    <p className="text-text-tertiary">Range {formatCurrency(m.lower, 'AED')} to {formatCurrency(m.upper, 'AED')}</p>
                  )}
                </div>
                {!m.isHistorical && (
                  <div
                    className="absolute bottom-0 w-full rounded-t-sm bg-[var(--color-accent)] opacity-20"
                    style={{ height: `${upperPct}%` }}
                  />
                )}
                <div
                  className={`relative z-10 w-full rounded-t-sm ${m.isHistorical ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-accent)]'}`}
                  style={{ height: `${Math.max(2, pct)}%` }}
                />
                <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 font-mono text-[10px] text-text-tertiary">
                  {m.month.slice(5)}
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-text-tertiary">
          <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-[var(--color-primary)]" /> Collected</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-[var(--color-accent)]" /> Projected</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-[var(--color-accent)] opacity-20" /> Upper end of range</span>
        </div>
      </section>
    </div>
  );
};

export default ForecastChart;
