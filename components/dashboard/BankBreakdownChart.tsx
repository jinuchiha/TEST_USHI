import React, { useMemo } from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from 'recharts';
import { EnrichedCase } from '../../types';
import EmptyState from '../shared/EmptyState';

interface BankBreakdownChartProps {
    cases: EnrichedCase[];
}

/** Categorical chart colours, from tokens so they follow the theme. Twelve, so a legend never repeats a colour. */
export const CHART_SERIES_COLORS: readonly string[] = Array.from({ length: 12 }, (_, i) => `var(--color-series-${i + 1})`);

const CustomTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 py-1.5">
        <p className="text-[13px] text-text-primary">{payload[0].name}: <span className="font-mono">{payload[0].value.toLocaleString()}</span> cases</p>
      </div>
    );
  }
  return null;
};

const BankBreakdownChart: React.FC<BankBreakdownChartProps> = ({ cases }) => {
    const bankData = useMemo(() => {
        const bankCounts = cases.reduce((acc, curr) => {
            const bankName = curr.loan?.bank || 'Unknown';
            acc[bankName] = (acc[bankName] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);
        return Object.entries(bankCounts).map(([name, value]) => ({ name, value: value as number })).sort((a,b) => b.value - a.value);
    }, [cases]);

    if (bankData.length === 0) return <EmptyState isCompact title="No cases to chart" />;

    return (
        <div style={{ width: '100%', height: 200 }}>
             <ResponsiveContainer>
                <PieChart>
                    <Pie data={bankData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={40} outerRadius={60} fill="var(--color-series-1)" stroke="var(--color-bg-secondary)" paddingAngle={2}>
                        {
                        // Fix: Explicitly cast array length to a Number to resolve an arithmetic operation error.
                        bankData.map((entry, index) => <Cell key={`cell-${index}`} fill={CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length]} />)
                        }
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                    <Legend iconSize={10} wrapperStyle={{fontSize: '12px', color: 'var(--color-text-secondary)'}}/>
                </PieChart>
            </ResponsiveContainer>
        </div>
    );
};

export default BankBreakdownChart;