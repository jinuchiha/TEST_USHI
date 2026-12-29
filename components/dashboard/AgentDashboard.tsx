import React, { useMemo, useState, useEffect } from 'react';
import { EnrichedCase, User, CRMStatus, ActionType } from '../../types';
import { formatCurrency, convertToAED } from '../../utils';
import PtpCasesList from './TopPtpCases';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { generateDailyBrief } from '../../src/ai/brain';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

const COMMISSION_THRESHOLD = 30000; // AED — must collect this before commission unlocks
const COMMISSION_RATE = 0.0075; // 0.75% of all collections, earned only after target hit

interface CallbackItem {
    id: string;
    caseId: string;
    debtorName: string;
    officerId: string;
    callbackTime: string;
    note: string;
}

interface AgentDashboardProps {
  currentUser: User;
  allCases: EnrichedCase[];
  onSelectCase: (caseId: string) => void;
}

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const PANEL_TITLE_CLASS = 'text-[13px] font-medium text-text-primary';
const DRR_WARNING_CASES_PER_DAY = 40;

/** Page header with a greeting and date that follow the clock. */
const GreetingHeader: React.FC<{ name: string; meta: React.ReactNode; children?: React.ReactNode }> = ({ name, meta, children }) => {
    const [time, setTime] = useState(new Date());

    useEffect(() => {
        const timer = setInterval(() => setTime(new Date()), 60000); // Update every minute
        return () => clearInterval(timer);
    }, []);

    const getGreeting = () => {
        const hour = time.getHours();
        if (hour < 12) return 'Good morning';
        if (hour < 18) return 'Good afternoon';
        return 'Good evening';
    };

    const dateString = time.toLocaleDateString(undefined, {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });

    return (
        <PageHeader eyebrow={dateString} title={`${getGreeting()}, ${name.split(' ')[0]}`} meta={meta}>
            {children}
        </PageHeader>
    );
};

const ProgressBar: React.FC<{ pct: number; label: string; accent?: boolean }> = ({ pct, label, accent = false }) => (
    <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]"
    >
        <div
            className={`h-full rounded-full ${accent ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-primary)]'}`}
            style={{ width: `${pct}%` }}
        />
    </div>
);

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-elevated)] px-3 py-2">
        <p className="text-[12px] text-text-secondary">{`Day ${label}`}</p>
        <p className="font-mono text-[12px] text-text-primary">{`Collected: ${formatCurrency(payload[0].value, 'AED')}`}</p>
      </div>
    );
  }
  return null;
};

const AgentDashboard: React.FC<AgentDashboardProps> = ({ currentUser, allCases, onSelectCase }) => {

    const agentStats = useMemo(() => {
        const agentCases = allCases.filter(c => c.assignedOfficerId === currentUser.id);
        const activeAgentCases = agentCases.filter(c => c.crmStatus !== CRMStatus.CLOSED && c.crmStatus !== CRMStatus.WITHDRAWN);
        const now = new Date();
        const todayString = now.toISOString().split('T')[0];
        const currentYYYYMM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        const yesterdayString = yesterday.toISOString().split('T')[0];
        
        const allAgentHistory = agentCases.flatMap(c => c.history.map(h => ({ ...h, currency: c.loan.currency, caseId: c.id, contactStatus: c.contactStatus })));

        // Today's stats
        const todayHistory = allAgentHistory.filter(h => (h.attributionDate || h.timestamp).startsWith(todayString));
        const doeToday = new Set(todayHistory.map(h => h.caseId)).size;
        const totalCallsToday = todayHistory.filter(h => h.type === ActionType.SOFT_CALL).length;
        const paidToday = todayHistory
            .filter(h => h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid)
            .reduce((sum, h) => sum + convertToAED(h.amountPaid!, h.currency), 0);
        const ptpsSetToday = new Set(
            agentCases.flatMap(c => c.auditLog)
                .filter(log => log.details.includes("Status changed to PTP") && log.timestamp.startsWith(todayString) && log.userId === currentUser.id)
                .map(log => log.caseId)
        ).size;
        
        const generationToday = agentCases
            .filter(c => c.creationDate.startsWith(todayString))
            .reduce((sum, c) => sum + convertToAED(c.loan.currentBalance, c.loan.currency), 0);


        // Yesterday's stats
        const yesterdayHistory = allAgentHistory.filter(h => (h.attributionDate || h.timestamp).startsWith(yesterdayString));
        const doeYesterday = new Set(yesterdayHistory.map(h => h.caseId)).size;
        const callsYesterday = yesterdayHistory.filter(h => h.type === ActionType.SOFT_CALL).length;
        const paidYesterday = yesterdayHistory
            .filter(h => h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid)
            .reduce((sum, h) => sum + convertToAED(h.amountPaid!, h.currency), 0);
        const yesterdaysPTPs = new Set(
            agentCases.flatMap(c => c.auditLog)
                .filter(log => log.details.includes("Status changed to PTP") && log.timestamp.startsWith(yesterdayString) && log.userId === currentUser.id)
                .map(log => log.caseId)
        ).size;
        
        const calculateTrend = (todayVal: number, yesterdayVal: number) => {
            const change = todayVal - yesterdayVal;
            if (Math.abs(change) < 0.01) return { value: '0%', direction: 'neutral' as const };
            if (yesterdayVal === 0) {
                 return { value: 'New', direction: 'up' as const };
            }
            const percentChange = (change / yesterdayVal) * 100;
            return {
                value: `${percentChange > 0 ? '+' : ''}${percentChange.toFixed(0)}%`,
                direction: percentChange > 0 ? 'up' as const : 'down' as const,
            };
        };

        // One month-to-date filter for every monthly figure on this screen (chart, commission, target tracker):
        // the action's attribution date, or its timestamp, falls in the current calendar month.
        const monthlyHistory = allAgentHistory.filter(h => (h.attributionDate || h.timestamp).startsWith(currentYYYYMM));

        const monthlyCollections = monthlyHistory
            .filter(h => h.amountPaid)
            .reduce((sum, h) => sum + convertToAED(h.amountPaid || 0, h.currency), 0);
        
        const monthlyTouchedSet = new Set(monthlyHistory.map(h => h.caseId));
        const monthlyContactedSet = new Set(monthlyHistory.filter(h => h.contactStatus === 'Contact').map(h => h.caseId));
        // Fix: Explicitly cast Set.size properties to Number to resolve a potential arithmetic operation error.
        const contactRate = monthlyTouchedSet.size > 0 ? (Number(monthlyContactedSet.size) / Number(monthlyTouchedSet.size)) * 100 : 0;
        
        const monthlyTrendData = Array.from({ length: now.getDate() }, (_, i) => {
            const day = i + 1;
            const dateString = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const dailyTotal = monthlyHistory
                .filter(p => p.amountPaid && (p.attributionDate || p.timestamp).startsWith(dateString))
                .reduce((sum: number, p) => sum + convertToAED(p.amountPaid!, p.currency), 0);
            return { name: day, Collected: dailyTotal };
        });
            
        return {
            activeAgentCases,
            monthlyCollections,
            ptpCases: agentCases.filter(c => c.crmStatus === CRMStatus.PTP),
            monthlyTrendData,
            doeToday,
            totalCallsToday,
            ptpsSetToday,
            paidToday,
            generationToday,
            contactRate: `${contactRate.toFixed(1)}%`,
            doeTrend: calculateTrend(doeToday, doeYesterday),
            callsTrend: calculateTrend(totalCallsToday, callsYesterday),
            ptpsTrend: calculateTrend(ptpsSetToday, yesterdaysPTPs),
            paidTrend: calculateTrend(paidToday, paidYesterday),
        };
    }, [allCases, currentUser]);

    const bankBreakdown = useMemo(() => {
        if (!agentStats) return [];
        const counts = agentStats.activeAgentCases.reduce((acc, c) => {
            const bank = c.loan.bank;
            acc[bank] = (acc[bank] || 0) + 1;
            return acc;
        }, {} as Record<string, number>);

        const MAX_SLICES = 6;
        const sortedData = Object.entries(counts).map(([name, value]) => ({ name, value: value as number })).sort((a, b) => b.value - a.value);

        if (sortedData.length <= MAX_SLICES) {
            return sortedData;
        }

        const mainData = sortedData.slice(0, MAX_SLICES - 1);
        const otherValue = sortedData.slice(MAX_SLICES - 1).reduce((acc, curr) => acc + (curr.value as number), 0);

        mainData.push({ name: 'Other', value: otherValue });
        return mainData;
    }, [agentStats]);


    const targetProgress = currentUser.dailyTarget && currentUser.dailyTarget > 0
        ? Math.min(100, Math.round((agentStats.paidToday / currentUser.dailyTarget) * 100))
        : 0;

    const dailyBrief = useMemo(() => generateDailyBrief(currentUser, allCases, [currentUser]), [currentUser, allCases]);

    // Commission with 30K threshold
    const commissionData = useMemo(() => {
        const threshold = currentUser.target || COMMISSION_THRESHOLD;
        const collected = agentStats.monthlyCollections;
        const progress = Math.min(100, (collected / threshold) * 100);
        const unlocked = collected >= threshold;
        const earned = unlocked ? collected * COMMISSION_RATE : 0;
        const remaining = Math.max(0, threshold - collected);
        return { threshold, progress, unlocked, earned, remaining };
    }, [agentStats.monthlyCollections, currentUser.target]);

    // Monthly Target & DRR Tracker data
    const monthlyDrrData = useMemo(() => {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();
        const currentYYYYMM = `${year}-${String(month + 1).padStart(2, '0')}`;

        // Total active cases for this officer
        const totalActive = agentStats.activeAgentCases.length;

        // Cases attempted this month: cases with at least 1 history entry this month
        const agentCases = allCases.filter(c => c.assignedOfficerId === currentUser.id);
        const allAgentHistory = agentCases.flatMap(c => c.history.map(h => ({ ...h, caseId: c.id, currency: c.loan.currency })));
        const monthlyHistory = allAgentHistory.filter(h => (h.attributionDate || h.timestamp).startsWith(currentYYYYMM));
        const casesAttempted = new Set(monthlyHistory.map(h => h.caseId)).size;
        const remaining = Math.max(0, totalActive - casesAttempted);

        // Working days left this month (Mon-Fri, excluding today)
        const lastDay = new Date(year, month + 1, 0).getDate();
        let workingDaysLeft = 0;
        for (let d = now.getDate() + 1; d <= lastDay; d++) {
            const day = new Date(year, month, d).getDay();
            if (day !== 0 && day !== 6) workingDaysLeft++;
        }
        // Include today if before 5pm
        if (now.getHours() < 17) {
            const todayDay = now.getDay();
            if (todayDay !== 0 && todayDay !== 6) workingDaysLeft++;
        }
        if (workingDaysLeft === 0) workingDaysLeft = 1; // avoid division by zero

        const requiredDrr = Math.ceil(remaining / workingDaysLeft);
        const attemptPct = totalActive > 0 ? Math.round((casesAttempted / totalActive) * 100) : 0;

        // Monthly collection target vs actual
        const collectionTarget = currentUser.target || 0; // no target set: nothing is derived or shown
        const collectedThisMonth = agentStats.monthlyCollections; // same figure the commission panel uses
        const collectionPct = collectionTarget > 0 ? Math.min(100, Math.round((collectedThisMonth / collectionTarget) * 100)) : 0;
        const collectionRemaining = Math.max(0, collectionTarget - collectedThisMonth);
        const dailyCollectionDrr = collectionRemaining / workingDaysLeft;

        return {
            totalActive,
            casesAttempted,
            remaining,
            workingDaysLeft,
            requiredDrr,
            attemptPct,
            collectionTarget,
            collectedThisMonth,
            collectionPct,
            collectionRemaining,
            dailyCollectionDrr,
        };
    }, [allCases, currentUser, agentStats.activeAgentCases, agentStats.monthlyCollections]);

    // PTP alerts: due today and overdue
    const ptpAlerts = useMemo(() => {
        const todayStr = new Date().toISOString().split('T')[0];
        const agentPtpCases = allCases.filter(c =>
            c.assignedOfficerId === currentUser.id && c.crmStatus === CRMStatus.PTP
        );
        const dueToday = agentPtpCases.filter(c => {
            const a = c.history.find(h => h.promisedDate);
            return a?.promisedDate === todayStr;
        });
        const overdue = agentPtpCases.filter(c => {
            const a = c.history.find(h => h.promisedDate);
            return a?.promisedDate && a.promisedDate < todayStr;
        });
        return { dueToday, overdue };
    }, [allCases, currentUser.id]);

    // Callbacks from localStorage
    const [callbacks] = useState<CallbackItem[]>(() => {
        try { const s = localStorage.getItem('rv_callbacks'); return s ? JSON.parse(s) : []; } catch { return []; }
    });
    const myCallbacks = useMemo(() => {
        const cutoff = new Date(Date.now() - 3600000);
        return callbacks
            .filter(cb => cb.officerId === currentUser.id && new Date(cb.callbackTime) > cutoff)
            .sort((a, b) => new Date(a.callbackTime).getTime() - new Date(b.callbackTime).getTime())
            .slice(0, 3);
    }, [callbacks, currentUser.id]);

    const showEOD = useMemo(() => new Date().getHours() >= 17, []);

    const hasTarget = !!currentUser.target && currentUser.target > 0;
    const hasDailyTarget = !!currentUser.dailyTarget && currentUser.dailyTarget > 0;
    const isDrrHigh = monthlyDrrData.requiredDrr > DRR_WARNING_CASES_PER_DAY;
    const commissionRateLabel = `${(COMMISSION_RATE * 100).toFixed(2)}%`;
    // The brief generator pads an empty list with a filler line; show only items derived from cases.
    const urgentItems = dailyBrief.urgentItems.filter(item => !item.startsWith('No urgent items'));
    const hasActiveCases = agentStats.activeAgentCases.length > 0;
    const hasOverduePtp = ptpAlerts.overdue.length > 0;
    const bankTotal = bankBreakdown.reduce((sum, b) => sum + b.value, 0);
    // No delta line when today equals yesterday (including both zero): "0% vs yesterday" says nothing.
    const trendSub = (trend: { value: string }) => (trend.value === '0%' ? undefined : `${trend.value} vs yesterday`);

    const headerMeta = (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {currentUser.agentCode && <span className="font-mono text-[12px] text-text-tertiary">{currentUser.agentCode}</span>}
            <span>{agentStats.activeAgentCases.length} active cases</span>
            <span className="text-text-tertiary">·</span>
            <span>{hasTarget ? `Monthly target ${formatCurrency(currentUser.target!, 'AED')}` : 'No target set'}</span>
        </span>
    );

    return (
        <div className="min-h-full flex flex-col">
            <GreetingHeader name={currentUser.name} meta={headerMeta}>
                <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`}>
                    <KpiCell label="Cases worked today" value={agentStats.doeToday} sub={trendSub(agentStats.doeTrend)} />
                    <KpiCell label="Calls made today" value={agentStats.totalCallsToday} sub={trendSub(agentStats.callsTrend)} />
                    <KpiCell label="PTPs created today" value={agentStats.ptpsSetToday} sub={trendSub(agentStats.ptpsTrend)} />
                    <KpiCell label="Collected today" value={formatCurrency(agentStats.paidToday, 'AED')} sub={trendSub(agentStats.paidTrend)} />
                    <KpiCell label="Active cases" value={agentStats.activeAgentCases.length} sub="Total portfolio" />
                    <KpiCell label="Contact rate" value={agentStats.contactRate} sub="Month to date" />
                </div>
            </GreetingHeader>

            <div className="flex-1 space-y-4 pt-5">
                {/* PTP alerts: overdue and due today */}
                {(hasOverduePtp || ptpAlerts.dueToday.length > 0) && (
                    <div className={`${PANEL_CLASS} flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3`} role="status">
                        {hasOverduePtp && (
                            <span className="text-[13px] font-medium text-[var(--color-danger)]">
                                <span className="font-mono">{ptpAlerts.overdue.length}</span> overdue PTP{ptpAlerts.overdue.length > 1 ? 's' : ''}
                            </span>
                        )}
                        {ptpAlerts.dueToday.length > 0 && (
                            <span className="text-[13px] font-medium text-[var(--color-warning)]">
                                <span className="font-mono">{ptpAlerts.dueToday.length}</span> PTP{ptpAlerts.dueToday.length > 1 ? 's' : ''} due today
                            </span>
                        )}
                        <div className="flex flex-wrap gap-2">
                            {[...ptpAlerts.overdue.slice(0, 2), ...ptpAlerts.dueToday.slice(0, 2)].map(c => (
                                <button key={c.id} type="button" onClick={() => onSelectCase(c.id)}
                                    className="rounded-md border border-[var(--color-border-strong)] px-2 py-1 text-[12px] text-text-primary hover:bg-[var(--color-bg-tertiary)]">
                                    {c.debtor.name} · <span className="font-mono">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Today: rule-based summary from the officer's cases */}
                <div className={`${PANEL_CLASS} px-4 py-3`}>
                    <h3 className={PANEL_TITLE_CLASS}>Today</h3>
                    {hasActiveCases && <p className="mt-1 text-[13px] text-text-secondary">{dailyBrief.todayFocus}</p>}
                    {urgentItems.length > 0 ? (
                        <ul className="mt-2 space-y-1">
                            {urgentItems.map(item => (
                                <li key={item} className="text-[13px] text-text-primary">{item}</li>
                            ))}
                        </ul>
                    ) : (
                        <p className="mt-1 text-[13px] text-text-tertiary">No urgent items.</p>
                    )}
                </div>

                {/* Monthly target and run rate */}
                <div className={`${PANEL_CLASS} p-4`}>
                    <div className="mb-3 flex items-baseline justify-between gap-3">
                        <h3 className={PANEL_TITLE_CLASS}>Monthly target and run rate</h3>
                        <span className="text-[12px] text-text-tertiary">
                            <span className="font-mono text-text-primary">{monthlyDrrData.workingDaysLeft}</span> working day{monthlyDrrData.workingDaysLeft !== 1 ? 's' : ''} left
                        </span>
                    </div>

                    <div className={`${KPI_GRID_CLASS} grid-cols-1 sm:grid-cols-3`}>
                        <KpiCell label="Attempted this month" value={monthlyDrrData.casesAttempted} sub={`of ${monthlyDrrData.totalActive} active cases`} />
                        <KpiCell label="Remaining to attempt" value={monthlyDrrData.remaining} />
                        <KpiCell label="Required cases per day" value={monthlyDrrData.requiredDrr} tone={isDrrHigh ? 'bad' : undefined} />
                    </div>

                    <div className="mt-4">
                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px]">
                            <span className="text-text-secondary">Cases attempted of total active</span>
                            <span className="font-mono text-text-primary">{monthlyDrrData.attemptPct}%</span>
                        </div>
                        <div className="flex items-center">
                            <ProgressBar pct={monthlyDrrData.attemptPct} label="Cases attempted of total active" />
                        </div>
                        <p className={`mt-1.5 text-[12px] ${isDrrHigh ? 'text-[var(--color-danger)]' : 'text-text-tertiary'}`}>
                            {monthlyDrrData.totalActive === 0
                                ? 'No active cases assigned.'
                                : monthlyDrrData.remaining === 0
                                ? 'All active cases have been attempted this month.'
                                : `${monthlyDrrData.requiredDrr} cases a day covers every active case by month end.`}
                        </p>
                    </div>

                    <div className="mt-4 border-t border-[var(--color-border)] pt-4">
                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px]">
                            <span className="text-text-secondary">Monthly collection target</span>
                            {hasTarget ? (
                                <span className="font-mono text-text-primary">
                                    {formatCurrency(monthlyDrrData.collectedThisMonth, 'AED')} / {formatCurrency(monthlyDrrData.collectionTarget, 'AED')} · {monthlyDrrData.collectionPct}%
                                </span>
                            ) : (
                                <span className="text-text-tertiary">No target set</span>
                            )}
                        </div>
                        {hasTarget ? (
                            <>
                                <div className="flex items-center">
                                    <ProgressBar pct={monthlyDrrData.collectionPct} label="Monthly collection target" accent />
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12px] text-text-tertiary">
                                    <span>Remaining <span className="font-mono text-text-primary">{formatCurrency(monthlyDrrData.collectionRemaining, 'AED')}</span></span>
                                    <span>Needed per working day <span className="font-mono text-text-primary">{formatCurrency(monthlyDrrData.dailyCollectionDrr, 'AED')}</span></span>
                                </div>
                            </>
                        ) : (
                            <p className="text-[12px] text-text-tertiary">
                                Collected this month <span className="font-mono text-text-primary">{formatCurrency(monthlyDrrData.collectedThisMonth, 'AED')}</span>
                            </p>
                        )}
                    </div>

                    {hasDailyTarget && (
                        <div className="mt-4 border-t border-[var(--color-border)] pt-4">
                            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[12px]">
                                <span className="text-text-secondary">Daily target</span>
                                <span className="font-mono text-text-primary">
                                    {formatCurrency(agentStats.paidToday, 'AED')} / {formatCurrency(currentUser.dailyTarget!, 'AED')} · {targetProgress}%
                                </span>
                            </div>
                            <div className="flex items-center">
                                <ProgressBar pct={targetProgress} label="Daily target" />
                            </div>
                        </div>
                    )}
                </div>

                {/* Commission and callbacks */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className={`${PANEL_CLASS} p-4`}>
                        <div className="mb-3 flex items-baseline justify-between gap-3">
                            <h3 className={PANEL_TITLE_CLASS}>Commission</h3>
                            <span className={`text-[12px] ${commissionData.unlocked ? 'text-[var(--color-success)]' : 'text-text-tertiary'}`}>
                                {commissionData.unlocked ? 'Unlocked' : 'Locked'}
                            </span>
                        </div>
                        <div className="mb-2 flex items-end justify-between gap-3">
                            <div>
                                <p className="font-mono text-[19px] font-medium leading-tight text-text-primary">{formatCurrency(commissionData.earned, 'AED')}</p>
                                <p className="mt-0.5 text-[12px] text-text-tertiary">Earned this month</p>
                            </div>
                            <div className="text-right">
                                <p className="font-mono text-[13px] text-text-primary">{formatCurrency(agentStats.monthlyCollections, 'AED')}</p>
                                <p className="mt-0.5 text-[12px] text-text-tertiary">collected of {formatCurrency(commissionData.threshold, 'AED')} threshold</p>
                            </div>
                        </div>
                        <div className="flex items-center">
                            <ProgressBar pct={commissionData.progress} label="Progress to commission threshold" />
                        </div>
                        <p className="mt-1.5 text-[12px] text-text-tertiary">
                            {commissionData.unlocked
                                ? `Threshold reached. ${commissionRateLabel} commission applies to all collections this month.`
                                : <>Collect <span className="font-mono text-text-primary">{formatCurrency(commissionData.remaining, 'AED')}</span> more to unlock {commissionRateLabel} commission.</>}
                        </p>
                    </div>

                    <div className={`${PANEL_CLASS} p-4`}>
                        <div className="mb-3 flex items-baseline justify-between gap-3">
                            <h3 className={PANEL_TITLE_CLASS}>Today's callbacks</h3>
                            {myCallbacks.length > 0 && <span className="font-mono text-[12px] text-text-tertiary">{myCallbacks.length}</span>}
                        </div>
                        {myCallbacks.length === 0 ? (
                            <div className="py-4 text-center">
                                <p className="text-[13px] text-text-secondary">No callbacks scheduled</p>
                                <p className="mt-1 text-[12px] text-text-tertiary">Set callbacks from the case detail view.</p>
                            </div>
                        ) : (
                            <ul className="divide-y divide-[var(--color-border)]">
                                {myCallbacks.map(cb => {
                                    const cbTime = new Date(cb.callbackTime);
                                    const isPast = cbTime < new Date();
                                    return (
                                        <li key={cb.id} className="flex items-center gap-3 py-2">
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-[13px] text-text-primary">{cb.debtorName}</p>
                                                <p className="truncate text-[12px] text-text-tertiary">{cb.note || 'Callback'}</p>
                                            </div>
                                            <p className={`whitespace-nowrap font-mono text-[12px] ${isPast ? 'text-[var(--color-danger)]' : 'text-text-primary'}`}>
                                                {cbTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{isPast ? ' · overdue' : ''}
                                            </p>
                                            <button type="button" onClick={() => onSelectCase(cb.caseId)}
                                                className="rounded-md border border-[var(--color-border-strong)] px-2 py-1 text-[12px] text-text-primary hover:bg-[var(--color-bg-tertiary)]">Open</button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </div>

                {/* Collections trend, portfolio by bank, PTP cases */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    <div className={`${PANEL_CLASS} p-4 lg:col-span-5`}>
                        <h3 className={`${PANEL_TITLE_CLASS} mb-2`}>Collections this month</h3>
                        <div style={{ width: '100%', height: 180 }}>
                            <ResponsiveContainer>
                                <AreaChart data={agentStats.monthlyTrendData} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                                    <XAxis dataKey="name" tick={{ fontSize: 10 }} stroke="var(--color-text-tertiary)" tickLine={false} axisLine={false} />
                                    <YAxis tick={{ fontSize: 10 }} stroke="var(--color-text-tertiary)" tickFormatter={(val) => `${(val/1000).toFixed(0)}k`} tickLine={false} axisLine={false} />
                                    <Tooltip content={<CustomTooltip />} />
                                    <Area type="monotone" dataKey="Collected" stroke="var(--color-primary)" strokeWidth={1.5} fill="var(--color-primary)" fillOpacity={0.08} />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    <div className={`${PANEL_CLASS} p-4 lg:col-span-3`}>
                        <h3 className={`${PANEL_TITLE_CLASS} mb-3`}>Active cases by bank</h3>
                        {bankBreakdown.length === 0 ? (
                            <p className="py-4 text-center text-[13px] text-text-tertiary">No active cases</p>
                        ) : (
                            <ul className="space-y-2.5">
                                {bankBreakdown.map(bank => (
                                    <li key={bank.name}>
                                        <div className="mb-1 flex items-baseline justify-between gap-3 text-[12px]">
                                            <span className="truncate text-text-secondary">{bank.name}</span>
                                            <span className="font-mono text-text-primary">{bank.value}</span>
                                        </div>
                                        <div className="flex items-center">
                                            <ProgressBar pct={bankTotal > 0 ? (bank.value / bankTotal) * 100 : 0} label={`${bank.name} share of active cases`} />
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="lg:col-span-4">
                        <PtpCasesList ptpCases={agentStats.ptpCases} onSelectCase={onSelectCase} />
                    </div>
                </div>

                {/* End of day (shown after 5pm) */}
                {showEOD && (
                    <div className={`${PANEL_CLASS} px-4 py-3`}>
                        <h3 className={PANEL_TITLE_CLASS}>End of day</h3>
                        <p className="mt-1 text-[13px] text-text-secondary">
                            Commission on today's collections: <span className="font-mono text-text-primary">{formatCurrency(agentStats.paidToday * COMMISSION_RATE, 'AED')}</span>
                            {!commissionData.unlocked && <span className="text-text-tertiary"> (paid only once the threshold is reached)</span>}
                        </p>
                    </div>
                )}
            </div>
        </div>
    )
}
export default AgentDashboard;
