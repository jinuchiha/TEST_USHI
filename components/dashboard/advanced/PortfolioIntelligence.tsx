import React, { useMemo } from 'react';
import { EnrichedCase, User } from '../../../types';
import { formatCurrency, convertToAED } from '../../../utils';
import { PageHeader } from '../../shared/PageHeader';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const TH_CLASS = 'px-3 py-2 font-medium';
const NUM_CLASS = 'px-3 py-2 text-right font-mono text-text-primary';
const MAX_BANK_ROWS = 15;

interface Props {
  allCases: EnrichedCase[];
  coordinators: User[];
  onSelectCase?: (caseId: string) => void;
}

const PortfolioIntelligence: React.FC<Props> = ({ allCases, coordinators }) => {
  const activeCases = useMemo(() => allCases.filter(c => !['Closed', 'Withdrawn'].includes(c.crmStatus)), [allCases]);

  // Bank-wise efficiency
  const bankData = useMemo(() => {
    const map = new Map<string, { cases: number; balance: number; closed: number; contacted: number }>();
    allCases.forEach(c => {
      const bank = c.loan?.bank || 'Unknown';
      const d = map.get(bank) || { cases: 0, balance: 0, closed: 0, contacted: 0 };
      d.cases++;
      d.balance += convertToAED(c.loan?.currentBalance || 0, c.loan?.currency || 'AED');
      if (c.crmStatus === 'Closed') d.closed++;
      if (c.contactStatus === 'Contact') d.contacted++;
      map.set(bank, d);
    });
    return Array.from(map.entries())
      .map(([bank, d]) => ({
        bank,
        ...d,
        recoveryRate: d.cases > 0 ? Math.round((d.closed / d.cases) * 100) : 0,
        contactRate: d.cases > 0 ? Math.round((d.contacted / d.cases) * 100) : 0,
      }))
      .sort((a, b) => b.balance - a.balance);
  }, [allCases]);

  // Status heatmap data
  const statusHeatmap = useMemo(() => {
    const statuses = ['CB', 'PTP', 'FIP', 'UNDER NEGO', 'WIP', 'NCC', 'UTR', 'DXB', 'NITP', 'Dispute'];
    return statuses.map(status => {
      const cases = activeCases.filter(c => c.crmStatus === status);
      const balance = cases.reduce((s, c) => s + convertToAED(c.loan?.currentBalance || 0, c.loan?.currency || 'AED'), 0);
      return { status, count: cases.length, balance };
    }).filter(s => s.count > 0);
  }, [activeCases]);

  // Officer comparison
  const officerComparison = useMemo(() => {
    return coordinators.map(officer => {
      const cases = allCases.filter(c => c.assignedOfficerId === officer.id);
      const active = cases.filter(c => !['Closed', 'Withdrawn'].includes(c.crmStatus));
      const closed = cases.filter(c => c.crmStatus === 'Closed');
      const contacted = cases.filter(c => c.contactStatus === 'Contact');
      const payments = cases.flatMap(c => c.history.filter(h => h.type === 'Payment Received'));
      const totalCollected = cases.reduce((sum, c) => sum + c.history
        .filter(h => h.type === 'Payment Received')
        .reduce((s, p) => s + convertToAED(p.amountPaid || 0, c.loan?.currency || 'AED'), 0), 0);

      return {
        id: officer.id,
        name: officer.name,
        agentCode: officer.agentCode,
        totalCases: cases.length,
        activeCases: active.length,
        closedCases: closed.length,
        contactRate: cases.length > 0 ? Math.round((contacted.length / cases.length) * 100) : 0,
        recoveryRate: cases.length > 0 ? Math.round((closed.length / cases.length) * 100) : 0,
        totalCollected,
        target: officer.target || 0,
        targetPct: officer.target ? Math.round((totalCollected / officer.target) * 100) : 0,
      };
    }).sort((a, b) => b.totalCollected - a.totalCollected);
  }, [allCases, coordinators]);

  const maxBalance = Math.max(...statusHeatmap.map(s => s.balance), 1);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Dashboard"
        title="Portfolio breakdown"
        meta="Counts and sums worked out in this browser from the loaded cases. No scoring or prediction is involved."
      />

      <div className="flex-1 space-y-5 pt-5">
        {/* Outstanding by status */}
        <section className={PANEL_CLASS} aria-labelledby="pi-status-title">
          <h2 id="pi-status-title" className="border-b border-[var(--color-border)] px-3 py-2.5 text-[13px] font-medium text-text-primary">
            Active cases and outstanding balance by status
          </h2>
          {statusHeatmap.length === 0 ? (
            <p className="px-3 py-6 text-[13px] text-text-secondary">No active cases in the tracked statuses.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                <tr>
                  <th scope="col" className={`${TH_CLASS} text-left`}>Status</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Cases</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Outstanding</th>
                  <th scope="col" className={`${TH_CLASS} w-2/5 text-left`}>Relative to the largest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {statusHeatmap.map(s => (
                  <tr key={s.status}>
                    <td className="px-3 py-2 text-text-primary">{s.status}</td>
                    <td className={NUM_CLASS}>{s.count.toLocaleString()}</td>
                    <td className={`${NUM_CLASS} whitespace-nowrap`}>{formatCurrency(s.balance, 'AED')}</td>
                    <td className="px-3 py-2">
                      <div className="h-1.5 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
                        <div className="h-full bg-[var(--color-primary)]" style={{ width: `${(s.balance / maxBalance) * 100}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* Banks */}
        <section className={PANEL_CLASS} aria-labelledby="pi-bank-title">
          <h2 id="pi-bank-title" className="border-b border-[var(--color-border)] px-3 py-2.5 text-[13px] font-medium text-text-primary">
            Banks by outstanding balance
          </h2>
          {bankData.length === 0 ? (
            <p className="px-3 py-6 text-[13px] text-text-secondary">No cases loaded.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                  <tr>
                    <th scope="col" className={`${TH_CLASS} text-left`}>Bank</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Cases</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Outstanding</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Contacted</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Closed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {bankData.slice(0, MAX_BANK_ROWS).map(b => (
                    <tr key={b.bank} className="hover:bg-[var(--color-bg-tertiary)]">
                      <td className="px-3 py-2 text-text-primary">{b.bank}</td>
                      <td className={NUM_CLASS}>{b.cases.toLocaleString()}</td>
                      <td className={`${NUM_CLASS} whitespace-nowrap`}>{formatCurrency(b.balance, 'AED')}</td>
                      <td className={NUM_CLASS}>{b.contactRate}%</td>
                      <td className={NUM_CLASS}>{b.recoveryRate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {bankData.length > MAX_BANK_ROWS && (
            <p className="border-t border-[var(--color-border)] px-3 py-2 text-[12px] text-text-tertiary">
              Showing the {MAX_BANK_ROWS} largest of {bankData.length} banks.
            </p>
          )}
        </section>

        {/* Officers */}
        <section className={PANEL_CLASS} aria-labelledby="pi-officer-title">
          <h2 id="pi-officer-title" className="border-b border-[var(--color-border)] px-3 py-2.5 text-[13px] font-medium text-text-primary">
            Officers by amount collected
          </h2>
          {officerComparison.length === 0 ? (
            <p className="px-3 py-6 text-[13px] text-text-secondary">No officers to compare.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                  <tr>
                    <th scope="col" className={`${TH_CLASS} text-left`}>Officer</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Active</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Closed</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Contacted</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Collected, all time</th>
                    <th scope="col" className={`${TH_CLASS} w-56 text-left`}>All-time collected against target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {officerComparison.map(o => (
                    <tr key={o.id}>
                      <td className="px-3 py-2">
                        <span className="text-text-primary">{o.name}</span>
                        {o.agentCode && <span className="ml-1 font-mono text-[12px] text-text-tertiary">{o.agentCode}</span>}
                      </td>
                      <td className={NUM_CLASS}>{o.activeCases.toLocaleString()}</td>
                      <td className={NUM_CLASS}>{o.closedCases.toLocaleString()}</td>
                      <td className={NUM_CLASS}>{o.totalCases > 0 ? `${o.contactRate}%` : '\u2014'}</td>
                      <td className={`${NUM_CLASS} whitespace-nowrap`}>{formatCurrency(o.totalCollected, 'AED')}</td>
                      <td className="px-3 py-2">
                        {o.target > 0 ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
                              <div
                                className={`h-full ${o.targetPct >= 100 ? 'bg-[var(--color-success)]' : 'bg-[var(--color-primary)]'}`}
                                style={{ width: `${Math.min(100, o.targetPct)}%` }}
                              />
                            </div>
                            <span className="w-10 text-right font-mono text-[12px] text-text-primary">{o.targetPct}%</span>
                          </div>
                        ) : (
                          <span className="text-[12px] text-text-tertiary">No target set</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default PortfolioIntelligence;
