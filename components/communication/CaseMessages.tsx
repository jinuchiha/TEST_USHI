import React, { useCallback, useEffect, useState } from 'react';
import { communicationApi } from '../../src/api';
import { HeaderButton } from '../shared/PageHeader';
import type { CaseMessage, MessageChannel, MessageStatus, MessageTemplate } from '../../src/api/communication.api';

type Props = {
  caseId: string;
  debtorName: string;
  /** The debtor's own numbers: the only allowed recipients (the server enforces this too). */
  phones: string[];
  isDnc?: boolean;
  /** Values used to preview a template before sending; the server re-renders from the case on send. */
  templateVariables?: Record<string, string>;
};

type Notice = { kind: 'blocked' | 'failed' | 'error' | 'success'; text: string };

const MAX_CHARS = 1600;

const CHANNEL_LABEL: Record<MessageChannel, string> = { whatsapp: 'WhatsApp', sms: 'SMS' };

const STATUS_STYLE: Record<MessageStatus, { label: string; className: string }> = {
  queued: { label: 'Queued', className: 'bg-[var(--color-bg-tertiary)] text-text-secondary' },
  sent: { label: 'Sent', className: 'bg-[var(--color-bg-tertiary)] text-text-secondary' },
  delivered: { label: 'Delivered', className: 'bg-[var(--color-success-light)] text-[var(--color-success)]' },
  read: { label: 'Read', className: 'bg-[var(--color-success-light)] text-[var(--color-success)]' },
  failed: { label: 'Failed', className: 'bg-[var(--color-danger-light)] text-[var(--color-danger)]' },
  undelivered: { label: 'Undelivered', className: 'bg-[var(--color-danger-light)] text-[var(--color-danger)]' },
  received: { label: 'Received', className: 'bg-[var(--color-bg-tertiary)] text-text-secondary' },
  blocked: { label: 'Blocked', className: 'bg-[var(--color-warning-light)] text-[var(--color-warning)]' },
};

const NOTICE_STYLE: Record<Notice['kind'], string> = {
  blocked: 'bg-[var(--color-warning-light)] text-[var(--color-warning)]',
  failed: 'bg-[var(--color-danger-light)] text-[var(--color-danger)]',
  error: 'bg-[var(--color-danger-light)] text-[var(--color-danger)]',
  success: 'bg-[var(--color-success-light)] text-[var(--color-success)]',
};

const renderLocal = (text: string, vars: Record<string, string>) =>
  Object.entries(vars).reduce((out, [k, v]) => out.split(`{{${k}}}`).join(v), text);

/** Turns a rejected send into what the officer needs to know. Duck-typed so it works with any ApiError. */
function noticeFromError(err: unknown): Notice {
  const status = (err as { status?: number })?.status;
  const message = err instanceof Error ? err.message : 'Could not send the message';
  if (status === 503) return { kind: 'error', text: `${message}. Ask an admin to set up the Twilio account.` };
  if (status === 403 || status === 422) return { kind: 'blocked', text: `Not sent — ${message}` };
  if (status === 502) return { kind: 'failed', text: `Provider rejected the message — ${message}` };
  return { kind: 'error', text: message };
}

const FIELD = 'mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const LABEL = 'block text-[12px] text-text-tertiary';
const LIST_NOTE = 'py-4 text-center text-[13px] text-text-tertiary';

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function MessageBubble({ message }: { message: CaseMessage }) {
  const outbound = message.direction === 'outbound';
  const status = STATUS_STYLE[message.status] ?? STATUS_STYLE.queued;
  return (
    <li className={`flex ${outbound ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] rounded-lg border border-[var(--color-border)] px-3 py-2 text-[13px] ${outbound
          ? 'bg-[var(--color-bg-secondary)]'
          : 'bg-[var(--color-bg-tertiary)]'}`}
      >
        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] text-text-tertiary">
          <span className="font-mono font-medium text-text-secondary">{outbound ? `To ${message.toNumber}` : `From ${message.fromNumber ?? 'debtor'}`}</span>
          <span>· {CHANNEL_LABEL[message.channel]}</span>
          <span>· {formatTime(message.createdAt)}</span>
          <span className={`rounded-sm px-1.5 py-0.5 font-medium ${status.className}`}>{status.label}</span>
        </div>
        <p className="whitespace-pre-wrap leading-relaxed text-text-primary">{message.body}</p>
        {message.errorMessage && (
          <p className="mt-1 text-[12px] text-[var(--color-danger)]">{message.errorMessage}</p>
        )}
      </div>
    </li>
  );
}

export default function CaseMessages({ caseId, debtorName, phones, isDnc = false, templateVariables = {} }: Props) {
  const [messages, setMessages] = useState<CaseMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [channel, setChannel] = useState<MessageChannel>('whatsapp');
  const [to, setTo] = useState(phones[0] ?? '');
  const [templateId, setTemplateId] = useState('');
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await communicationApi.getMessages(caseId);
      setMessages(res.data ?? []);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load messages');
    } finally {
      setIsLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    setIsLoading(true);
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    let isActive = true;
    communicationApi.getTemplates()
      .then(res => { if (isActive) setTemplates(res.data ?? []); })
      .catch(() => { /* templates are optional; free text still works */ });
    return () => { isActive = false; };
  }, []);

  useEffect(() => {
    if (!phones.includes(to)) setTo(phones[0] ?? '');
  }, [phones, to]);

  const handleTemplate = (id: string) => {
    setTemplateId(id);
    const template = templates.find(t => t.id === id);
    if (template) setText(renderLocal(template.body, templateVariables));
  };

  const handleSend = async () => {
    setNotice(null);
    setIsSending(true);
    try {
      await communicationApi.send({ caseId, channel, to, message: text, templateId: templateId || undefined });
      setNotice({ kind: 'success', text: `${CHANNEL_LABEL[channel]} sent to ${to}. Delivery status updates below.` });
      setText('');
      setTemplateId('');
    } catch (err) {
      setNotice(noticeFromError(err));
    } finally {
      setIsSending(false);
      void loadHistory(); // blocked and failed attempts are stored too
    }
  };

  const trimmedLength = text.trim().length;
  const canSend = !isDnc && !isSending && Boolean(to) && trimmedLength > 0 && trimmedLength <= MAX_CHARS;

  return (
    <section aria-label={`Messages with ${debtorName}`} className="space-y-3">
      <ul aria-label="Message history" className="max-h-[320px] space-y-2 overflow-y-auto">
        {isLoading && <li className={LIST_NOTE}>Loading messages…</li>}
        {!isLoading && loadError && <li className="py-4 text-center text-[13px] text-[var(--color-danger)]">{loadError}</li>}
        {!isLoading && !loadError && messages.length === 0 && (
          <li className={LIST_NOTE}>No SMS or WhatsApp messages on this case yet.</li>
        )}
        {[...messages].reverse().map(m => <MessageBubble key={m.id} message={m} />)}
      </ul>

      {isDnc && (
        <p role="alert" className="rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-[13px] font-medium text-[var(--color-danger)]">
          {debtorName} is on the Do-Not-Contact list. Messaging is disabled.
        </p>
      )}

      <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
        <div role="group" aria-label="Channel" className="flex gap-1.5">
          {(['whatsapp', 'sms'] as MessageChannel[]).map(ch => (
            <button
              key={ch}
              type="button"
              aria-pressed={channel === ch}
              onClick={() => setChannel(ch)}
              className={`flex-1 rounded-md border py-1.5 text-[13px] ${channel === ch ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary' : 'border-[var(--color-border)] text-text-secondary hover:bg-[var(--color-bg-tertiary)]'}`}
            >
              {CHANNEL_LABEL[ch]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className={LABEL}>
            Send to
            {phones.length > 0 ? (
              <select value={to} onChange={e => setTo(e.target.value)} className={`${FIELD} font-mono`}>
                {phones.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            ) : (
              <span className="mt-1 block text-[13px] text-[var(--color-danger)]">No phone number on file.</span>
            )}
          </label>
          <label className={LABEL}>
            Template
            <select value={templateId} onChange={e => handleTemplate(e.target.value)} className={FIELD}>
              <option value="">Free text</option>
              {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        </div>

        <label className={LABEL}>
          Message <span className="font-mono">({trimmedLength}/{MAX_CHARS})</span>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            rows={4}
            className={`${FIELD} resize-y leading-relaxed`}
          />
        </label>

        {notice && (
          <p role={notice.kind === 'success' ? 'status' : 'alert'} className={`rounded-md px-3 py-2 text-[13px] font-medium ${NOTICE_STYLE[notice.kind]}`}>
            {notice.text}
          </p>
        )}

        <HeaderButton primary onClick={handleSend} disabled={!canSend} className="w-full justify-center">
          {isSending ? 'Sending…' : `Send ${CHANNEL_LABEL[channel]}`}
        </HeaderButton>
        <p className="text-[12px] text-text-tertiary">
          Sent through the company account and logged on the compliance trail. Contact hours, the daily limit and
          Do-Not-Contact are enforced by the server.
        </p>
      </div>
    </section>
  );
}
