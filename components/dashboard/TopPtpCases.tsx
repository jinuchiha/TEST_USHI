import React, { useMemo } from 'react';
import { EnrichedCase } from '../../types';
import Card from '../shared/Card';
import { formatCurrency, formatDate } from '../../utils';
import { ICONS } from '../../constants';
import EmptyState from '../shared/EmptyState';

interface PtpCasesListProps {
  ptpCases: EnrichedCase[];
  onSelectCase: (caseId: string) => void;
  cardClassName?: string;
  cardStyle?: React.CSSProperties;
}

interface EnrichedPtp {
  caseId: string;
  debtorName: string;
  bank: string;
  accountNumber: string;
  outstanding: number;
  currency: string;
  promisedAmount: number;
  promisedDate: string | null;
  status: 'overdue' | 'today' | 'upcoming' | 'unknown';
}

const todayStr = (): string => new Date().toISOString().split('T')[0];

const computeStatus = (promisedDate: string | null): EnrichedPtp['status'] => {
  if (!promisedDate) return 'unknown';
  const t = todayStr();
  if (promisedDate < t) return 'overdue';
  if (promisedDate === t) return 'today';
  return 'upcoming';
};

const STATUS_STYLE: Record<EnrichedPtp['status'], { label: string; bg: string; color: string }> = {
  overdue: { label: 'OVERDUE', bg: 'rgba(220,38,38,0.12)', color: '#DC2626' },
  today: { label: 'TODAY', bg: 'rgba(242,140,40,0.15)', color: '#F28C28' },
  upcoming: { label: 'UPCOMING', bg: 'rgba(56,189,248,0.12)', color: '#0284C7' },
  unknown: { label: '—', bg: 'var(--color-bg-tertiary)', color: 'var(--color-text-tertiary)' },
};

const PtpCasesList: React.FC<PtpCasesListProps> = ({ ptpCases, onSelectCase, cardClassName, cardStyle }) => {
  const enriched = useMemo<EnrichedPtp[]>(() => {
    const list: EnrichedPtp[] = ptpCases.map(c => {
      const ptpAction = c.history.find(h => h.promisedDate);
      const promisedDate = ptpAction?.promisedDate || null;
      return {
        caseId: c.id,
        debtorName: c.debtor.name,
        bank: c.loan.bank,
        accountNumber: c.loan.accountNumber,
        outstanding: c.loan.currentBalance,
        currency: c.loan.currency,
        promisedAmount: ptpAction?.promisedAmount || 0,
        promisedDate,
        status: computeStatus(promisedDate),
      };
    });
    // Sort: overdue first (oldest promise first), then today, then upcoming (nearest first)
    return list.sort((a, b) => {
      const rank = { overdue: 0, today: 1, upcoming: 2, unknown: 3 };
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      if (a.promisedDate && b.promisedDate) return a.promisedDate.localeCompare(b.promisedDate);
      return b.outstanding - a.outstanding;
    });
  }, [ptpCases]);

  return (
    <Card className={`!p-0 h-full flex flex-col ${cardClassName || ''}`} style={cardStyle}>
      <div className="p-4 border-b border-border">
        <h3 className="text-lg font-semibold text-text-primary">PTP Cases ({enriched.length})</h3>
        <p className="text-sm text-text-secondary">Sorted by urgency — overdue first</p>
      </div>
      <div className="flex-grow overflow-y-auto max-h-[500px]">
        {enriched.length > 0 ? (
          <ul className="divide-y divide-border">
            {enriched.map((p) => {
              const style = STATUS_STYLE[p.status];
              return (
                <li key={p.caseId} onClick={() => onSelectCase(p.caseId)}
                  className="p-3 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer transition-colors">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm text-text-primary truncate">{p.debtorName}</p>
                      <p className="text-[11px] text-text-secondary mt-0.5">
                        {p.bank} · <span className="font-mono">{p.accountNumber}</span>
                      </p>
                    </div>
                    <span className="text-[9px] font-black tracking-wider px-1.5 py-0.5 rounded uppercase whitespace-nowrap"
                      style={{ background: style.bg, color: style.color }}>{style.label}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-[10px]">
                    <div>
                      <p className="text-text-tertiary uppercase tracking-wider">O/S</p>
                      <p className="font-bold text-danger" style={{ color: '#DC2626' }}>
                        {formatCurrency(p.outstanding, p.currency)}
                      </p>
                    </div>
                    <div>
                      <p className="text-text-tertiary uppercase tracking-wider">Promised</p>
                      <p className="font-bold" style={{ color: '#16A34A' }}>
                        {p.promisedAmount > 0 ? formatCurrency(p.promisedAmount, p.currency) : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-text-tertiary uppercase tracking-wider">Due</p>
                      <p className="font-bold" style={{ color: style.color }}>
                        {p.promisedDate ? formatDate(p.promisedDate) : '—'}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="p-8 flex items-center justify-center h-full">
            <EmptyState
              icon={ICONS.calendar('w-16 h-16')}
              title="No PTP Cases"
              description="There are currently no active cases with a 'Promise to Pay' status. Create a PTP by logging an action with status PTP on a case."
            />
          </div>
        )}
      </div>
    </Card>
  );
};

export default PtpCasesList;
