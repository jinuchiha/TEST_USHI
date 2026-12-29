import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, CRMStatus, SubStatus, ActionType } from '../../types';
import { formatCurrency, convertToAED } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Vintage scoring ──────────────────────────────────────────────────────────
// Fixed-rule score worked out from the case record only. It is not a trained model and not a
// measured recovery probability. Score 0-100; lower = harder to recover. The weights lean pessimistic.

interface ScoreBreakdown {
  factor: string;
  weight: number;       // points subtracted (0-100)
  detail: string;
}

interface VintageScore {
  case: EnrichedCase;
  score: number;
  band: 'high' | 'medium' | 'low' | 'kill';
  recommendation: string;
  reasoning: ScoreBreakdown[];
  flags: string[];
}

const daysSince = (iso?: string | null): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
};

const scoreCase = (c: EnrichedCase): VintageScore => {
  let score = 100;
  const reasoning: ScoreBreakdown[] = [];
  const flags: string[] = [];

  // ── HARD KILLS ─────────────────────────────────────────────────────────
  if (c.cyber === 'Yes') {
    flags.push('Cyber/fraud flag');
    return {
      case: c,
      score: 0,
      band: 'kill',
      recommendation: 'Write-off candidate: cyber or fraud flag present',
      reasoning: [{ factor: 'Cyber/Fraud', weight: 100, detail: 'Case marked as cyber or fraud' }],
      flags,
    };
  }
  if (c.subStatus === SubStatus.DC_DEATH_CERTIFICATE) {
    flags.push('Death certificate');
    return {
      case: c,
      score: 0,
      band: 'kill',
      recommendation: 'Write-off candidate: death certificate on file',
      reasoning: [{ factor: 'Death', weight: 100, detail: 'Debtor deceased. Pursue the estate or write off' }],
      flags,
    };
  }
  if (c.crmStatus === CRMStatus.WITHDRAWN || c.crmStatus === CRMStatus.WDS) {
    flags.push('Already withdrawn');
    return {
      case: c,
      score: 0,
      band: 'kill',
      recommendation: 'Already withdrawn. No action',
      reasoning: [{ factor: 'Status', weight: 100, detail: `Status is ${c.crmStatus}` }],
      flags,
    };
  }
  if (c.subStatus === SubStatus.NOT_IN_PORTAL) {
    flags.push('Not in portal');
  }

  // ── DPD / age penalty (strict) ─────────────────────────────────────────
  // Use creationDate as proxy for case age (DPD-equivalent in this CRM)
  const caseAgeDays = daysSince(c.creationDate) ?? 0;
  if (caseAgeDays > 730) {
    score -= 35;
    reasoning.push({ factor: 'Case age', weight: 35, detail: `${caseAgeDays} days old (over 2 years)` });
  } else if (caseAgeDays > 365) {
    score -= 22;
    reasoning.push({ factor: 'Case age', weight: 22, detail: `${caseAgeDays} days old (over 1 year)` });
  } else if (caseAgeDays > 180) {
    score -= 12;
    reasoning.push({ factor: 'Case age', weight: 12, detail: `${caseAgeDays} days old (over 6 months)` });
  } else if (caseAgeDays > 90) {
    score -= 5;
    reasoning.push({ factor: 'Case age', weight: 5, detail: `${caseAgeDays} days old (over 90 days)` });
  }

  // ── Last contact silence ───────────────────────────────────────────────
  const sinceContact = daysSince(c.lastContactDate);
  if (sinceContact === null || sinceContact > 60) {
    score -= 18;
    reasoning.push({ factor: 'Contact silence', weight: 18, detail: sinceContact === null ? 'No recorded contact' : `${sinceContact} days since last contact` });
    flags.push(sinceContact === null ? 'Never contacted' : `${sinceContact} days silent`);
  } else if (sinceContact > 30) {
    score -= 10;
    reasoning.push({ factor: 'Contact silence', weight: 10, detail: `${sinceContact} days since last contact` });
  } else if (sinceContact > 14) {
    score -= 4;
    reasoning.push({ factor: 'Contact silence', weight: 4, detail: `${sinceContact} days since last contact` });
  }

  // ── Contact / work status ──────────────────────────────────────────────
  if (c.contactStatus === 'Non Contact') {
    score -= 12;
    reasoning.push({ factor: 'Non Contact', weight: 12, detail: 'Tagged as Non Contact' });
    flags.push('Non Contact');
  }
  if (c.workStatus === 'Non Work') {
    score -= 10;
    reasoning.push({ factor: 'Non Work', weight: 10, detail: 'Tagged as Non Work' });
    flags.push('Non Work');
  }

  // ── PTP track record ───────────────────────────────────────────────────
  const allActions = c.history || [];
  const ptpActions = allActions.filter(a => a.type === ActionType.PAYMENT_PLAN_AGREED || a.promisedAmount);
  const paymentActions = allActions.filter(a => a.type === ActionType.PAYMENT_RECEIVED && a.amountPaid && a.amountPaid > 0);

  if (ptpActions.length > 0 && paymentActions.length === 0) {
    score -= 15;
    reasoning.push({ factor: 'Broken PTPs', weight: 15, detail: `${ptpActions.length} promises recorded, no payment recorded` });
    flags.push(`${ptpActions.length} promises, no payment`);
  } else if (ptpActions.length >= 3 && paymentActions.length < ptpActions.length / 2) {
    score -= 8;
    reasoning.push({ factor: 'PTP fulfillment', weight: 8, detail: `${paymentActions.length} payments against ${ptpActions.length} promises` });
  } else if (paymentActions.length > 0) {
    score += 5;
    reasoning.push({ factor: 'Payment history', weight: -5, detail: `${paymentActions.length} payment(s) recorded` });
  }

  // ── Effort exhaustion ──────────────────────────────────────────────────
  const totalActions = allActions.length;
  if (totalActions > 30 && paymentActions.length === 0) {
    score -= 20;
    reasoning.push({ factor: 'Effort exhausted', weight: 20, detail: `${totalActions} actions logged, no payment` });
    flags.push('Effort exhausted');
  } else if (totalActions > 15 && paymentActions.length === 0) {
    score -= 10;
    reasoning.push({ factor: 'High effort, no result', weight: 10, detail: `${totalActions} actions, no payment` });
  }

  // ── Tracing status (high signal) ───────────────────────────────────────
  if (c.tracingStatus === 'Tracing Not Avail' || c.subStatus === SubStatus.NOT_CONTACTABLE) {
    score -= 18;
    reasoning.push({ factor: 'Untraceable', weight: 18, detail: 'Tracing not available or debtor not contactable' });
    flags.push('Untraceable');
  }

  // ── Active dispute / refusal ───────────────────────────────────────────
  if (c.crmStatus === CRMStatus.DISPUTE) {
    score -= 12;
    reasoning.push({ factor: 'Dispute', weight: 12, detail: 'Open dispute' });
    flags.push('Dispute');
  }
  if (c.subStatus === SubStatus.REFUSE_TO_PAY || c.subStatus === SubStatus.NOT_INTERESTED_TO_PAY) {
    score -= 15;
    reasoning.push({ factor: 'Refusal', weight: 15, detail: 'Debtor explicitly refused to pay' });
    flags.push('Refusal');
  }

  // ── Out of country (bigger problem in Gulf) ────────────────────────────
  if (c.subStatus === SubStatus.OUT_UAE || c.subStatus === SubStatus.OUT_UAE_PAKISTAN) {
    score -= 20;
    reasoning.push({ factor: 'Out of country', weight: 20, detail: 'Debtor is outside the UAE' });
    flags.push('Out of country');
  }

  // ── Balance size (bigger = harder lump-sum) ────────────────────────────
  const balance = c.loan.currentBalance;
  if (balance > 100000) {
    score -= 8;
    reasoning.push({ factor: 'Large balance', weight: 8, detail: `Balance ${formatCurrency(balance, c.loan.currency)} is above 100,000` });
  } else if (balance < 5000) {
    score += 3;
    reasoning.push({ factor: 'Small balance', weight: -3, detail: `Balance ${formatCurrency(balance, c.loan.currency)} is under 5,000` });
  }

  // ── Bucket / write-off proximity ───────────────────────────────────────
  if (c.loan.wod) {
    score -= 10;
    reasoning.push({ factor: 'Write-off date set', weight: 10, detail: `Write-off date on file: ${c.loan.wod}` });
    flags.push('Write-off');
  }

  // ── Hard floor / ceiling ───────────────────────────────────────────────
  score = Math.max(0, Math.min(100, Math.round(score)));

  // ── Band & recommendation ──────────────────────────────────────────────
  let band: VintageScore['band'];
  let recommendation: string;
  if (score >= 65) {
    band = 'high';
    recommendation = 'Pursue the full balance with a payment plan';
  } else if (score >= 40) {
    band = 'medium';
    recommendation = 'Offer a time-bound settlement';
  } else if (score >= 20) {
    band = 'low';
    recommendation = 'Offer a deeper settlement or send a final letter before write-off';
  } else {
    band = 'kill';
    recommendation = 'Write-off candidate';
  }

  return { case: c, score, band, recommendation, reasoning, flags };
};

// ── Component ────────────────────────────────────────────────────────────────
interface VintageAnalyzerProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

type BandFilter = 'all' | VintageScore['band'];

const BAND_LABEL: Record<VintageScore['band'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  kill: 'Very low',
};

const PANEL_CLASS = 'overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'h-9 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 text-[13px] text-text-primary';
const TH_CLASS = 'px-3 py-2 text-left font-medium';
const MAX_ROWS = 200;

const VintageAnalyzer: React.FC<VintageAnalyzerProps> = ({ cases, onSelectCase }) => {
  const [vintageDays, setVintageDays] = useState(180);
  const [bandFilter, setBandFilter] = useState<BandFilter>('all');
  const [bankFilter, setBankFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const banks = useMemo(() => Array.from(new Set(cases.map(c => c.loan.bank))).sort(), [cases]);

  const scored = useMemo(() => {
    return cases
      .filter(c => {
        const age = daysSince(c.creationDate) ?? 0;
        return age >= vintageDays;
      })
      .map(scoreCase)
      .sort((a, b) => b.score - a.score);
  }, [cases, vintageDays]);

  const filtered = useMemo(() => {
    return scored.filter(s => {
      if (bandFilter !== 'all' && s.band !== bandFilter) return false;
      if (bankFilter !== 'all' && s.case.loan.bank !== bankFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        if (!s.case.debtor.name.toLowerCase().includes(q) &&
            !s.case.loan.accountNumber.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [scored, bandFilter, bankFilter, search]);

  const stats = useMemo(() => {
    const high = scored.filter(s => s.band === 'high');
    const medium = scored.filter(s => s.band === 'medium');
    const low = scored.filter(s => s.band === 'low');
    const kill = scored.filter(s => s.band === 'kill');
    const totalBalance = scored.reduce((s, x) => s + convertToAED(x.case.loan.currentBalance, x.case.loan.currency), 0);
    const recoverableProjection = scored.reduce((sum, x) => sum + convertToAED(x.case.loan.currentBalance, x.case.loan.currency) * (x.score / 100), 0);
    return {
      total: scored.length,
      high: high.length,
      medium: medium.length,
      low: low.length,
      kill: kill.length,
      totalBalance,
      recoverableProjection,
    };
  }, [scored]);

  const hasCases = stats.total > 0;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Analysis"
        title="Vintage account scoring"
        meta="Rule-based score for aged accounts, worked out in this browser from each case's own record. Not a prediction model."
        actions={
          <label className="flex items-center gap-2 text-[12px] text-text-secondary">
            Case age
            <select value={vintageDays} onChange={e => setVintageDays(Number(e.target.value))} className={FIELD_CLASS}>
              <option value={90}>90 days or more</option>
              <option value={180}>180 days or more</option>
              <option value={365}>1 year or more</option>
              <option value={730}>2 years or more</option>
            </select>
          </label>
        }
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7`}>
          <KpiCell label="Aged cases" value={stats.total.toLocaleString()} />
          <KpiCell label="High (65 and up)" value={stats.high.toLocaleString()} />
          <KpiCell label="Medium (40 to 64)" value={stats.medium.toLocaleString()} />
          <KpiCell label="Low (20 to 39)" value={stats.low.toLocaleString()} />
          <KpiCell label="Very low (under 20)" value={stats.kill.toLocaleString()} />
          <KpiCell label="Total balance (AED equivalent)" value={hasCases ? formatCurrency(stats.totalBalance, 'AED') : '\u2014'} />
          <KpiCell
            label="Score-weighted balance"
            value={hasCases ? formatCurrency(Math.round(stats.recoverableProjection), 'AED') : '\u2014'}
            sub="Balance x score / 100"
          />
        </div>
      </PageHeader>

      <div className="flex-1 space-y-5 pt-5">
        <section className={`${PANEL_CLASS} p-4`} aria-labelledby="vintage-rules-title">
          <h2 id="vintage-rules-title" className="mb-1.5 text-[13px] font-medium text-text-primary">How the score is worked out</h2>
          <p className="text-[13px] leading-relaxed text-text-secondary">
            Every case starts at 100. A cyber flag, a death certificate or a withdrawn status sets it to 0. Fixed points are then
            taken off for case age (5 to 35), contact silence (4 to 18), non contact (12), non work (10), promises with no payment (15), few payments against promises (8),
            many actions with no payment (10 or 20), untraceable (18), dispute (12), refusal (15), out of country (20), a balance
            above 100,000 (8) and a write-off date (10). Points are added for payment history (5) and a balance under 5,000 (3).
            The bands and the suggested action follow from the score alone: 65 and up pursue, 40 to 64 settle, 20 to 39 deeper
            settlement or final letter, under 20 write-off candidate. The weights are fixed rules, not learned from past recoveries.
            Score-weighted balance is each balance multiplied by its score, added up; it is an estimate, not a forecast of collections.
          </p>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search debtor or account"
            aria-label="Search debtor or account"
            className={`${FIELD_CLASS} min-w-[200px] flex-1`}
          />
          <select value={bandFilter} onChange={e => setBandFilter(e.target.value as BandFilter)} aria-label="Band" className={FIELD_CLASS}>
            <option value="all">All bands</option>
            <option value="high">High (65 and up)</option>
            <option value="medium">Medium (40 to 64)</option>
            <option value="low">Low (20 to 39)</option>
            <option value="kill">Very low (under 20)</option>
          </select>
          <select value={bankFilter} onChange={e => setBankFilter(e.target.value)} aria-label="Bank" className={FIELD_CLASS}>
            <option value="all">All banks</option>
            {banks.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>

        {filtered.length === 0 ? (
          <p className={`${PANEL_CLASS} px-4 py-8 text-center text-[13px] text-text-secondary`}>
            {hasCases ? 'No aged cases match the filters.' : 'No cases are old enough for this threshold.'}
          </p>
        ) : (
          <section className={PANEL_CLASS} aria-label="Scored cases">
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                  <tr>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Score</th>
                    <th scope="col" className={TH_CLASS}>Band</th>
                    <th scope="col" className={TH_CLASS}>Debtor and account</th>
                    <th scope="col" className={TH_CLASS}>Bank</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Balance</th>
                    <th scope="col" className={`${TH_CLASS} text-right`}>Age (days)</th>
                    <th scope="col" className={TH_CLASS}>Last contact</th>
                    <th scope="col" className={TH_CLASS}>Flags</th>
                    <th scope="col" className={TH_CLASS}>Suggested action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {filtered.slice(0, MAX_ROWS).map(s => {
                    const isExpanded = expandedId === s.case.id;
                    const age = daysSince(s.case.creationDate) ?? 0;
                    const sinceContact = daysSince(s.case.lastContactDate);
                    return (
                      <React.Fragment key={s.case.id}>
                        <tr
                          className="cursor-pointer hover:bg-[var(--color-bg-tertiary)]"
                          onClick={() => setExpandedId(isExpanded ? null : s.case.id)}
                        >
                          <td className="px-3 py-2 text-right font-mono font-medium text-text-primary">{s.score}</td>
                          <td className="px-3 py-2 text-text-secondary">{BAND_LABEL[s.band]}</td>
                          <td className="px-3 py-2">
                            <button type="button" onClick={(e) => { e.stopPropagation(); onSelectCase(s.case.id); }} className="text-left">
                              <span className="block font-medium text-text-primary hover:underline">{s.case.debtor.name}</span>
                              <span className="block font-mono text-[11px] text-text-tertiary">{s.case.loan.accountNumber}</span>
                            </button>
                          </td>
                          <td className="px-3 py-2 text-text-secondary">{s.case.loan.bank}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-text-primary">{formatCurrency(s.case.loan.currentBalance, s.case.loan.currency)}</td>
                          <td className="px-3 py-2 text-right font-mono text-text-primary">{age}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-text-secondary">{sinceContact !== null ? `${sinceContact} days ago` : 'Never'}</td>
                          <td className="px-3 py-2">
                            <div className="flex max-w-[180px] flex-wrap gap-1">
                              {s.flags.slice(0, 3).map(f => (
                                <span key={f} className="rounded-sm bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[11px] text-text-secondary">{f}</span>
                              ))}
                              {s.flags.length > 3 && <span className="text-[11px] text-text-tertiary">+{s.flags.length - 3}</span>}
                            </div>
                          </td>
                          <td className="max-w-[260px] px-3 py-2 text-text-secondary">{s.recommendation}</td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[var(--color-bg-tertiary)]">
                            <td colSpan={9} className="px-4 py-3">
                              <p className="mb-2 text-[12px] font-medium text-text-primary">Score breakdown for {s.case.debtor.name}</p>
                              <div className="space-y-1">
                                {s.reasoning.map((r, i) => (
                                  <div key={i} className="flex items-center justify-between gap-4 text-[12px]">
                                    <span className="text-text-secondary">{r.detail}</span>
                                    <span className="font-mono text-text-primary">
                                      {r.weight > 0 ? '-' : '+'}{Math.abs(r.weight)}
                                    </span>
                                  </div>
                                ))}
                                {s.reasoning.length === 0 && <p className="text-[12px] text-text-tertiary">No rule applied. The score stays at 100.</p>}
                              </div>
                              <p className="mt-3 text-[12px] text-text-secondary">
                                <span className="text-text-tertiary">Suggested action from the score band: </span>{s.recommendation}
                              </p>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filtered.length > MAX_ROWS && (
              <p className="border-t border-[var(--color-border)] px-3 py-2.5 text-center text-[12px] text-text-tertiary">
                Showing the top {MAX_ROWS} of {filtered.length.toLocaleString()}. Narrow the filters to see the rest.
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default VintageAnalyzer;
