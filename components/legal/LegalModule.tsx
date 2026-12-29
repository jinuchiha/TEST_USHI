import React, { useState, useMemo } from 'react';
import { EnrichedCase, User } from '../../types';
import { formatCurrency, formatDate } from '../../utils';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Types ────────────────────────────────────────────────────────────────────
type BankAction =
  | 'Demand Notice'
  | 'Final Notice'
  | 'Civil Suit Filed'
  | 'Criminal Complaint'
  | 'Hearing Scheduled'
  | 'Judgment Passed'
  | 'Execution Filed'
  | 'Settlement Issued'
  | 'Bank Closed Case'
  | 'Other';

type EntryStatus = 'Active' | 'Closed';

interface BankLegalEntry {
  id: string;
  caseId: string;
  action: BankAction;
  bankReference: string;
  actionDate: string;
  nextHearingDate?: string;
  status: EntryStatus;
  notes: string;
  document?: { name: string; dataUrl: string };
  createdBy: string;
  createdAt: string;
}

interface LegalModuleProps {
  allCases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

// ── Storage ──────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'rv_bank_legal';
const load = (): BankLegalEntry[] => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } };
const save = (d: BankLegalEntry[]) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch {} };
const genId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const ACTION_OPTIONS: BankAction[] = [
  'Demand Notice',
  'Final Notice',
  'Civil Suit Filed',
  'Criminal Complaint',
  'Hearing Scheduled',
  'Judgment Passed',
  'Execution Filed',
  'Settlement Issued',
  'Bank Closed Case',
  'Other',
];

const ACTION_LABEL: Record<BankAction, string> = {
  'Demand Notice': 'Demand notice',
  'Final Notice': 'Final notice',
  'Civil Suit Filed': 'Civil suit filed',
  'Criminal Complaint': 'Criminal complaint',
  'Hearing Scheduled': 'Hearing scheduled',
  'Judgment Passed': 'Judgment passed',
  'Execution Filed': 'Execution filed',
  'Settlement Issued': 'Settlement issued',
  'Bank Closed Case': 'Bank closed case',
  'Other': 'Other',
};

type StatusFilter = 'all' | EntryStatus;

const BROWSER_ONLY_NOTE = 'Saved in this browser only. Not shared with your team and lost if browser data is cleared.';
const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const LABEL_CLASS = 'mb-1 block text-[12px] font-medium text-text-secondary';
const TH_CLASS = 'px-4 py-2.5 text-left text-[12px] font-medium text-text-tertiary';

const LegalModule: React.FC<LegalModuleProps> = ({ allCases, currentUser, onSelectCase }) => {
  const [entries, setEntries] = useState<BankLegalEntry[]>(load);
  const [showForm, setShowForm] = useState(false);
  const { confirm } = useFeedback();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filterAction, setFilterAction] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');

  // Form state
  const [formCaseId, setFormCaseId] = useState('');
  const [formAction, setFormAction] = useState<BankAction>('Demand Notice');
  const [formRef, setFormRef] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formNextHearing, setFormNextHearing] = useState('');
  const [formStatus, setFormStatus] = useState<EntryStatus>('Active');
  const [formNotes, setFormNotes] = useState('');
  const [formDoc, setFormDoc] = useState<{ name: string; dataUrl: string } | null>(null);

  const resetForm = () => {
    setFormCaseId(''); setFormAction('Demand Notice'); setFormRef(''); setFormDate('');
    setFormNextHearing(''); setFormStatus('Active'); setFormNotes(''); setFormDoc(null);
    setEditingId(null);
  };

  const openAdd = () => { resetForm(); setShowForm(true); };

  const openEdit = (e: BankLegalEntry) => {
    setEditingId(e.id);
    setFormCaseId(e.caseId);
    setFormAction(e.action);
    setFormRef(e.bankReference);
    setFormDate(e.actionDate);
    setFormNextHearing(e.nextHearingDate || '');
    setFormStatus(e.status);
    setFormNotes(e.notes);
    setFormDoc(e.document || null);
    setShowForm(true);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setFormDoc({ name: f.name, dataUrl: reader.result as string });
    reader.readAsDataURL(f);
  };

  const handleSave = () => {
    if (!formCaseId || !formRef || !formDate) return;
    if (editingId) {
      const updated = entries.map(e => e.id === editingId ? {
        ...e,
        caseId: formCaseId,
        action: formAction,
        bankReference: formRef,
        actionDate: formDate,
        nextHearingDate: formNextHearing || undefined,
        status: formStatus,
        notes: formNotes,
        document: formDoc || undefined,
      } : e);
      setEntries(updated);
      save(updated);
    } else {
      const newEntry: BankLegalEntry = {
        id: genId(),
        caseId: formCaseId,
        action: formAction,
        bankReference: formRef,
        actionDate: formDate,
        nextHearingDate: formNextHearing || undefined,
        status: formStatus,
        notes: formNotes,
        document: formDoc || undefined,
        createdBy: currentUser.name,
        createdAt: new Date().toISOString(),
      };
      const updated = [newEntry, ...entries];
      setEntries(updated);
      save(updated);
    }
    setShowForm(false);
    resetForm();
  };

  const handleDelete = async (id: string) => {
    if (!(await confirm({ title: 'Delete this bank legal entry?', message: 'This cannot be undone.', confirmText: 'Delete', isDestructive: true }))) return;
    const updated = entries.filter(e => e.id !== id);
    setEntries(updated);
    save(updated);
  };

  const filtered = useMemo(() => {
    return entries.filter(e => {
      if (filterAction !== 'all' && e.action !== filterAction) return false;
      if (filterStatus !== 'all' && e.status !== filterStatus) return false;
      if (search) {
        const c = allCases.find(x => x.id === e.caseId);
        const q = search.toLowerCase();
        if (!e.bankReference.toLowerCase().includes(q) &&
            !c?.debtor.name.toLowerCase().includes(q) &&
            !c?.loan.accountNumber.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [entries, filterAction, filterStatus, search, allCases]);

  const stats = useMemo(() => ({
    total: entries.length,
    active: entries.filter(e => e.status === 'Active').length,
    courtCases: entries.filter(e => e.action === 'Civil Suit Filed' || e.action === 'Criminal Complaint').length,
    upcomingHearings: entries.filter(e => e.nextHearingDate && new Date(e.nextHearingDate) >= new Date() && e.status === 'Active').length,
    closed: entries.filter(e => e.status === 'Closed').length,
  }), [entries]);

  const upcomingHearings = useMemo(() => {
    return entries
      .filter(e => e.nextHearingDate && new Date(e.nextHearingDate) >= new Date() && e.status === 'Active')
      .sort((a, b) => new Date(a.nextHearingDate!).getTime() - new Date(b.nextHearingDate!).getTime())
      .slice(0, 5);
  }, [entries]);

  const getCase = (id: string) => allCases.find(c => c.id === id);

  const closeForm = () => { setShowForm(false); resetForm(); };

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Bank legal tracker"
        meta="Legal actions the bank has taken on a case, entered by hand from what the bank tells you."
        actions={<HeaderButton primary onClick={openAdd}>Log bank action</HeaderButton>}
      />

      <p className="text-[12px] text-[var(--color-warning)]">{BROWSER_ONLY_NOTE}</p>

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-5`}>
        <KpiCell label="Entries" value={stats.total} />
        <KpiCell label="Active" value={stats.active} />
        <KpiCell label="Suits and complaints" value={stats.courtCases} />
        <KpiCell label="Upcoming hearings" value={stats.upcomingHearings} tone={stats.upcomingHearings > 0 ? 'warn' : undefined} />
        <KpiCell label="Closed" value={stats.closed} />
      </div>

      {upcomingHearings.length > 0 && (
        <section className={`${PANEL_CLASS} p-4`}>
          <h2 className="mb-2 text-[14px] font-semibold text-text-primary">Upcoming hearings</h2>
          <ul className="divide-y divide-[var(--color-border)]">
            {upcomingHearings.map(e => {
              const c = getCase(e.caseId);
              return (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-1.5 text-[13px]">
                  <button type="button" onClick={() => onSelectCase(e.caseId)} className="text-left text-text-primary hover:underline">
                    {c?.debtor.name || 'Case not found'}
                    {c && <span className="ml-2 font-mono text-[12px] text-text-tertiary">{c.loan.accountNumber}</span>}
                  </button>
                  <span className="text-[12px] text-text-secondary">
                    {ACTION_LABEL[e.action] || e.action} · <span className="font-mono text-[var(--color-warning)]">{formatDate(e.nextHearingDate!)}</span> · Ref <span className="font-mono">{e.bankReference}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {showForm && (
        <section className={`${PANEL_CLASS} space-y-4 p-5`}>
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-text-primary">{editingId ? 'Edit bank legal action' : 'Log bank legal action'}</h2>
            <HeaderButton onClick={closeForm}>Close</HeaderButton>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="bl-case" className={LABEL_CLASS}>Case (required)</label>
              <select id="bl-case" value={formCaseId} onChange={e => setFormCaseId(e.target.value)} className={FIELD_CLASS}>
                <option value="">Select case</option>
                {allCases.slice(0, 200).map(c => (
                  <option key={c.id} value={c.id}>{c.debtor.name} — {c.loan.accountNumber} — {c.loan.bank}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="bl-action" className={LABEL_CLASS}>Bank action (required)</label>
              <select id="bl-action" value={formAction} onChange={e => setFormAction(e.target.value as BankAction)} className={FIELD_CLASS}>
                {ACTION_OPTIONS.map(a => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="bl-ref" className={LABEL_CLASS}>Bank reference number (required)</label>
              <input id="bl-ref" value={formRef} onChange={e => setFormRef(e.target.value)} className={`${FIELD_CLASS} font-mono`} placeholder="As given by the bank" />
            </div>
            <div>
              <label htmlFor="bl-date" className={LABEL_CLASS}>Action date (required)</label>
              <input id="bl-date" type="date" value={formDate} onChange={e => setFormDate(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            </div>
            <div>
              <label htmlFor="bl-hearing" className={LABEL_CLASS}>Next hearing, if any</label>
              <input id="bl-hearing" type="date" value={formNextHearing} onChange={e => setFormNextHearing(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            </div>
            <div>
              <label htmlFor="bl-status" className={LABEL_CLASS}>Status</label>
              <select id="bl-status" value={formStatus} onChange={e => setFormStatus(e.target.value as EntryStatus)} className={FIELD_CLASS}>
                <option value="Active">Active</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="bl-notes" className={LABEL_CLASS}>Notes</label>
            <textarea id="bl-notes" value={formNotes} onChange={e => setFormNotes(e.target.value)} rows={2} className={`${FIELD_CLASS} resize-none`} placeholder="What the bank told you about this action" />
          </div>

          <div>
            <label htmlFor="bl-doc" className={LABEL_CLASS}>Attach document (optional)</label>
            <input id="bl-doc" type="file" onChange={handleFile} className="text-[12px] text-text-secondary" />
            {formDoc && <p className="mt-1 text-[12px] text-text-secondary">Attached: {formDoc.name}</p>}
          </div>

          <div className="flex gap-2">
            <HeaderButton primary onClick={handleSave} disabled={!formCaseId || !formRef || !formDate}>
              {editingId ? 'Update entry' : 'Save entry'}
            </HeaderButton>
            <HeaderButton onClick={closeForm}>Cancel</HeaderButton>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search debtor, account or reference"
          aria-label="Search entries"
          className={`${FIELD_CLASS} min-w-[200px] flex-1`}
        />
        <select value={filterAction} onChange={e => setFilterAction(e.target.value)} aria-label="Bank action" className={`${FIELD_CLASS} sm:w-auto`}>
          <option value="all">All actions</option>
          {ACTION_OPTIONS.map(a => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
        </select>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value as StatusFilter)} aria-label="Status" className={`${FIELD_CLASS} sm:w-auto`}>
          <option value="all">All statuses</option>
          <option value="Active">Active</option>
          <option value="Closed">Closed</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className={`${PANEL_CLASS} px-4 py-12 text-center`}>
          <p className="text-[13px] text-text-secondary">
            {entries.length === 0 ? 'No bank legal entries logged in this browser.' : 'No entries match these filters.'}
          </p>
        </div>
      ) : (
        <div className={`${PANEL_CLASS} overflow-x-auto`}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-[var(--color-bg-tertiary)]">
                <th className={TH_CLASS}>Debtor and account</th>
                <th className={TH_CLASS}>Bank</th>
                <th className={TH_CLASS}>Bank action</th>
                <th className={TH_CLASS}>Reference</th>
                <th className={TH_CLASS}>Action date</th>
                <th className={TH_CLASS}>Next hearing</th>
                <th className={`${TH_CLASS} text-right`}>Outstanding</th>
                <th className={TH_CLASS}>Status</th>
                <th className={TH_CLASS}>Document</th>
                <th className={TH_CLASS}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(e => {
                const c = getCase(e.caseId);
                const isHearingAhead = !!e.nextHearingDate && new Date(e.nextHearingDate) >= new Date();
                return (
                  <tr key={e.id} className="border-t border-[var(--color-border)]">
                    <td className="px-4 py-2.5">
                      {c ? (
                        <button type="button" onClick={() => onSelectCase(e.caseId)} className="text-left hover:underline">
                          <span className="block font-medium text-text-primary">{c.debtor.name}</span>
                          <span className="block font-mono text-[12px] text-text-tertiary">{c.loan.accountNumber}</span>
                        </button>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-text-secondary">{c?.loan.bank || '—'}</td>
                    <td className="px-4 py-2.5 text-text-primary">{ACTION_LABEL[e.action] || e.action}</td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-text-primary">{e.bankReference}</td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-text-secondary">{formatDate(e.actionDate)}</td>
                    <td className="px-4 py-2.5 font-mono text-[12px]">
                      {e.nextHearingDate ? (
                        <span className={isHearingAhead ? 'text-[var(--color-warning)]' : 'text-text-tertiary'}>
                          {formatDate(e.nextHearingDate)}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-text-primary">{c ? formatCurrency(c.loan.currentBalance, c.loan.currency) : '—'}</td>
                    <td className="px-4 py-2.5">
                      <span className={e.status === 'Active' ? 'text-text-primary' : 'text-text-tertiary'}>{e.status}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      {e.document ? (
                        <a href={e.document.dataUrl} download={e.document.name} className="text-text-primary underline underline-offset-2 hover:text-[var(--color-accent)]">Download</a>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex gap-3">
                        <button type="button" onClick={() => openEdit(e)} className="text-[13px] text-text-primary hover:underline">Edit</button>
                        <button type="button" onClick={() => handleDelete(e.id)} className="text-[13px] text-[var(--color-danger)] hover:underline">Delete</button>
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

export default LegalModule;
