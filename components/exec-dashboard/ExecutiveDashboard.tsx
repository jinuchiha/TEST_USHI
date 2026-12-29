import React, { useState, useEffect, useMemo, useRef } from 'react';
import { EnrichedCase, User, Role, ActionType, CRMStatus } from '../../types';
import { ICONS } from '../../constants';
import { formatCurrency, convertToAED, sumInAED, getExchangeRateDate } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const PANEL_HEAD_CLASS = 'flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5';
const PANEL_TITLE_CLASS = 'text-sm font-semibold text-text-primary';
const TH_CLASS = 'px-4 py-2.5 text-left text-xs font-medium text-text-secondary bg-[var(--color-bg-tertiary)]';
const ALERT_TONE_CLASS = { neutral: 'text-text-primary', bad: 'text-[var(--color-danger)]' } as const;

interface ExecutiveDashboardProps {
  cases: EnrichedCase[];
  users: User[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

const daysSince = (iso?: string | null): number => {
  if (!iso) return 0;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
};

const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({ cases, users, currentUser, onSelectCase }) => {
  const [pulse, setPulse] = useState(0); // for live ticker animation
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => { setPulse(p => p + 1); setNow(new Date()); }, 1000);
    return () => clearInterval(t);
  }, []);

  // ── Live recovery ticker (sum of all payments today, animated) ──────────
  const todayPayments = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    return cases.flatMap(c => (c.history || [])
      .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid && a.timestamp.startsWith(today))
      .map(a => ({ amount: a.amountPaid!, currency: c.loan.currency, debtor: c.debtor.name, time: a.timestamp, caseId: c.id }))
    ).sort((a, b) => b.time.localeCompare(a.time));
  }, [cases]);

  const todayRecoveredAed = sumInAED(todayPayments, p => p.amount, p => p.currency);

  // ── Officer race (today's leaderboard) ──────────────────────────────────
  const officerRace = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const officers = users.filter(u => u.role === Role.OFFICER);
    const stats = officers.map(o => {
      const myCases = cases.filter(c => c.assignedOfficerId === o.id);
      // An action has no currency of its own, so it carries the currency of its case's loan.
      const todayActions = myCases.flatMap(c => (c.history || [])
        .filter(a => a.officerId === o.id && a.timestamp.startsWith(today))
        .map(a => ({ ...a, currency: c.loan.currency })));
      const todayRecovery = sumInAED(todayActions.filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid), a => a.amountPaid, a => a.currency);
      const todayPtp = todayActions.filter(a => a.promisedAmount && a.promisedAmount > 0).length;
      return {
        officer: o,
        actions: todayActions.length,
        recovery: todayRecovery,
        ptp: todayPtp,
        target: o.dailyTarget || 0,
        percent: o.dailyTarget ? Math.min(100, (todayRecovery / o.dailyTarget) * 100) : 0,
      };
    }).sort((a, b) => b.recovery - a.recovery);
    return stats;
  }, [users, cases]);

  // ── KPI tiles ───────────────────────────────────────────────────────────
  const kpi = useMemo(() => {
    const totalOutstanding = sumInAED(cases, c => c.loan.currentBalance, c => c.loan.currency);
    const activeCases = cases.filter(c => ![CRMStatus.CLOSED, CRMStatus.WITHDRAWN, CRMStatus.WDS, CRMStatus.EXPIRE].includes(c.crmStatus)).length;

    const today = new Date().toISOString().split('T')[0];
    const monthStart = `${today.slice(0, 7)}-01`;
    const monthPayments = cases.flatMap(c => (c.history || [])
      .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid && a.timestamp >= monthStart)
      .map(a => ({ amountPaid: a.amountPaid, currency: c.loan.currency })));
    const monthRecovery = sumInAED(monthPayments, a => a.amountPaid, a => a.currency);

    const ptpsLive = cases.filter(c => (c.history || []).some(a => a.promisedAmount && a.promisedDate && new Date(a.promisedDate) >= new Date())).length;
    const overduePtps = cases.filter(c => (c.history || []).some(a => {
      if (!a.promisedAmount || !a.promisedDate) return false;
      const due = new Date(a.promisedDate);
      const paid = (c.history || []).some(p => p.type === ActionType.PAYMENT_RECEIVED && new Date(p.timestamp).getTime() >= new Date(a.timestamp).getTime());
      return due < new Date() && !paid;
    })).length;

    const cyberCases = cases.filter(c => c.cyber === 'Yes').length;
    const nonContact = cases.filter(c => c.contactStatus === 'Non Contact').length;

    return {
      totalOutstanding, activeCases, monthRecovery, monthPayments: monthPayments.length,
      ptpsLive, overduePtps, cyberCases, nonContact,
    };
  }, [cases]);

  // ── Today's mission for current user ────────────────────────────────────
  const myMission = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const myActions = cases.flatMap(c => (c.history || [])
      .filter(a => a.officerId === currentUser.id && a.timestamp.startsWith(today))
      .map(a => ({ ...a, currency: c.loan.currency })));
    const myRecovery = sumInAED(myActions.filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid), a => a.amountPaid, a => a.currency);
    const myPtp = myActions.filter(a => a.promisedAmount).length;
    const myCalls = myActions.filter(a => a.type === ActionType.SOFT_CALL).length;
    return {
      target: currentUser.dailyTarget || 0,
      recovery: myRecovery,
      percent: currentUser.dailyTarget ? Math.min(100, (myRecovery / currentUser.dailyTarget) * 100) : 0,
      ptp: myPtp,
      calls: myCalls,
      total: myActions.length,
    };
  }, [cases, currentUser]);

  // ── Live alerts (rotating ticker) ───────────────────────────────────────
  const alerts = useMemo(() => {
    const alerts: { type: string; text: string; tone: keyof typeof ALERT_TONE_CLASS; caseId?: string }[] = [];
    todayPayments.slice(0, 5).forEach(p => {
      alerts.push({ type: 'payment', text: `${p.debtor} paid ${formatCurrency(p.amount, p.currency)}`, tone: 'neutral', caseId: p.caseId });
    });
    if (kpi.overduePtps > 0) alerts.push({ type: 'ptp_overdue', text: `${kpi.overduePtps} overdue PTP${kpi.overduePtps > 1 ? 's' : ''} need recall`, tone: 'bad' });
    if (kpi.cyberCases > 0) alerts.push({ type: 'cyber', text: `${kpi.cyberCases} cyber-flagged case${kpi.cyberCases > 1 ? 's' : ''}`, tone: 'bad' });
    return alerts;
  }, [todayPayments, kpi]);

  // ── Bank distribution (top six by AED-equivalent balance, plus the real bank count) ──
  const { bankDist, bankCount } = useMemo(() => {
    const byBank = new Map<string, { count: number; balance: number }>();
    cases.forEach(c => {
      if (!byBank.has(c.loan.bank)) byBank.set(c.loan.bank, { count: 0, balance: 0 });
      const e = byBank.get(c.loan.bank)!;
      e.count++; e.balance += convertToAED(c.loan.currentBalance, c.loan.currency);
    });
    const top = Array.from(byBank.entries())
      .map(([bank, v]) => ({ bank, ...v }))
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 6);
    return { bankDist: top, bankCount: byBank.size };
  }, [cases]);

  // ── Pakistan city distribution ──────────────────────────────────────────
  const cityDist = useMemo(() => {
    const cities = ['Karachi', 'Lahore', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Quetta', 'Hyderabad', 'Sialkot'];
    const byCity = new Map<string, number>();
    cases.forEach(c => {
      const addr = (c.debtor.address || '').toLowerCase();
      for (const city of cities) {
        if (addr.includes(city.toLowerCase())) {
          byCity.set(city, (byCity.get(city) || 0) + 1);
          break;
        }
      }
    });
    return Array.from(byCity.entries()).map(([city, count]) => ({ city, count })).sort((a, b) => b.count - a.count);
  }, [cases]);

  const liveDotClass = `h-2 w-2 rounded-full bg-[var(--color-success)] transition-opacity ${pulse % 2 === 0 ? 'opacity-100' : 'opacity-30'}`;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Executive"
        title="Executive dashboard"
        meta={
          <span className="flex items-center gap-2">
            <span className={liveDotClass} aria-hidden="true" />
            Live, as of <span className="font-mono text-text-primary">{now.toLocaleTimeString()}</span>. Totals are AED equivalent at {getExchangeRateDate()} rates.
          </span>
        }
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-1 sm:grid-cols-3`}>
          <KpiCell label="Recovered today (AED equivalent)" value={formatCurrency(todayRecoveredAed, 'AED')} sub={`${todayPayments.length} payments`} />
          <KpiCell label="Recovered this month (AED equivalent)" value={formatCurrency(kpi.monthRecovery, 'AED')} sub={`${kpi.monthPayments} transactions`} />
          <KpiCell label="Portfolio outstanding (AED equivalent)" value={formatCurrency(kpi.totalOutstanding, 'AED')} sub={`${kpi.activeCases} active cases`} />
        </div>
      </PageHeader>

      <div className="flex-1 space-y-5 pt-5">
        <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-4 lg:grid-cols-8`}>
          <KpiCell label="Active cases" value={kpi.activeCases} />
          <KpiCell label="Live PTPs" value={kpi.ptpsLive} />
          <KpiCell label="Overdue PTPs" value={kpi.overduePtps} tone={kpi.overduePtps > 0 ? 'bad' : undefined} />
          <KpiCell label="Non contact" value={kpi.nonContact} />
          <KpiCell label="Cyber flags" value={kpi.cyberCases} tone={kpi.cyberCases > 0 ? 'bad' : undefined} />
          <KpiCell label="Payments today" value={todayPayments.length} />
          <KpiCell label="Banks" value={bankCount} />
          <KpiCell label="Cities" value={cityDist.length} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Current user's target */}
          <div className={`${PANEL_CLASS} p-4`}>
            <p className="text-[12px] text-text-tertiary">Your target today</p>
            <p className="mt-1 font-mono text-[26px] font-medium leading-tight text-text-primary">{myMission.target > 0 ? `${Math.round(myMission.percent)}%` : 'No target set'}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
              <div className="h-full bg-[var(--color-accent)] transition-all duration-500" style={{ width: `${myMission.percent}%` }} />
            </div>
            <p className="mt-2 text-[12px] text-text-secondary">
              <span className="font-mono text-text-primary">{formatCurrency(myMission.recovery, 'AED')}</span>{myMission.target > 0 && <> of <span className="font-mono text-text-primary">{formatCurrency(myMission.target, 'AED')}</span></>} recovered today (AED equivalent)
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--color-border)] pt-3">
              {[
                { label: 'Calls', value: myMission.calls },
                { label: 'PTPs', value: myMission.ptp },
                { label: 'Actions', value: myMission.total },
              ].map(item => (
                <div key={item.label}>
                  <p className="text-[12px] text-text-tertiary">{item.label}</p>
                  <p className="font-mono text-[17px] font-medium text-text-primary">{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Officer leaderboard */}
          <div className={`${PANEL_CLASS} lg:col-span-2`}>
            <div className={PANEL_HEAD_CLASS}>
              <h3 className={PANEL_TITLE_CLASS}>Officer recovery today</h3>
              <p className="text-[12px] text-text-tertiary">Ranked by amount recovered, AED equivalent</p>
            </div>
            <div className="max-h-[280px] space-y-3 overflow-y-auto p-4">
              {officerRace.length === 0 ? (
                <p className="py-4 text-center text-xs text-text-tertiary">No officers yet.</p>
              ) : officerRace.map((o, i) => (
                <div key={o.officer.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-5 font-mono text-[11px] text-text-tertiary">{i + 1}</span>
                      <p className="font-medium text-text-primary">{o.officer.name}</p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-text-tertiary">
                      <span><span className="font-mono">{o.actions}</span> actions</span>
                      <span><span className="font-mono">{o.ptp}</span> PTPs</span>
                      <span className="font-mono font-medium text-text-primary">{formatCurrency(o.recovery, 'AED')}</span>
                    </div>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
                    <div className={`h-full transition-all duration-500 ${o.percent >= 100 ? 'bg-[var(--color-success)]' : 'bg-[var(--color-primary)]'}`} style={{ width: `${o.percent}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Live alerts */}
          <div className={PANEL_CLASS}>
            <div className={PANEL_HEAD_CLASS}>
              <h3 className={PANEL_TITLE_CLASS}>Live alerts</h3>
              <span className={liveDotClass} aria-hidden="true" />
            </div>
            <div className="max-h-[280px] divide-y divide-[var(--color-border)] overflow-y-auto">
              {alerts.length === 0 ? (
                <p className="py-6 text-center text-xs text-text-tertiary">No alerts.</p>
              ) : alerts.map((a, i) => (
                <button
                  key={i}
                  onClick={() => a.caseId && onSelectCase(a.caseId)}
                  disabled={!a.caseId}
                  className="block w-full px-4 py-2.5 text-left hover:bg-[var(--color-bg-tertiary)] disabled:hover:bg-transparent"
                >
                  <p className={`text-xs ${ALERT_TONE_CLASS[a.tone]}`}>{a.text}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Bank distribution bars */}
          <div className={PANEL_CLASS}>
            <div className={PANEL_HEAD_CLASS}>
              <h3 className={PANEL_TITLE_CLASS}>Top banks by outstanding</h3>
              <p className="text-[12px] text-text-tertiary">AED equivalent</p>
            </div>
            <div className="max-h-[280px] space-y-3 overflow-y-auto p-4">
              {bankDist.length === 0 && <p className="py-4 text-center text-[12px] text-text-tertiary">No bank data yet.</p>}
              {bankDist.map(b => {
                const pct = kpi.totalOutstanding > 0 ? (b.balance / kpi.totalOutstanding) * 100 : 0;
                return (
                  <div key={b.bank}>
                    <div className="mb-1 flex items-center justify-between text-[12px]">
                      <span className="flex-1 truncate font-medium text-text-primary">{b.bank}</span>
                      <span className="ml-2 font-mono text-text-tertiary">{b.count}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
                      <div className="h-full bg-[var(--color-primary)]" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-text-tertiary">{formatCurrency(b.balance, 'AED')} ({pct.toFixed(1)}%)</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pakistan city distribution */}
          <div className={PANEL_CLASS}>
            <div className={PANEL_HEAD_CLASS}>
              <h3 className={PANEL_TITLE_CLASS}>Cases by city, Pakistan</h3>
            </div>
            <div className="max-h-[280px] space-y-1.5 overflow-y-auto p-4">
              {cityDist.length === 0 ? (
                <p className="py-4 text-center text-xs text-text-tertiary">No city data yet.</p>
              ) : cityDist.map(c => {
                const max = cityDist[0].count;
                const heat = c.count / max;
                return (
                  <div key={c.city} className="flex items-center gap-2">
                    <p className="w-20 flex-shrink-0 text-xs text-text-primary">{c.city}</p>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
                      <div className="h-full bg-[var(--color-primary)]" style={{ width: `${heat * 100}%` }} />
                    </div>
                    <p className="w-10 text-right font-mono text-[12px] text-text-primary">{c.count}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Today's payments */}
        <div className={PANEL_CLASS}>
          <div className={PANEL_HEAD_CLASS}>
            <h3 className={PANEL_TITLE_CLASS}>Payments today</h3>
            <p className="text-[12px] text-text-tertiary">Latest first</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th scope="col" className={TH_CLASS}>Time</th>
                  <th scope="col" className={TH_CLASS}>Debtor</th>
                  <th scope="col" className={TH_CLASS}>Amount</th>
                  <th scope="col" className={TH_CLASS}><span className="sr-only">Open case</span></th>
                </tr>
              </thead>
              <tbody>
                {todayPayments.length === 0 ? (
                  <tr><td colSpan={4} className="py-6 text-center text-xs text-text-tertiary">No payments recorded today.</td></tr>
                ) : todayPayments.slice(0, 20).map((p, i) => (
                  <tr key={i} className="border-t border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)]">
                    <td className="px-4 py-2 font-mono text-xs text-text-secondary">{new Date(p.time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="px-4 py-2 text-xs font-medium text-text-primary">{p.debtor}</td>
                    <td className="px-4 py-2 font-mono text-xs text-text-primary">{formatCurrency(p.amount, p.currency)}</td>
                    <td className="px-4 py-2"><button onClick={() => onSelectCase(p.caseId)} className="text-[12px] text-text-accent hover:underline">Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExecutiveDashboard;
