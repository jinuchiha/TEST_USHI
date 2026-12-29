import React from 'react';

export type KpiTone = 'good' | 'warn' | 'bad';

type KpiCellProps = {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  /** Only for figures that carry a state (overdue, breached, on target). Everything else is drawn in ink. */
  tone?: KpiTone;
  /** Server number still loading: show the current value greyed out. */
  pending?: boolean;
};

const KPI_TONE_CLASS: Record<KpiTone, string> = {
  good: 'text-[var(--color-success)]',
  warn: 'text-[var(--color-warning)]',
  bad: 'text-[var(--color-danger)]',
};

/**
 * Hairline grid that holds KpiCell children: one ruled block instead of a row of floating cards.
 * Add the column classes at the call site, e.g. `${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-6`.
 */
export const KPI_GRID_CLASS =
  'grid gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)]';

/** Table header cell: sentence case, 12px, tertiary ink on the tertiary surface. Use on every `<th>`. */
export const TABLE_HEAD_CLASS =
  'bg-[var(--color-bg-tertiary)] px-3 py-2 text-left text-[12px] font-medium text-text-tertiary whitespace-nowrap';

/** One figure in a KPI grid. Label in sentence case, figure in tabular mono. */
export function KpiCell({ label, value, sub, tone, pending }: KpiCellProps) {
  return (
    <div
      className={`flex min-w-0 flex-col bg-[var(--color-bg-secondary)] px-3.5 py-3 ${pending ? 'opacity-55' : ''}`}
      aria-busy={pending || undefined}
    >
      <p className="truncate text-[12px] text-text-tertiary">{label}</p>
      <p
        className={`mt-1 truncate font-mono text-[19px] font-medium leading-tight ${
          tone ? KPI_TONE_CLASS[tone] : 'text-text-primary'
        }`}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 truncate text-[11px] text-text-tertiary">{sub}</p>}
    </div>
  );
}

export default KpiCell;
