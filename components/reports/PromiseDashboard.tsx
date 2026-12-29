import React, { useMemo } from 'react';
import { EnrichedCase, User, CRMStatus } from '../../types';
import { formatCurrency, sumInAED } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

interface Props {
  allCases: EnrichedCase[];
  coordinators: User[];
  onSelectCase?: (id: string) => void;
}

const PromiseDashboard: React.FC<Props> = ({ allCases, coordinators, onSelectCase }) => {
  const now = new Date();

  const ptpData = useMemo(() => {
    const ptpCases = allCases.filter(c => c.crmStatus === CRMStatus.PTP);
    const allPtpActions = ptpCases.flatMap(c =>
      c.history.filter(h => h.promisedDate && h.promisedAmount).map(h => ({
        ...h,
        debtorName: c.debtor.name,
        accountNumber: c.loan?.accountNumber || '',
        bank: c.loan?.bank || '',
        officerName: c.officer?.name || '',
        currency: c.loan?.currency || 'AED',
      }))
    );

    const today = now.toISOString().split('T')[0];
    const dueToday = allPtpActions.filter(a => a.promisedDate === today);
    const overdue = allPtpActions.filter(a => a.promisedDate! < today);
    const upcoming7 = allPtpActions.filter(a => {
      const d = a.promisedDate!;
      const in7 = new Date(now.getTime() + 7 * 86400000).toISOString().split('T')[0];
      return d > today && d <= in7;
    });
    const upcoming30 = allPtpActions.filter(a => {
      const d = a.promisedDate!;
      const in30 = new Date(now.getTime() + 30 * 86400000).toISOString().split('T')[0];
      return d > today && d <= in30;
    });

    // Calendar heatmap — next 30 days
    const calendar: Array<{ date: string; day: string; count: number; amount: number }> = [];
    for (let i = 0; i < 30; i++) {
      const d = new Date(now.getTime() + i * 86400000);
      const dateStr = d.toISOString().split('T')[0];
      const dayActions = allPtpActions.filter(a => a.promisedDate === dateStr);
      calendar.push({
        date: dateStr,
        day: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2),
        count: dayActions.length,
        amount: sumInAED(dayActions, a => a.promisedAmount, a => a.currency),
      });
    }

    // Per-officer PTP summary
    const officerPtp = coordinators.map(o => {
      const cases = ptpCases.filter(c => c.assignedOfficerId === o.id);
      // A promise has no currency of its own, so it carries the currency of its case's loan.
      const actions = cases.flatMap(c => c.history
        .filter(h => h.promisedDate && h.promisedAmount)
        .map(h => ({ ...h, currency: c.loan?.currency || 'AED' })));
      const totalPromised = sumInAED(actions, a => a.promisedAmount, a => a.currency);
      const overdueCount = actions.filter(a => a.promisedDate! < today).length;
      return { name: o.name, caseCount: cases.length, totalPromised, overdueCount };
    }).filter(o => o.caseCount > 0).sort((a, b) => b.totalPromised - a.totalPromised);

    return { ptpCases, dueToday, overdue, upcoming7, upcoming30, calendar, officerPtp, allPtpActions };
  }, [allCases, coordinators]);

  const maxCalAmount = Math.max(...ptpData.calendar.map(c => c.amount), 1);

  return (
    <div className="min-h-full flex flex-col">
      <PageHeader
        eyebrow="Promises"
        title="Promises to pay"
        meta="Open promises, what falls due and when, and each officer's share."
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 lg:grid-cols-4`}>
          <KpiCell label="Active PTPs" value={ptpData.ptpCases.length} />
          <KpiCell label="Due today" value={ptpData.dueToday.length} tone={ptpData.dueToday.length > 0 ? 'warn' : undefined} />
          <KpiCell label="Overdue" value={ptpData.overdue.length} tone={ptpData.overdue.length > 0 ? 'bad' : undefined} />
          <KpiCell label="Next 7 days" value={ptpData.upcoming7.length} />
        </div>
      </PageHeader>

      <div className="flex-1 space-y-5 pt-5 animate-fade-in-up">
      {/* Calendar Heatmap */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
        <h3 className="text-sm font-semibold text-text-primary mb-3">PTP calendar, next 30 days</h3>
        <div className="grid grid-cols-10 sm:grid-cols-15 gap-1">
          {ptpData.calendar.map(d => {
            const intensity = d.amount / maxCalAmount;
            const bg = d.count === 0 ? 'var(--color-bg-tertiary)' : `color-mix(in srgb, var(--color-accent) ${Math.round(12 + intensity * 48)}%, var(--color-bg-tertiary))`;
            const isToday = d.date === now.toISOString().split('T')[0];
            return (
              <div
                key={d.date}
                title={`${d.date}: ${d.count} PTPs, ${formatCurrency(d.amount, 'AED')} (AED equivalent)`}
                className={`aspect-square rounded-md flex flex-col items-center justify-center text-[9px] cursor-pointer transition-transform hover:scale-110 ${isToday ? 'ring-2 ring-offset-1 ring-offset-[var(--color-bg-secondary)]' : ''}`}
                style={{ background: bg, '--tw-ring-color': isToday ? 'var(--color-text-primary)' : undefined } as React.CSSProperties}
              >
                <span className="font-mono font-medium" style={{ color: d.count > 0 ? 'var(--color-text-primary)' : 'var(--color-text-tertiary)' }}>{d.date.slice(8)}</span>
                <span className="text-[8px]" style={{ color: 'var(--color-text-tertiary)' }}>{d.day}</span>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3 mt-2 text-[10px] text-text-tertiary">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: 'var(--color-bg-tertiary)' }} /> No PTPs</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: 'color-mix(in srgb, var(--color-accent) 20%, var(--color-bg-tertiary))' }} /> Low</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: 'color-mix(in srgb, var(--color-accent) 60%, var(--color-bg-tertiary))' }} /> High</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Due Today List */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
          <h3 className="text-sm font-semibold text-text-primary mb-2">Due today ({ptpData.dueToday.length})</h3>
          <div className="space-y-1.5 max-h-[300px] overflow-y-auto">
            {ptpData.dueToday.length > 0 ? ptpData.dueToday.map((a, i) => (
              <div key={i} onClick={() => onSelectCase?.(a.caseId)} className="flex items-center justify-between p-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] cursor-pointer text-[11px]">
                <div>
                  <span className="font-semibold text-text-primary">{a.debtorName}</span>
                  <span className="text-text-tertiary ml-2">{a.bank}</span>
                </div>
                <span className="font-mono font-medium text-text-primary">{formatCurrency(a.promisedAmount || 0, a.currency)}</span>
              </div>
            )) : <p className="text-center text-text-tertiary py-4 text-[11px]">No PTPs due today</p>}
          </div>
        </div>

        {/* Per-Officer PTP */}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
          <h3 className="text-sm font-semibold text-text-primary">Officer PTP summary</h3>
          <p className="mb-2 text-[11px] text-text-tertiary">Promised totals in AED equivalent</p>
          <div className="space-y-1.5">
            {ptpData.officerPtp.map(o => (
              <div key={o.name} className="flex items-center justify-between p-2 rounded-lg bg-[var(--color-bg-tertiary)] text-[11px]">
                <div>
                  <span className="font-semibold text-text-primary">{o.name}</span>
                  <span className="text-text-tertiary ml-2">{o.caseCount} cases</span>
                  {o.overdueCount > 0 && <span className="ml-2 text-[var(--color-danger)]">({o.overdueCount} overdue)</span>}
                </div>
                <span className="font-mono font-medium text-text-primary">{formatCurrency(o.totalPromised, 'AED')}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};

export default PromiseDashboard;
