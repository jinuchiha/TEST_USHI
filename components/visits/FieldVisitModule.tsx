import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency, formatDate } from '../../utils';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Types ────────────────────────────────────────────────────────────────────
type VisitOutcome =
  | 'Met Debtor'
  | 'Family Member Met'
  | 'Not Available'
  | 'Refused to Pay'
  | 'PTP Given'
  | 'Locked Premises'
  | 'Wrong Address'
  | 'Premises Vacant'
  | 'Other';

type NextAction = 'Revisit' | 'Escalate' | 'Mark Untraceable' | 'Resolved' | 'None';

interface FieldVisit {
  id: string;
  caseId: string;
  officerId: string;
  officerName: string;
  visitDate: string;        // ISO datetime
  outcome: VisitOutcome;
  addressVisited: string;
  city: string;
  gpsLat?: number;
  gpsLng?: number;
  photo?: { name: string; dataUrl: string };
  notes: string;
  nextAction: NextAction;
  nextVisitDate?: string;
  ptpAmount?: number;
  createdAt: string;
}

interface FieldVisitModuleProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

// ── Storage ──────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'rv_field_visits';
const load = (): FieldVisit[] => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } };
const save = (d: FieldVisit[]) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch {} };
const genId = () => `fv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const OUTCOMES: VisitOutcome[] = [
  'Met Debtor', 'Family Member Met', 'PTP Given', 'Refused to Pay',
  'Not Available', 'Locked Premises', 'Wrong Address', 'Premises Vacant', 'Other',
];

/** Only outcomes that are a real warning state carry a tone; the rest draw in ink. */
const OUTCOME_TONE: Partial<Record<VisitOutcome, string>> = {
  'Refused to Pay': 'text-[var(--color-danger)]',
  'Wrong Address': 'text-[var(--color-danger)]',
  'Not Available': 'text-[var(--color-warning)]',
  'Locked Premises': 'text-[var(--color-warning)]',
  'Premises Vacant': 'text-[var(--color-warning)]',
};

const OUTCOME_LABEL: Record<VisitOutcome, string> = {
  'Met Debtor': 'Met debtor',
  'Family Member Met': 'Family member met',
  'PTP Given': 'PTP given',
  'Refused to Pay': 'Refused to pay',
  'Not Available': 'Not available',
  'Locked Premises': 'Locked premises',
  'Wrong Address': 'Wrong address',
  'Premises Vacant': 'Premises vacant',
  'Other': 'Other',
};

const NEXT_ACTION_LABEL: Record<NextAction, string> = {
  None: 'None',
  Revisit: 'Revisit',
  Escalate: 'Escalate',
  'Mark Untraceable': 'Mark untraceable',
  Resolved: 'Resolved',
};

const DATE_FILTER_LABEL = { today: 'Today', week: '7 days', month: '30 days', all: 'All' } as const;

const BROWSER_ONLY_NOTE = 'Saved in this browser only. Not shared with your team and lost if browser data is cleared.';
const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const LABEL_CLASS = 'mb-1 block text-[12px] font-medium text-text-secondary';
const TH_CLASS = 'px-4 py-2.5 text-left text-[12px] font-medium text-text-tertiary';
const LINK_CLASS = 'text-text-primary underline underline-offset-2 hover:text-[var(--color-accent)]';

const FieldVisitModule: React.FC<FieldVisitModuleProps> = ({ cases, currentUser, onSelectCase }) => {
  const [visits, setVisits] = useState<FieldVisit[]>(load);
  const [showForm, setShowForm] = useState(false);
  const { showToast, confirm } = useFeedback();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filterOutcome, setFilterOutcome] = useState<string>('all');
  const [filterDate, setFilterDate] = useState<'today' | 'week' | 'month' | 'all'>('week');
  const [search, setSearch] = useState('');

  // Form
  const [formCaseId, setFormCaseId] = useState('');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [formOutcome, setFormOutcome] = useState<VisitOutcome>('Met Debtor');
  const [formAddress, setFormAddress] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formGpsLat, setFormGpsLat] = useState<number | null>(null);
  const [formGpsLng, setFormGpsLng] = useState<number | null>(null);
  const [formPhoto, setFormPhoto] = useState<{ name: string; dataUrl: string } | null>(null);
  const [formNotes, setFormNotes] = useState('');
  const [formNextAction, setFormNextAction] = useState<NextAction>('None');
  const [formNextDate, setFormNextDate] = useState('');
  const [formPtpAmount, setFormPtpAmount] = useState('');
  const [gpsCapturing, setGpsCapturing] = useState(false);

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const myVisits = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? visits.filter(v => v.officerId === currentUser.id)
      : visits;
  }, [visits, currentUser]);

  const selectedCase = useMemo(() => cases.find(c => c.id === formCaseId), [cases, formCaseId]);

  // Auto-fill address from debtor when case selected
  React.useEffect(() => {
    if (selectedCase && !formAddress) setFormAddress(selectedCase.debtor.address || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- prefill only when the picked case changes
  }, [selectedCase]);

  const resetForm = () => {
    setFormCaseId(''); setFormDate(new Date().toISOString().slice(0, 16));
    setFormOutcome('Met Debtor'); setFormAddress(''); setFormCity('');
    setFormGpsLat(null); setFormGpsLng(null); setFormPhoto(null); setFormNotes('');
    setFormNextAction('None'); setFormNextDate(''); setFormPtpAmount('');
    setEditingId(null);
  };

  const openAdd = () => { resetForm(); setShowForm(true); };

  const openEdit = (v: FieldVisit) => {
    setEditingId(v.id);
    setFormCaseId(v.caseId);
    setFormDate(v.visitDate.slice(0, 16));
    setFormOutcome(v.outcome);
    setFormAddress(v.addressVisited);
    setFormCity(v.city);
    setFormGpsLat(v.gpsLat ?? null);
    setFormGpsLng(v.gpsLng ?? null);
    setFormPhoto(v.photo || null);
    setFormNotes(v.notes);
    setFormNextAction(v.nextAction);
    setFormNextDate(v.nextVisitDate || '');
    setFormPtpAmount(v.ptpAmount ? String(v.ptpAmount) : '');
    setShowForm(true);
  };

  const captureGps = () => {
    if (!navigator.geolocation) { showToast('GPS is not supported on this device.', 'error'); return; }
    setGpsCapturing(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        setFormGpsLat(parseFloat(pos.coords.latitude.toFixed(6)));
        setFormGpsLng(parseFloat(pos.coords.longitude.toFixed(6)));
        setGpsCapturing(false);
      },
      err => { showToast(`Could not get the GPS location: ${err.message}`, 'error'); setGpsCapturing(false); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handlePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setFormPhoto({ name: f.name, dataUrl: reader.result as string });
    reader.readAsDataURL(f);
  };

  const handleSave = () => {
    if (!formCaseId || !formAddress || !formDate) return;
    const base = {
      caseId: formCaseId,
      visitDate: new Date(formDate).toISOString(),
      outcome: formOutcome,
      addressVisited: formAddress,
      city: formCity,
      gpsLat: formGpsLat ?? undefined,
      gpsLng: formGpsLng ?? undefined,
      photo: formPhoto || undefined,
      notes: formNotes,
      nextAction: formNextAction,
      nextVisitDate: formNextDate || undefined,
      ptpAmount: formPtpAmount ? parseFloat(formPtpAmount) : undefined,
    };

    if (editingId) {
      const updated = visits.map(v => v.id === editingId ? { ...v, ...base } : v);
      setVisits(updated); save(updated);
    } else {
      const newVisit: FieldVisit = {
        id: genId(),
        officerId: currentUser.id,
        officerName: currentUser.name,
        createdAt: new Date().toISOString(),
        ...base,
      };
      const updated = [newVisit, ...visits];
      setVisits(updated); save(updated);
    }
    setShowForm(false);
    resetForm();
  };

  const handleDelete = async (id: string) => {
    if (!(await confirm({ title: 'Delete this visit log?', message: 'This cannot be undone.', confirmText: 'Delete', isDestructive: true }))) return;
    const updated = visits.filter(v => v.id !== id);
    setVisits(updated); save(updated);
  };

  const filtered = useMemo(() => {
    const now = new Date();
    return myVisits.filter(v => {
      if (filterOutcome !== 'all' && v.outcome !== filterOutcome) return false;
      if (filterDate !== 'all') {
        const vd = new Date(v.visitDate);
        const days = (now.getTime() - vd.getTime()) / 86400000;
        if (filterDate === 'today' && days > 1) return false;
        if (filterDate === 'week' && days > 7) return false;
        if (filterDate === 'month' && days > 30) return false;
      }
      if (search) {
        const c = cases.find(x => x.id === v.caseId);
        const q = search.toLowerCase();
        if (!c?.debtor.name.toLowerCase().includes(q) &&
            !c?.loan.accountNumber.toLowerCase().includes(q) &&
            !v.addressVisited.toLowerCase().includes(q) &&
            !v.city.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [myVisits, filterOutcome, filterDate, search, cases]);

  const stats = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const todays = myVisits.filter(v => v.visitDate.startsWith(today));
    const successful = myVisits.filter(v => ['Met Debtor', 'Family Member Met', 'PTP Given'].includes(v.outcome));
    const ptpVisits = myVisits.filter(v => v.outcome === 'PTP Given');
    // PTP amounts are kept per case currency: amounts in different currencies are never added together.
    const ptpByCurrency: Record<string, number> = {};
    ptpVisits.forEach(v => {
      if (!v.ptpAmount) return;
      const currency = cases.find(c => c.id === v.caseId)?.loan.currency || 'AED';
      ptpByCurrency[currency] = (ptpByCurrency[currency] || 0) + v.ptpAmount;
    });
    const upcomingRevisits = myVisits.filter(v => v.nextVisitDate && new Date(v.nextVisitDate) >= new Date()).length;
    return {
      total: myVisits.length,
      today: todays.length,
      successful: successful.length,
      successRate: myVisits.length > 0 ? Math.round((successful.length / myVisits.length) * 100) : 0,
      ptpCount: ptpVisits.length,
      ptpByCurrency,
      revisitsScheduled: upcomingRevisits,
    };
  }, [myVisits, cases]);

  const upcomingVisits = useMemo(() => {
    return myVisits
      .filter(v => v.nextVisitDate && new Date(v.nextVisitDate) >= new Date())
      .sort((a, b) => new Date(a.nextVisitDate!).getTime() - new Date(b.nextVisitDate!).getTime())
      .slice(0, 5);
  }, [myVisits]);

  const getCase = (id: string) => cases.find(c => c.id === id);

  const ptpEntries = Object.entries(stats.ptpByCurrency);
  const closeForm = () => { setShowForm(false); resetForm(); };

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Field visits"
        meta="Log debtor field visits with location, photo and outcome."
        actions={<HeaderButton primary onClick={openAdd}>Log visit</HeaderButton>}
      />

      <p className="text-[12px] text-[var(--color-warning)]">{BROWSER_ONLY_NOTE}</p>

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`}>
        <KpiCell label="Visits logged" value={stats.total} />
        <KpiCell label="Today" value={stats.today} />
        <KpiCell
          label="Debtor or family met"
          value={stats.total > 0 ? stats.successful : '—'}
          sub={stats.total > 0 ? `${stats.successRate}% of visits` : undefined}
        />
        <KpiCell label="PTP given" value={stats.total > 0 ? stats.ptpCount : '—'} />
        <KpiCell
          label="PTP amount"
          value={ptpEntries.length > 0 ? ptpEntries.map(([currency, amount]) => formatCurrency(amount, currency)).join(' · ') : '—'}
        />
        <KpiCell label="Revisits scheduled" value={stats.revisitsScheduled} />
      </div>

      {upcomingVisits.length > 0 && (
        <section className={`${PANEL_CLASS} p-4`}>
          <h2 className="mb-2 text-[14px] font-semibold text-text-primary">Scheduled revisits</h2>
          <ul className="divide-y divide-[var(--color-border)]">
            {upcomingVisits.map(v => {
              const c = getCase(v.caseId);
              return (
                <li key={v.id} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                  <button type="button" onClick={() => onSelectCase(v.caseId)} className="text-left text-text-primary hover:underline">
                    {c?.debtor.name || 'Case not found'}
                    {c && <span className="ml-2 font-mono text-[12px] text-text-tertiary">{c.loan.accountNumber}</span>}
                  </button>
                  <span className="shrink-0 text-[12px] text-text-secondary">
                    <span className="font-mono">{formatDate(v.nextVisitDate!)}</span> · {v.city || v.addressVisited.slice(0, 30)}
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
            <h2 className="text-[15px] font-semibold text-text-primary">{editingId ? 'Edit field visit' : 'Log field visit'}</h2>
            <HeaderButton onClick={closeForm}>Close</HeaderButton>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="fv-case" className={LABEL_CLASS}>Case (required)</label>
              <select id="fv-case" value={formCaseId} onChange={e => setFormCaseId(e.target.value)} className={FIELD_CLASS}>
                <option value="">Select case</option>
                {myCases.slice(0, 200).map(c => (
                  <option key={c.id} value={c.id}>{c.debtor.name} — {c.loan.accountNumber}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fv-date" className={LABEL_CLASS}>Visit date and time (required)</label>
              <input id="fv-date" type="datetime-local" value={formDate} onChange={e => setFormDate(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            </div>
            <div>
              <label htmlFor="fv-outcome" className={LABEL_CLASS}>Outcome (required)</label>
              <select id="fv-outcome" value={formOutcome} onChange={e => setFormOutcome(e.target.value as VisitOutcome)} className={FIELD_CLASS}>
                {OUTCOMES.map(o => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
              </select>
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="fv-address" className={LABEL_CLASS}>Address visited (required)</label>
              <input id="fv-address" value={formAddress} onChange={e => setFormAddress(e.target.value)} className={FIELD_CLASS} placeholder="Building, street, area" />
            </div>
            <div>
              <label htmlFor="fv-city" className={LABEL_CLASS}>City or emirate</label>
              <input id="fv-city" value={formCity} onChange={e => setFormCity(e.target.value)} className={FIELD_CLASS} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <HeaderButton onClick={captureGps} disabled={gpsCapturing}>
              {gpsCapturing ? 'Getting location' : (formGpsLat ? 'Capture location again' : 'Capture location')}
            </HeaderButton>
            {formGpsLat !== null && formGpsLng !== null && (
              <a href={`https://maps.google.com/?q=${formGpsLat},${formGpsLng}`} target="_blank" rel="noopener noreferrer" className={`text-[12px] ${LINK_CLASS}`}>
                <span className="font-mono">{formGpsLat.toFixed(5)}, {formGpsLng.toFixed(5)}</span> (open in maps)
              </a>
            )}
            <div className="flex items-center gap-2">
              <input type="file" accept="image/*" onChange={handlePhoto} aria-label="Visit photo" className="text-[12px] text-text-secondary" />
              {formPhoto && <span className="text-[12px] text-text-secondary">Attached: {formPhoto.name}</span>}
            </div>
          </div>

          {formOutcome === 'PTP Given' && (
            <div>
              <label htmlFor="fv-ptp" className={LABEL_CLASS}>
                PTP amount{selectedCase ? ` (${selectedCase.loan.currency})` : ''}
              </label>
              <input id="fv-ptp" type="number" value={formPtpAmount} onChange={e => setFormPtpAmount(e.target.value)} className={`${FIELD_CLASS} font-mono sm:w-1/3`} placeholder="0.00" />
            </div>
          )}

          <div>
            <label htmlFor="fv-notes" className={LABEL_CLASS}>Notes</label>
            <textarea id="fv-notes" value={formNotes} onChange={e => setFormNotes(e.target.value)} rows={2} className={`${FIELD_CLASS} resize-none`} placeholder="What happened on the visit" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="fv-next" className={LABEL_CLASS}>Next action</label>
              <select id="fv-next" value={formNextAction} onChange={e => setFormNextAction(e.target.value as NextAction)} className={FIELD_CLASS}>
                {(['None', 'Revisit', 'Escalate', 'Mark Untraceable', 'Resolved'] as NextAction[]).map(a => <option key={a} value={a}>{NEXT_ACTION_LABEL[a]}</option>)}
              </select>
            </div>
            {formNextAction === 'Revisit' && (
              <div>
                <label htmlFor="fv-next-date" className={LABEL_CLASS}>Next visit date</label>
                <input id="fv-next-date" type="date" value={formNextDate} onChange={e => setFormNextDate(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <HeaderButton primary onClick={handleSave} disabled={!formCaseId || !formAddress || !formDate}>
              {editingId ? 'Update visit' : 'Save visit'}
            </HeaderButton>
            <HeaderButton onClick={closeForm}>Cancel</HeaderButton>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search debtor, account, address or city"
          aria-label="Search visits"
          className={`${FIELD_CLASS} min-w-[200px] flex-1`}
        />
        <select value={filterOutcome} onChange={e => setFilterOutcome(e.target.value)} aria-label="Outcome" className={`${FIELD_CLASS} sm:w-auto`}>
          <option value="all">All outcomes</option>
          {OUTCOMES.map(o => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
        </select>
        <div role="group" aria-label="Date range" className="flex overflow-hidden rounded-md border border-[var(--color-border-strong)]">
          {(['today', 'week', 'month', 'all'] as const).map(d => (
            <button
              key={d}
              type="button"
              aria-pressed={filterDate === d}
              onClick={() => setFilterDate(d)}
              className={`border-r border-[var(--color-border-strong)] px-3 py-2 text-[13px] last:border-r-0 ${
                filterDate === d ? 'bg-[var(--color-bg-tertiary)] font-medium text-text-primary' : 'bg-[var(--color-bg-elevated)] text-text-secondary hover:text-text-primary'
              }`}
            >
              {DATE_FILTER_LABEL[d]}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={`${PANEL_CLASS} px-4 py-12 text-center`}>
          <p className="text-[13px] text-text-secondary">
            {myVisits.length === 0 ? 'No field visits logged in this browser.' : 'No field visits match these filters.'}
          </p>
        </div>
      ) : (
        <div className={`${PANEL_CLASS} overflow-x-auto`}>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-[var(--color-bg-tertiary)]">
                <th className={TH_CLASS}>Debtor</th>
                <th className={TH_CLASS}>Date</th>
                <th className={TH_CLASS}>Outcome</th>
                <th className={TH_CLASS}>Address</th>
                <th className={TH_CLASS}>City</th>
                <th className={TH_CLASS}>Location</th>
                <th className={TH_CLASS}>Officer</th>
                <th className={TH_CLASS}>Next</th>
                <th className={TH_CLASS}>Photo</th>
                <th className={TH_CLASS}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(v => {
                const c = getCase(v.caseId);
                return (
                  <tr key={v.id} className="border-t border-[var(--color-border)]">
                    <td className="px-4 py-2.5">
                      {c ? (
                        <button type="button" onClick={() => onSelectCase(v.caseId)} className="text-left hover:underline">
                          <span className="block font-medium text-text-primary">{c.debtor.name}</span>
                          <span className="block font-mono text-[12px] text-text-tertiary">{c.loan.accountNumber}</span>
                        </button>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-text-secondary">
                      <p>{new Date(v.visitDate).toLocaleDateString()}</p>
                      <p className="text-text-tertiary">{new Date(v.visitDate).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={OUTCOME_TONE[v.outcome] || 'text-text-primary'}>{OUTCOME_LABEL[v.outcome] || v.outcome}</span>
                      {v.ptpAmount ? (
                        <p className="mt-0.5 font-mono text-[12px] text-text-primary">{formatCurrency(v.ptpAmount, c?.loan.currency || 'AED')}</p>
                      ) : null}
                    </td>
                    <td className="max-w-[180px] truncate px-4 py-2.5 text-text-secondary" title={v.addressVisited}>{v.addressVisited}</td>
                    <td className="px-4 py-2.5 text-text-secondary">{v.city || '—'}</td>
                    <td className="px-4 py-2.5">
                      {v.gpsLat && v.gpsLng ? (
                        <a href={`https://maps.google.com/?q=${v.gpsLat},${v.gpsLng}`} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>Open</a>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-text-secondary">{v.officerName}</td>
                    <td className="px-4 py-2.5">
                      {v.nextAction === 'None' ? '—' : (
                        <span className={v.nextAction === 'Escalate' ? 'text-[var(--color-danger)]' : 'text-text-primary'}>
                          {NEXT_ACTION_LABEL[v.nextAction] || v.nextAction}
                          {v.nextVisitDate && <span className="block font-mono text-[12px] text-text-tertiary">{formatDate(v.nextVisitDate)}</span>}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {v.photo ? (
                        <a href={v.photo.dataUrl} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>View</a>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex gap-3">
                        <button type="button" onClick={() => openEdit(v)} className="text-[13px] text-text-primary hover:underline">Edit</button>
                        <button type="button" onClick={() => handleDelete(v.id)} className="text-[13px] text-[var(--color-danger)] hover:underline">Delete</button>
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

export default FieldVisitModule;
