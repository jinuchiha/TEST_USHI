import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency, formatDate } from '../../utils';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import {
  validateCNIC, cnicProvince, validatePakistanPhone, parseAddress,
  scoreContactability, PK_DATA_SOURCES,
} from './pakistanHelpers';
import { findMerger } from './bankMergers';

// ── Types ────────────────────────────────────────────────────────────────────
interface TraceAttempt {
  id: string;
  caseId: string;
  source: string;            // NADRA / PTA / Truecaller / WhatsApp / etc
  query: string;             // CNIC / phone / name / address
  result: 'found' | 'partial' | 'not_found' | 'restricted';
  data: string;              // what was found
  timestamp: string;
  officerId: string;
  officerName: string;
  cost?: number;
}

interface FoundContact {
  id: string;
  caseId: string;
  type: 'phone' | 'whatsapp' | 'email' | 'address' | 'employer' | 'family' | 'social' | 'vehicle' | 'property';
  value: string;
  label?: string;            // father/brother/spouse, current job, etc
  source: string;
  confidence: 'High' | 'Medium' | 'Low';
  verified: boolean;
  attemptedAt?: string;      // last call/contact attempt
  attemptResult?: 'answered' | 'busy' | 'no_answer' | 'switched_off' | 'invalid';
  notes?: string;
  addedAt: string;
  addedBy: string;
}

// ── Storage ──────────────────────────────────────────────────────────────────
const ATTEMPTS_KEY = 'rv_pk_trace_attempts';
const CONTACTS_KEY = 'rv_pk_found_contacts';

const loadAttempts = (): TraceAttempt[] => { try { return JSON.parse(localStorage.getItem(ATTEMPTS_KEY) || '[]'); } catch { return []; } };
const saveAttempts = (d: TraceAttempt[]): boolean => { try { localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(d)); return true; } catch { return false; } };
const loadContacts = (): FoundContact[] => { try { return JSON.parse(localStorage.getItem(CONTACTS_KEY) || '[]'); } catch { return []; } };
const saveContacts = (d: FoundContact[]): boolean => { try { localStorage.setItem(CONTACTS_KEY, JSON.stringify(d)); return true; } catch { return false; } };

const genId = () => `pk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const TONE_OK = 'bg-[var(--color-success-light)] text-[var(--color-success)]';
const TONE_WARN = 'bg-[var(--color-warning-light)] text-[var(--color-warning)]';
const TONE_BAD = 'bg-[var(--color-danger-light)] text-[var(--color-danger)]';
const RESULT_TONE: Record<TraceAttempt['result'], string> = { found: TONE_OK, partial: TONE_WARN, not_found: TONE_BAD, restricted: TONE_BAD };
const TYPE_LABEL: Record<FoundContact['type'], string> = {
  phone: 'Phone', whatsapp: 'WhatsApp', email: 'Email', address: 'Address', employer: 'Employer',
  family: 'Family or reference', social: 'Social profile', vehicle: 'Vehicle', property: 'Property',
};
const PANEL = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const LABEL = 'mb-0.5 text-[12px] text-text-tertiary';
const SECTION_TITLE = 'text-[13px] font-semibold text-text-primary';
const EMPTY_TEXT = 'p-6 text-center text-[13px] text-text-tertiary';
const ROW_BTN = 'rounded-md border border-[var(--color-border)] px-1.5 py-0.5 text-[12px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary';
const SAVE_FAILED = 'Could not save. Browser storage is full or unavailable.';

interface PakistanSkipTracingProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

const PakistanSkipTracing: React.FC<PakistanSkipTracingProps> = ({ cases, currentUser, onSelectCase }) => {
  const [attempts, setAttempts] = useState<TraceAttempt[]>(loadAttempts);
  const [contacts, setContacts] = useState<FoundContact[]>(loadContacts);
  const [selectedCaseId, setSelectedCaseId] = useState<string>('');
  const [filterBand, setFilterBand] = useState<'all' | 'reachable' | 'partial' | 'difficult' | 'untraceable'>('all');
  const [search, setSearch] = useState('');
  const { confirm, showToast } = useFeedback();
  const persistContacts = (d: FoundContact[]) => { setContacts(d); if (!saveContacts(d)) showToast(SAVE_FAILED, 'error'); };
  const persistAttempts = (d: TraceAttempt[]) => { setAttempts(d); if (!saveAttempts(d)) showToast(SAVE_FAILED, 'error'); };

  // New contact form
  const [showAddContact, setShowAddContact] = useState(false);
  const [contactType, setContactType] = useState<FoundContact['type']>('phone');
  const [contactValue, setContactValue] = useState('');
  const [contactLabel, setContactLabel] = useState('');
  const [contactSource, setContactSource] = useState('');
  const [contactConfidence, setContactConfidence] = useState<FoundContact['confidence']>('Medium');
  const [contactNotes, setContactNotes] = useState('');

  // Trace attempt form
  const [showAddAttempt, setShowAddAttempt] = useState(false);
  const [attemptSource, setAttemptSource] = useState('NADRA');
  const [attemptQuery, setAttemptQuery] = useState('');
  const [attemptResult, setAttemptResult] = useState<TraceAttempt['result']>('found');
  const [attemptData, setAttemptData] = useState('');
  const [attemptCost, setAttemptCost] = useState('');

  // ── Pre-filter to "tracing-needed" cases (Pakistanis defaulted from Gulf) ─
  const traceableCases = useMemo(() => {
    const myScope = currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
    return myScope.filter(c => {
      // Cases that need tracing: non-contactable OR no Pakistani phone yet OR untraced status
      const hasPkPhone = (c.debtor.phones || []).some(p => validatePakistanPhone(p).valid);
      return c.contactStatus === 'Non Contact' || !hasPkPhone || c.tracingStatus === 'Tracing Not Avail' || c.tracingStatus === 'Under Tracing';
    });
  }, [cases, currentUser]);

  // ── Per-case scoring ────────────────────────────────────────────────────
  const scoreFor = (c: EnrichedCase) => {
    const cnicCheck = validateCNIC(c.debtor.cnic);
    const pkPhones = (c.debtor.phones || []).filter(p => validatePakistanPhone(p).valid);
    const caseContacts = contacts.filter(x => x.caseId === c.id);
    const caseAttempts = attempts.filter(x => x.caseId === c.id);
    const failedAttempts = caseAttempts.filter(a => a.result === 'not_found' || a.result === 'restricted').length;
    const lastSuccess = caseContacts.find(c => c.attemptResult === 'answered');
    const daysSince = lastSuccess?.attemptedAt
      ? Math.floor((Date.now() - new Date(lastSuccess.attemptedAt).getTime()) / 86400000)
      : null;

    return scoreContactability({
      hasCnic: !!c.debtor.cnic,
      cnicValid: cnicCheck.valid,
      pkPhonesCount: pkPhones.length + caseContacts.filter(x => x.type === 'phone' && x.verified).length,
      hasAddress: !!c.debtor.address,
      addressVerified: caseContacts.some(x => x.type === 'address' && x.verified),
      hasFamilyContact: caseContacts.some(x => x.type === 'family'),
      hasEmployer: caseContacts.some(x => x.type === 'employer'),
      hasSocialProfile: caseContacts.some(x => x.type === 'social'),
      hasWhatsapp: caseContacts.some(x => x.type === 'whatsapp'),
      daysSinceLastSuccessfulContact: daysSince,
      failedAttempts,
    });
  };

  // ── Filtered + scored list ──────────────────────────────────────────────
  const scoredList = useMemo(() => {
    return traceableCases
      .map(c => ({ case: c, scored: scoreFor(c) }))
      .filter(x => {
        if (filterBand !== 'all' && x.scored.band !== filterBand) return false;
        if (search) {
          const q = search.toLowerCase();
          const c = x.case;
          if (!c.debtor.name.toLowerCase().includes(q) &&
              !c.loan.accountNumber.toLowerCase().includes(q) &&
              !(c.debtor.cnic || '').toLowerCase().includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.scored.score - a.scored.score);
  }, [traceableCases, contacts, attempts, filterBand, search]);

  // ── Stats ────────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const all = traceableCases.map(c => scoreFor(c));
    return {
      total: traceableCases.length,
      reachable: all.filter(s => s.band === 'reachable').length,
      partial: all.filter(s => s.band === 'partial').length,
      difficult: all.filter(s => s.band === 'difficult').length,
      untraceable: all.filter(s => s.band === 'untraceable').length,
    };
  }, [traceableCases, contacts, attempts]);

  // ── Selected case detail ────────────────────────────────────────────────
  const selectedCase = cases.find(c => c.id === selectedCaseId);
  const selectedScore = selectedCase ? scoreFor(selectedCase) : null;
  const selectedContacts = contacts.filter(c => c.caseId === selectedCaseId);
  const selectedAttempts = attempts.filter(a => a.caseId === selectedCaseId).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const cnicCheck = selectedCase ? validateCNIC(selectedCase.debtor.cnic) : null;
  const merger = selectedCase ? findMerger(selectedCase.loan.bank) : null;
  const parsedAddr = selectedCase ? parseAddress(selectedCase.debtor.address) : null;

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleAddContact = () => {
    if (!selectedCaseId || !contactValue || !contactSource) return;
    const newContact: FoundContact = {
      id: genId(),
      caseId: selectedCaseId,
      type: contactType,
      value: contactValue,
      label: contactLabel || undefined,
      source: contactSource,
      confidence: contactConfidence,
      verified: false,
      notes: contactNotes || undefined,
      addedAt: new Date().toISOString(),
      addedBy: currentUser.name,
    };
    const updated = [newContact, ...contacts];
    persistContacts(updated);
    setShowAddContact(false);
    setContactValue(''); setContactLabel(''); setContactSource(''); setContactNotes('');
  };

  const verifyContact = (id: string) => {
    const updated = contacts.map(c => c.id === id ? { ...c, verified: !c.verified } : c);
    persistContacts(updated);
  };

  const logAttemptOnContact = (id: string, result: NonNullable<FoundContact['attemptResult']>) => {
    const updated = contacts.map(c => c.id === id ? {
      ...c,
      attemptedAt: new Date().toISOString(),
      attemptResult: result,
      verified: c.verified || result === 'answered',
    } : c);
    persistContacts(updated);
  };

  const deleteContact = async (id: string) => {
    if (!(await confirm({ title: 'Remove this contact?', message: 'This cannot be undone.', confirmText: 'Remove', isDestructive: true }))) return;
    const updated = contacts.filter(c => c.id !== id);
    persistContacts(updated);
  };

  const handleAddAttempt = () => {
    if (!selectedCaseId || !attemptQuery) return;
    const newAttempt: TraceAttempt = {
      id: genId(),
      caseId: selectedCaseId,
      source: attemptSource,
      query: attemptQuery,
      result: attemptResult,
      data: attemptData,
      timestamp: new Date().toISOString(),
      officerId: currentUser.id,
      officerName: currentUser.name,
      cost: attemptCost ? parseFloat(attemptCost) : undefined,
    };
    const updated = [newAttempt, ...attempts];
    persistAttempts(updated);
    setShowAddAttempt(false);
    setAttemptQuery(''); setAttemptData(''); setAttemptCost('');
  };

  const bandTone = (band: string) => band === 'reachable' ? TONE_OK : band === 'untraceable' ? TONE_BAD : TONE_WARN;
  const kpiTone = (count: number, tone: 'good' | 'warn' | 'bad') => (count > 0 ? tone : undefined);
  const isFiltered = filterBand !== 'all' || search !== '';

  return (
    <div className="space-y-4 animate-page-enter">
      <PageHeader
        title="Pakistan skip tracing"
        meta={
          <>
            <p>Cases that are non-contactable, have no valid Pakistani phone, or are marked for tracing.</p>
            <p className="text-[12px] text-[var(--color-warning)]">Saved in this browser only. Not shared with your team and lost if browser data is cleared.</p>
          </>
        }
      >
        <div className={KPI_GRID_CLASS}>
          <KpiCell label="Need tracing" value={stats.total} />
          <KpiCell label="Reachable (score 70+)" value={stats.reachable} tone={kpiTone(stats.reachable, 'good')} />
          <KpiCell label="Partial (45–69)" value={stats.partial} />
          <KpiCell label="Difficult (20–44)" value={stats.difficult} tone={kpiTone(stats.difficult, 'warn')} />
          <KpiCell label="Untraceable (under 20)" value={stats.untraceable} tone={kpiTone(stats.untraceable, 'bad')} />
        </div>
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className={`${PANEL} flex max-h-[80vh] flex-col overflow-hidden lg:col-span-2`}>
          <div className="space-y-2 border-b border-[var(--color-border)] p-3">
            <input aria-label="Search cases" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, CNIC or account" className={`${FIELD} w-full`} />
            <div className="flex flex-wrap gap-1">
              {(['all', 'reachable', 'partial', 'difficult', 'untraceable'] as const).map(b => (
                <button key={b} type="button" aria-pressed={filterBand === b} onClick={() => setFilterBand(b)} className={`rounded-md border px-2 py-0.5 text-[12px] font-medium capitalize ${filterBand === b ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] text-text-primary' : 'border-[var(--color-border)] text-text-secondary hover:text-text-primary'}`}>
                  {b}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {scoredList.length === 0 ? (
              <p className={EMPTY_TEXT}>{isFiltered ? 'No cases match these filters.' : 'No cases need tracing.'}</p>
            ) : (
              <div className="divide-y divide-[var(--color-border)]">
                {scoredList.slice(0, 100).map(({ case: c, scored }) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCaseId(c.id)}
                    className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--color-bg-tertiary)] ${selectedCaseId === c.id ? 'bg-[var(--color-bg-tertiary)]' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-text-primary">{c.debtor.name}</p>
                      <p className="text-[12px] text-text-tertiary">{c.loan.bank} · <span className="font-mono">{c.loan.accountNumber}</span></p>
                      <p className="font-mono text-[12px] text-text-primary">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</p>
                    </div>
                    <span title={`Contactability: ${scored.band}`} className={`rounded-sm px-1.5 py-0.5 font-mono text-[12px] font-medium ${bandTone(scored.band)}`}>{scored.score}</span>
                  </button>
                ))}
                {scoredList.length > 100 && (
                  <p className="p-3 text-center text-[12px] text-text-tertiary">Showing first 100 of <span className="font-mono">{scoredList.length}</span></p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-3">
          {!selectedCase ? (
            <div className={PANEL}><p className={EMPTY_TEXT}>Select a case to see its contactability score, found contacts and trace log.</p></div>
          ) : (
            <>
              <div className={`${PANEL} space-y-3 p-4`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-semibold text-text-primary">{selectedCase.debtor.name}</h2>
                    <button type="button" onClick={() => onSelectCase(selectedCase.id)} className="text-[12px] text-text-secondary underline hover:text-text-primary">Open full case</button>
                  </div>
                  {selectedScore && (
                    <div className="text-right">
                      <p className="text-[12px] text-text-tertiary">Contactability score</p>
                      <p className="font-mono text-[22px] font-semibold text-text-primary">{selectedScore.score}<span className="text-[12px] font-normal text-text-tertiary"> / 100</span></p>
                      <span className={`rounded-sm px-1.5 py-0.5 text-[12px] font-medium capitalize ${bandTone(selectedScore.band)}`}>{selectedScore.band}</span>
                    </div>
                  )}
                </div>

                {merger && (
                  <div className="rounded-md border-l-2 border-[var(--color-warning)] bg-[var(--color-warning-light)] px-2.5 py-2 text-[12px] text-text-primary">
                    <p className="font-medium">Bank merger note</p>
                    <p className="mt-0.5"><strong>{merger.original}</strong> merged into <strong>{merger.successor}</strong> on {merger.mergerDate}.</p>
                    {merger.notes && <p className="mt-0.5 text-text-secondary">{merger.notes}</p>}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
                  <div>
                    <p className={LABEL}>CNIC</p>
                    {cnicCheck?.valid ? (
                      <>
                        <p className="font-mono font-medium text-text-primary">{cnicCheck.formatted}</p>
                        <p className="text-[12px] text-text-tertiary">Format valid · Province code: {cnicProvince(selectedCase.debtor.cnic) || '—'}</p>
                      </>
                    ) : (
                      <p className="text-[12px] text-[var(--color-danger)]">{cnicCheck?.reason || 'No CNIC'}</p>
                    )}
                  </div>
                  <div>
                    <p className={LABEL}>Phones on file</p>
                    {(selectedCase.debtor.phones || []).map((p, i) => {
                      const v = validatePakistanPhone(p);
                      return v.valid
                        ? <p key={i} className="font-mono text-[12px] text-text-primary">{v.formatted} <span className="font-sans text-text-tertiary">({v.operator})</span></p>
                        : <p key={i} className="text-[12px] text-text-tertiary"><span className="font-mono">{p}</span> · not a Pakistani number: {v.reason}</p>;
                    })}
                    {(selectedCase.debtor.phones || []).length === 0 && <p className="text-[12px] text-text-tertiary">None on file</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <p className={LABEL}>Address</p>
                    <p className="text-text-primary">{selectedCase.debtor.address || <span className="text-text-tertiary">No address on file</span>}</p>
                    {parsedAddr && (parsedAddr.city || parsedAddr.province) && (
                      <p className="text-[12px] text-text-tertiary">Detected from text: {[parsedAddr.city, parsedAddr.province].filter(Boolean).join(', ')}</p>
                    )}
                  </div>
                </div>

                {selectedScore && (
                  <details className="text-[12px]">
                    <summary className="cursor-pointer font-medium text-text-secondary">How this score is calculated</summary>
                    <p className="mt-1 text-text-tertiary">Fixed point weights for what is on file and logged here. Not a trained prediction.</p>
                    <div className="mt-1 divide-y divide-[var(--color-border)]">
                      {selectedScore.factors.map((f, i) => (
                        <div key={i} className="flex items-center justify-between py-1">
                          <span className={f.ok ? 'text-text-primary' : 'text-text-tertiary'}>{f.label}{f.ok ? '' : ' (not met)'}</span>
                          <span className="font-mono text-text-primary">{f.ok ? '+' : ''}{f.weight}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>

              <div className={PANEL}>
                <div className="flex items-center justify-between border-b border-[var(--color-border)] px-3 py-2">
                  <h3 className={SECTION_TITLE}>Found contacts (<span className="font-mono">{selectedContacts.length}</span>)</h3>
                  <HeaderButton onClick={() => setShowAddContact(!showAddContact)} className="!h-8">Add contact</HeaderButton>
                </div>
                {showAddContact && (
                  <div className="space-y-2 border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3">
                    <div className="grid grid-cols-2 gap-2">
                      <select aria-label="Contact type" value={contactType} onChange={e => setContactType(e.target.value as FoundContact['type'])} className={FIELD}>
                        {(Object.keys(TYPE_LABEL) as FoundContact['type'][]).map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                      </select>
                      <input aria-label="Value" value={contactValue} onChange={e => setContactValue(e.target.value)} placeholder="Number, address or name" className={FIELD} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input aria-label="Label" value={contactLabel} onChange={e => setContactLabel(e.target.value)} placeholder="Label (father, brother, current job)" className={FIELD} />
                      <input aria-label="Source" value={contactSource} onChange={e => setContactSource(e.target.value)} placeholder="Source (required)" className={FIELD} />
                    </div>
                    <div className="flex items-center gap-2">
                      <select aria-label="Confidence" value={contactConfidence} onChange={e => setContactConfidence(e.target.value as FoundContact['confidence'])} className={FIELD}>
                        <option value="High">High confidence</option>
                        <option value="Medium">Medium confidence</option>
                        <option value="Low">Low confidence</option>
                      </select>
                      <input aria-label="Notes" value={contactNotes} onChange={e => setContactNotes(e.target.value)} placeholder="Notes" className={`${FIELD} flex-1`} />
                    </div>
                    <div className="flex gap-2">
                      <HeaderButton primary onClick={handleAddContact} disabled={!contactValue || !contactSource} className="!h-8 disabled:opacity-40">Save</HeaderButton>
                      <HeaderButton onClick={() => setShowAddContact(false)} className="!h-8">Cancel</HeaderButton>
                    </div>
                  </div>
                )}
                {selectedContacts.length === 0 ? (
                  <p className={EMPTY_TEXT}>No contacts logged for this case.</p>
                ) : (
                  <div className="divide-y divide-[var(--color-border)]">
                    {selectedContacts.map(c => (
                      <div key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] text-text-primary">
                            <span className="mr-2 text-[12px] text-text-tertiary">{TYPE_LABEL[c.type]}</span>
                            <span className="font-medium">{c.value}</span>
                            {c.label && <span className="ml-2 text-[12px] text-text-tertiary">({c.label})</span>}
                            {c.verified && <span className={`ml-2 rounded-sm px-1 text-[11px] font-medium ${TONE_OK}`}>Verified</span>}
                          </p>
                          <p className="mt-0.5 text-[12px] text-text-tertiary">
                            Source: {c.source} · {c.confidence} confidence{c.attemptedAt ? ` · Last try: ${(c.attemptResult || '').replace('_', ' ')}` : ''}
                          </p>
                          {c.notes && <p className="mt-0.5 text-[12px] text-text-secondary">{c.notes}</p>}
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-1">
                          {c.type === 'phone' && (
                            <>
                              <button type="button" onClick={() => logAttemptOnContact(c.id, 'answered')} className={ROW_BTN}>Answered</button>
                              <button type="button" onClick={() => logAttemptOnContact(c.id, 'no_answer')} className={ROW_BTN}>No answer</button>
                              <button type="button" onClick={() => logAttemptOnContact(c.id, 'switched_off')} className={ROW_BTN}>Off</button>
                            </>
                          )}
                          <button type="button" onClick={() => verifyContact(c.id)} className={ROW_BTN}>{c.verified ? 'Unverify' : 'Verify'}</button>
                          <button type="button" onClick={() => deleteContact(c.id)} className="px-1.5 text-[12px] text-[var(--color-danger)] hover:underline">Remove</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={`${PANEL} p-3`}>
                <h3 className={SECTION_TITLE}>Pakistani data sources</h3>
                <p className="mb-2 text-[12px] text-text-tertiary">Reference list only. This screen does not query any of these sources.</p>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  {PK_DATA_SOURCES.map(s => (
                    <div key={s.code}>
                      <dt className="text-[12px] font-medium text-text-primary">{s.label}</dt>
                      <dd className="text-[12px] text-text-tertiary">{s.description}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className={PANEL}>
                <div className="flex items-center justify-between border-b border-[var(--color-border)] px-3 py-2">
                  <h3 className={SECTION_TITLE}>Trace attempts (<span className="font-mono">{selectedAttempts.length}</span>)</h3>
                  <HeaderButton onClick={() => setShowAddAttempt(!showAddAttempt)} className="!h-8">Log attempt</HeaderButton>
                </div>
                {showAddAttempt && (
                  <div className="space-y-2 border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3">
                    <div className="grid grid-cols-2 gap-2">
                      <select aria-label="Source" value={attemptSource} onChange={e => setAttemptSource(e.target.value)} className={FIELD}>
                        {PK_DATA_SOURCES.map(s => <option key={s.code} value={s.code}>{s.label}</option>)}
                      </select>
                      <select aria-label="Result" value={attemptResult} onChange={e => setAttemptResult(e.target.value as TraceAttempt['result'])} className={FIELD}>
                        <option value="found">Found</option>
                        <option value="partial">Partial</option>
                        <option value="not_found">Not found</option>
                        <option value="restricted">Restricted access</option>
                      </select>
                    </div>
                    <input aria-label="Query" value={attemptQuery} onChange={e => setAttemptQuery(e.target.value)} placeholder="What was queried (CNIC, phone or name)" className={`${FIELD} w-full`} />
                    <textarea aria-label="Findings" value={attemptData} onChange={e => setAttemptData(e.target.value)} rows={2} placeholder="What was found" className={`${FIELD} w-full resize-none`} />
                    <div className="flex items-center gap-2">
                      <input aria-label="Cost in PKR" type="number" value={attemptCost} onChange={e => setAttemptCost(e.target.value)} placeholder="Cost (PKR, optional)" className={`${FIELD} w-40 font-mono`} />
                      <HeaderButton primary onClick={handleAddAttempt} disabled={!attemptQuery} className="!h-8 disabled:opacity-40">Save attempt</HeaderButton>
                      <HeaderButton onClick={() => setShowAddAttempt(false)} className="!h-8">Cancel</HeaderButton>
                    </div>
                  </div>
                )}
                {selectedAttempts.length === 0 ? (
                  <p className={EMPTY_TEXT}>No trace attempts logged.</p>
                ) : (
                  <div className="max-h-[300px] divide-y divide-[var(--color-border)] overflow-y-auto">
                    {selectedAttempts.map(a => (
                      <div key={a.id} className="px-3 py-2 text-[12px]">
                        <div className="flex items-center justify-between">
                          <p className="font-medium text-text-primary">{a.source} · <span className={`rounded-sm px-1 ${RESULT_TONE[a.result]}`}>{a.result.replace('_', ' ')}</span></p>
                          <span className="font-mono text-text-tertiary">{formatDate(a.timestamp)}</span>
                        </div>
                        <p className="text-text-tertiary">Query: {a.query}</p>
                        {a.data && <p className="mt-0.5 text-text-primary">{a.data}</p>}
                        <p className="mt-0.5 text-text-tertiary">By {a.officerName}{a.cost ? <> · Cost <span className="font-mono text-text-primary">PKR {a.cost}</span></> : null}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default PakistanSkipTracing;
