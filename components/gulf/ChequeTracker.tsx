import React, { useState, useMemo } from 'react';
import { EnrichedCase, User } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Types ────────────────────────────────────────────────────────────────────
type ChequeStatus = 'Received' | 'Deposited' | 'Cleared' | 'Bounced' | 'Replaced' | 'Cancelled' | 'Post-Dated';
type ChequeType = 'Personal Cheque' | 'Manager Cheque' | 'Cashier Cheque' | 'Post-Dated Cheque' | 'Bank Draft';

interface Cheque {
  id: string;
  caseId: string;
  chequeNumber: string;
  type: ChequeType;
  bank: string;
  amount: number;
  currency: string;
  issueDate: string;
  depositDate?: string;
  clearanceDate?: string;
  bounceDate?: string;
  status: ChequeStatus;
  postDatedDate?: string;
  bounceReason?: string;
  replacedById?: string;
  notes: string;
  createdBy: string;
  createdAt: string;
}

interface ChequeTrackerProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

// ── Storage ──────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'rv_cheques';
const load = (): Cheque[] => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } };
const save = (d: Cheque[]) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch {} };
const genId = () => `chq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const sumByCurrency = (list: Cheque[]): Record<string, number> =>
  list.reduce<Record<string, number>>((acc, c) => {
    const currency = c.currency || 'AED';
    return { ...acc, [currency]: (acc[currency] || 0) + c.amount };
  }, {});

const formatByCurrency = (byCurrency: Record<string, number>): string => {
  const entries = Object.entries(byCurrency);
  return entries.length > 0 ? entries.map(([currency, amount]) => formatCurrency(amount, currency)).join(' · ') : '—';
};

const CHEQUE_TYPES: ChequeType[] = ['Personal Cheque', 'Manager Cheque', 'Cashier Cheque', 'Post-Dated Cheque', 'Bank Draft'];
const CHEQUE_TYPE_LABEL: Record<ChequeType, string> = {
  'Personal Cheque': 'Personal cheque',
  'Manager Cheque': 'Manager cheque',
  'Cashier Cheque': 'Cashier cheque',
  'Post-Dated Cheque': 'Post-dated cheque',
  'Bank Draft': 'Bank draft',
};
const STATUS_FILTERS: ('all' | ChequeStatus)[] = ['all', 'Received', 'Deposited', 'Cleared', 'Bounced', 'Post-Dated', 'Replaced', 'Cancelled'];
const STATUS_LABEL: Record<ChequeStatus, string> = {
  Received: 'Received',
  Deposited: 'Deposited',
  Cleared: 'Cleared',
  Bounced: 'Bounced',
  Replaced: 'Replaced',
  Cancelled: 'Cancelled',
  'Post-Dated': 'Post-dated',
};
/** Cleared and bounced are real money states; the rest draw in ink. */
const STATUS_TONE: Partial<Record<ChequeStatus, string>> = {
  Cleared: 'text-[var(--color-success)]',
  Bounced: 'text-[var(--color-danger)]',
  Cancelled: 'text-text-tertiary',
};

const BROWSER_ONLY_NOTE = 'Saved in this browser only. Not shared with your team and lost if browser data is cleared.';
const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const LABEL_CLASS = 'mb-1 block text-[12px] font-medium text-text-secondary';
const TH_CLASS = 'px-4 py-2.5 text-left text-[12px] font-medium text-text-tertiary';
const ROW_ACTION_CLASS = 'text-[13px] text-text-primary hover:underline';

// ── Component ────────────────────────────────────────────────────────────────
const ChequeTracker: React.FC<ChequeTrackerProps> = ({ cases, currentUser, onSelectCase }) => {
  const [cheques, setCheques] = useState<Cheque[]>(load);
  const [showForm, setShowForm] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>('all');

  // Form state
  const [formCaseId, setFormCaseId] = useState('');
  const [formChequeNo, setFormChequeNo] = useState('');
  const [formType, setFormType] = useState<ChequeType>('Personal Cheque');
  const [formBank, setFormBank] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formCurrency, setFormCurrency] = useState('AED');
  const [formIssueDate, setFormIssueDate] = useState('');
  const [formPostDated, setFormPostDated] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const handleAdd = () => {
    if (!formCaseId || !formChequeNo || !formBank || !formAmount || !formIssueDate) return;
    const isPostDated = formType === 'Post-Dated Cheque' && formPostDated;
    const newCheque: Cheque = {
      id: genId(),
      caseId: formCaseId,
      chequeNumber: formChequeNo,
      type: formType,
      bank: formBank,
      amount: parseFloat(formAmount),
      currency: formCurrency,
      issueDate: formIssueDate,
      status: isPostDated ? 'Post-Dated' : 'Received',
      postDatedDate: isPostDated ? formPostDated : undefined,
      notes: formNotes,
      createdBy: currentUser.name,
      createdAt: new Date().toISOString(),
    };
    const updated = [newCheque, ...cheques];
    setCheques(updated);
    save(updated);
    setShowForm(false);
    setFormCaseId(''); setFormChequeNo(''); setFormBank(''); setFormAmount(''); setFormIssueDate(''); setFormPostDated(''); setFormNotes('');
  };

  const updateStatus = (id: string, newStatus: ChequeStatus, extra?: Partial<Cheque>) => {
    const updated = cheques.map(c => {
      if (c.id !== id) return c;
      const patch: Partial<Cheque> = { status: newStatus, ...extra };
      if (newStatus === 'Deposited') patch.depositDate = new Date().toISOString().split('T')[0];
      if (newStatus === 'Cleared') patch.clearanceDate = new Date().toISOString().split('T')[0];
      if (newStatus === 'Bounced') patch.bounceDate = new Date().toISOString().split('T')[0];
      return { ...c, ...patch };
    });
    setCheques(updated);
    save(updated);
  };

  const filtered = useMemo(() => filterStatus === 'all' ? cheques : cheques.filter(c => c.status === filterStatus), [cheques, filterStatus]);

  const stats = useMemo(() => ({
    total: cheques.length,
    received: cheques.filter(c => c.status === 'Received').length,
    deposited: cheques.filter(c => c.status === 'Deposited').length,
    cleared: cheques.filter(c => c.status === 'Cleared').length,
    bounced: cheques.filter(c => c.status === 'Bounced').length,
    postDated: cheques.filter(c => c.status === 'Post-Dated').length,
    // Same sums as before, kept per cheque currency: amounts in different currencies are never added together.
    openByCurrency: sumByCurrency(cheques.filter(c => c.status !== 'Cancelled' && c.status !== 'Bounced')),
    clearedByCurrency: sumByCurrency(cheques.filter(c => c.status === 'Cleared')),
  }), [cheques]);

  const getCaseInfo = (caseId: string) => cases.find(c => c.id === caseId);

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Cheque and PDC tracker"
        meta="Track cheques from receipt to clearance or bounce."
        actions={<HeaderButton primary onClick={() => setShowForm(!showForm)}>Log cheque</HeaderButton>}
      />

      <p className="text-[12px] text-[var(--color-warning)]">{BROWSER_ONLY_NOTE}</p>

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`}>
        <KpiCell label="Cheques logged" value={stats.total} />
        <KpiCell label="Received" value={stats.received} />
        <KpiCell label="Deposited" value={stats.deposited} />
        <KpiCell label="Post-dated" value={stats.postDated} />
        <KpiCell label="Cleared" value={stats.cleared} sub={formatByCurrency(stats.clearedByCurrency)} />
        <KpiCell label="Bounced" value={stats.bounced} tone={stats.bounced > 0 ? 'bad' : undefined} />
      </div>
      <p className="text-[13px] text-text-secondary">
        Not cancelled or bounced:{' '}
        <span className="font-mono text-text-primary">{formatByCurrency(stats.openByCurrency)}</span>
        {' · '}Cleared:{' '}
        <span className="font-mono text-text-primary">{formatByCurrency(stats.clearedByCurrency)}</span>
      </p>

      {showForm && (
        <section className={`${PANEL_CLASS} space-y-4 p-5`}>
          <h2 className="text-[15px] font-semibold text-text-primary">Log cheque</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="chq-case" className={LABEL_CLASS}>Case</label>
              <select id="chq-case" value={formCaseId} onChange={e => setFormCaseId(e.target.value)} className={FIELD_CLASS}>
                <option value="">Select case</option>
                {cases.slice(0, 100).map(c => <option key={c.id} value={c.id}>{c.debtor.name} — {c.loan.accountNumber}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="chq-number" className={LABEL_CLASS}>Cheque number</label>
              <input id="chq-number" value={formChequeNo} onChange={e => setFormChequeNo(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            </div>
            <div>
              <label htmlFor="chq-type" className={LABEL_CLASS}>Type</label>
              <select id="chq-type" value={formType} onChange={e => setFormType(e.target.value as ChequeType)} className={FIELD_CLASS}>
                {CHEQUE_TYPES.map(t => <option key={t} value={t}>{CHEQUE_TYPE_LABEL[t]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="chq-bank" className={LABEL_CLASS}>Bank</label>
              <input id="chq-bank" value={formBank} onChange={e => setFormBank(e.target.value)} className={FIELD_CLASS} placeholder="Bank the cheque is drawn on" />
            </div>
            <div>
              <label htmlFor="chq-amount" className={LABEL_CLASS}>Amount</label>
              <input id="chq-amount" type="number" value={formAmount} onChange={e => setFormAmount(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="0.00" />
            </div>
            <div>
              <label htmlFor="chq-currency" className={LABEL_CLASS}>Currency</label>
              <select id="chq-currency" value={formCurrency} onChange={e => setFormCurrency(e.target.value)} className={`${FIELD_CLASS} font-mono`}>
                {['AED', 'SAR', 'BHD', 'KWD', 'QAR', 'OMR'].map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="chq-issue" className={LABEL_CLASS}>Issue date</label>
              <input id="chq-issue" type="date" value={formIssueDate} onChange={e => setFormIssueDate(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            </div>
            {formType === 'Post-Dated Cheque' && (
              <div>
                <label htmlFor="chq-pdc" className={LABEL_CLASS}>Post-dated to</label>
                <input id="chq-pdc" type="date" value={formPostDated} onChange={e => setFormPostDated(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
              </div>
            )}
          </div>
          <div>
            <label htmlFor="chq-notes" className={LABEL_CLASS}>Notes (optional)</label>
            <input id="chq-notes" value={formNotes} onChange={e => setFormNotes(e.target.value)} className={FIELD_CLASS} />
          </div>
          <div className="flex gap-2">
            <HeaderButton primary onClick={handleAdd} disabled={!formCaseId || !formChequeNo || !formAmount || !formIssueDate || !formBank}>Save cheque</HeaderButton>
            <HeaderButton onClick={() => setShowForm(false)}>Cancel</HeaderButton>
          </div>
        </section>
      )}

      <div role="group" aria-label="Status" className="flex flex-wrap items-center gap-1.5">
        {STATUS_FILTERS.map(s => (
          <button
            key={s}
            type="button"
            aria-pressed={filterStatus === s}
            onClick={() => setFilterStatus(s)}
            className={`rounded-md border px-2.5 py-1 text-[13px] ${
              filterStatus === s
                ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary'
                : 'border-[var(--color-border)] bg-[var(--color-bg-secondary)] text-text-secondary hover:text-text-primary'
            }`}
          >
            {s === 'all' ? 'All' : STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className={`${PANEL_CLASS} px-4 py-12 text-center`}>
          <p className="text-[13px] text-text-secondary">
            {cheques.length === 0 ? 'No cheques logged in this browser.' : 'No cheques with this status.'}
          </p>
        </div>
      ) : (
        <div className={`${PANEL_CLASS} overflow-x-auto`}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-[var(--color-bg-tertiary)]">
                <th className={TH_CLASS}>Cheque number</th>
                <th className={TH_CLASS}>Debtor</th>
                <th className={TH_CLASS}>Type</th>
                <th className={TH_CLASS}>Bank</th>
                <th className={`${TH_CLASS} text-right`}>Amount</th>
                <th className={TH_CLASS}>Status</th>
                <th className={TH_CLASS}>Issue date</th>
                <th className={TH_CLASS}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(chq => {
                const caseInfo = getCaseInfo(chq.caseId);
                const canDeposit = chq.status === 'Received' || chq.status === 'Post-Dated';
                return (
                  <tr key={chq.id} className="border-t border-[var(--color-border)]">
                    <td className="px-4 py-2.5 font-mono text-[12px] text-text-primary">{chq.chequeNumber}</td>
                    <td className="px-4 py-2.5">
                      {caseInfo ? (
                        <button type="button" onClick={() => onSelectCase(chq.caseId)} className="text-left font-medium text-text-primary hover:underline">{caseInfo.debtor.name}</button>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-text-secondary">{CHEQUE_TYPE_LABEL[chq.type] || chq.type}</td>
                    <td className="px-4 py-2.5 text-text-secondary">{chq.bank}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-text-primary">{formatCurrency(chq.amount, chq.currency)}</td>
                    <td className="px-4 py-2.5">
                      <span className={STATUS_TONE[chq.status] || 'text-text-primary'}>{STATUS_LABEL[chq.status] || chq.status}</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-text-secondary">
                      {chq.issueDate}
                      {chq.postDatedDate && <span className="ml-1 text-text-tertiary">(dated {chq.postDatedDate})</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex gap-3">
                        {canDeposit && <button type="button" onClick={() => updateStatus(chq.id, 'Deposited')} className={ROW_ACTION_CLASS}>Mark deposited</button>}
                        {chq.status === 'Deposited' && (
                          <>
                            <button type="button" onClick={() => updateStatus(chq.id, 'Cleared')} className={ROW_ACTION_CLASS}>Mark cleared</button>
                            <button type="button" onClick={() => updateStatus(chq.id, 'Bounced')} className={ROW_ACTION_CLASS}>Mark bounced</button>
                          </>
                        )}
                        {chq.status === 'Bounced' && <button type="button" onClick={() => updateStatus(chq.id, 'Replaced')} className={ROW_ACTION_CLASS}>Mark replaced</button>}
                        {!['Cleared', 'Cancelled'].includes(chq.status) && (
                          <button type="button" onClick={() => updateStatus(chq.id, 'Cancelled')} className="text-[13px] text-text-secondary hover:underline">Cancel</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ChequeTracker;
