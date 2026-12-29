import React, { useState, useMemo } from 'react';
import { EnrichedCase, User } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { useFeedback } from '../../src/contexts/FeedbackContext';

// ── Types ────────────────────────────────────────────────────────────────────
type Disposition = 'Answered' | 'Busy' | 'No Answer' | 'Voicemail' | 'Wrong Number' | 'Disconnected' | 'Call Back' | 'Refused' | 'Promise to Pay';
type CallOutcome = 'Positive' | 'Neutral' | 'Negative';

interface CallLog {
  id: string;
  caseId: string;
  officerId: string;
  officerName: string;
  disposition: Disposition;
  outcome: CallOutcome;
  duration: number; // seconds
  phoneUsed: string;
  notes: string;
  timestamp: string;
  followUpDate?: string;
  promisedAmount?: number;
}

interface CallDispositionLoggerProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

// ── Storage ──────────────────────────────────────────────────────────────────
const STORAGE_KEY = 'rv_call_logs';
const load = (): CallLog[] => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } };
const save = (d: CallLog[]): boolean => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); return true; } catch { return false; } };

const DISPOSITIONS: { value: Disposition; outcome: CallOutcome }[] = [
  { value: 'Answered', outcome: 'Positive' },
  { value: 'Promise to Pay', outcome: 'Positive' },
  { value: 'Call Back', outcome: 'Neutral' },
  { value: 'Busy', outcome: 'Neutral' },
  { value: 'No Answer', outcome: 'Negative' },
  { value: 'Voicemail', outcome: 'Neutral' },
  { value: 'Wrong Number', outcome: 'Negative' },
  { value: 'Disconnected', outcome: 'Negative' },
  { value: 'Refused', outcome: 'Negative' },
];

const FIELD = 'w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const LABEL = 'mb-1 block text-[12px] text-text-tertiary';
const PANEL = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';

// ── Component ────────────────────────────────────────────────────────────────
const CallDispositionLogger: React.FC<CallDispositionLoggerProps> = ({ cases, currentUser, onSelectCase }) => {
  const { showToast } = useFeedback();
  const [callLogs, setCallLogs] = useState<CallLog[]>(load);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [selectedDisposition, setSelectedDisposition] = useState<Disposition | null>(null);
  const [callDuration, setCallDuration] = useState('');
  const [phoneUsed, setPhoneUsed] = useState('Primary');
  const [callNotes, setCallNotes] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [promisedAmount, setPromisedAmount] = useState('');

  // Filter
  const [filterDate, setFilterDate] = useState(new Date().toISOString().split('T')[0]);

  const myCases = useMemo(() => cases.filter(c => c.assignedOfficerId === currentUser.id), [cases, currentUser.id]);
  const selectedCase = useMemo(() => cases.find(c => c.id === selectedCaseId), [cases, selectedCaseId]);

  const todayLogs = useMemo(() => {
    return callLogs.filter(l => l.officerId === currentUser.id && l.timestamp.startsWith(filterDate)).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [callLogs, currentUser.id, filterDate]);

  const stats = useMemo(() => {
    const today = callLogs.filter(l => l.officerId === currentUser.id && l.timestamp.startsWith(filterDate));
    return {
      totalCalls: today.length,
      answered: today.filter(l => l.disposition === 'Answered').length,
      ptp: today.filter(l => l.disposition === 'Promise to Pay').length,
      noAnswer: today.filter(l => l.disposition === 'No Answer').length,
      refused: today.filter(l => l.disposition === 'Refused').length,
      avgDuration: today.length > 0 ? Math.round(today.reduce((s, l) => s + l.duration, 0) / today.length) : 0,
      contactRate: today.length > 0 ? Math.round((today.filter(l => ['Answered', 'Promise to Pay', 'Call Back', 'Refused'].includes(l.disposition)).length / today.length) * 100) : 0,
    };
  }, [callLogs, currentUser.id, filterDate]);

  const handleLog = () => {
    if (!selectedCaseId || !selectedDisposition || !callDuration) return;
    const disp = DISPOSITIONS.find(d => d.value === selectedDisposition)!;
    const newLog: CallLog = {
      id: `call-${Date.now()}`,
      caseId: selectedCaseId,
      officerId: currentUser.id,
      officerName: currentUser.name,
      disposition: selectedDisposition,
      outcome: disp.outcome,
      duration: parseInt(callDuration) || 0,
      phoneUsed,
      notes: callNotes,
      timestamp: new Date().toISOString(),
      followUpDate: followUpDate || undefined,
      promisedAmount: promisedAmount ? parseFloat(promisedAmount) : undefined,
    };
    const updated = [newLog, ...callLogs];
    setCallLogs(updated);
    if (!save(updated)) showToast('Could not save the call log. Browser storage is full or unavailable.', 'error');
    // Reset
    setSelectedCaseId(''); setSelectedDisposition(null); setCallDuration(''); setCallNotes(''); setFollowUpDate(''); setPromisedAmount('');
  };

  const hasCalls = stats.totalCalls > 0;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Interactions"
        title="Call log"
        meta={
          <>
            <p>Your own record of call outcomes for the selected day. Logging here does not change the case status.</p>
            <p className="mt-1 text-[12px] text-[var(--color-warning)]">
              Saved in this browser only. Not shared with your team and lost if browser data is cleared.
            </p>
          </>
        }
        actions={<input type="date" aria-label="Day" value={filterDate} onChange={e => setFilterDate(e.target.value)} className={`${FIELD} !w-auto font-mono`} />}
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7`}>
          <KpiCell label="Total calls" value={stats.totalCalls} />
          <KpiCell label="Answered" value={stats.answered} />
          <KpiCell label="Promise to pay" value={stats.ptp} />
          <KpiCell label="No answer" value={stats.noAnswer} />
          <KpiCell label="Refused" value={stats.refused} />
          <KpiCell label="Average duration" value={hasCalls ? `${stats.avgDuration}s` : '—'} />
          <KpiCell label="Contact rate" value={hasCalls ? `${stats.contactRate}%` : '—'} />
        </div>
      </PageHeader>

      <div className="grid grid-cols-1 gap-5 pt-5 lg:grid-cols-3">
        <div className={`${PANEL} space-y-3 p-4`}>
          <h2 className="text-[13px] font-semibold text-text-primary">Log a call</h2>

          <div>
            <label htmlFor="call-case" className={LABEL}>Case</label>
            <select id="call-case" value={selectedCaseId} onChange={e => setSelectedCaseId(e.target.value)} className={FIELD}>
              <option value="">Select case</option>
              {myCases.slice(0, 50).map(c => <option key={c.id} value={c.id}>{c.debtor.name} · {c.loan.accountNumber}</option>)}
            </select>
            {myCases.length > 50 && (
              <p className="mt-1 text-[12px] text-text-tertiary">Showing the first 50 of {myCases.length} assigned cases.</p>
            )}
          </div>

          {selectedCase && (
            <div className="rounded-md bg-[var(--color-bg-tertiary)] px-3 py-2 text-[12px]">
              <p className="font-medium text-text-primary">{selectedCase.debtor.name}</p>
              <p className="text-text-secondary">{selectedCase.loan.bank} · <span className="font-mono text-text-primary">{formatCurrency(selectedCase.loan.currentBalance, selectedCase.loan.currency)}</span></p>
              <p className="font-mono text-text-tertiary">{selectedCase.debtor.phones?.[0] || 'No phone on file'}</p>
            </div>
          )}

          <div>
            <p className={LABEL}>Disposition</p>
            <div className="grid grid-cols-3 gap-1.5">
              {DISPOSITIONS.map(d => (
                <button
                  key={d.value}
                  type="button"
                  aria-pressed={selectedDisposition === d.value}
                  onClick={() => setSelectedDisposition(d.value)}
                  className={`rounded-md border px-2 py-2 text-[12px] leading-tight ${selectedDisposition === d.value ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary' : 'border-[var(--color-border)] text-text-secondary hover:bg-[var(--color-bg-tertiary)]'}`}
                >
                  {d.value}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="call-duration" className={LABEL}>Duration (seconds)</label>
              <input id="call-duration" type="number" value={callDuration} onChange={e => setCallDuration(e.target.value)} className={`${FIELD} font-mono`} />
            </div>
            <div>
              <label htmlFor="call-phone" className={LABEL}>Phone used</label>
              <select id="call-phone" value={phoneUsed} onChange={e => setPhoneUsed(e.target.value)} className={FIELD}>
                {['Primary', 'Secondary', 'Work', 'Employer', 'Reference'].map(p => <option key={p}>{p}</option>)}
              </select>
            </div>
          </div>

          {selectedDisposition === 'Promise to Pay' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="call-promised" className={LABEL}>Promised amount</label>
                <input id="call-promised" type="number" value={promisedAmount} onChange={e => setPromisedAmount(e.target.value)} className={`${FIELD} font-mono`} />
              </div>
              <div>
                <label htmlFor="call-followup" className={LABEL}>Follow-up date</label>
                <input id="call-followup" type="date" value={followUpDate} onChange={e => setFollowUpDate(e.target.value)} className={`${FIELD} font-mono`} />
              </div>
            </div>
          )}

          {(selectedDisposition === 'Call Back' || selectedDisposition === 'Busy') && (
            <div>
              <label htmlFor="call-followup" className={LABEL}>Follow-up date</label>
              <input id="call-followup" type="date" value={followUpDate} onChange={e => setFollowUpDate(e.target.value)} className={`${FIELD} font-mono`} />
            </div>
          )}

          <div>
            <label htmlFor="call-notes" className={LABEL}>Notes</label>
            <textarea id="call-notes" value={callNotes} onChange={e => setCallNotes(e.target.value)} rows={2} className={`${FIELD} resize-none`} />
          </div>

          <HeaderButton primary onClick={handleLog} disabled={!selectedCaseId || !selectedDisposition || !callDuration} className="w-full justify-center">
            Log call
          </HeaderButton>
        </div>

        <div className={`${PANEL} overflow-hidden lg:col-span-2`}>
          <h2 className="border-b border-[var(--color-border)] px-4 py-2.5 text-[13px] font-semibold text-text-primary">
            Calls on {new Date(filterDate).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          <div className="max-h-[65vh] overflow-y-auto">
            {todayLogs.length === 0 ? (
              <p className="p-8 text-center text-[13px] text-text-tertiary">No calls logged for this day.</p>
            ) : (
              <div className="divide-y divide-[var(--color-border)]">
                {todayLogs.map(log => {
                  const caseInfo = cases.find(c => c.id === log.caseId);
                  return (
                    <div key={log.id} className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {caseInfo ? (
                          <button type="button" onClick={() => onSelectCase(log.caseId)} className="text-[13.5px] font-medium text-text-primary hover:underline">{caseInfo.debtor.name}</button>
                        ) : <span className="text-[13.5px] text-text-secondary">Case not in your list</span>}
                        <span className="rounded-sm border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary">
                          {log.disposition}
                        </span>
                        <span className="ml-auto font-mono text-[11px] text-text-tertiary">
                          {log.duration}s · {new Date(log.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-text-tertiary">{log.phoneUsed} phone</p>
                      {log.notes && <p className="mt-0.5 text-[13px] text-text-secondary">{log.notes}</p>}
                      {log.promisedAmount && (
                        <p className="mt-0.5 text-[12px] text-text-secondary">
                          Promised <span className="font-mono text-text-primary">{caseInfo ? formatCurrency(log.promisedAmount, caseInfo.loan.currency) : log.promisedAmount.toLocaleString()}</span>
                          {log.followUpDate && <> by <span className="font-mono">{log.followUpDate}</span></>}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CallDispositionLogger;
