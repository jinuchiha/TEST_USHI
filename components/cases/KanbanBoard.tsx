import React, { useMemo, useState } from 'react';
import { EnrichedCase, User, CRMStatus } from '../../types';
import { formatCurrency, sumInAED } from '../../utils';
import { PageHeader } from '../shared/PageHeader';

interface Props {
  cases: EnrichedCase[];
  onSelectCase: (id: string) => void;
  currentUser: User;
}

const STAGES = [
  { key: 'CB', label: 'Callback' },
  { key: 'PTP', label: 'Promise to pay' },
  { key: 'UNDER NEGO', label: 'Negotiation' },
  { key: 'FIP', label: 'Follow in progress' },
  { key: 'WIP', label: 'Work in process' },
  { key: 'Closed', label: 'Closed / paid' },
];

const KanbanBoard: React.FC<Props> = ({ cases, onSelectCase, currentUser }) => {
  const [draggedCase, setDraggedCase] = useState<string | null>(null);

  const columns = useMemo(() => {
    return STAGES.map(stage => {
      const stageCases = cases.filter(c => c.crmStatus === stage.key);
      return {
        ...stage,
        cases: stageCases.slice(0, 20), // Limit per column for performance
        total: stageCases.length,
        // Cards show each loan in its own currency; the column total is converted to AED.
        balance: sumInAED(stageCases, c => c.loan?.currentBalance, c => c.loan?.currency),
      };
    });
  }, [cases]);

  const activeCount = cases.filter(c => !['Closed', 'Withdrawn'].includes(c.crmStatus)).length;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Cases"
        title="Pipeline board"
        meta={<><span className="font-mono text-text-primary">{activeCount}</span> active cases across {STAGES.length} stages</>}
      />

      <div className="flex flex-1 gap-3 overflow-x-auto pb-4 pt-5" style={{ minHeight: '70vh' }}>
        {columns.map(col => (
          <div
            key={col.key}
            className="flex w-64 flex-shrink-0 flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]"
            onDragOver={e => e.preventDefault()}
          >
            {/* Column header */}
            <div className="border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-3 py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-text-primary">{col.label}</span>
                <span className="font-mono text-[12px] text-text-secondary">{col.total}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-text-tertiary"><span className="font-mono text-text-secondary">{formatCurrency(col.balance, 'AED')}</span> outstanding, AED equivalent</p>
            </div>

            {/* Cards */}
            <div className="flex-1 space-y-2 overflow-y-auto p-2" style={{ maxHeight: '65vh' }}>
              {col.cases.map(c => (
                <div
                  key={c.id}
                  draggable
                  onDragStart={() => setDraggedCase(c.id)}
                  onDragEnd={() => setDraggedCase(null)}
                  onClick={() => onSelectCase(c.id)}
                  className={`cursor-pointer rounded-md border bg-[var(--color-bg-elevated)] p-2.5 hover:border-[var(--color-border-strong)] ${
                    draggedCase === c.id ? 'border-dashed opacity-50' : 'border-[var(--color-border)]'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="max-w-[140px] truncate text-xs font-medium text-text-primary">{c.debtor.name}</span>
                    <span className={`h-2 w-2 rounded-full ${c.contactStatus === 'Contact' ? 'bg-[var(--color-success)]' : 'bg-[var(--color-danger)]'}`} title={c.contactStatus} />
                  </div>
                  <p className="font-mono text-[11px] text-text-tertiary">{c.loan?.accountNumber}</p>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="font-mono text-[12px] font-medium text-text-primary">{formatCurrency(c.loan?.currentBalance || 0, c.loan?.currency || 'AED')}</span>
                    <span className="text-[10px] text-text-tertiary">{c.loan?.bank?.split(' ').slice(0, 2).join(' ')}</span>
                  </div>
                  {c.subStatus && (
                    <span className="mt-1 inline-block rounded-sm border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-1.5 py-0.5 text-[10px] text-text-tertiary">{c.subStatus}</span>
                  )}
                </div>
              ))}
              {col.cases.length === 0 && (
                <div className="py-8 text-center text-[11px] text-text-tertiary">No cases</div>
              )}
              {col.total > 20 && (
                <div className="py-2 text-center text-[11px] text-text-tertiary">+{col.total - 20} more cases</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default KanbanBoard;
