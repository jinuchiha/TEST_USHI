import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency } from '../../utils';
import { communicationApi } from '../../src/api';
import type { BulkSendResult } from '../../src/api/communication.api';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import PageHeader from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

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
  sent: 'text-[var(--color-success)]',
  blocked: 'text-[var(--color-warning)]',
  failed: 'text-[var(--color-danger)]',
};

const CHANNEL_BUTTON: Record<Channel, string> = { sms: 'SMS', whatsapp: 'WhatsApp', email: 'Email' };
const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS = 'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const TH_CLASS = 'px-4 py-2.5 text-left text-[12px] font-medium text-text-tertiary';
const BUTTON_CLASS = 'h-8 rounded-md border border-[var(--color-border-strong)] px-3 text-[12px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)]';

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
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Bulk messages"
        meta="Send one template by SMS, WhatsApp or email. Contact hours, the daily limit and Do-Not-Contact are checked per case before anything goes out."
      />

      {!canBulkSend && (
        <p role="note" className={`${PANEL_CLASS} p-3 text-[13px] text-text-secondary`}>
          Bulk sending is limited to managers. Send individual messages from a case&apos;s Messages tab.
        </p>
      )}

      <div className={KPI_GRID_CLASS}>
        <KpiCell label="Match filters" value={stats.filtered} />
        <KpiCell label="Selected" value={stats.selected} />
        <KpiCell label="Eligible on this channel" value={eligibleIds.length} />
        <KpiCell label="With phone" value={stats.withPhone} />
        <KpiCell label="With email" value={stats.withEmail} />
      </div>

      {/* Channel selector */}
      <div className="flex items-center gap-2">
        {(['sms', 'whatsapp', 'email'] as Channel[]).map(ch => (
          <button
            key={ch}
            type="button"
            aria-pressed={channel === ch}
            onClick={() => { setChannel(ch); setSelectedTemplateName(TEMPLATES.find(t => t.channel === ch)?.name || ''); }}
            className={`h-9 rounded-md border px-4 text-[13px] font-medium ${channel === ch ? 'border-[var(--color-accent)] text-[var(--color-accent)]' : 'border-[var(--color-border-strong)] text-text-secondary hover:bg-[var(--color-bg-tertiary)]'}`}
          >
            {CHANNEL_BUTTON[ch]}
          </button>
        ))}
      </div>

      {/* Template selector + preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`${PANEL_CLASS} p-4 space-y-3`}>
          <h3 className="text-[13px] font-semibold text-text-primary">Template</h3>
          <div className="space-y-1.5 max-h-[200px] overflow-y-auto">
            {channelTemplates.map(t => (
              <button
                key={t.name}
                type="button"
                onClick={() => setSelectedTemplateName(t.name)}
                className={`w-full text-left p-2.5 rounded-md border text-[13px] ${selectedTemplateName === t.name ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]' : 'border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)]'}`}
              >
                <p className="font-medium text-text-primary">{t.name}</p>
                <div className="flex items-center gap-2 mt-1 text-[12px] text-text-tertiary">
                  <span>{t.tone}</span>
                  <span>{t.language}</span>
                  {t.channel !== 'email' && !isBulkReady(t) && <span className="text-[var(--color-warning)]">preview only — per-case amounts</span>}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className={`${PANEL_CLASS} p-4 space-y-3`}>
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-text-primary">Preview</h3>
            <select aria-label="Preview case" value={previewCaseId || filtered[0]?.id || ''} onChange={e => setPreviewCaseId(e.target.value)} className={`${FIELD_CLASS} max-w-[180px] py-1`}>
              {filtered.slice(0, 30).map(c => <option key={c.id} value={c.id}>{c.debtor.name}</option>)}
            </select>
          </div>
          {selectedTemplate && previewCase ? (
            <div className="p-3 rounded-md bg-[var(--color-bg-tertiary)] text-[13px] text-text-primary whitespace-pre-line max-h-[200px] overflow-y-auto">
              {renderTemplate(selectedTemplate, previewCase, currentUser.name)}
            </div>
          ) : (
            <p className="text-[13px] text-text-tertiary">No preview available.</p>
          )}
          {selectedTemplate && channel !== 'email' && !templateReady && (
            <p className="text-[12px] text-[var(--color-warning)]">
              This template needs per-case settlement amounts, which bulk send cannot fill. Send it from the case page instead.
            </p>
          )}
        </div>
      </div>

      {/* Filters + recipients */}
      <div className={`${PANEL_CLASS} p-4 space-y-3`}>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-[13px] font-semibold text-text-primary">
            Recipients <span className="font-normal text-text-tertiary">· <span className="font-mono">{filtered.length}</span> match filters, <span className="font-mono">{stats.selected}</span> selected</span>
          </h3>
          <div className="flex gap-2">
            <button type="button" onClick={selectAll} className={BUTTON_CLASS}>Select all</button>
            <button type="button" onClick={clearSelection} className={BUTTON_CLASS}>Clear</button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select aria-label="Bank" value={filterBank} onChange={e => setFilterBank(e.target.value)} className={FIELD_CLASS}>
            <option value="all">All banks</option>
            {banks.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <select aria-label="Status" value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className={FIELD_CLASS}>
            <option value="all">All statuses</option>
            <option value="CB">CB</option>
            <option value="UNDER NEGO">UNDER NEGO</option>
            <option value="PTP">PTP</option>
            <option value="Dispute">Dispute</option>
            <option value="WIP">WIP</option>
          </select>
          <select aria-label="Case age" value={filterDpdMin} onChange={e => setFilterDpdMin(Number(e.target.value))} className={FIELD_CLASS}>
            <option value={0}>Any case age</option>
            <option value={30}>In CRM 30+ days</option>
            <option value={60}>In CRM 60+ days</option>
            <option value={90}>In CRM 90+ days</option>
            <option value={180}>In CRM 180+ days</option>
            <option value={365}>In CRM 1+ year</option>
          </select>
        </div>

        <div className="overflow-x-auto max-h-[300px] overflow-y-auto rounded-md border border-[var(--color-border)]">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-[var(--color-bg-tertiary)] z-10">
              <tr>
                <th className={`${TH_CLASS} w-8`}>
                  <input type="checkbox"
                    aria-label="Select all matching cases"
                    checked={filtered.length > 0 && filtered.every(c => selectedIds.has(c.id))}
                    onChange={(e) => e.target.checked ? selectAll() : clearSelection()}
                  />
                </th>
                <th className={TH_CLASS}>Debtor</th>
                <th className={TH_CLASS}>Bank</th>
                <th className={TH_CLASS}>Status</th>
                <th className={`${TH_CLASS} text-right`}>Balance</th>
                <th className={TH_CLASS}>Contact</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, MAX_BULK).map(c => {
                const canReach = isReachable(c);
                return (
                  <tr key={c.id} className={`border-t border-[var(--color-border)] ${!canReach ? 'opacity-60' : ''}`}>
                    <td className="py-2 px-4">
                      <input type="checkbox" aria-label={`Select ${c.debtor.name}`} checked={selectedIds.has(c.id)} onChange={() => toggleSelect(c.id)} disabled={!canReach} />
                    </td>
                    <td className="py-2 px-4">
                      <p className="font-medium text-text-primary">{c.debtor.name}{c.debtor.isDnc && <span className="ml-2 text-[12px] font-medium text-[var(--color-danger)]">Do not contact</span>}</p>
                      <p className="text-[12px] font-mono text-text-tertiary">{c.loan.accountNumber}</p>
                    </td>
                    <td className="py-2 px-4 text-text-secondary">{c.loan.bank}</td>
                    <td className="py-2 px-4 text-text-secondary">{c.crmStatus}</td>
                    <td className="py-2 px-4 text-right font-mono text-text-primary">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</td>
                    <td className="py-2 px-4">
                      {canReach
                        ? <span className="text-text-secondary">{channel === 'email' ? 'Email on file' : 'Phone on file'}</span>
                        : <span className="text-[var(--color-danger)]">No {channel === 'email' ? 'email' : 'phone'}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 && <p className="text-center text-[13px] text-text-tertiary py-6">No cases match these filters.</p>}
          {filtered.length > MAX_BULK && <p className="text-center text-[12px] text-text-tertiary py-2">Showing {MAX_BULK} of {filtered.length}</p>}
        </div>

        {tooMany && <p className="text-[12px] text-[var(--color-warning)]">Select at most {MAX_BULK} recipients per send.</p>}
        <button
          type="button"
          onClick={handleSend}
          disabled={sendDisabled}
          className="h-10 w-full rounded-md bg-[var(--color-action)] text-[13px] font-medium text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isSending
            ? `Sending to ${eligibleIds.length} recipient${eligibleIds.length !== 1 ? 's' : ''}…`
            : `Send via ${CHANNEL_LABEL[channel]} to ${eligibleIds.length} eligible recipient${eligibleIds.length !== 1 ? 's' : ''}`}
        </button>
      </div>

      {/* Results of the last run (from the server, per case) */}
      {lastRun && (
        <div className={PANEL_CLASS} aria-label="Send results">
          <div className="p-3 border-b border-[var(--color-border)] flex flex-wrap items-center gap-3">
            <h3 className="text-[13px] font-semibold text-text-primary">Last send — {lastRun.templateName} ({CHANNEL_LABEL[lastRun.channel]})</h3>
            {counts && lastRun.results.length > 0 && (
              <p className="text-[12px] font-mono text-text-secondary">
                <span className="text-[var(--color-success)]">{counts.sent} sent</span> ·{' '}
                <span className="text-[var(--color-warning)]">{counts.blocked} blocked</span> ·{' '}
                <span className="text-[var(--color-danger)]">{counts.failed} failed</span>
              </p>
            )}
          </div>
          {lastRun.error && <p role="alert" className="p-3 text-[13px] font-medium text-[var(--color-danger)]">{lastRun.error}</p>}
          {lastRun.results.length > 0 && (
            <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="bg-[var(--color-bg-tertiary)]">
                    <th className={TH_CLASS}>Debtor</th>
                    <th className={TH_CLASS}>Result</th>
                    <th className={TH_CLASS}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {lastRun.results.map(r => (
                    <tr key={r.caseId} className="border-t border-[var(--color-border)]">
                      <td className="py-2 px-4 text-text-primary">{caseById.get(r.caseId)?.debtor.name ?? r.caseId}</td>
                      <td className="py-2 px-4"><span className={`text-[12px] font-medium ${RESULT_STYLE[r.status]}`}>{r.status}</span></td>
                      <td className="py-2 px-4 text-text-secondary">{r.reason ?? '—'}</td>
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
