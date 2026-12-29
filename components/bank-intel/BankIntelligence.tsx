import React, { useMemo, useState } from 'react';
import { EnrichedCase, User, ActionType, CRMStatus } from '../../types';
import { formatCurrency, convertToAED } from '../../utils';
import { findMerger } from '../pakistan-tracing/bankMergers';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';

// ── Per-bank analytics ──────────────────────────────────────────────────────
interface BankStats {
  bank: string;
  caseCount: number;
  totalOutstanding: number;
  totalRecovered: number;
  recoveryRate: number;
  closedCases: number;
  activeCases: number;
  withdrawnCases: number;
  cyberCases: number;
  avgDpd: number;
  avgBalance: number;
  topProducts: { product: string; count: number; recoveryRate: number }[];
  successfulPaymentTypes: Record<string, number>;
  bestSettlementPercent: number; // average successful settlement %
  ptpFulfillment: number;        // % of PTPs that converted to payment
  avgDaysToFirstPayment: number;
  bestOfficerForBank: string;
  worstStatusFor: string;        // most common stuck status
  mergedFrom?: string;           // if this bank was merged into
}

const daysSince = (iso?: string | null): number => {
  if (!iso) return 0;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
};

interface BankIntelligenceProps {
  cases: EnrichedCase[];
  currentUser: User;
}

const BankIntelligence: React.FC<BankIntelligenceProps> = ({ cases }) => {
  const [selectedBank, setSelectedBank] = useState<string>('');

  const bankStats = useMemo<BankStats[]>(() => {
    const byBank = new Map<string, EnrichedCase[]>();
    cases.forEach(c => {
      const k = c.loan.bank || 'Unknown';
      if (!byBank.has(k)) byBank.set(k, []);
      byBank.get(k)!.push(c);
    });

    const result: BankStats[] = [];
    byBank.forEach((bankCases, bank) => {
      const totalOutstanding = bankCases.reduce((s, c) => s + convertToAED(c.loan.currentBalance, c.loan.currency), 0);
      const allPayments = bankCases.flatMap(c => (c.history || []).filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid));
      // Money totals are AED equivalent: a payment takes the currency of its case's loan.
      const totalRecovered = bankCases.reduce((sum, c) => sum + (c.history || [])
        .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid)
        .reduce((s, a) => s + convertToAED(a.amountPaid || 0, c.loan.currency), 0), 0);
      const totalOriginal = bankCases.reduce((s, c) => s + convertToAED(c.loan.originalAmount, c.loan.currency), 0);
      const recoveryRate = totalOriginal > 0 ? (totalRecovered / totalOriginal) * 100 : 0;

      const closedCases = bankCases.filter(c => c.crmStatus === CRMStatus.CLOSED).length;
      const withdrawnCases = bankCases.filter(c => c.crmStatus === CRMStatus.WITHDRAWN || c.crmStatus === CRMStatus.WDS).length;
      const activeCases = bankCases.length - closedCases - withdrawnCases;
      const cyberCases = bankCases.filter(c => c.cyber === 'Yes').length;

      const avgDpd = bankCases.reduce((s, c) => s + daysSince(c.creationDate), 0) / Math.max(1, bankCases.length);
      const avgBalance = totalOutstanding / Math.max(1, bankCases.length);

      // Top products
      const productMap = new Map<string, { count: number; paid: number; total: number }>();
      bankCases.forEach(c => {
        const p = c.loan.product || 'Unknown';
        if (!productMap.has(p)) productMap.set(p, { count: 0, paid: 0, total: 0 });
        const entry = productMap.get(p)!;
        entry.count++;
        entry.total += convertToAED(c.loan.originalAmount, c.loan.currency);
        entry.paid += (c.history || [])
          .filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid)
          .reduce((s, a) => s + convertToAED(a.amountPaid || 0, c.loan.currency), 0);
      });
      const topProducts = Array.from(productMap.entries())
        .map(([product, v]) => ({ product, count: v.count, recoveryRate: v.total > 0 ? (v.paid / v.total) * 100 : 0 }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

      // Payment type breakdown
      const successfulPaymentTypes: Record<string, number> = {};
      allPayments.forEach(a => {
        const t = a.paymentType || 'Unknown';
        successfulPaymentTypes[t] = (successfulPaymentTypes[t] || 0) + 1;
      });

      // Settlement %
      const settlements = allPayments.filter(a => a.paymentType === 'Settlement');
      const bestSettlementPercent = settlements.length > 0
        ? settlements.reduce((s, a) => {
            const c = bankCases.find(x => x.history.some(h => h.id === a.id));
            const orig = c?.loan.originalAmount || 1;
            return s + ((a.amountPaid || 0) / orig) * 100;
          }, 0) / settlements.length
        : 0;

      // PTP fulfillment
      const ptpActions = bankCases.flatMap(c => (c.history || []).filter(a => a.promisedAmount && a.promisedAmount > 0));
      const ptpFulfillment = ptpActions.length > 0
        ? (allPayments.length / ptpActions.length) * 100
        : 0;

      // Avg days to first payment
      const firstPayments = bankCases.map(c => {
        const fp = (c.history || []).filter(a => a.type === ActionType.PAYMENT_RECEIVED).sort((a, b) => a.timestamp.localeCompare(b.timestamp))[0];
        if (!fp) return null;
        return Math.floor((new Date(fp.timestamp).getTime() - new Date(c.creationDate).getTime()) / 86400000);
      }).filter((d): d is number => d !== null);
      const avgDaysToFirstPayment = firstPayments.length > 0 ? firstPayments.reduce((s, d) => s + d, 0) / firstPayments.length : 0;

      // Best officer for this bank (by recovery)
      const officerRecovery = new Map<string, number>();
      bankCases.forEach(c => {
        (c.history || []).filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid).forEach(a => {
          officerRecovery.set(a.officerId, (officerRecovery.get(a.officerId) || 0) + (a.amountPaid || 0));
        });
      });
      const bestOfficerEntry = Array.from(officerRecovery.entries()).sort((a, b) => b[1] - a[1])[0];
      const bestOfficerForBank = bestOfficerEntry ? bestOfficerEntry[0] : '—';

      // Most stuck status
      const statusMap = new Map<string, number>();
      bankCases.filter(c => c.crmStatus !== CRMStatus.CLOSED && c.crmStatus !== CRMStatus.WITHDRAWN).forEach(c => {
        const k = `${c.crmStatus}/${c.subStatus || 'none'}`;
        statusMap.set(k, (statusMap.get(k) || 0) + 1);
      });
      const worstStatusFor = Array.from(statusMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';

      const merger = findMerger(bank);

      result.push({
        bank,
        caseCount: bankCases.length,
        totalOutstanding, totalRecovered, recoveryRate,
        closedCases, activeCases, withdrawnCases, cyberCases,
        avgDpd: Math.round(avgDpd), avgBalance: Math.round(avgBalance),
        topProducts, successfulPaymentTypes,
        bestSettlementPercent: Math.round(bestSettlementPercent * 10) / 10,
        ptpFulfillment: Math.round(ptpFulfillment * 10) / 10,
        avgDaysToFirstPayment: Math.round(avgDaysToFirstPayment),
        bestOfficerForBank,
        worstStatusFor,
        mergedFrom: merger ? merger.original : undefined,
      });
    });

    return result.sort((a, b) => b.totalOutstanding - a.totalOutstanding);
  }, [cases]);

  const selected = bankStats.find(b => b.bank === selectedBank) || bankStats[0];

  // Pre-select first bank if none chosen
  React.useEffect(() => {
    if (!selectedBank && bankStats.length > 0) setSelectedBank(bankStats[0].bank);
  }, [selectedBank, bankStats]);

  const merger = selected ? findMerger(selected.bank) : null;
  const hasPayments = selected ? selected.totalRecovered > 0 : false;
  const cyberShare = selected && selected.caseCount > 0 ? (selected.cyberCases / selected.caseCount) * 100 : 0;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Analysis"
        title="Bank breakdown"
        meta="Per-bank figures counted in this browser from the loaded cases and their recorded payments. The notes are fixed rules, not a model."
      />

      <div className="grid flex-1 grid-cols-1 gap-4 pt-5 lg:grid-cols-4">
        {/* Bank list */}
        <section className={`${PANEL_CLASS} flex max-h-[calc(100vh-200px)] flex-col`} aria-labelledby="bank-list-title">
          <h2 id="bank-list-title" className="border-b border-[var(--color-border)] px-3 py-2.5 text-[13px] font-medium text-text-primary">
            Banks <span className="font-mono text-text-tertiary">{bankStats.length}</span>
          </h2>
          {bankStats.length === 0 ? (
            <p className="px-3 py-6 text-[13px] text-text-secondary">No cases loaded.</p>
          ) : (
            <div className="flex-1 divide-y divide-[var(--color-border)] overflow-y-auto">
              {bankStats.map(b => {
                const isSelected = selected?.bank === b.bank;
                return (
                  <button
                    key={b.bank}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedBank(b.bank)}
                    className={`w-full border-l-2 px-3 py-2.5 text-left hover:bg-[var(--color-bg-tertiary)] ${
                      isSelected ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]' : 'border-transparent'
                    }`}
                  >
                    <p className="text-[13px] font-medium text-text-primary">{b.bank}</p>
                    <p className="mt-0.5 text-[11px] text-text-tertiary">
                      <span className="font-mono text-text-primary">{b.caseCount}</span> cases · <span className="font-mono text-text-primary">{formatCurrency(b.totalOutstanding, 'AED')}</span>
                    </p>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
                      <div className="h-full bg-[var(--color-primary)]" style={{ width: `${Math.min(100, b.recoveryRate)}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-text-tertiary">
                      <span className="font-mono text-text-primary">{b.recoveryRate.toFixed(1)}%</span> recovered
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Detail */}
        <div className="space-y-4 lg:col-span-3">
          {!selected ? (
            <p className={`${PANEL_CLASS} px-4 py-8 text-center text-[13px] text-text-secondary`}>No bank data yet.</p>
          ) : (
            <>
              <div>
                <h2 className="text-[17px] font-semibold text-text-primary">{selected.bank}</h2>
                {merger && (
                  <p className="mt-1 text-[12px] text-text-secondary">
                    Name matches <span className="text-text-primary">{merger.original}</span> in the bank merger list, now operating
                    as <span className="text-text-primary">{merger.successor}</span>. Matched by name only.
                  </p>
                )}
              </div>

              <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-4`}>
                <KpiCell label="Recovery rate" value={`${selected.recoveryRate.toFixed(1)}%`} sub="Payments / original amounts" />
                <KpiCell label="Total cases" value={selected.caseCount.toLocaleString()} />
                <KpiCell label="Active" value={selected.activeCases.toLocaleString()} />
                <KpiCell label="Closed" value={selected.closedCases.toLocaleString()} />
                <KpiCell label="Withdrawn" value={selected.withdrawnCases.toLocaleString()} />
                <KpiCell label="Outstanding (AED equivalent)" value={formatCurrency(selected.totalOutstanding, 'AED')} />
                <KpiCell label="Recovered" value={formatCurrency(selected.totalRecovered, 'AED')} />
                <KpiCell label="Average balance" value={formatCurrency(selected.avgBalance, 'AED')} />
                <KpiCell label="Average case age" value={`${selected.avgDpd} days`} sub="Since case creation" />
                <KpiCell label="Cyber flags" value={selected.cyberCases.toLocaleString()} tone={selected.cyberCases > 0 ? 'bad' : undefined} />
                <KpiCell
                  label="Payments per 100 promises"
                  value={selected.ptpFulfillment > 0 ? selected.ptpFulfillment : '\u2014'}
                  sub="Payment count / promise count"
                />
                <KpiCell label="Average days to first payment" value={hasPayments ? selected.avgDaysToFirstPayment : '\u2014'} />
                <KpiCell
                  label="Average settlement"
                  value={selected.bestSettlementPercent > 0 ? `${selected.bestSettlementPercent}%` : '\u2014'}
                  sub="Of original amount"
                />
              </div>

              {/* Top products */}
              <section className={PANEL_CLASS} aria-labelledby="bank-products-title">
                <h3 id="bank-products-title" className="border-b border-[var(--color-border)] px-3 py-2.5 text-[13px] font-medium text-text-primary">
                  Product mix and recovery
                </h3>
                <table className="w-full text-[13px]">
                  <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left font-medium">Product</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Cases</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">Recovered</th>
                      <th scope="col" className="w-2/5 px-3 py-2 text-left font-medium">Share of original amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {selected.topProducts.map(p => (
                      <tr key={p.product}>
                        <td className="px-3 py-2 text-text-primary">{p.product}</td>
                        <td className="px-3 py-2 text-right font-mono text-text-primary">{p.count}</td>
                        <td className="px-3 py-2 text-right font-mono text-text-primary">{p.recoveryRate.toFixed(1)}%</td>
                        <td className="px-3 py-2">
                          <div className="h-1.5 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
                            <div className="h-full bg-[var(--color-primary)]" style={{ width: `${Math.min(100, p.recoveryRate)}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              {/* Rule-based notes: each line is a fixed threshold on the figures above */}
              <section className={`${PANEL_CLASS} p-4`} aria-labelledby="bank-notes-title">
                <h3 id="bank-notes-title" className="text-[13px] font-medium text-text-primary">Rule-based notes</h3>
                <p className="mb-2 mt-0.5 text-[12px] text-text-tertiary">Fixed thresholds applied to the figures above. Not generated by a model.</p>
                <ul className="space-y-1.5 text-[13px] leading-relaxed text-text-secondary">
                  {!hasPayments && <li>No payments are recorded for this bank yet, so recovery cannot be assessed.</li>}
                  {hasPayments && selected.recoveryRate < 15 && (
                    <li>Recovery rate is below 15%. Review portfolio quality and settlement terms.</li>
                  )}
                  {selected.recoveryRate >= 30 && <li>Recovery rate is 30% or higher.</li>}
                  {selected.ptpFulfillment > 0 && selected.ptpFulfillment < 25 && (
                    <li>Fewer than 25 payments per 100 promises. Promises are often not followed by a payment.</li>
                  )}
                  {selected.cyberCases > selected.caseCount * 0.05 && (
                    <li className="text-[var(--color-danger)]">
                      Cyber flags on <span className="font-mono">{cyberShare.toFixed(1)}%</span> of cases. Raise with the bank for fraud review.
                    </li>
                  )}
                  {selected.avgDpd > 730 && <li>Cases are more than 2 years old on average.</li>}
                  {selected.avgDaysToFirstPayment > 0 && selected.avgDaysToFirstPayment < 30 && (
                    <li>First payment arrives <span className="font-mono text-text-primary">{selected.avgDaysToFirstPayment}</span> days after case creation on average.</li>
                  )}
                  {selected.bestSettlementPercent > 0 && (
                    <li>Recorded settlement payments average <span className="font-mono text-text-primary">{selected.bestSettlementPercent}%</span> of the original amount.</li>
                  )}
                  {selected.worstStatusFor !== '—' && (
                    <li>Most common open status: <span className="text-text-primary">{selected.worstStatusFor}</span>.</li>
                  )}
                </ul>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default BankIntelligence;
