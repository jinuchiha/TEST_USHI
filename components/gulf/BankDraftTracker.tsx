import React, { useState, useMemo } from 'react';
import { BankDraft, EnrichedCase, User, Role } from '../../types';
import { formatCurrency, formatDate, sumInAED, hasExchangeRate } from '../../utils';
import { ICONS } from '../../constants';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { TabBar, TabItem } from '../shared/TabBar';

interface BankDraftTrackerProps {
    cases: EnrichedCase[];
    currentUser: User;
    onSelectCase: (caseId: string) => void;
}

const STATUS_PILL: Record<string, string> = {
    pending: 'pill-warning',
    presented: 'pill-info',
    cleared: 'pill-success',
    bounced: 'pill-danger',
    cancelled: 'pill-secondary',
    replaced: 'pill-secondary',
};

const STATUS_TABS: readonly TabItem<string>[] = [
    { id: 'all', label: 'All' },
    { id: 'pending', label: 'Pending' },
    { id: 'presented', label: 'Presented' },
    { id: 'cleared', label: 'Cleared' },
    { id: 'bounced', label: 'Bounced' },
];

const RANGE_LABEL: Record<'week' | 'month' | 'all', string> = { week: '7 days', month: '30 days', all: 'All time' };

const TH_CLASS = 'px-4 py-2.5 text-left text-xs font-medium text-text-secondary bg-[var(--color-bg-tertiary)]';

const BankDraftTracker: React.FC<BankDraftTrackerProps> = ({ cases, currentUser, onSelectCase }) => {
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [dateRange, setDateRange] = useState<'week' | 'month' | 'all'>('month');

    // Collect all bank drafts from cases assigned to this officer (or all for manager/CEO)
    const allDrafts = useMemo(() => {
        const relevantCases = currentUser.role === Role.OFFICER
            ? cases.filter(c => c.assignedOfficerId === currentUser.id)
            : cases;

        return relevantCases
            .flatMap(c => (c.bankDrafts || []).map(d => ({ ...d, caseData: c })))
            .sort((a, b) => new Date(a.chequeDate).getTime() - new Date(b.chequeDate).getTime());
    }, [cases, currentUser]);

    const filteredDrafts = useMemo(() => {
        let drafts = allDrafts;
        if (statusFilter !== 'all') drafts = drafts.filter(d => d.status === statusFilter);
        if (dateRange !== 'all') {
            const now = new Date();
            const cutoff = dateRange === 'week' ? 7 : 30;
            drafts = drafts.filter(d => {
                const dDate = new Date(d.chequeDate);
                const diff = Math.abs(Math.floor((dDate.getTime() - now.getTime()) / 86400000));
                return diff <= cutoff;
            });
        }
        return drafts;
    }, [allDrafts, statusFilter, dateRange]);

    // Summary stats
    const stats = useMemo(() => {
        const pending = allDrafts.filter(d => d.status === 'pending');
        const dueThisWeek = pending.filter(d => {
            const diff = Math.floor((new Date(d.chequeDate).getTime() - Date.now()) / 86400000);
            return diff >= 0 && diff <= 7;
        });
        const bounced = allDrafts.filter(d => d.status === 'bounced');
        const cleared = allDrafts.filter(d => d.status === 'cleared');
        // A draft with no currency of its own takes the currency of its case's loan.
        const currencyOf = (d: typeof allDrafts[number]) => d.currency || d.caseData.loan?.currency;
        const totalInAED = (drafts: typeof allDrafts) => sumInAED(drafts, d => d.amount, currencyOf);
        const totalPending = totalInAED(pending);
        const totalCleared = totalInAED(cleared);
        const totalBounced = totalInAED(bounced);
        // Drafts in a currency with no exchange rate cannot be converted; they are counted at face value and flagged.
        const unconverted = [...pending, ...cleared, ...bounced].filter(d => !hasExchangeRate(currencyOf(d)));
        const unconvertedCurrencies = Array.from(new Set(unconverted.map(d => currencyOf(d) || 'no currency'))).sort();
        return { pending: pending.length, dueThisWeek: dueThisWeek.length, bounced: bounced.length, cleared: cleared.length, totalPending, totalCleared, totalBounced, unconvertedCount: unconverted.length, unconvertedCurrencies };
    }, [allDrafts]);

    return (
        <div className="flex min-h-full flex-col">
            <PageHeader
                eyebrow="Payments"
                title="Bank drafts and cheques"
                meta={<><span className="font-mono text-text-primary">{allDrafts.length}</span> drafts across your portfolio</>}
                actions={
                    <div className="flex overflow-hidden rounded-md border border-[var(--color-border-strong)]" role="group" aria-label="Cheque date range">
                        {(['week', 'month', 'all'] as const).map(r => (
                            <button key={r} type="button" onClick={() => setDateRange(r)} aria-pressed={dateRange === r}
                                className={`h-9 border-l border-[var(--color-border-strong)] px-3 text-[13px] first:border-l-0 ${dateRange === r ? 'bg-[var(--color-bg-tertiary)] font-medium text-text-primary' : 'bg-[var(--color-bg-elevated)] text-text-secondary hover:text-text-primary'}`}>
                                {RANGE_LABEL[r]}
                            </button>
                        ))}
                    </div>
                }
            >
                <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 md:grid-cols-4`}>
                    <KpiCell label="Pending" value={stats.pending} sub={`${formatCurrency(stats.totalPending, 'AED')} equivalent`} />
                    <KpiCell label="Due this week" value={stats.dueThisWeek} sub="Needs presentation" />
                    <KpiCell label="Cleared" value={stats.cleared} sub={`${formatCurrency(stats.totalCleared, 'AED')} equivalent`} />
                    <KpiCell label="Bounced" value={stats.bounced} sub={`${formatCurrency(stats.totalBounced, 'AED')} equivalent`} tone={stats.bounced > 0 ? 'bad' : undefined} />
                </div>
                {stats.unconvertedCount > 0 && (
                    <p className="mb-3 text-[12px] text-[var(--color-warning)]">
                        {stats.unconvertedCount} draft{stats.unconvertedCount === 1 ? '' : 's'} in a currency with no exchange rate ({stats.unconvertedCurrencies.join(', ')}) {stats.unconvertedCount === 1 ? 'is' : 'are'} counted at face value in the AED totals.
                    </p>
                )}
                <TabBar<string> tabs={STATUS_TABS} active={statusFilter} onChange={setStatusFilter} label="Draft status" />
            </PageHeader>

            <div className="flex-1 pt-5">
                <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                    <div className="overflow-auto">
                        <table className="w-full">
                            <thead>
                                <tr>
                                    <th scope="col" className={TH_CLASS}>Cheque no.</th>
                                    <th scope="col" className={TH_CLASS}>Debtor</th>
                                    <th scope="col" className={TH_CLASS}>Bank</th>
                                    <th scope="col" className={TH_CLASS}>Amount</th>
                                    <th scope="col" className={TH_CLASS}>Cheque date</th>
                                    <th scope="col" className={TH_CLASS}>Days until</th>
                                    <th scope="col" className={TH_CLASS}>Status</th>
                                    <th scope="col" className={TH_CLASS}>Notes</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--color-border)]">
                                {filteredDrafts.length > 0 ? filteredDrafts.map(d => {
                                    const daysUntil = Math.floor((new Date(d.chequeDate).getTime() - Date.now()) / 86400000);
                                    const isOverdue = daysUntil < 0 && d.status === 'pending';
                                    const daysTone = isOverdue ? 'text-[var(--color-danger)]' : daysUntil <= 3 ? 'text-[var(--color-warning)]' : 'text-text-secondary';
                                    return (
                                        <tr key={d.id} className="cursor-pointer hover:bg-[var(--color-bg-tertiary)]" onClick={() => onSelectCase(d.caseId)}>
                                            <td className="px-4 py-3 font-mono text-xs text-text-primary">{d.chequeNumber}</td>
                                            <td className="px-4 py-3">
                                                <p className="text-xs font-medium text-text-primary">{d.debtorName}</p>
                                                <p className="font-mono text-[11px] text-text-tertiary">{d.accountNumber}</p>
                                            </td>
                                            <td className="px-4 py-3 text-xs text-text-secondary">{d.drawerBank}</td>
                                            <td className="px-4 py-3 font-mono text-xs text-text-primary">{d.currency} {d.amount.toLocaleString()}</td>
                                            <td className="px-4 py-3 text-xs text-text-secondary">{formatDate(d.chequeDate)}</td>
                                            <td className="px-4 py-3">
                                                <span className={`font-mono text-xs ${daysTone}`}>
                                                    {isOverdue ? `${Math.abs(daysUntil)}d overdue` : daysUntil === 0 ? 'Today' : `${daysUntil}d`}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 text-[11px] capitalize ${STATUS_PILL[d.status] || 'pill-secondary'}`}>
                                                    {d.status}
                                                </span>
                                            </td>
                                            <td className="max-w-[200px] truncate px-4 py-3 text-[11px] text-text-tertiary">{d.notes || '—'}</td>
                                        </tr>
                                    );
                                }) : (
                                    <tr>
                                        <td colSpan={8} className="px-4 py-12 text-center">
                                            <p className="text-sm text-text-secondary">No bank drafts found</p>
                                            <p className="mt-1 text-xs text-text-tertiary">Drafts appear here once they are added to cases.</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default BankDraftTracker;
