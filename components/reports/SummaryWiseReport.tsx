import React, { useMemo } from 'react';
import { EnrichedCase, User, ActionType, CRMStatus } from '../../types';
import { formatCurrency, convertToAED } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS, type KpiTone } from '../shared/KpiCell';

interface Props {
  allCases: EnrichedCase[];
  coordinators: User[];
  onSelectCase?: (caseId: string) => void;
}

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const TH_CLASS = 'px-3 py-2 font-medium';
const NUM_CLASS = 'px-3 py-2 text-right font-mono text-text-primary';
/** Target attainment is a real state: on target, behind, well behind. */
const CLOSURE_TEXT_CLASS: Record<KpiTone, string> = {
  good: 'text-[var(--color-success)]',
  warn: 'text-[var(--color-warning)]',
  bad: 'text-[var(--color-danger)]',
};

const SummaryWiseReport: React.FC<Props> = ({ allCases, coordinators }) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthName = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const officerData = useMemo(() => {
    return coordinators.map((officer, idx) => {
      const cases = allCases.filter(c => c.assignedOfficerId === officer.id);
      const activeCases = cases.filter(c => !['Closed', 'Withdrawn'].includes(c.crmStatus));

      const totalCasesHandled = cases.length;
      const assignedCases = activeCases.length;

      // Accounts overview = unique debtor IDs
      const accountsOverview = new Set(cases.map(c => c.debtorId)).size;

      // Calling queue = CB + NCC cases
      const callingQueue = cases.filter(c => ['CB', 'NCC', 'RNR'].includes(c.crmStatus) || c.subStatus === 'RNR').length;

      // DOE = cases worked today
      const today = now.toISOString().split('T')[0];
      const todayActions = cases.flatMap(c => c.history).filter(h => (h.attributionDate || h.timestamp)?.startsWith(today));
      const doe = new Set(todayActions.map(h => h.caseId)).size;

      // Contactable / Workable
      const contactableWorkable = cases.filter(c => c.contactStatus === 'Contact' && c.workStatus === 'Work').length;

      // Contactable / Non-Workable
      const contactableNonWorkable = cases.filter(c => c.contactStatus === 'Contact' && c.workStatus === 'Non Work').length;

      // Under Negotiation
      const underNego = cases.filter(c => c.crmStatus === CRMStatus.UNDER_NEGO).length;

      // PTP in Progress
      const ptpInProgress = cases.filter(c => c.crmStatus === CRMStatus.PTP).length;

      // Work in Process
      const wip = cases.filter(c => c.crmStatus === CRMStatus.WIP).length;

      // Negotiation Amount (sum of promised amounts from PTP actions)
      const negoAmount = cases.reduce((sum, c) => sum + c.history.reduce((s, h) => s + convertToAED(h.promisedAmount && h.promisedAmount > 0 ? h.promisedAmount : 0, c.loan?.currency || 'AED'), 0), 0);

      // Ongoing PTP = total promised but not yet paid
      const ongoingPtp = cases.filter(c => c.crmStatus === CRMStatus.PTP).reduce((s, c) => {
        const ptpActions = c.history.filter(h => h.promisedAmount && h.promisedAmount > 0);
        return s + ptpActions.reduce((sum, h) => sum + convertToAED(h.promisedAmount || 0, c.loan?.currency || 'AED'), 0);
      }, 0);

      // Paid this month
      const monthPayments = cases.flatMap(c => c.history).filter(h =>
        h.type === ActionType.PAYMENT_RECEIVED && h.amountPaid &&
        new Date(h.attributionDate || h.timestamp) >= monthStart
      );
      const paid = monthPayments.reduce((s, h) => s + convertToAED(h.amountPaid!, cases.find(c => c.id === h.caseId)?.loan?.currency || 'AED'), 0);

      // Projection (simple: paid + ongoing PTP)
      const projection = paid + ongoingPtp;

      // Target
      const target = officer.target || 0; // no target set: show 0, never an invented figure

      // Closure %
      const closurePct = target > 0 ? Math.round((paid / target) * 100) : 0;

      return {
        sNo: idx + 1,
        name: officer.name.split(' ')[0], // First name only like the report
        totalCasesHandled,
        assignedCases,
        accountsOverview,
        callingQueue,
        doe,
        contactableWorkable,
        contactableNonWorkable,
        underNego,
        ptpInProgress,
        wip,
        negoAmount,
        ongoingPtp,
        paid,
        projection,
        target,
        closurePct,
      };
    });
  }, [allCases, coordinators]);

  // Totals
  const totals = useMemo(() => {
    const t = { totalCasesHandled: 0, assignedCases: 0, accountsOverview: 0, callingQueue: 0, doe: 0, contactableWorkable: 0, contactableNonWorkable: 0, underNego: 0, ptpInProgress: 0, wip: 0, negoAmount: 0, ongoingPtp: 0, paid: 0, projection: 0, target: 0, closurePct: 0 };
    let targetedPaid = 0;
    let targetedProjection = 0;
    officerData.forEach(o => {
      t.totalCasesHandled += o.totalCasesHandled;
      t.assignedCases += o.assignedCases;
      t.accountsOverview += o.accountsOverview;
      t.callingQueue += o.callingQueue;
      t.doe += o.doe;
      t.contactableWorkable += o.contactableWorkable;
      t.contactableNonWorkable += o.contactableNonWorkable;
      t.underNego += o.underNego;
      t.ptpInProgress += o.ptpInProgress;
      t.wip += o.wip;
      t.negoAmount += o.negoAmount;
      t.ongoingPtp += o.ongoingPtp;
      t.paid += o.paid;
      t.projection += o.projection;
      t.target += o.target;
      if (o.target > 0) { targetedPaid += o.paid; targetedProjection += o.projection; }
    });
    // Closure and forecast compare like with like: only officers who have a target count toward it.
    t.closurePct = t.target > 0 ? Math.round((targetedPaid / t.target) * 100) : 0;
    return { ...t, targetedPaid, targetedProjection };
  }, [officerData]);

  const closureTone = (pct: number): KpiTone => (pct >= 100 ? 'good' : pct >= 50 ? 'warn' : 'bad');
  const closureTextClass = (pct: number) => CLOSURE_TEXT_CLASS[closureTone(pct)];

  const topOfficer = officerData.reduce((a, b) => a.paid > b.paid ? a : b, officerData[0]);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate();
  const dailyRunRate = daysLeft > 0 ? Math.max(0, (totals.target - totals.targetedPaid)) / daysLeft : 0;

  const overTarget = officerData.filter(o => o.target > 0 && o.closurePct >= 100);
  const zeroDoe = officerData.filter(o => o.doe === 0);
  const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2 });

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Reports"
        title="Summary report"
        meta={`1 ${monthName} to ${now.getDate()} ${monthName} · ${daysLeft} days remaining`}
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 md:grid-cols-4`}>
          <KpiCell label="Total cases" value={totals.totalCasesHandled.toLocaleString()} />
          <KpiCell label="Active cases" value={totals.assignedCases.toLocaleString()} />
          <KpiCell label="Worked today" value={totals.doe.toLocaleString()} />
          <KpiCell label="PTP pipeline" value={formatCurrency(totals.ongoingPtp, 'AED')} />
          <KpiCell label="Collected" value={formatCurrency(totals.paid, 'AED')} />
          <KpiCell label="Projection" value={formatCurrency(totals.projection, 'AED')} />
          <KpiCell label="Target" value={formatCurrency(totals.target, 'AED')} />
          <KpiCell label="Closure" value={totals.target > 0 ? `${totals.closurePct}%` : '\u2014'} tone={totals.target > 0 ? closureTone(totals.closurePct) : undefined} sub={totals.target > 0 ? undefined : 'No target set'} />
        </div>
      </PageHeader>

      <div className="flex-1 space-y-5 pt-5">
        {/* Progress toward target */}
        <section className={`${PANEL_CLASS} p-4`} aria-labelledby="target-progress-title">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="target-progress-title" className="text-[13px] font-medium text-text-primary">Monthly target progress</h2>
            <span className="font-mono text-[13px] text-text-primary">{formatCurrency(totals.targetedPaid, 'AED')} / {formatCurrency(totals.target, 'AED')}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
            <div
              className={`h-full ${totals.closurePct >= 100 ? 'bg-[var(--color-success)]' : 'bg-[var(--color-primary)]'}`}
              style={{ width: `${Math.min(100, totals.closurePct)}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-2 text-[12px] text-text-tertiary">
            <span>Daily run rate needed: <span className="font-mono text-text-primary">{formatCurrency(dailyRunRate, 'AED')}</span> per day</span>
            {topOfficer && topOfficer.paid > 0 && <span>Top collector: <span className="text-text-primary">{topOfficer?.name}</span> (<span className="font-mono text-text-primary">{formatCurrency(topOfficer?.paid || 0, 'AED')}</span>)</span>}
          </div>
        </section>

        {/* Table */}
        <section className={PANEL_CLASS} aria-label="Officer summary">
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-[13px]">
              <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                <tr>
                  <th scope="col" className={`${TH_CLASS} text-right`}>No.</th>
                  <th scope="col" className={`${TH_CLASS} text-left`}>Name</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Total cases</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Assigned</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Accounts</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Calling queue</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}><abbr title="Cases worked today" className="no-underline">DOE</abbr></th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Contact, workable</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Contact, non-workable</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Under negotiation</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>PTP</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>WIP</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Negotiation amount</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Ongoing PTP</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Paid</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Projection</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Target</th>
                  <th scope="col" className={`${TH_CLASS} text-right`}>Closure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {officerData.map(o => (
                  <tr key={o.sNo} className="hover:bg-[var(--color-bg-tertiary)]">
                    <td className="px-3 py-2 text-right font-mono text-text-tertiary">{o.sNo}</td>
                    <td className="px-3 py-2 text-text-primary">{o.name}</td>
                    <td className={NUM_CLASS}>{o.totalCasesHandled}</td>
                    <td className={NUM_CLASS}>{o.assignedCases}</td>
                    <td className={NUM_CLASS}>{o.accountsOverview}</td>
                    <td className={NUM_CLASS}>{o.callingQueue}</td>
                    <td className={NUM_CLASS}>{o.doe}</td>
                    <td className={NUM_CLASS}>{o.contactableWorkable}</td>
                    <td className={NUM_CLASS}>{o.contactableNonWorkable}</td>
                    <td className={NUM_CLASS}>{o.underNego}</td>
                    <td className={NUM_CLASS}>{o.ptpInProgress}</td>
                    <td className={NUM_CLASS}>{o.wip}</td>
                    <td className={NUM_CLASS}>{o.negoAmount.toFixed(2)}</td>
                    <td className={NUM_CLASS}>{money(o.ongoingPtp)}</td>
                    <td className={`${NUM_CLASS} font-medium`}>{money(o.paid)}</td>
                    <td className={NUM_CLASS}>{money(o.projection)}</td>
                    <td className={NUM_CLASS}>{money(o.target)}</td>
                    <td className={`px-3 py-2 text-right font-mono ${o.target > 0 ? closureTextClass(o.closurePct) : 'text-text-tertiary'}`}>{o.target > 0 ? `${o.closurePct}%` : '\u2014'}</td>
                  </tr>
                ))}
                {officerData.length === 0 && (
                  <tr>
                    <td colSpan={18} className="px-3 py-8 text-center text-text-secondary">No officers to report on.</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium">
                  <td className="px-3 py-2.5 text-text-primary" colSpan={2}>Total</td>
                  <td className={NUM_CLASS}>{totals.totalCasesHandled}</td>
                  <td className={NUM_CLASS}>{totals.assignedCases}</td>
                  <td className={NUM_CLASS}>{totals.accountsOverview}</td>
                  <td className={NUM_CLASS}>{totals.callingQueue}</td>
                  <td className={NUM_CLASS}>{totals.doe}</td>
                  <td className={NUM_CLASS}>{totals.contactableWorkable}</td>
                  <td className={NUM_CLASS}>{totals.contactableNonWorkable}</td>
                  <td className={NUM_CLASS}>{totals.underNego}</td>
                  <td className={NUM_CLASS}>{totals.ptpInProgress}</td>
                  <td className={NUM_CLASS}>{totals.wip}</td>
                  <td className={NUM_CLASS}>{totals.negoAmount.toFixed(2)}</td>
                  <td className={NUM_CLASS}>{money(totals.ongoingPtp)}</td>
                  <td className={NUM_CLASS}>{money(totals.paid)}</td>
                  <td className={NUM_CLASS}>{money(totals.projection)}</td>
                  <td className={NUM_CLASS}>{money(totals.target)}</td>
                  <td className={`px-3 py-2.5 text-right font-mono ${totals.target > 0 ? closureTextClass(totals.closurePct) : 'text-text-tertiary'}`}>{totals.target > 0 ? `${totals.closurePct}%` : '\u2014'}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Rule-based notes derived from the table above */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <section className={`${PANEL_CLASS} p-4`} aria-labelledby="summary-notes-title">
            <h2 id="summary-notes-title" className="mb-2 text-[13px] font-medium text-text-primary">Performance notes</h2>
            <div className="space-y-1.5 text-[13px] leading-relaxed text-text-secondary">
              {overTarget.length > 0 && (
                <p><span className="text-text-primary">{overTarget.map(o => o.name).join(', ')}</span> reached target this month.</p>
              )}
              {zeroDoe.length > 0 && (
                <p><span className="text-text-primary">{zeroDoe.map(o => o.name).join(', ')}</span> worked no cases today.</p>
              )}
              {officerData.some(o => o.callingQueue > o.assignedCases * 0.8) && (
                <p>Calling queue is high for at least one officer. Consider redistributing cases.</p>
              )}
              {totals.target === 0 ? <p>No officer targets are set, so closure cannot be measured.</p> : <p>
                Team closure is <span className={`font-mono ${closureTextClass(totals.closurePct)}`}>{totals.closurePct}%</span> of
                the <span className="font-mono text-text-primary">{formatCurrency(totals.target, 'AED')}</span> target.
              </p>}
            </div>
          </section>

          <section className={`${PANEL_CLASS} p-4`} aria-labelledby="summary-forecast-title">
            <h2 id="summary-forecast-title" className="mb-2 text-[13px] font-medium text-text-primary">Forecast</h2>
            <div className="space-y-1.5 text-[13px] leading-relaxed text-text-secondary">
              <p>Projected month-end collection: <span className="font-mono text-text-primary">{formatCurrency(totals.projection, 'AED')}</span></p>
              <p>Days remaining: <span className="font-mono text-text-primary">{new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate()}</span></p>
              <p>Required daily run rate: <span className="font-mono text-text-primary">
                {formatCurrency(Math.max(0, (totals.target - totals.targetedPaid)) / Math.max(1, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate()), 'AED')}
              </span> per day</p>
              {totals.target === 0
                ? <p>No targets set, so there is no target to compare against.</p>
                : totals.targetedProjection >= totals.target
                ? <p className="text-[var(--color-success)]">On track to meet target.</p>
                : <p className="text-[var(--color-warning)]"><span className="font-mono">{Math.round(((totals.target - totals.targetedProjection) / totals.target) * 100)}%</span> shortfall expected.</p>
              }
            </div>
          </section>

          <section className={`${PANEL_CLASS} p-4`} aria-labelledby="summary-actions-title">
            <h2 id="summary-actions-title" className="mb-2 text-[13px] font-medium text-text-primary">Suggested actions</h2>
            <div className="space-y-1.5 text-[13px] leading-relaxed text-text-secondary">
              {officerData.filter(o => o.ptpInProgress > 5).map(o => (
                <p key={o.name}><span className="text-text-primary">{o.name}</span>: <span className="font-mono">{o.ptpInProgress}</span> PTPs open. Follow up on every promise today.</p>
              ))}
              {officerData.filter(o => o.contactableNonWorkable > o.contactableWorkable).map(o => (
                <p key={o.name}><span className="text-text-primary">{o.name}</span>: more non-workable than workable cases. Reassess case statuses.</p>
              ))}
              <p>Point officers with low DOE at high-scoring PTP cases first.</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default SummaryWiseReport;
