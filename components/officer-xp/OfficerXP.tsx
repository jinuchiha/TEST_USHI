import React, { useMemo } from 'react';
import { EnrichedCase, User, Role, ActionType } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// Officer activity record. Every figure is a plain count of actions logged on cases.
// The earlier XP, level, title and badge layer was removed: its weights and thresholds were
// invented, and several badges tested something other than what their label said.

interface OfficerStats {
  totalActions: number;
  callsToday: number;
  callsThisMonth: number;
  ptps: number;
  paymentsCollected: number;
  settlementPayments: number;
  /** Recovered amounts keyed by the currency of the case the payment was logged on. */
  recoveredByCurrency: Record<string, number>;
  /** Consecutive days, ending today, with at least one logged action. */
  currentStreak: number;
}

function computeStats(officer: User, allCases: EnrichedCase[]): OfficerStats {
  const today = new Date().toISOString().split('T')[0];
  const monthStart = `${today.slice(0, 7)}-01`;

  let totalActions = 0;
  let callsToday = 0;
  let callsThisMonth = 0;
  let ptps = 0;
  let paymentsCollected = 0;
  let settlementPayments = 0;
  const recoveredByCurrency: Record<string, number> = {};
  const activeDays = new Set<string>();

  allCases.forEach(c => {
    (c.history || []).forEach(a => {
      if (a.officerId !== officer.id) return;
      totalActions++;
      activeDays.add(a.timestamp.split('T')[0]);
      if (a.type === ActionType.SOFT_CALL) {
        if (a.timestamp.startsWith(today)) callsToday++;
        if (a.timestamp >= monthStart) callsThisMonth++;
      }
      if (a.promisedAmount && a.promisedAmount > 0) ptps++;
      if (a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid && a.amountPaid > 0) {
        paymentsCollected++;
        if (a.paymentType === 'Settlement') settlementPayments++;
        const currency = c.loan.currency || 'AED';
        recoveredByCurrency[currency] = (recoveredByCurrency[currency] || 0) + a.amountPaid;
      }
    });
  });

  let currentStreak = 0;
  const cursor = new Date();
  while (activeDays.has(cursor.toISOString().split('T')[0])) {
    currentStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    totalActions, callsToday, callsThisMonth, ptps,
    paymentsCollected, settlementPayments, recoveredByCurrency, currentStreak,
  };
}

/** One line per currency. Amounts in different currencies are never added together. */
const RecoveredValue: React.FC<{ byCurrency: Record<string, number> }> = ({ byCurrency }) => {
  const entries = Object.entries(byCurrency).filter(([, amount]) => amount > 0);
  if (entries.length === 0) return <>—</>;
  return <>{entries.map(([currency, amount]) => formatCurrency(amount, currency)).join(' · ')}</>;
};

const TH_CLASS = 'px-4 py-2.5 text-left text-[12px] font-medium text-text-tertiary';
const TD_NUM_CLASS = 'px-4 py-2.5 font-mono text-[13px] text-text-primary';

interface OfficerXPProps {
  cases: EnrichedCase[];
  users: User[];
  currentUser: User;
}

const OfficerXP: React.FC<OfficerXPProps> = ({ cases, users, currentUser }) => {
  const isOfficer = currentUser.role === Role.OFFICER;

  const myStats = useMemo(
    () => (isOfficer ? computeStats(currentUser, cases) : null),
    [isOfficer, currentUser, cases],
  );

  const teamRows = useMemo(() => {
    return users
      .filter(u => u.role === Role.OFFICER)
      .map(u => ({ officer: u, stats: computeStats(u, cases) }))
      .sort((a, b) => b.stats.totalActions - a.stats.totalActions);
  }, [users, cases]);

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Officer activity"
        meta="Counts of actions logged on cases. No scores, levels or badges."
      />

      {myStats && (
        <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`}>
          <KpiCell label="Actions logged" value={myStats.totalActions} />
          <KpiCell label="Calls this month" value={myStats.callsThisMonth} sub={`${myStats.callsToday} today`} />
          <KpiCell label="Promises to pay" value={myStats.ptps} />
          <KpiCell
            label="Payments recorded"
            value={myStats.paymentsCollected}
            sub={myStats.settlementPayments > 0 ? `${myStats.settlementPayments} settlement` : undefined}
          />
          <KpiCell label="Recovered" value={<RecoveredValue byCurrency={myStats.recoveredByCurrency} />} />
          <KpiCell
            label="Days active in a row"
            value={myStats.currentStreak > 0 ? myStats.currentStreak : '—'}
            sub="Ending today"
          />
        </div>
      )}

      <section className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
        <div className="border-b border-[var(--color-border)] px-4 py-3">
          <h2 className="text-[14px] font-semibold text-text-primary">Team activity</h2>
          <p className="mt-0.5 text-[12px] text-text-tertiary">Ordered by actions logged.</p>
        </div>
        {teamRows.length === 0 ? (
          <p className="px-4 py-10 text-center text-[13px] text-text-secondary">No officers to show.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-[var(--color-bg-tertiary)]">
                  <th className={TH_CLASS}>Officer</th>
                  <th className={TH_CLASS}>Actions</th>
                  <th className={TH_CLASS}>Calls this month</th>
                  <th className={TH_CLASS}>Promises to pay</th>
                  <th className={TH_CLASS}>Payments</th>
                  <th className={TH_CLASS}>Recovered</th>
                  <th className={TH_CLASS}>Days active in a row</th>
                </tr>
              </thead>
              <tbody>
                {teamRows.map(row => (
                  <tr key={row.officer.id} className="border-t border-[var(--color-border)]">
                    <td className="px-4 py-2.5 text-text-primary">
                      {row.officer.name}
                      {row.officer.id === currentUser.id && (
                        <span className="ml-2 text-[12px] text-text-tertiary">You</span>
                      )}
                    </td>
                    <td className={TD_NUM_CLASS}>{row.stats.totalActions}</td>
                    <td className={TD_NUM_CLASS}>{row.stats.callsThisMonth}</td>
                    <td className={TD_NUM_CLASS}>{row.stats.ptps}</td>
                    <td className={TD_NUM_CLASS}>{row.stats.paymentsCollected}</td>
                    <td className={TD_NUM_CLASS}><RecoveredValue byCurrency={row.stats.recoveredByCurrency} /></td>
                    <td className={TD_NUM_CLASS}>{row.stats.currentStreak > 0 ? row.stats.currentStreak : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default OfficerXP;
