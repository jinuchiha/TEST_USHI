import React from 'react';

interface KpiCardProps { 
    title: string; 
    value: React.ReactNode; 
    icon: React.ReactNode; 
    iconBg?: string;
    valueColor?: string;
    trendValue?: string;
    trendDirection?: 'up' | 'down' | 'neutral';
}

/**
 * Standalone KPI tile. Drawn as a ruled ledger cell: label, then the figure in tabular mono ink.
 * `icon`, `iconBg` and `valueColor` are still accepted so existing callers compile, but are not drawn:
 * a different colour and icon per number was decoration, not information.
 */
const KpiCard: React.FC<KpiCardProps> = ({ title, value, trendValue, trendDirection }) => {
    const trendColor = trendDirection === 'up'
        ? 'text-[var(--color-success)]'
        : trendDirection === 'down'
        ? 'text-[var(--color-danger)]'
        : 'text-text-secondary';
    const trendMark = trendDirection === 'up' ? '\u2191' : trendDirection === 'down' ? '\u2193' : '';

    return (
        <div className="flex h-full flex-col rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-3.5">
            <p className="text-[12px] text-text-tertiary">{title}</p>
            <p className="mt-1 font-mono text-[22px] font-medium leading-tight text-text-primary">{value}</p>
            {trendValue && (
                <p className={`mt-2 text-[12px] font-medium ${trendColor}`}>
                    {trendMark} {trendValue} vs yesterday
                </p>
            )}
        </div>
    );
};

export default KpiCard;
