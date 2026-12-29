import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { EnrichedCase, User, Role, SettlementRequest } from '../../types';
import { formatCurrency } from '../../utils';
import { HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { TabBar, TabItem } from '../shared/TabBar';

interface SettlementCalculatorProps {
  caseData: EnrichedCase;
  currentUser: User;
}

type PaymentPlanType = 'lump_sum' | '2_installments' | '3_installments' | '6_installments';
type ValidityPeriod = 7 | 14 | 30;
type ApprovalTier = 'full' | 'tier1' | 'tier2' | 'tier3' | 'rejected';
type SettlementTab = 'calculator' | 'history' | 'approvals';

const FIELD = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const PANEL = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3';
const LABEL = 'mb-1 block text-[12px] text-text-tertiary';
const EMPTY_TEXT = 'py-8 text-center text-[13px] text-text-tertiary';
const choiceClass = (isActive: boolean) =>
  `rounded-md border px-3 py-1.5 text-[12px] ${isActive
    ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary'
    : 'border-[var(--color-border)] text-text-secondary hover:bg-[var(--color-bg-tertiary)]'}`;

const STORAGE_KEY = 'rv_settlement_requests';

const getTierInfo = (pct: number): { tier: ApprovalTier; label: string; color: string; approvalNote: string } => {
  if (pct === 100) return { tier: 'full', label: 'Full settlement', color: 'var(--color-success)', approvalNote: 'Officer can approve' };
  if (pct >= 80) return { tier: 'tier1', label: 'Tier 1 (80-99%)', color: 'var(--color-success)', approvalNote: 'Officer can approve' };
  if (pct >= 60) return { tier: 'tier2', label: 'Tier 2 (60-79%)', color: 'var(--color-warning)', approvalNote: 'Requires manager approval' };
  if (pct >= 40) return { tier: 'tier3', label: 'Tier 3 (40-59%)', color: 'var(--color-danger)', approvalNote: 'Requires manager and CEO approval' };
  return { tier: 'rejected', label: 'Below minimum', color: 'var(--color-danger)', approvalNote: 'Not allowed: below the 40% minimum' };
};

const canAutoApprove = (tier: ApprovalTier, role: Role): boolean => {
  if (tier === 'rejected') return false;
  if (tier === 'full' || tier === 'tier1') return true;
  if (tier === 'tier2' && (role === Role.MANAGER || role === Role.CEO || role === Role.ADMIN)) return true;
  if (tier === 'tier3' && role === Role.CEO) return true;
  return false;
};

const loadRequests = (): SettlementRequest[] => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch { return []; }
};

const saveRequests = (reqs: SettlementRequest[]) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(reqs));
};

const installmentCount = (plan: PaymentPlanType): number => {
  switch (plan) {
    case 'lump_sum': return 1;
    case '2_installments': return 2;
    case '3_installments': return 3;
    case '6_installments': return 6;
  }
};

const planLabel = (plan: PaymentPlanType): string => {
  switch (plan) {
    case 'lump_sum': return 'Lump sum';
    case '2_installments': return '2 installments';
    case '3_installments': return '3 installments';
    case '6_installments': return '6 installments';
  }
};

const STATUS_TONE: Record<string, string> = {
  pending: 'bg-[var(--color-warning-light)] text-[var(--color-warning)]',
  approved: 'bg-[var(--color-success-light)] text-[var(--color-success)]',
  rejected: 'bg-[var(--color-danger-light)] text-[var(--color-danger)]',
};

const StatusBadge: React.FC<{ status: SettlementRequest['status'] }> = ({ status }) => (
  <span className={`inline-block rounded-sm px-1.5 py-0.5 text-[11px] font-medium capitalize ${STATUS_TONE[status] || STATUS_TONE.pending}`}>
    {status}
  </span>
);

const SettlementCalculator: React.FC<SettlementCalculatorProps> = ({ caseData, currentUser }) => {
  const loan = caseData.loan;
  const currency = loan?.currency || 'AED';
  const originalAmount = loan?.originalAmount || 0;
  const currentOutstanding = loan?.currentBalance || 0;
  const totalPaymentsMade = originalAmount - currentOutstanding;

  const [settlementPct, setSettlementPct] = useState(80);
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlanType>('lump_sum');
  const [validity, setValidity] = useState<ValidityPeriod>(14);
  const [notes, setNotes] = useState('');
  const [requests, setRequests] = useState<SettlementRequest[]>(loadRequests);
  const [activeTab, setActiveTab] = useState<SettlementTab>('calculator');
  const [submitMsg, setSubmitMsg] = useState('');

  useEffect(() => { setRequests(loadRequests()); }, [activeTab]);

  const tierInfo = useMemo(() => getTierInfo(settlementPct), [settlementPct]);
  const settlementAmount = useMemo(() => Math.round(currentOutstanding * settlementPct / 100), [currentOutstanding, settlementPct]);
  const discountAmount = currentOutstanding - settlementAmount;
  const savingsPct = currentOutstanding > 0 ? Math.round((discountAmount / currentOutstanding) * 100) : 0;
  const bankRecoveryRate = originalAmount > 0 ? Math.round((settlementAmount / originalAmount) * 100) : 0;

  const numInstallments = installmentCount(paymentPlan);
  const monthlyAmount = Math.ceil(settlementAmount / numInstallments);

  const installmentSchedule = useMemo(() => {
    const schedule: Array<{ date: string; amount: number }> = [];
    const today = new Date();
    const startDay = today.getDate();
    for (let i = 0; i < numInstallments; i++) {
      const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(startDay, lastDay));
      const remaining = settlementAmount - monthlyAmount * i;
      schedule.push({
        date: d.toISOString().split('T')[0],
        amount: i === numInstallments - 1 ? remaining : monthlyAmount,
      });
    }
    return schedule;
  }, [numInstallments, settlementAmount, monthlyAmount]);

  const caseHistory = useMemo(
    () => requests.filter(r => r.caseId === caseData.id).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
    [requests, caseData.id]
  );

  const pendingApprovals = useMemo(
    () => requests.filter(r => r.status === 'pending').sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
    [requests]
  );

  const isManager = currentUser.role === Role.MANAGER || currentUser.role === Role.CEO || currentUser.role === Role.ADMIN;

  const handleGenerate = useCallback(() => {
    if (tierInfo.tier === 'rejected') return;
    const autoApproved = canAutoApprove(tierInfo.tier, currentUser.role);

    const newReq: SettlementRequest = {
      id: `SR-${Date.now()}`,
      caseId: caseData.id,
      debtorName: caseData.debtor?.name || '',
      accountNumber: loan?.accountNumber || '',
      bank: loan?.bank || '',
      originalBalance: currentOutstanding,
      proposedAmount: settlementAmount,
      discountPercent: savingsPct,
      currency,
      requestedBy: currentUser.name,
      requestedAt: new Date().toISOString(),
      status: autoApproved ? 'approved' : 'pending',
      approvedBy: autoApproved ? currentUser.name : undefined,
      approvedAt: autoApproved ? new Date().toISOString() : undefined,
      notes: `${notes}${numInstallments > 1 ? ` | Payment: ${planLabel(paymentPlan)} (${formatCurrency(monthlyAmount, currency)}/mo)` : ' | Lump sum'} | Valid ${validity} days`,
    };

    const updated = [newReq, ...requests];
    saveRequests(updated);
    setRequests(updated);
    setSubmitMsg(autoApproved ? 'Offer recorded as approved.' : 'Request recorded as pending approval.');
    setTimeout(() => setSubmitMsg(''), 4000);
  }, [tierInfo, currentUser, caseData, loan, currentOutstanding, settlementAmount, savingsPct, currency, notes, numInstallments, paymentPlan, monthlyAmount, validity, requests]);

  const handleApproval = useCallback((id: string, approved: boolean) => {
    const updated = requests.map(r =>
      r.id === id
        ? { ...r, status: (approved ? 'approved' : 'rejected') as SettlementRequest['status'], approvedBy: currentUser.name, approvedAt: new Date().toISOString() }
        : r
    );
    saveRequests(updated);
    setRequests(updated);
  }, [requests, currentUser.name]);

  const canApproveNow = canAutoApprove(tierInfo.tier, currentUser.role);
  const tabs: TabItem<SettlementTab>[] = [
    { id: 'calculator', label: 'Calculator' },
    { id: 'history', label: 'History', count: caseHistory.length },
    ...(isManager ? [{ id: 'approvals' as const, label: 'Approvals', count: pendingApprovals.length }] : []),
  ];
  const formatRequestDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
      <div className="border-b border-[var(--color-border)] px-4 pt-3">
        <h3 className="text-[15px] font-semibold text-text-primary">Settlement calculator</h3>
        <p className="text-[12px] text-text-secondary">
          {caseData.debtor?.name} · <span className="font-mono">{loan?.accountNumber}</span>
        </p>
        <p className="mb-2 mt-1 text-[12px] text-[var(--color-warning)]">
          Saved in this browser only. Not shared with your team and lost if browser data is cleared.
        </p>
        <TabBar<SettlementTab> tabs={tabs} active={activeTab} onChange={setActiveTab} label="Settlement sections" />
      </div>

      <div className="max-h-[60vh] space-y-3 overflow-y-auto p-4">
        {activeTab === 'calculator' && (
          <>
            <div className={`${KPI_GRID_CLASS} grid-cols-1 sm:grid-cols-3`}>
              <KpiCell label="Original amount" value={formatCurrency(originalAmount, currency)} />
              <KpiCell label="Current outstanding" value={formatCurrency(currentOutstanding, currency)} />
              <KpiCell label="Original minus outstanding" value={formatCurrency(totalPaymentsMade, currency)} />
            </div>

            <div className={PANEL}>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="settlement-pct" className="text-[13px] font-medium text-text-primary">Settlement percentage</label>
                <div className="flex items-center gap-1.5">
                  <input id="settlement-pct" type="number" min={40} max={100} value={settlementPct}
                    onChange={e => setSettlementPct(Math.min(100, Math.max(40, Number(e.target.value) || 40)))}
                    className={`${FIELD} w-16 text-center font-mono`} />
                  <span className="font-mono text-[13px] text-text-primary">%</span>
                </div>
              </div>
              <input type="range" aria-label="Settlement percentage" min={40} max={100} value={settlementPct}
                onChange={e => setSettlementPct(Number(e.target.value))}
                className="w-full cursor-pointer" style={{ accentColor: 'var(--color-accent)' }} />
              <div className="mt-1 flex justify-between font-mono text-[11px] text-text-tertiary">
                <span>40%</span><span>60%</span><span>80%</span><span>100%</span>
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-3 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-3 py-2 text-[12px]">
                <span className="font-medium" style={{ color: tierInfo.color }}>{tierInfo.label}</span>
                <span className="text-text-secondary">{tierInfo.approvalNote}</span>
              </div>
            </div>

            <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-4`}>
              <KpiCell label="Settlement amount" value={formatCurrency(settlementAmount, currency)} />
              <KpiCell label="Discount amount" value={formatCurrency(discountAmount, currency)} />
              <KpiCell label="Discount" value={`${savingsPct}%`} />
              <KpiCell label="Settlement vs original amount" value={originalAmount > 0 ? `${bankRecoveryRate}%` : '—'} />
            </div>

            <div className={PANEL}>
              <p className="mb-2.5 text-[13px] font-medium text-text-primary">Settlement offer</p>

              <div className="mb-2.5">
                <p className={LABEL}>Payment plan</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(['lump_sum', '2_installments', '3_installments', '6_installments'] as PaymentPlanType[]).map(p => (
                    <button key={p} type="button" aria-pressed={paymentPlan === p} onClick={() => setPaymentPlan(p)} className={choiceClass(paymentPlan === p)}>
                      {planLabel(p)}
                    </button>
                  ))}
                </div>
              </div>

              {numInstallments > 1 && (
                <div className="mb-2.5 rounded-md border border-[var(--color-border)] px-3 py-2">
                  <p className={LABEL}>Installment schedule (<span className="font-mono text-text-primary">{formatCurrency(monthlyAmount, currency)}</span> per month)</p>
                  <div className="divide-y divide-[var(--color-border)]">
                    {installmentSchedule.map((inst, i) => (
                      <div key={i} className="flex justify-between py-1 text-[12px]">
                        <span className="font-mono text-text-secondary">{i + 1}. {inst.date}</span>
                        <span className="font-mono text-text-primary">{formatCurrency(inst.amount, currency)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mb-2.5">
                <p className={LABEL}>Validity period</p>
                <div className="flex gap-1.5">
                  {([7, 14, 30] as ValidityPeriod[]).map(v => (
                    <button key={v} type="button" aria-pressed={validity === v} onClick={() => setValidity(v)} className={choiceClass(validity === v)}>
                      {v} days
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-3">
                <label htmlFor="settlement-notes" className={LABEL}>Notes</label>
                <textarea id="settlement-notes" value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Notes for this offer"
                  className={`${FIELD} block w-full resize-y`} />
              </div>

              {submitMsg && (
                <p role="status" className={`mb-2.5 text-[12px] font-medium ${submitMsg.includes('approved') ? 'text-[var(--color-success)]' : 'text-[var(--color-warning)]'}`}>
                  {submitMsg}
                </p>
              )}
              <HeaderButton primary onClick={handleGenerate} disabled={tierInfo.tier === 'rejected'} className="w-full justify-center">
                {tierInfo.tier === 'rejected'
                  ? 'Below minimum, cannot record'
                  : canApproveNow
                    ? 'Record approved offer'
                    : tierInfo.tier === 'tier2'
                      ? 'Record request for manager approval'
                      : 'Record request for manager and CEO approval'}
              </HeaderButton>
            </div>
          </>
        )}

        {activeTab === 'history' && (
          caseHistory.length === 0 ? (
            <p className={EMPTY_TEXT}>No previous settlement offers for this case.</p>
          ) : (
            <div className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
              {caseHistory.map(req => (
                <div key={req.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div>
                    <div className="mb-0.5 flex items-center gap-2">
                      <span className="font-mono text-[13.5px] text-text-primary">{formatCurrency(req.proposedAmount, req.currency)}</span>
                      <StatusBadge status={req.status} />
                    </div>
                    <p className="text-[12px] text-text-secondary">
                      <span className="font-mono">{req.discountPercent}%</span> discount · by {req.requestedBy} · {formatRequestDate(req.requestedAt)}
                    </p>
                    {req.notes && <p className="mt-0.5 text-[12px] text-text-tertiary">{req.notes}</p>}
                  </div>
                  {req.approvedBy && (
                    <p className="text-right text-[12px] text-text-secondary">
                      {req.status === 'approved' ? 'Approved' : 'Rejected'} by {req.approvedBy}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'approvals' && isManager && (
          pendingApprovals.length === 0 ? (
            <p className={EMPTY_TEXT}>No pending settlement requests in this browser.</p>
          ) : (
            pendingApprovals.map(req => (
              <div key={req.id} className={PANEL}>
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[13.5px] font-medium text-text-primary">{req.debtorName}</p>
                    <p className="text-[12px] text-text-secondary"><span className="font-mono">{req.accountNumber}</span> · {req.bank}</p>
                  </div>
                  <StatusBadge status={req.status} />
                </div>
                <div className="mb-2 grid grid-cols-3 gap-2">
                  <div>
                    <p className={LABEL}>Outstanding</p>
                    <p className="font-mono text-[13px] text-text-primary">{formatCurrency(req.originalBalance, req.currency)}</p>
                  </div>
                  <div>
                    <p className={LABEL}>Proposed</p>
                    <p className="font-mono text-[13px] text-text-primary">{formatCurrency(req.proposedAmount, req.currency)}</p>
                  </div>
                  <div>
                    <p className={LABEL}>Discount</p>
                    <p className="font-mono text-[13px] text-text-primary">{req.discountPercent}%</p>
                  </div>
                </div>
                <p className="mb-2 text-[12px] text-text-secondary">Requested by {req.requestedBy} · {formatRequestDate(req.requestedAt)}</p>
                {req.notes && <p className="mb-2 text-[12px] text-text-tertiary">{req.notes}</p>}
                <div className="flex gap-2">
                  <HeaderButton primary onClick={() => handleApproval(req.id, true)} className="flex-1 justify-center">Approve</HeaderButton>
                  <HeaderButton onClick={() => handleApproval(req.id, false)} className="flex-1 justify-center !text-[var(--color-danger)]">Reject</HeaderButton>
                </div>
              </div>
            ))
          )
        )}
      </div>
    </div>
  );
};

export default SettlementCalculator;
