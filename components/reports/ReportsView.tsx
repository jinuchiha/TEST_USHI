import React, { useMemo } from 'react';
import { EnrichedCase, User, ActionType } from '../../types';
import { ICONS } from '../../constants';
import { ResponsiveContainer, Tooltip, LineChart, Line, CartesianGrid, XAxis, YAxis } from 'recharts';
import { formatCurrency, convertToAED, formatDate, formatAxisNumber } from '../../utils';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

interface DetailedPerformanceDashboardProps {
  cases: EnrichedCase[];
  coordinators: User[];
  selectedOfficerId: string;
  date: string;
  setDate: (date: string) => void;
  onBack?: () => void;
  isAgentReport?: boolean;
}

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const PANEL_TITLE_CLASS = 'border-b border-[var(--color-border)] px-4 py-3 text-[13px] font-medium text-text-primary';
const TH_CLASS = 'px-4 py-2 text-[12px] font-medium text-text-tertiary bg-[var(--color-bg-tertiary)]';
const TD_CLASS = 'px-4 py-2 whitespace-nowrap text-[13px] text-text-primary';
const EMPTY_CLASS = 'px-4 py-8 text-center text-[13px] text-text-secondary';

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-3 py-2 text-[12px]">
        <p className="text-text-secondary">Day {label}</p>
        <p className="text-text-secondary">Collected: <span className="font-mono text-text-primary">{formatCurrency(payload[0].value, 'AED')}</span></p>
      </div>
    );
  }
  return null;
};

const DetailedPerformanceDashboard: React.FC<DetailedPerformanceDashboardProps> = ({ cases, coordinators, selectedOfficerId, onBack, isAgentReport }) => {
    
    const officer = useMemo(() => coordinators.find(c => c.id === selectedOfficerId), [coordinators, selectedOfficerId]);

    const officerData = useMemo(() => {
        if (!officer) return null;
        
        const officerCases = cases.filter(c => c.assignedOfficerId === officer.id);
        const allOfficerHistory = officerCases.flatMap(c => c.history.map(h => ({...h, caseData: c})));
        
        const now = new Date();
        const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        const monthlyPayments = allOfficerHistory
            .filter(h => h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid && new Date(h.timestamp) >= firstDayOfMonth);

        const totalCollected = monthlyPayments.reduce((sum, h) => sum + convertToAED(h.amountPaid!, h.caseData.loan.currency), 0);
        const ptpCases = officerCases.filter(c => c.crmStatus === 'PTP');
        const ptpAmount = ptpCases.reduce((sum, c) => sum + convertToAED(c.loan.currentBalance, c.loan.currency), 0);
        const callsMade = allOfficerHistory.filter(h => h.type === ActionType.SOFT_CALL && new Date(h.timestamp) >= firstDayOfMonth).length;

        const statusBreakdown = officerCases.reduce((acc, c) => {
            acc[c.crmStatus] = (acc[c.crmStatus] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        const pieData = Object.entries(statusBreakdown).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
        
        const dailyCollectionData: {[key: number]: number} = {};
        monthlyPayments.forEach(p => {
            const day = new Date(p.timestamp).getDate();
            dailyCollectionData[day] = (dailyCollectionData[day] || 0) + convertToAED(p.amountPaid!, p.caseData.loan.currency);
        });
        const lineData = Array.from({length: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()}, (_, i) => ({
            day: i + 1,
            collected: dailyCollectionData[i+1] || 0
        }));

        return {
            totalCollected,
            ptpAmount,
            callsMade,
            ptpCount: ptpCases.length,
            pieData,
            lineData,
            recentPayments: monthlyPayments.sort((a,b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()).slice(0, 5)
        };
    }, [officer, cases]);

    if (!officer || !officerData) {
        return <p className={EMPTY_CLASS}>This officer is not in the current officer list.</p>;
    }

    const totalCases = officerData.pieData.reduce((sum, row) => sum + row.value, 0);

    return (
        <div className="flex min-h-full flex-col">
            <PageHeader
                eyebrow="Officer report"
                title={officer.name}
                meta="Collections, promises and calls for the current month."
                actions={!isAgentReport && onBack ? (
                    <HeaderButton onClick={onBack}>{ICONS.arrow('h-4 w-4')} Back to team view</HeaderButton>
                ) : undefined}
            />

            <div className="flex-1 space-y-5 py-5">
                <div className={`${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-4`}>
                    <KpiCell label="Collected this month" value={formatCurrency(officerData.totalCollected, 'AED')} />
                    <KpiCell label="Balance in PTP cases" value={formatCurrency(officerData.ptpAmount, 'AED')} sub="Outstanding balance, not the promised amount" />
                    <KpiCell label="PTP cases" value={officerData.ptpCount} />
                    <KpiCell label="Calls this month" value={officerData.callsMade} />
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <section className={`${PANEL_CLASS} lg:col-span-2`}>
                        <h2 className={PANEL_TITLE_CLASS}>Collected by day, this month (AED)</h2>
                        {officerData.totalCollected > 0 ? (
                            <div className="p-4" style={{ height: '300px' }}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={officerData.lineData}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                                        <XAxis dataKey="day" stroke="var(--color-text-secondary)" className="text-xs" />
                                        <YAxis stroke="var(--color-text-secondary)" className="text-xs" tickFormatter={formatAxisNumber} />
                                        <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'var(--color-border-strong)' }} />
                                        <Line type="monotone" dataKey="collected" name="Collected (AED)" stroke="var(--color-primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>
                        ) : (
                            <p className={EMPTY_CLASS}>No payments this month.</p>
                        )}
                    </section>

                    <section className={PANEL_CLASS}>
                        <h2 className={PANEL_TITLE_CLASS}>Cases by status</h2>
                        {totalCases > 0 ? (
                            <table className="min-w-full">
                                <thead>
                                    <tr>
                                        <th scope="col" className={`${TH_CLASS} text-left`}>Status</th>
                                        <th scope="col" className={`${TH_CLASS} text-right`}>Cases</th>
                                        <th scope="col" className={`${TH_CLASS} text-right`}>Share</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--color-border)]">
                                    {officerData.pieData.map(row => (
                                        <tr key={row.name}>
                                            <td className={TD_CLASS}>{row.name}</td>
                                            <td className={`${TD_CLASS} text-right font-mono`}>{row.value}</td>
                                            <td className={`${TD_CLASS} text-right font-mono text-text-secondary`}>{((row.value / totalCases) * 100).toFixed(1)}%</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : (
                            <p className={EMPTY_CLASS}>No cases assigned.</p>
                        )}
                    </section>
                </div>

                <section className={`${PANEL_CLASS} overflow-x-auto`}>
                    <h2 className={PANEL_TITLE_CLASS}>Latest payments this month</h2>
                    {officerData.recentPayments.length > 0 ? (
                        <table className="min-w-full">
                            <thead>
                                <tr>
                                    <th scope="col" className={`${TH_CLASS} text-left`}>Date</th>
                                    <th scope="col" className={`${TH_CLASS} text-left`}>Debtor</th>
                                    <th scope="col" className={`${TH_CLASS} text-right`}>Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--color-border)]">
                                {officerData.recentPayments.map(p => (
                                    <tr key={p.id}>
                                        <td className={`${TD_CLASS} font-mono text-[12px]`}>{formatDate(p.timestamp)}</td>
                                        <td className={TD_CLASS}>{p.caseData.debtor.name}</td>
                                        <td className={`${TD_CLASS} text-right font-mono`}>{formatCurrency(p.amountPaid, p.caseData.loan.currency)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <p className={EMPTY_CLASS}>No payments this month.</p>
                    )}
                </section>
            </div>
        </div>
    );
};
export default DetailedPerformanceDashboard;
