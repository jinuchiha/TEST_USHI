import React, { useMemo } from 'react';
import { EnrichedCase, User, ActionType } from '../../types';
import { formatCurrency, convertToAED } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

interface Props {
  allCases: EnrichedCase[];
  coordinators: User[];
}

const AGENT_RATE = 0.0075;   // 0.75%
const MANAGER_RATE = 0.0025; // 0.25% of total team recovery

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const TH_CLASS = 'px-3 py-2 font-medium';
const NUM_CLASS = 'px-3 py-2 text-right font-mono text-text-primary';

const CommissionCalculator: React.FC<Props> = ({ allCases, coordinators }) => {
  const now = new Date();

  // Build 6 months of data (current + 5 previous)
  const months = useMemo(() => {
    const result: Array<{
      label: string;
      monthKey: string;
      start: Date;
      end: Date;
      isPayable: boolean;  // 3+ months old = payable
      isPending: boolean;  // less than 3 months = pending
      monthsUntilPayable: number;
    }> = [];

    for (let i = 0; i < 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
      const monthsAgo = i;
      result.push({
        label: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
        monthKey: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        start: d,
        end,
        isPayable: monthsAgo >= 3,
        isPending: monthsAgo < 3,
        monthsUntilPayable: Math.max(0, 3 - monthsAgo),
      });
    }
    return result;
  }, []);

  // Agent commission data
  const agentData = useMemo(() => {
    return coordinators.map(officer => {
      const cases = allCases.filter(c => c.assignedOfficerId === officer.id);

      const monthlyData = months.map(m => {
        const payments = cases.flatMap(c => c.history).filter(h =>
          h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid &&
          new Date(h.attributionDate || h.timestamp) >= m.start &&
          new Date(h.attributionDate || h.timestamp) <= m.end
        );
        const collected = payments.reduce((s, h) => s + convertToAED(h.amountPaid!, cases.find(c => c.id === h.caseId)?.loan?.currency || 'AED'), 0);
        const commission = collected * AGENT_RATE;

        return {
          ...m,
          collected,
          commission,
          paymentCount: payments.length,
        };
      });

      const totalCollected = monthlyData.reduce((s, m) => s + m.collected, 0);
      const totalCommission = monthlyData.reduce((s, m) => s + m.commission, 0);
      const payableCommission = monthlyData.filter(m => m.isPayable).reduce((s, m) => s + m.commission, 0);
      const pendingCommission = monthlyData.filter(m => m.isPending).reduce((s, m) => s + m.commission, 0);

      return {
        name: officer.name,
        agentCode: officer.agentCode,
        monthlyData,
        totalCollected,
        totalCommission,
        payableCommission,
        pendingCommission,
        currentMonth: monthlyData[0],
      };
    }).sort((a, b) => b.currentMonth.collected - a.currentMonth.collected);
  }, [allCases, coordinators, months]);

  // Manager commission (0.25% of total team recovery)
  const managerData = useMemo(() => {
    return months.map(m => {
      const teamTotal = agentData.reduce((s, a) => s + (a.monthlyData.find(md => md.monthKey === m.monthKey)?.collected || 0), 0);
      return {
        ...m,
        teamTotal,
        managerCommission: teamTotal * MANAGER_RATE,
      };
    });
  }, [agentData, months]);

  const managerTotalPayable = managerData.filter(m => m.isPayable).reduce((s, m) => s + m.managerCommission, 0);
  const managerTotalPending = managerData.filter(m => m.isPending).reduce((s, m) => s + m.managerCommission, 0);
  const teamGrandTotal = agentData.reduce((s, a) => s + a.currentMonth.collected, 0);

  const agentPayableTotal = agentData.reduce((s, a) => s + a.payableCommission, 0);
  const agentPendingTotal = agentData.reduce((s, a) => s + a.pendingCommission, 0);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Reports"
        title="Commission report"
        meta="Agents earn 0.75% of their own collections, the manager 0.25% of the team total. Commission becomes payable three months after the collection month."
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 lg:grid-cols-4`}>
          <KpiCell label="Recovery this month" value={formatCurrency(teamGrandTotal, 'AED')} />
          <KpiCell label="Agent commission pending" value={formatCurrency(agentPendingTotal, 'AED')} sub="Inside the three-month hold" />
          <KpiCell label="Agent commission payable" value={formatCurrency(agentPayableTotal, 'AED')} sub="Ready to disburse" />
          <KpiCell
            label="Manager commission"
            value={formatCurrency(managerTotalPayable + managerTotalPending, 'AED')}
            sub={`${formatCurrency(managerTotalPayable, 'AED')} payable · ${formatCurrency(managerTotalPending, 'AED')} pending`}
          />
        </div>
      </PageHeader>

      <div className="flex-1 space-y-5 pt-5">
        {/* Agent commission table */}
        <section className={PANEL_CLASS} aria-labelledby="agent-commission-title">
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h2 id="agent-commission-title" className="text-[15px] font-semibold text-text-primary">Agent commission</h2>
            <p className="mt-0.5 text-[12px] text-text-tertiary">0.75% of each agent&rsquo;s own collections, last six months.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-[13px]">
              <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                <tr>
                  <th scope="col" rowSpan={2} className={`${TH_CLASS} sticky left-0 bg-[var(--color-bg-tertiary)] text-left align-bottom`}>Agent</th>
                  {months.map(m => (
                    <th key={m.monthKey} scope="colgroup" colSpan={2} className={`${TH_CLASS} border-l border-[var(--color-border)] text-center`}>
                      <span className="text-text-secondary">{m.label}</span>
                      <span className="ml-1.5">{m.isPayable ? 'payable' : `${m.monthsUntilPayable} mo left`}</span>
                    </th>
                  ))}
                  <th scope="col" rowSpan={2} className={`${TH_CLASS} border-l border-[var(--color-border)] text-right align-bottom`}>Total payable</th>
                  <th scope="col" rowSpan={2} className={`${TH_CLASS} text-right align-bottom`}>Total pending</th>
                </tr>
                <tr className="border-b border-[var(--color-border)]">
                  {months.map(m => (
                    <React.Fragment key={m.monthKey + '-sub'}>
                      <th scope="col" className="border-l border-[var(--color-border)] px-3 pb-2 text-right font-normal">Collected</th>
                      <th scope="col" className="px-3 pb-2 text-right font-normal">Commission</th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {agentData.map(agent => (
                  <tr key={agent.name}>
                    <td className="sticky left-0 bg-[var(--color-bg-secondary)] px-3 py-2 text-text-primary">
                      {agent.name}
                      {agent.agentCode && <span className="ml-1.5 font-mono text-[12px] text-text-tertiary">{agent.agentCode}</span>}
                    </td>
                    {agent.monthlyData.map(md => (
                      <React.Fragment key={md.monthKey}>
                        <td className={`${NUM_CLASS} border-l border-[var(--color-border)]`}>{md.collected > 0 ? formatCurrency(md.collected, 'AED') : '—'}</td>
                        <td className={`px-3 py-2 text-right font-mono ${md.isPayable ? 'text-text-primary' : 'text-text-tertiary'}`}>
                          {md.commission > 0 ? formatCurrency(md.commission, 'AED') : '—'}
                        </td>
                      </React.Fragment>
                    ))}
                    <td className={`${NUM_CLASS} border-l border-[var(--color-border)] font-medium`}>{formatCurrency(agent.payableCommission, 'AED')}</td>
                    <td className="px-3 py-2 text-right font-mono text-text-tertiary">{formatCurrency(agent.pendingCommission, 'AED')}</td>
                  </tr>
                ))}
                {agentData.length === 0 && (
                  <tr>
                    <td colSpan={months.length * 2 + 3} className="px-3 py-8 text-center text-text-secondary">No agents to report on.</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium">
                  <td className="sticky left-0 bg-[var(--color-bg-tertiary)] px-3 py-2.5 text-text-primary">All agents</td>
                  {months.map(m => {
                    const mTotal = agentData.reduce((s, a) => s + (a.monthlyData.find(md => md.monthKey === m.monthKey)?.collected || 0), 0);
                    const mComm = agentData.reduce((s, a) => s + (a.monthlyData.find(md => md.monthKey === m.monthKey)?.commission || 0), 0);
                    return (
                      <React.Fragment key={m.monthKey + '-total'}>
                        <td className={`${NUM_CLASS} border-l border-[var(--color-border)]`}>{formatCurrency(mTotal, 'AED')}</td>
                        <td className={NUM_CLASS}>{formatCurrency(mComm, 'AED')}</td>
                      </React.Fragment>
                    );
                  })}
                  <td className={`${NUM_CLASS} border-l border-[var(--color-border)]`}>{formatCurrency(agentPayableTotal, 'AED')}</td>
                  <td className={NUM_CLASS}>{formatCurrency(agentPendingTotal, 'AED')}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Manager commission table */}
        <section className={PANEL_CLASS} aria-labelledby="manager-commission-title">
          <div className="border-b border-[var(--color-border)] px-4 py-3">
            <h2 id="manager-commission-title" className="text-[15px] font-semibold text-text-primary">Manager commission</h2>
            <p className="mt-0.5 text-[12px] text-text-tertiary">0.25% of total team recovery.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-[13px]">
              <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                <tr>
                  <th scope="col" className={`${TH_CLASS} text-left`}>Month</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Team recovery</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Manager commission</th>
                  <th scope="col" className={`${TH_CLASS} text-left`}>Status</th>
                  <th scope="col" className={`${TH_CLASS} text-left`}>Payable from</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {managerData.map(m => {
                  const payableDate = new Date(m.start);
                  payableDate.setMonth(payableDate.getMonth() + 3);
                  return (
                    <tr key={m.monthKey}>
                      <td className="px-3 py-2.5 text-text-primary">{m.label}</td>
                      <td className={NUM_CLASS}>{formatCurrency(m.teamTotal, 'AED')}</td>
                      <td className={NUM_CLASS}>{formatCurrency(m.managerCommission, 'AED')}</td>
                      <td className="px-3 py-2.5">
                        {m.isPayable ? (
                          <span className="rounded-sm bg-[var(--color-success-light)] px-1.5 py-0.5 text-[12px] text-[var(--color-success)]">Payable</span>
                        ) : (
                          <span className="text-[12px] text-text-secondary">
                            Pending, <span className="font-mono">{m.monthsUntilPayable}</span> mo left
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[12px] text-text-secondary">
                        {payableDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium">
                  <td className="px-3 py-2.5 text-text-primary">Total</td>
                  <td className={NUM_CLASS}>{formatCurrency(managerData.reduce((s, m) => s + m.teamTotal, 0), 'AED')}</td>
                  <td className={NUM_CLASS}>{formatCurrency(managerData.reduce((s, m) => s + m.managerCommission, 0), 'AED')}</td>
                  <td className="px-3 py-2.5 text-[12px] font-normal text-text-secondary" colSpan={2}>
                    <span className="font-mono text-text-primary">{formatCurrency(managerTotalPayable, 'AED')}</span> payable
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};

export default CommissionCalculator;
