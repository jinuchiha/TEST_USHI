import React, { useMemo } from 'react';
import { EnrichedCase, User, ActionType } from '../../types';
import { formatCurrency, convertToAED, formatAxisNumber } from '../../utils';
import Card from '../shared/Card';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from 'recharts';
import DashboardMetricsGrid from './DashboardMetricsGrid';
import { ICONS } from '../../constants';
import PerformanceLeaderboard from '../reports/PerformanceLeaderboard';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import EmptyState from '../shared/EmptyState';
import { CHART_SERIES_COLORS } from './BankBreakdownChart';

interface CEODashboardProps {
  allCases: EnrichedCase[];
  coordinators: User[];
  onOpenSendNotificationModal: () => void;
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 py-1.5">
        <p className="text-[12px] text-text-tertiary">{`Day ${label}`}</p>
        <p className="font-mono text-[13px] text-text-primary">{formatCurrency(payload[0].value, 'AED')}</p>
      </div>
    );
  }
  return null;
};

const CustomBankTooltip = ({ active, payload }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 py-1.5">
        <p className="text-[12px] text-text-tertiary">{payload[0].name}</p>
        <p className="text-[13px] text-text-primary"><span className="font-mono">{payload[0].value.toLocaleString()}</span> cases</p>
      </div>
    );
  }
  return null;
};

const CEODashboard: React.FC<CEODashboardProps> = ({ allCases, coordinators, onOpenSendNotificationModal }) => {
    
    const stats = useMemo(() => {
        const now = new Date();
        const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        
        const allHistory = allCases.flatMap(c => c.history.map(h => ({ ...h, currency: c.loan.currency })));
        
        const monthlyPayments = allHistory.filter(h => {
            if (h.type !== ActionType.PAYMENT_RECEIVED || !h.amountPaid) return false;
            const actionDate = new Date(h.attributionDate || h.timestamp);
            return actionDate >= firstDayOfMonth;
        });
        
        const monthlyTrendData = Array.from({ length: now.getDate() }, (_, i) => {
            const day = i + 1;
            const date = new Date(now.getFullYear(), now.getMonth(), day);
            const dateString = date.toISOString().split('T')[0];
            
            const dailyTotal = monthlyPayments
                .filter(p => (p.attributionDate || p.timestamp).startsWith(dateString))
                .reduce((sum, p) => sum + convertToAED(p.amountPaid!, p.currency), 0);

            return { name: day, Recovery: dailyTotal };
        });

        const bankCounts = allCases.reduce((acc, c) => {
            const bank = c.loan.bank;
            acc[bank] = (acc[bank] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        const MAX_SLICES = 11;
        const sortedData = Object.entries(bankCounts).map(([name, value]) => ({ name, value: value as number })).sort((a, b) => b.value - a.value);

        let bankChartData;
        if (sortedData.length <= MAX_SLICES) {
            bankChartData = sortedData;
        } else {
            const mainData = sortedData.slice(0, MAX_SLICES - 1);
            // Fix: Explicitly cast `curr.value` to a Number within the reduce function to prevent a TypeScript arithmetic error.
            const otherValue = sortedData.slice(MAX_SLICES - 1).reduce((acc, curr) => acc + Number(curr.value), 0);
            mainData.push({ name: 'Other', value: otherValue });
            bankChartData = mainData;
        }


        return {
            trendData: monthlyTrendData,
            bankChartData
        };
    }, [allCases]);

    const hasRecovery = stats.trendData.some(point => point.Recovery > 0);

    return (
        <div className="min-h-full flex flex-col">
            <PageHeader
                eyebrow="Executive"
                title="Company overview"
                meta="Recovery, portfolio mix and officer ranking across the company."
                actions={
                    <HeaderButton primary onClick={onOpenSendNotificationModal}>
                        {ICONS.bell('w-4 h-4')} Send notification
                    </HeaderButton>
                }
            >
                <div className="mb-4">
                    <DashboardMetricsGrid allCases={allCases} />
                </div>
            </PageHeader>

            <div className="flex-1 space-y-6 pt-5">
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                <div className="xl:col-span-2 animate-fade-in-up">
                     <Card className="p-6">
                        <h2 className="text-lg font-semibold text-text-primary mb-4">Recovery this month</h2>
                         {!hasRecovery ? <EmptyState title="No payments recorded this month" /> :
                         <div style={{ width: '100%', height: 350 }}>
                            <ResponsiveContainer>
                                <AreaChart data={stats.trendData} margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false}/>
                                    <XAxis dataKey="name" className="text-xs" stroke="var(--color-text-secondary)" tickLine={false} axisLine={false}/>
                                    <YAxis className="text-xs" stroke="var(--color-text-secondary)" tickFormatter={formatAxisNumber} tickLine={false} axisLine={false}/>
                                    <Tooltip content={<CustomTooltip />} />
                                    <Area type="monotone" dataKey="Recovery" stroke="var(--color-primary)" strokeWidth={2} fillOpacity={0.08} fill="var(--color-primary)" />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>}
                    </Card>
                </div>

                 <div className="xl:col-span-1 animate-fade-in-up">
                     <Card className="p-6 h-full">
                        <h2 className="text-lg font-semibold text-text-primary mb-4">Portfolio by bank</h2>
                         {stats.bankChartData.length === 0 ? <EmptyState title="No cases in the portfolio yet" /> :
                         <div style={{ width: '100%', height: 350 }}>
                            <ResponsiveContainer>
                               <PieChart>
                                    <Pie data={stats.bankChartData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={70} outerRadius={100} fill="var(--color-series-1)" stroke="var(--color-bg-secondary)" paddingAngle={2}>
                                        {
                                        // Fix: Explicitly cast array length to a Number to resolve an arithmetic operation error with the modulo operator.
                                        stats.bankChartData.map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length]} />
                                        ))
                                        }
                                    </Pie>
                                    <Tooltip content={<CustomBankTooltip />} />
                                    <Legend iconSize={10} wrapperStyle={{fontSize: '12px', color: 'var(--color-text-secondary)'}}/>
                                </PieChart>
                            </ResponsiveContainer>
                        </div>}
                    </Card>
                </div>
            </div>

            <div className="animate-fade-in-up">
                <h2 className="mb-3 text-lg font-semibold text-text-primary">Officer ranking this month</h2>
                {coordinators.length === 0
                    ? <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]"><EmptyState isCompact title="No officers to rank yet" /></div>
                    : <PerformanceLeaderboard coordinators={coordinators} cases={allCases} />}
            </div>
            </div>
        </div>
    );
};

export default CEODashboard;