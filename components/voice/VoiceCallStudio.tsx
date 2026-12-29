import React, { useState, useRef, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency } from '../../utils';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ── Types ────────────────────────────────────────────────────────────────────
type Sentiment = 'positive' | 'neutral' | 'negative' | 'hostile';
type CallOutcome = 'answered' | 'voicemail' | 'no_answer' | 'busy' | 'switched_off' | 'wrong_number' | 'refused';

interface CallRecord {
  id: string;
  caseId: string;
  officerId: string;
  officerName: string;
  timestamp: string;
  duration: number;       // seconds
  audioDataUrl?: string;  // base64 audio (recorded or uploaded)
  audioFormat?: string;
  transcript: string;
  outcome: CallOutcome;
  sentiment: Sentiment;
  keywords: string[];      // detected
  summary: string;         // built from matched keywords
  ptpAmount?: number;
  ptpDate?: string;
  flags: string[];         // detected red flags
}

const STORAGE_KEY = 'rv_call_records';
const load = (): CallRecord[] => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } };
/** Returns false when the browser refused the write (usually the storage quota, since audio is stored inline). */
const save = (d: CallRecord[]): boolean => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); return true; } catch { return false; }
};
const genId = () => `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

// ── Keyword matching over the typed transcript (deterministic, English+Urdu mix) ──
// This is plain substring matching against the word lists below. It is not AI, and it never
// reads the audio: only the text in the transcript box is checked.
const POSITIVE_WORDS = ['agreed', 'pay', 'paying', 'transfer', 'tomorrow', 'kal', 'aaj', 'today', 'haan', 'yes', 'theek', 'ok', 'sahi', 'commit', 'promise', 'will pay', 'can pay', 'sure', 'definitely', 'inshallah'];
const NEGATIVE_WORDS = ['no', 'nahi', 'not', 'cannot', 'dispute', 'fraud', 'wrong', 'mistake', 'galat', 'refuse', 'mana', 'difficult', 'mushkil', 'problem', 'unable'];
const HOSTILE_WORDS = ['shut up', 'don\'t call', 'mat karo', 'bahar', 'block', 'harassment', 'fuck', 'damn', 'idiot', 'gaali', 'illegal', 'sue', 'lawyer', 'court', 'kar lo'];
const PTP_WORDS = ['promise', 'will pay', 'paying tomorrow', 'kal pay', 'aaj transfer', 'next week', 'aglay hafte', 'commitment', 'pakka'];
const SETTLEMENT_WORDS = ['settle', 'discount', 'reduce', 'kam karo', 'less', 'half', 'adha', 'one-time', 'lump sum', 'final'];
const HARDSHIP_WORDS = ['lost job', 'naukri chali', 'sick', 'beemar', 'illness', 'death', 'inteqal', 'unemployed', 'hardship', 'mushkil', 'bachay', 'family'];
const FRAUD_WORDS = ['identity', 'cyber', 'stolen', 'fraud', 'fake', 'jaali', 'never used', 'kabhi nahi', 'fir'];
const REFUSAL_WORDS = ['won\'t pay', 'will not pay', 'nahi dunga', 'pay nahi karunga', 'refuse', 'mana', 'inkar'];

function analyze(transcript: string): { sentiment: Sentiment; keywords: string[]; flags: string[]; summary: string; suggestedOutcome: CallOutcome; ptp: { amount?: number; date?: string } } {
  const text = transcript.toLowerCase();
  const matchCount = (words: string[]) => words.filter(w => text.includes(w)).length;

  const pos = matchCount(POSITIVE_WORDS);
  const neg = matchCount(NEGATIVE_WORDS);
  const hostile = matchCount(HOSTILE_WORDS);

  let sentiment: Sentiment;
  if (hostile >= 1) sentiment = 'hostile';
  else if (neg > pos + 1) sentiment = 'negative';
  else if (pos > neg) sentiment = 'positive';
  else sentiment = 'neutral';

  const keywords: string[] = [];
  if (matchCount(PTP_WORDS) >= 1) keywords.push('PTP signal');
  if (matchCount(SETTLEMENT_WORDS) >= 1) keywords.push('settlement requested');
  if (matchCount(HARDSHIP_WORDS) >= 1) keywords.push('hardship claim');
  if (matchCount(FRAUD_WORDS) >= 1) keywords.push('fraud claim');
  if (matchCount(REFUSAL_WORDS) >= 1) keywords.push('refusal');

  const flags: string[] = [];
  if (hostile >= 2) flags.push('Two or more hostile keywords matched. Consider escalating to a manager.');
  if (matchCount(FRAUD_WORDS) >= 1) flags.push('Fraud or identity keyword matched. Verify the claim.');
  if (matchCount(REFUSAL_WORDS) >= 1) flags.push('Refusal keyword matched.');
  if (text.includes('out of country') || text.includes('mulk se bahar') || text.includes('saudi') || text.includes('dubai')) flags.push('Out-of-country keyword matched.');

  // PTP extraction (simple regex for currency + date)
  const ptp: { amount?: number; date?: string } = {};
  const amountMatch = transcript.match(/(?:aed|sar|kwd|bhd|qar|omr|pkr|rs)[\s]*([\d,]+)/i);
  if (amountMatch) ptp.amount = parseInt(amountMatch[1].replace(/,/g, ''));
  const dateKeywords = ['tomorrow', 'kal', 'next week', 'aglay hafte', 'this week', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  for (const k of dateKeywords) if (text.includes(k)) { ptp.date = k; break; }

  // Outcome suggestion
  let suggestedOutcome: CallOutcome = 'answered';
  if (text.includes('voicemail') || text.includes('voice mail')) suggestedOutcome = 'voicemail';
  else if (text.includes('busy') || text.includes('engaged')) suggestedOutcome = 'busy';
  else if (text.includes('switched off') || text.includes('off') || text.includes('not reachable')) suggestedOutcome = 'switched_off';
  else if (text.includes('wrong number') || text.includes('galat number')) suggestedOutcome = 'wrong_number';
  else if (matchCount(REFUSAL_WORDS) >= 1) suggestedOutcome = 'refused';
  else if (text.length === 0) suggestedOutcome = 'no_answer';

  // Summary assembled from the matched keyword groups
  const summaryParts: string[] = [];
  if (sentiment === 'positive') summaryParts.push('Positive keywords matched.');
  else if (sentiment === 'negative') summaryParts.push('Negative keywords matched.');
  else if (sentiment === 'hostile') summaryParts.push('Hostile keywords matched.');
  if (keywords.includes('PTP signal')) summaryParts.push('Promise-to-pay keyword matched' + (ptp.amount ? ` (${ptp.amount})` : '') + (ptp.date ? ` for ${ptp.date}` : '') + '.');
  if (keywords.includes('settlement requested')) summaryParts.push('Settlement keyword matched.');
  if (keywords.includes('hardship claim')) summaryParts.push('Hardship keyword matched. Verify documentation.');
  if (keywords.includes('fraud claim')) summaryParts.push('Fraud or identity keyword matched.');
  if (keywords.includes('refusal')) summaryParts.push('Refusal keyword matched.');
  if (summaryParts.length === 0) summaryParts.push('No keywords matched.');

  return { sentiment, keywords, flags, summary: summaryParts.join(' '), suggestedOutcome, ptp };
}

const BROWSER_ONLY_NOTE = 'Saved in this browser only. Not shared with your team and lost if browser data is cleared.';
const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const LABEL_CLASS = 'mb-1 block text-[12px] font-medium text-text-secondary';

const OUTCOME_LABEL: Record<CallOutcome, string> = {
  answered: 'Answered',
  voicemail: 'Voicemail',
  no_answer: 'No answer',
  busy: 'Busy',
  switched_off: 'Switched off',
  wrong_number: 'Wrong number',
  refused: 'Refused',
};
const SENTIMENT_LABEL: Record<Sentiment, string> = { positive: 'Positive', neutral: 'Neutral', negative: 'Negative', hostile: 'Hostile' };
const SENTIMENT_CLASS: Record<Sentiment, string> = {
  positive: 'text-text-primary',
  neutral: 'text-text-secondary',
  negative: 'text-[var(--color-warning)]',
  hostile: 'text-[var(--color-danger)]',
};

/** Records saved before the restyle carry emoji in their flags and summaries; strip them on display. */
const plainText = (value: string): string => value.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\u{FE0F}/gu, '').replace(/—/g, '-').trim();

// ── Component ────────────────────────────────────────────────────────────────
interface VoiceCallStudioProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

const VoiceCallStudio: React.FC<VoiceCallStudioProps> = ({ cases, currentUser, onSelectCase }) => {
  const [records, setRecords] = useState<CallRecord[]>(load);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const { showToast, confirm } = useFeedback();
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);

  // Recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Form
  const [transcript, setTranscript] = useState('');
  const [outcome, setOutcome] = useState<CallOutcome>('answered');
  const [audioDataUrl, setAudioDataUrl] = useState<string | undefined>();
  const [audioFormat, setAudioFormat] = useState<string | undefined>();
  const [duration, setDuration] = useState(0);
  const [search, setSearch] = useState('');
  const [filterCaseId, setFilterCaseId] = useState<string>('all');

  // Live transcription (browser SpeechRecognition where available)
  const [liveTranscriptOn, setLiveTranscriptOn] = useState(false);
  const recognitionRef = useRef<any>(null);

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const myRecords = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? records.filter(r => r.officerId === currentUser.id)
      : records;
  }, [records, currentUser]);

  const filteredRecords = useMemo(() => {
    return myRecords.filter(r => {
      if (filterCaseId !== 'all' && r.caseId !== filterCaseId) return false;
      if (search) {
        const q = search.toLowerCase();
        const c = cases.find(x => x.id === r.caseId);
        if (!r.transcript.toLowerCase().includes(q) &&
            !c?.debtor.name.toLowerCase().includes(q)) return false;
      }
      return true;
    }).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [myRecords, filterCaseId, search, cases]);

  const analysis = useMemo(() => transcript ? analyze(transcript) : null, [transcript]);

  // ── Audio recording (MediaRecorder API) ──────────────────────────────────
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = e => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          setAudioDataUrl(reader.result as string);
          setAudioFormat('audio/webm');
        };
        reader.readAsDataURL(blob);
        stream.getTracks().forEach(t => t.stop());
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = window.setInterval(() => setRecordingTime(t => t + 1), 1000);
    } catch {
      showToast('Microphone access was denied or is unavailable. Upload an audio file instead.', 'error');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setDuration(recordingTime);
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    }
  };

  // ── Live transcription (browser SpeechRecognition) ──────────────────────
  const toggleLiveTranscript = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Live transcription is not supported in this browser. Use Chrome or Edge.', 'error');
      return;
    }
    if (liveTranscriptOn) {
      recognitionRef.current?.stop();
      setLiveTranscriptOn(false);
      return;
    }
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-PK';
    rec.onresult = (e: any) => {
      let final = '';
      try {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i];
          if (result?.isFinal && result[0]?.transcript) {
            final += result[0].transcript + ' ';
          }
        }
      } catch {}
      if (final) setTranscript(t => t + final);
    };
    rec.onerror = () => setLiveTranscriptOn(false);
    rec.start();
    recognitionRef.current = rec;
    setLiveTranscriptOn(true);
  };

  // ── Audio file upload ───────────────────────────────────────────────────
  const handleAudioUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setAudioDataUrl(reader.result as string);
      setAudioFormat(f.type);
    };
    reader.readAsDataURL(f);
  };

  const saveCall = () => {
    if (!selectedCaseId || !transcript.trim()) { showToast('Pick a case and enter or record a transcript first.', 'error'); return; }
    const a = analyze(transcript);
    const rec: CallRecord = {
      id: genId(),
      caseId: selectedCaseId,
      officerId: currentUser.id,
      officerName: currentUser.name,
      timestamp: new Date().toISOString(),
      duration,
      audioDataUrl,
      audioFormat,
      transcript,
      outcome,
      sentiment: a.sentiment,
      keywords: a.keywords,
      summary: a.summary,
      ptpAmount: a.ptp.amount,
      ptpDate: a.ptp.date,
      flags: a.flags,
    };
    const updated = [rec, ...records];
    if (!save(updated)) {
      showToast('Could not save: browser storage is full. Remove the audio or delete older call records, then try again.', 'error');
      return;
    }
    setRecords(updated);
    // Reset
    setTranscript(''); setAudioDataUrl(undefined); setDuration(0); setOutcome('answered');
    showToast('Call record saved in this browser.', 'success');
  };

  const deleteRecord = async (id: string) => {
    if (!(await confirm({ title: 'Delete this call record?', message: 'The recording and transcript are removed. This cannot be undone.', confirmText: 'Delete', isDestructive: true }))) return;
    const updated = records.filter(r => r.id !== id);
    setRecords(updated);
    save(updated);
    if (selectedRecordId === id) setSelectedRecordId(null);
  };

  const selectedRecord = records.find(r => r.id === selectedRecordId);
  const selectedCase = cases.find(c => c.id === selectedCaseId);

  const stats = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const todayCalls = myRecords.filter(r => r.timestamp.startsWith(today));
    const positive = myRecords.filter(r => r.sentiment === 'positive').length;
    const ptpDetected = myRecords.filter(r => r.keywords.includes('PTP signal')).length;
    const totalDuration = myRecords.reduce((s, r) => s + r.duration, 0);
    return {
      total: myRecords.length,
      today: todayCalls.length,
      positive,
      positiveRate: myRecords.length > 0 ? Math.round((positive / myRecords.length) * 100) : 0,
      ptpDetected,
      avgDuration: myRecords.length > 0 ? Math.round(totalDuration / myRecords.length) : 0,
      totalHours: Math.round(totalDuration / 3600 * 10) / 10,
    };
  }, [myRecords]);

  const fmtSec = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const wordCount = transcript.split(/\s+/).filter(Boolean).length;

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Call notes"
        meta="Record or attach call audio, type the transcript, and get keyword matches on the text. Matching is a fixed word list, not AI, and the audio itself is not analysed."
      />

      <p className="text-[12px] text-[var(--color-warning)]">{BROWSER_ONLY_NOTE}</p>

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`}>
        <KpiCell label="Call records" value={stats.total} />
        <KpiCell label="Today" value={stats.today} />
        <KpiCell label="Positive keyword tone" value={stats.total > 0 ? stats.positive : '—'} />
        <KpiCell label="Share positive" value={stats.total > 0 ? `${stats.positiveRate}%` : '—'} />
        <KpiCell label="PTP keyword matched" value={stats.total > 0 ? stats.ptpDetected : '—'} />
        <KpiCell label="Recorded time" value={stats.total > 0 ? `${stats.totalHours}h` : '—'} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* ── Recorder + form ───────────────────────────────────────────── */}
        <div className={`${PANEL_CLASS} space-y-4 p-4 lg:col-span-2`}>
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-text-primary">New call record</h2>
            {isRecording && (
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[var(--color-danger)]" />
                <span className="font-mono text-[12px] text-[var(--color-danger)]">Recording {fmtSec(recordingTime)}</span>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="call-case" className={LABEL_CLASS}>Case (required)</label>
            <select id="call-case" value={selectedCaseId} onChange={e => setSelectedCaseId(e.target.value)} className={`${FIELD_CLASS} w-full`}>
              <option value="">Select case</option>
              {myCases.slice(0, 200).map(c => (
                <option key={c.id} value={c.id}>{c.debtor.name} — {c.loan.accountNumber} — {c.loan.bank}</option>
              ))}
            </select>
            {selectedCase && (
              <p className="mt-1 text-[12px] text-text-tertiary">
                <span className="font-mono text-text-primary">{formatCurrency(selectedCase.loan.currentBalance, selectedCase.loan.currency)}</span> · {selectedCase.crmStatus}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isRecording ? (
              <HeaderButton onClick={startRecording}>Start recording</HeaderButton>
            ) : (
              <HeaderButton onClick={stopRecording}>Stop ({fmtSec(recordingTime)})</HeaderButton>
            )}
            <HeaderButton onClick={toggleLiveTranscript} aria-pressed={liveTranscriptOn}>
              {liveTranscriptOn ? 'Stop browser dictation' : 'Start browser dictation'}
            </HeaderButton>
            <label className="inline-flex h-9 cursor-pointer items-center rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)]">
              Attach audio file
              <input type="file" accept="audio/*" onChange={handleAudioUpload} className="hidden" />
            </label>
            {audioDataUrl && <span className="text-[12px] text-text-secondary">Audio attached</span>}
          </div>
          <p className="text-[12px] text-text-tertiary">
            Dictation uses the browser's own speech-to-text on your microphone (Chrome or Edge), which may send audio to the browser vendor.
            Recorded or attached audio is stored as is and is never transcribed.
          </p>

          {audioDataUrl && <audio controls src={audioDataUrl} className="w-full" />}

          <div>
            <label htmlFor="call-transcript" className={LABEL_CLASS}>
              Transcript{liveTranscriptOn && <span className="font-normal text-text-tertiary"> (dictation on)</span>}
            </label>
            <textarea
              id="call-transcript"
              value={transcript}
              onChange={e => setTranscript(e.target.value)}
              rows={6}
              placeholder="Type or paste what was said on the call."
              className={`${FIELD_CLASS} w-full resize-none`}
            />
            <p className="mt-1 text-[12px] text-text-tertiary"><span className="font-mono">{wordCount}</span> words</p>
          </div>

          <div>
            <label htmlFor="call-outcome" className={LABEL_CLASS}>Outcome</label>
            <select id="call-outcome" value={outcome} onChange={e => setOutcome(e.target.value as CallOutcome)} className={`${FIELD_CLASS} w-full`}>
              {(Object.keys(OUTCOME_LABEL) as CallOutcome[]).map(o => (
                <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>
              ))}
            </select>
            {analysis && (analysis.suggestedOutcome !== outcome) && (
              <button type="button" onClick={() => setOutcome(analysis.suggestedOutcome)} className="mt-1 text-[12px] text-text-secondary underline underline-offset-2 hover:text-text-primary">
                Keywords suggest: {OUTCOME_LABEL[analysis.suggestedOutcome]}
              </button>
            )}
          </div>

          {analysis && transcript.length > 20 && (
            <div className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3">
              <p className="text-[12px] text-text-tertiary">Keyword matches in the transcript</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded-sm bg-[var(--color-bg-secondary)] px-1.5 py-0.5 text-[12px] font-medium ${SENTIMENT_CLASS[analysis.sentiment]}`}>
                  Tone: {SENTIMENT_LABEL[analysis.sentiment]}
                </span>
                {analysis.keywords.map(k => (
                  <span key={k} className="rounded-sm bg-[var(--color-bg-secondary)] px-1.5 py-0.5 text-[12px] text-text-secondary">{k}</span>
                ))}
              </div>
              <p className="text-[13px] text-text-primary">{analysis.summary}</p>
              {analysis.flags.length > 0 && (
                <ul className="space-y-0.5">
                  {analysis.flags.map((f, i) => <li key={i} className="text-[12px] text-[var(--color-warning)]">{plainText(f)}</li>)}
                </ul>
              )}
              {(analysis.ptp.amount || analysis.ptp.date) && (
                <p className="text-[12px] text-text-secondary">
                  Text matched as a promise:{' '}
                  {analysis.ptp.amount ? <span className="font-mono text-text-primary">amount {analysis.ptp.amount.toLocaleString('en-US')}</span> : null}
                  {analysis.ptp.amount && analysis.ptp.date ? ', ' : ''}
                  {analysis.ptp.date ? `when: ${analysis.ptp.date}` : ''}. Not logged on the case.
                </p>
              )}
            </div>
          )}

          <HeaderButton primary onClick={saveCall} disabled={!selectedCaseId || !transcript.trim()} className="w-full justify-center">
            Save call record
          </HeaderButton>
        </div>

        {/* ── Records list ──────────────────────────────────────────────── */}
        <div className={`${PANEL_CLASS} flex max-h-[calc(100vh-220px)] flex-col overflow-hidden`}>
          <div className="space-y-2 border-b border-[var(--color-border)] p-3">
            <h2 className="text-[14px] font-semibold text-text-primary">
              Saved calls <span className="font-mono font-normal text-text-tertiary">{filteredRecords.length}</span>
            </h2>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search transcript or debtor" aria-label="Search saved calls" className={`${FIELD_CLASS} w-full`} />
            <select value={filterCaseId} onChange={e => setFilterCaseId(e.target.value)} aria-label="Filter by case" className={`${FIELD_CLASS} w-full`}>
              <option value="all">All cases</option>
              {myCases.slice(0, 100).map(c => <option key={c.id} value={c.id}>{c.debtor.name}</option>)}
            </select>
          </div>
          <div className="flex-1 divide-y divide-[var(--color-border)] overflow-y-auto">
            {filteredRecords.length === 0 ? (
              <p className="p-6 text-center text-[13px] text-text-secondary">
                {myRecords.length === 0 ? 'No call records saved in this browser.' : 'No call records match.'}
              </p>
            ) : filteredRecords.map(r => {
              const c = cases.find(x => x.id === r.caseId);
              const isSelected = selectedRecordId === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedRecordId(isSelected ? null : r.id)}
                  className={`w-full px-3 py-2.5 text-left hover:bg-[var(--color-bg-tertiary)] ${isSelected ? 'bg-[var(--color-bg-tertiary)]' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-text-primary">{c?.debtor.name || 'Case not found'}</p>
                      <p className="font-mono text-[11px] text-text-tertiary">{new Date(r.timestamp).toLocaleString()}</p>
                    </div>
                    <span className={`shrink-0 text-[12px] ${SENTIMENT_CLASS[r.sentiment]}`}>{SENTIMENT_LABEL[r.sentiment]}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[12px] text-text-secondary">{plainText(r.summary)}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {selectedRecord && (
        <div className={`${PANEL_CLASS} space-y-3 p-4`}>
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-text-primary">Call record</h2>
            <div className="flex gap-2">
              <HeaderButton onClick={() => onSelectCase(selectedRecord.caseId)}>Open case</HeaderButton>
              <HeaderButton onClick={() => deleteRecord(selectedRecord.id)} className="text-[var(--color-danger)]">Delete</HeaderButton>
            </div>
          </div>
          {selectedRecord.audioDataUrl && <audio controls src={selectedRecord.audioDataUrl} className="w-full" />}
          <p className="text-[12px] text-text-tertiary">
            <span className={`font-medium ${SENTIMENT_CLASS[selectedRecord.sentiment]}`}>Keyword tone: {SENTIMENT_LABEL[selectedRecord.sentiment]}</span>
            {' · '}{OUTCOME_LABEL[selectedRecord.outcome] || selectedRecord.outcome}
            {' · '}<span className="font-mono">{fmtSec(selectedRecord.duration)}</span>
            {' · '}{selectedRecord.officerName}
          </p>
          <p className="text-[13px] text-text-primary">{plainText(selectedRecord.summary)}</p>
          {selectedRecord.flags.length > 0 && (
            <ul className="space-y-0.5">
              {selectedRecord.flags.map((f, i) => <li key={i} className="text-[12px] text-[var(--color-warning)]">{plainText(f)}</li>)}
            </ul>
          )}
          <details>
            <summary className="cursor-pointer text-[13px] font-medium text-text-primary">Full transcript</summary>
            <p className="mt-2 max-h-[200px] overflow-y-auto whitespace-pre-line rounded-md bg-[var(--color-bg-tertiary)] p-3 text-[13px] text-text-secondary">{selectedRecord.transcript}</p>
          </details>
        </div>
      )}
    </div>
  );
};

export default VoiceCallStudio;
