import React, { useMemo, useState } from 'react';
import { EnrichedCase, User, ActionType } from '../../types';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { banks } from '../../constants';
import { convertToAED, formatCurrency, formatAxisNumber } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

interface AnnualForecastReportProps {
  cases: EnrichedCase[];
  coordinators: User[];
}

const ACTUAL_KEY = 'Collected';
const TARGET_KEY = 'Monthly target';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS = 'h-9 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 text-[13px] text-text-primary focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]';

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-3 py-2 text-[12px]">
        <p className="mb-1 text-[13px] text-text-primary">{label}</p>
        {payload.map((p: any) => (
          <p key={p.name} className="text-text-secondary">
            {p.name}: <span className="font-mono text-text-primary">{p.value == null ? '—' : formatCurrency(p.value, 'AED')}</span>
          </p>
        ))}
      </div>
    );
  }
  return null;
};

const AnnualForecastReport: React.FC<AnnualForecastReportProps> = ({ cases, coordinators }) => {
    const [selectedCoordinatorId, setSelectedCoordinatorId] = useState('all');
    const [selectedBank, setSelectedBank] = useState('all');

    const reportData = useMemo(() => {
        let filteredCases = cases;
        if (selectedCoordinatorId !== 'all') {
            filteredCases = filteredCases.filter(c => c.assignedOfficerId === selectedCoordinatorId);
        }
        if (selectedBank !== 'all') {
            filteredCases = filteredCases.filter(c => c.loan.bank === selectedBank);
        }

        const targetCoordinators = selectedCoordinatorId === 'all' ? coordinators : coordinators.filter(c => c.id === selectedCoordinatorId);

        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth(); // 0-indexed

        const annualTarget = targetCoordinators.reduce((sum, c) => sum + (c.target || 0), 0) * 12;

        const allPayments = filteredCases.flatMap(c => 
        c.history
            .filter(h => h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid && new Date(h.timestamp).getFullYear() === currentYear)
            .map(h => ({
                amountAED: convertToAED(h.amountPaid!, c.loan.currency),
                month: new Date(h.timestamp).getMonth(),
            }))
        );

        const ytdCollections = allPayments.reduce((sum, p) => sum + p.amountAED, 0);

        const monthlyActuals = Array(12).fill(0);
        allPayments.forEach(p => {
            monthlyActuals[p.month] += p.amountAED;
        });

        const averageMonthlyCollection = currentMonth > 0 ? ytdCollections / (currentMonth + 1) : ytdCollections;
        const forecastedTotal = ytdCollections + (averageMonthlyCollection * (11 - currentMonth));
        const deficit = annualTarget - forecastedTotal;
        
        const monthlyTarget = annualTarget / 12;
        
        const chartData = Array.from({ length: 12 }, (_, i) => {
            const monthName = new Date(currentYear, i).toLocaleString('default', { month: 'short' });
            const actual = i <= currentMonth ? monthlyActuals[i] : null;
            
            return {
                name: monthName,
                [ACTUAL_KEY]: actual,
                [TARGET_KEY]: annualTarget > 0 ? monthlyTarget : null,
            };
        });

        return {
            annualTarget,
            ytdCollections,
            forecastedTotal,
            deficit,
            chartData,
            monthsCounted: currentMonth + 1,
            monthsRemaining: 11 - currentMonth,
        };
    }, [cases, coordinators, selectedCoordinatorId, selectedBank]);

    const hasTarget = reportData.annualTarget > 0;
    const hasCollections = reportData.ytdCollections > 0;
    const isShort = reportData.deficit > 0;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="Annual projection"
        meta="Collections this calendar year against the annual target, with a run-rate projection to year end."
        actions={
          <>
            <select aria-label="Coordinator" value={selectedCoordinatorId} onChange={e => setSelectedCoordinatorId(e.target.value)} className={FIELD_CLASS}>
                <option value="all">All coordinators</option>
                {coordinators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label="Bank" value={selectedBank} onChange={e => setSelectedBank(e.target.value)} className={FIELD_CLASS}>
                <option value="all">All banks</option>
                {banks.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </>
        }
      />

      <div className="flex-1 space-y-4 py-5">
        <div className={`${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-4`}>
          <KpiCell
            label="Annual target"
            value={hasTarget ? formatCurrency(reportData.annualTarget, 'AED') : '—'}
            sub={hasTarget ? 'Monthly officer targets x 12' : 'No monthly target set'}
          />
          <KpiCell label="Collected this year" value={formatCurrency(reportData.ytdCollections, 'AED')} />
          <KpiCell
            label="Projected year total"
            value={hasCollections ? formatCurrency(reportData.forecastedTotal, 'AED') : '—'}
            sub={hasCollections ? 'Run-rate estimate' : 'No collections to project from'}
          />
          <KpiCell
            label={!hasTarget || !hasCollections ? 'Projected gap to target' : isShort ? 'Projected shortfall' : 'Projected surplus'}
            value={hasTarget && hasCollections ? formatCurrency(Math.abs(reportData.deficit), 'AED') : '—'}
            tone={hasTarget && hasCollections ? (isShort ? 'warn' : 'good') : undefined}
          />
        </div>

        <p className="text-[12px] text-text-tertiary">
          Projection basis: collections recorded this year, plus the average of the {reportData.monthsCounted} month{reportData.monthsCounted !== 1 ? 's' : ''} so far
          for each of the {reportData.monthsRemaining} remaining month{reportData.monthsRemaining !== 1 ? 's' : ''}. The current month is counted as a full month. Not a model.
          {selectedBank !== 'all' && ' Targets are set per officer and are not split by bank, so the target here is the full officer target.'}
        </p>

        <section className={PANEL_CLASS} aria-labelledby="annual-chart-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
            <h2 id="annual-chart-title" className="text-[13px] font-medium text-text-primary">Collected by month</h2>
            {hasCollections && (
              <div className="flex items-center gap-4 text-[12px] text-text-secondary">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--color-primary)]" aria-hidden="true" />{ACTUAL_KEY}</span>
                {hasTarget && (
                  <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-[var(--color-accent)]" aria-hidden="true" />{TARGET_KEY}</span>
                )}
              </div>
            )}
          </div>
          {hasCollections ? (
            <div className="p-4" style={{ width: '100%', height: 360 }}>
              <ResponsiveContainer>
                <AreaChart data={reportData.chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                  <XAxis dataKey="name" stroke="var(--color-text-secondary)" className="text-xs" tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--color-text-secondary)" className="text-xs" tickFormatter={formatAxisNumber} tickLine={false} axisLine={false} />
                  <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'var(--color-border-strong)' }} />
                  <Area type="monotone" dataKey={TARGET_KEY} stroke="var(--color-accent)" strokeDasharray="5 4" fill="none" strokeWidth={1.5} isAnimationActive={false} />
                  <Area type="monotone" dataKey={ACTUAL_KEY} stroke="var(--color-primary)" fill="var(--color-primary)" fillOpacity={0.08} strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="px-4 py-8 text-center text-[13px] text-text-secondary">No payments are recorded this year for this selection.</p>
          )}
        </section>
      </div>
    </div>
  );
};

export default AnnualForecastReport;
