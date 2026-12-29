import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { ICONS } from '../../constants';
import { formatCurrency } from '../../utils';
import { communicationApi } from '../../src/api';
import type { BulkSendResult } from '../../src/api/communication.api';
import { useFeedback } from '../../src/contexts/FeedbackContext';

// ── Types ────────────────────────────────────────────────────────────────────
type Channel = 'sms' | 'whatsapp' | 'email';
const CHANNEL_LABEL: Record<Channel, string> = { sms: 'SMS', whatsapp: 'WhatsApp', email: 'email' };
type Tone = 'reminder' | 'firm' | 'final' | 'settlement';

/** Server bulk endpoint limit (POST /api/communication/send/bulk). */
const MAX_BULK = 200;
const BULK_ROLES = new Set<string>([Role.MANAGER, Role.ADMIN, Role.CEO]);
/** Placeholders the server fills from each case. Anything else would be blocked as unfilled. */
const SERVER_VARS = new Set(['debtorName', 'accountNumber', 'balance', 'currency', 'bank', 'officerName']);

// ── Templates ────────────────────────────────────────────────────────────────
interface Template {
  name: string;
  channel: Channel;
  tone: Tone;
  body: string;
  language: 'English' | 'Urdu' | 'Mixed';
}

const TEMPLATES: Template[] = [
  {
    name: 'Soft Reminder (English)',
    channel: 'sms', tone: 'reminder', language: 'English',
    body: 'Dear {{debtorName}}, your {{bank}} A/C {{accountNumber}} has outstanding {{currency}} {{balance}}. Please contact {{officerName}} at RecoVantage to discuss.',
  },
  {
    name: 'Soft Reminder (Urdu/English mix)',
    channel: 'sms', tone: 'reminder', language: 'Mixed',
    body: 'Mohtaram {{debtorName}} sahab, aap ka {{bank}} A/C par {{currency}} {{balance}} due hai. Please {{officerName}} (RecoVantage) se rabta karein. Shukria.',
  },
  {
    name: 'Firm Reminder',
    channel: 'sms', tone: 'firm', language: 'English',
    body: '{{debtorName}}: A/C {{accountNumber}} ({{bank}}) — {{currency}} {{balance}} pending. Failure to respond within 3 days will result in escalation. Contact {{officerName}}, RecoVantage.',
  },
  {
    name: 'Final Demand',
    channel: 'sms', tone: 'final', language: 'English',
    body: 'FINAL NOTICE: {{debtorName}} - {{bank}} A/C {{accountNumber}} - {{currency}} {{balance}} outstanding. Legal action will be initiated if not settled in 7 days. Contact {{officerName}}, RecoVantage, immediately.',
  },
  {
    name: 'Settlement Offer',
    channel: 'sms', tone: 'settlement', language: 'English',
    body: '{{debtorName}}: One-time settlement available for {{bank}} A/C {{accountNumber}}. Pay {{settlementAmount}} to close (saves you {{savings}}). Valid 7 days. Contact {{officerName}}.',
  },
  {
    name: 'WhatsApp - Friendly',
    channel: 'whatsapp', tone: 'reminder', language: 'Mixed',
    body: 'Assalam-u-alaikum {{debtorName}} 👋\n\nAap ke {{bank}} account ke baare mein baat karni thi.\nOutstanding: *{{currency}} {{balance}}*\n\nKya aap aaj 5-10 minute baat kar sakte hain? Is message ka reply karein.\n\n{{officerName}}, RecoVantage 🙏',
  },
  {
    name: 'WhatsApp - Settlement',
    channel: 'whatsapp', tone: 'settlement', language: 'Mixed',
    body: '🎯 *Settlement Opportunity*\n\nHello {{debtorName}},\n{{bank}} ne aap ko ek special offer di hai:\n\n• Original: ~{{currency}} {{balance}}~\n• Settle for: *{{settlementAmount}}*\n• Saving: {{savings}}\n• Valid till: {{deadline}}\n\n_{{officerName}}, RecoVantage Recovery Team_',
  },
  {
    name: 'Email - Formal Reminder',
    channel: 'email', tone: 'firm', language: 'English',
    body: 'Subject: Outstanding Liability — {{bank}} Account {{accountNumber}}\n\nDear {{debtorName}},\n\nThis is to remind you that your {{bank}} account {{accountNumber}} has an outstanding balance of {{currency}} {{balance}}.\n\nPlease reply to this email within 5 business days to arrange settlement.\n\nRegards,\n{{officerName}}\nRecoVantage Recovery Department',
  },
];

const placeholders = (body: string) => Array.from(body.matchAll(/{{(\w+)}}/g), m => m[1]);
/** Settlement templates need per-case amounts the server does not compute, so they are preview-only in bulk. */
const isBulkReady = (t: Template) => placeholders(t.body).every(v => SERVER_VARS.has(v));

// ── Render helper (preview only; the server renders the real text per case) ─
function renderTemplate(t: Template, c: EnrichedCase, officerName: string): string {
  const vars: Record<string, string> = {
    debtorName: c.debtor.name,
    bank: c.loan.bank,
    accountNumber: c.loan.accountNumber,
    currency: c.loan.currency,
    balance: new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(c.loan.currentBalance),
    officerName: c.officer?.name || officerName,
    settlementAmount: formatCurrency(Math.round(c.loan.currentBalance * 0.6), c.loan.currency),
    savings: formatCurrency(Math.round(c.loan.currentBalance * 0.4), c.loan.currency),
    deadline: new Date(Date.now() + 7 * 86400000).toLocaleDateString(),
  };
  return Object.entries(vars).reduce((out, [k, v]) => out.split(`{{${k}}}`).join(v), t.body);
}

/** Has a contact for the channel; the server validates the number and every compliance rule. */
const reachable = (c: EnrichedCase, channel: Channel) => channel === 'email'
  ? (c.debtor.emails || []).length > 0
  : (c.debtor.phones || []).length > 0;

interface RunResult {
  channel: Channel;
  templateName: string;
  results: BulkSendResult[];
  error: string | null;
}

const RESULT_STYLE: Record<BulkSendResult['status'], string> = {
  sent: 'bg-emerald-100 text-emerald-700',
  blocked: 'bg-amber-100 text-amber-700',
  failed: 'bg-red-100 text-red-700',
};

const errorText = (err: unknown) => {
  const status = (err as { status?: number })?.status;
  const message = err instanceof Error ? err.message : 'Request failed';
  return status === 503 ? `${message}. Nothing was sent — ask an admin to configure the provider.` : message;
};

// ── Component ────────────────────────────────────────────────────────────────
interface BulkCommsProps {
  cases: EnrichedCase[];
  currentUser: User;
}

const BulkComms: React.FC<BulkCommsProps> = ({ cases, currentUser }) => {
  const [channel, setChannel] = useState<Channel>('sms');
  const [selectedTemplateName, setSelectedTemplateName] = useState(TEMPLATES[0].name);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterBank, setFilterBank] = useState<string>('all');
  const [filterDpdMin, setFilterDpdMin] = useState<number>(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewCaseId, setPreviewCaseId] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const { confirm } = useFeedback();
  const [lastRun, setLastRun] = useState<RunResult | null>(null);

  const canBulkSend = BULK_ROLES.has(currentUser.role);

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const banks = useMemo(() => Array.from(new Set(myCases.map(c => c.loan.bank))).sort(), [myCases]);

  const channelTemplates = TEMPLATES.filter(t => t.channel === channel);
  const selectedTemplate = TEMPLATES.find(t => t.name === selectedTemplateName) || channelTemplates[0];
  const templateReady = selectedTemplate ? isBulkReady(selectedTemplate) : false;

  const filtered = useMemo(() => {
    return myCases.filter(c => {
      if (filterStatus !== 'all' && c.crmStatus !== filterStatus) return false;
      if (filterBank !== 'all' && c.loan.bank !== filterBank) return false;
      const dpd = Math.floor((Date.now() - new Date(c.creationDate).getTime()) / 86400000);
      if (dpd < filterDpdMin) return false;
      return true;
    });
  }, [myCases, filterStatus, filterBank, filterDpdMin]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(filtered.map(c => c.id)));
  const clearSelection = () => setSelectedIds(new Set());

  const previewCase = cases.find(c => c.id === previewCaseId) || filtered[0];
  const caseById = useMemo(() => new Map(cases.map(c => [c.id, c])), [cases]);

  const isReachable = (c: EnrichedCase) => reachable(c, channel);

  const eligibleIds = useMemo(
    () => Array.from(selectedIds).filter(id => { const c = caseById.get(id); return c ? reachable(c, channel) : false; }),
    [selectedIds, caseById, channel],
  );

  const stats = useMemo(() => ({
    filtered: filtered.length,
    selected: selectedIds.size,
    withPhone: filtered.filter(c => (c.debtor.phones || []).length > 0).length,
    withEmail: filtered.filter(c => (c.debtor.emails || []).length > 0).length,
  }), [filtered, selectedIds]);

  const sendEmails = async (): Promise<RunResult> => {
    const results: BulkSendResult[] = [];
    for (const id of eligibleIds) {
      const c = caseById.get(id)!;
      try {
        const text = renderTemplate(selectedTemplate, c, currentUser.name);
        await communicationApi.sendEmail({ to: c.debtor.emails[0], subject: text.split('\n')[0].replace(/^Subject:\s*/, ''), body: text, caseId: id });
        results.push({ caseId: id, status: 'sent' });
      } catch (err) {
        // 503 = no email provider: stop instead of repeating the same refusal for every case.
        if ((err as { status?: number })?.status === 503) return { channel, templateName: selectedTemplate.name, results, error: errorText(err) };
        results.push({ caseId: id, status: 'failed', reason: err instanceof Error ? err.message : 'Failed' });
      }
    }
    return { channel, templateName: selectedTemplate.name, results, error: null };
  };

  const handleSend = async () => {
    if (eligibleIds.length === 0 || !selectedTemplate || !canBulkSend) return;
    const recipients = `${eligibleIds.length} ${eligibleIds.length === 1 ? 'recipient' : 'recipients'}`;
    const isConfirmed = await confirm({
      title: `Send "${selectedTemplate.name}" to ${recipients}?`,
      message: `Goes out by ${CHANNEL_LABEL[channel]}. Contact hours, the daily limit and Do-Not-Contact are checked per case; blocked cases are reported.`,
      confirmText: `Send to ${recipients}`,
      isDestructive: true,
    });
    if (!isConfirmed) return;
    setIsSending(true);
    setLastRun(null);
    try {
      if (channel === 'email') {
        setLastRun(await sendEmails());
      } else {
        const res = await communicationApi.sendBulk({ channel, caseIds: eligibleIds, message: selectedTemplate.body });
        setLastRun({ channel, templateName: selectedTemplate.name, results: res.data ?? [], error: null });
      }
      setSelectedIds(new Set());
    } catch (err) {
      setLastRun({ channel, templateName: selectedTemplate.name, results: [], error: errorText(err) });
    } finally {
      setIsSending(false);
    }
  };

  const tooMany = eligibleIds.length > MAX_BULK;
  const sendDisabled = isSending || !canBulkSend || eligibleIds.length === 0 || tooMany || (channel !== 'email' && !templateReady);
  const counts = lastRun
    ? { sent: lastRun.results.filter(r => r.status === 'sent').length, blocked: lastRun.results.filter(r => r.status === 'blocked').length, failed: lastRun.results.filter(r => r.status === 'failed').length }
    : null;

  return (
    <div className="space-y-6 animate-page-enter">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text-primary flex items-center gap-3">
            {ICONS.email('w-7 h-7')}
            Bulk Communication Center
          </h1>
          <p className="text-sm text-text-secondary mt-1">Mass send SMS / WhatsApp with templates — every message is compliance-checked and logged</p>
        </div>
      </div>

      {!canBulkSend && (
        <p role="note" className="panel p-3 text-xs text-text-secondary">
          Bulk sending is limited to managers. Send individual messages from a case&apos;s Messages tab.
        </p>
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
        {[
          { label: 'Filtered', value: stats.filtered, color: 'text-text-primary' },
          { label: 'Selected', value: stats.selected, color: 'text-blue-600' },
          { label: 'Eligible (this channel)', value: eligibleIds.length, color: 'text-emerald-600' },
          { label: 'With phone', value: stats.withPhone, color: 'text-emerald-600' },
          { label: 'With email', value: stats.withEmail, color: 'text-emerald-600' },
        ].map(k => (
          <div key={k.label} className="panel p-3">
            <p className="text-[10px] text-text-secondary">{k.label}</p>
            <p className={`text-lg font-bold mt-0.5 ${k.color}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Channel selector */}
      <div className="flex items-center gap-2">
        {(['sms', 'whatsapp', 'email'] as Channel[]).map(ch => (
          <button
            key={ch}
            onClick={() => { setChannel(ch); setSelectedTemplateName(TEMPLATES.find(t => t.channel === ch)?.name || ''); }}
            className={`px-4 py-2 text-sm font-semibold rounded-lg flex items-center gap-2 ${channel === ch ? 'bg-[var(--color-primary)] text-white' : 'bg-[var(--color-bg-tertiary)] text-text-secondary'}`}
          >
            {ch === 'sms' ? '📱' : ch === 'whatsapp' ? '💬' : '✉️'} {ch.toUpperCase()}
          </button>
        ))}
      </div>

      {/* Template selector + preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="panel p-4 space-y-3">
          <h3 className="text-sm font-bold">Pick Template</h3>
          <div className="space-y-1.5 max-h-[200px] overflow-y-auto">
            {channelTemplates.map(t => (
              <button
                key={t.name}
                onClick={() => setSelectedTemplateName(t.name)}
                className={`w-full text-left p-2.5 rounded-lg border text-xs ${selectedTemplateName === t.name ? 'border-[var(--color-primary)] bg-[var(--color-primary-glow)]' : 'border-[var(--color-border)] hover:bg-[var(--color-bg-muted)]'}`}
              >
                <p className="font-semibold">{t.name}</p>
                <div className="flex items-center gap-1 mt-1">
                  <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${t.tone === 'reminder' ? 'bg-blue-100 text-blue-700' : t.tone === 'firm' ? 'bg-amber-100 text-amber-700' : t.tone === 'final' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                    {t.tone}
                  </span>
                  <span className="text-[9px] text-text-tertiary">{t.language}</span>
                  {t.channel !== 'email' && !isBulkReady(t) && <span className="text-[9px] text-amber-700">preview only — per-case amounts</span>}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="panel p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">Preview</h3>
            <select value={previewCaseId || filtered[0]?.id || ''} onChange={e => setPreviewCaseId(e.target.value)} className="px-2 py-1 text-xs rounded-lg max-w-[180px]">
              {filtered.slice(0, 30).map(c => <option key={c.id} value={c.id}>{c.debtor.name}</option>)}
            </select>
          </div>
          {selectedTemplate && previewCase ? (
            <div className="p-3 rounded-lg bg-[var(--color-bg-tertiary)] text-xs whitespace-pre-line max-h-[200px] overflow-y-auto">
              {renderTemplate(selectedTemplate, previewCase, currentUser.name)}
            </div>
          ) : (
            <p className="text-xs text-text-tertiary">No preview available.</p>
          )}
          {selectedTemplate && channel !== 'email' && !templateReady && (
            <p className="text-[11px] text-amber-700">
              This template needs per-case settlement amounts, which bulk send cannot fill. Send it from the case page instead.
            </p>
          )}
        </div>
      </div>

      {/* Filters + recipients */}
      <div className="panel p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-bold">Recipients ({filtered.length} match filters, {stats.selected} selected)</h3>
          <div className="flex gap-2">
            <button onClick={selectAll} className="btn-secondary px-3 py-1.5 text-xs">Select All</button>
            <button onClick={clearSelection} className="btn-secondary px-3 py-1.5 text-xs">Clear</button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select value={filterBank} onChange={e => setFilterBank(e.target.value)} className="px-3 py-2 text-xs rounded-lg">
            <option value="all">All banks</option>
            {banks.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className="px-3 py-2 text-xs rounded-lg">
            <option value="all">All statuses</option>
            <option value="CB">CB</option>
            <option value="UNDER NEGO">UNDER NEGO</option>
            <option value="PTP">PTP</option>
            <option value="Dispute">Dispute</option>
            <option value="WIP">WIP</option>
          </select>
          <select value={filterDpdMin} onChange={e => setFilterDpdMin(Number(e.target.value))} className="px-3 py-2 text-xs rounded-lg">
            <option value={0}>All DPD</option>
            <option value={30}>DPD 30+</option>
            <option value={60}>DPD 60+</option>
            <option value={90}>DPD 90+</option>
            <option value={180}>DPD 180+</option>
            <option value={365}>1+ year</option>
          </select>
        </div>

        <div className="overflow-x-auto max-h-[300px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[var(--color-bg-tertiary)] z-10">
              <tr>
                <th className="text-left py-2 px-3 w-8">
                  <input type="checkbox"
                    checked={filtered.length > 0 && filtered.every(c => selectedIds.has(c.id))}
                    onChange={(e) => e.target.checked ? selectAll() : clearSelection()}
                  />
                </th>
                <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Debtor</th>
                <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Bank</th>
                <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Status</th>
                <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Balance</th>
                <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Channel</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, MAX_BULK).map(c => {
                const canReach = isReachable(c);
                return (
                  <tr key={c.id} className={`border-t border-[var(--color-border)] hover:bg-[var(--color-bg-muted)] ${!canReach ? 'opacity-50' : ''}`}>
                    <td className="py-2 px-3">
                      <input type="checkbox" checked={selectedIds.has(c.id)} onChange={() => toggleSelect(c.id)} disabled={!canReach} />
                    </td>
                    <td className="py-2 px-3">
                      <p className="font-semibold">{c.debtor.name}{c.debtor.isDnc && <span className="ml-1 text-[9px] font-bold text-red-600">DNC</span>}</p>
                      <p className="text-[10px] text-text-tertiary">{c.loan.accountNumber}</p>
                    </td>
                    <td className="py-2 px-3 text-text-secondary">{c.loan.bank}</td>
                    <td className="py-2 px-3 text-text-secondary">{c.crmStatus}</td>
                    <td className="py-2 px-3 font-semibold">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</td>
                    <td className="py-2 px-3">
                      {canReach ? <span className="text-emerald-600">✓ {channel}</span> : <span className="text-red-600">✗ no {channel === 'email' ? 'email' : 'phone'}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length > MAX_BULK && <p className="text-center text-[10px] text-text-tertiary py-2">Showing {MAX_BULK} of {filtered.length}</p>}
        </div>

        {tooMany && <p className="text-xs text-amber-700">Select at most {MAX_BULK} recipients per send.</p>}
        <button
          onClick={handleSend}
          disabled={sendDisabled}
          className="btn-primary w-full py-3 text-sm font-bold disabled:opacity-40"
        >
          {isSending
            ? `Sending to ${eligibleIds.length} recipient${eligibleIds.length !== 1 ? 's' : ''}…`
            : `Send via ${channel.toUpperCase()} to ${eligibleIds.length} eligible recipient${eligibleIds.length !== 1 ? 's' : ''}`}
        </button>
      </div>

      {/* Results of the last run (from the server, per case) */}
      {lastRun && (
        <div className="panel" aria-label="Send results">
          <div className="p-3 border-b border-[var(--color-border)] flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-bold">Last send — {lastRun.templateName} ({lastRun.channel.toUpperCase()})</h3>
            {counts && lastRun.results.length > 0 && (
              <p className="text-xs text-text-secondary">
                <span className="font-semibold text-emerald-700">{counts.sent} sent</span> ·{' '}
                <span className="font-semibold text-amber-700">{counts.blocked} blocked</span> ·{' '}
                <span className="font-semibold text-red-700">{counts.failed} failed</span>
              </p>
            )}
          </div>
          {lastRun.error && <p role="alert" className="p-3 text-xs font-medium text-red-700">{lastRun.error}</p>}
          {lastRun.results.length > 0 && (
            <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[var(--color-bg-tertiary)]">
                    <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Debtor</th>
                    <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Result</th>
                    <th className="text-left py-2 px-3 text-[10px] font-semibold text-text-secondary">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {lastRun.results.map(r => (
                    <tr key={r.caseId} className="border-t border-[var(--color-border)]">
                      <td className="py-2 px-3">{caseById.get(r.caseId)?.debtor.name ?? r.caseId}</td>
                      <td className="py-2 px-3"><span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${RESULT_STYLE[r.status]}`}>{r.status}</span></td>
                      <td className="py-2 px-3 text-text-secondary">{r.reason ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default BulkComms;
