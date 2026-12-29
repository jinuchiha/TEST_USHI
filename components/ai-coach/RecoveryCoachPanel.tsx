import React, { useState, useRef, useEffect } from 'react';
import { EnrichedCase } from '../../types';
import { generateResponse, initialMessages, CoachMessage, CoachIntent } from './coachEngine';
import { findMerger } from '../pakistan-tracing/bankMergers';

interface RecoveryCoachPanelProps {
  case: EnrichedCase;
  allCases: EnrichedCase[];
  compact?: boolean;
}

const RecoveryCoachPanel: React.FC<RecoveryCoachPanelProps> = ({ case: c, allCases, compact = false }) => {
  const [messages, setMessages] = useState<CoachMessage[]>(() => initialMessages(c, allCases));
  const [input, setInput] = useState('');
  // The engine also returns a Tailwind colour per highlight; it is ignored here so figures draw in ink.
  const [highlights, setHighlights] = useState<{ label: string; value: string; color?: string }[]>([]);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  // Re-init when case changes
  useEffect(() => {
    setMessages(initialMessages(c, allCases));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the case itself changes
  }, [c.id]);

  const send = (text: string, _intent?: CoachIntent) => {
    if (!text.trim()) return;
    const userMsg: CoachMessage = { role: 'user', text, timestamp: new Date().toISOString() };
    const ctx = { case: c, allCases, bankMerger: findMerger(c.loan.bank) };
    const result = generateResponse(text, ctx);
    const coachMsg: CoachMessage = {
      role: 'coach',
      text: result.response,
      timestamp: new Date().toISOString(),
      suggestions: result.suggestions,
    };
    setMessages(prev => [...prev, userMsg, coachMsg]);
    setHighlights(result.highlights || []);
    setInput('');
  };

  const handleSuggestion = (s: { label: string; intent: CoachIntent }) => send(s.label, s.intent);

  return (
    <div className={`flex flex-col rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] ${compact ? 'h-[500px]' : 'h-[calc(100vh-180px)]'}`}>
      <div className="border-b border-[var(--color-border)] px-4 py-3">
        <p className="text-[14px] font-semibold text-text-primary">Recovery coach</p>
        <p className="truncate text-[12px] text-text-tertiary">
          {c.debtor.name} · {c.loan.bank} · Rule-based notes from the case record, not AI
        </p>
      </div>

      {highlights.length > 0 && (
        <div className="grid grid-cols-5 gap-px border-b border-[var(--color-border)] bg-[var(--color-border)]">
          {highlights.map(h => (
            <div key={h.label} className="min-w-0 bg-[var(--color-bg-secondary)] px-2 py-2">
              <p className="truncate text-[11px] text-text-tertiary">{h.label}</p>
              <p className="truncate font-mono text-[12px] text-text-primary">{h.value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.map((m, i) => {
          const isUser = m.role === 'user';
          return (
            <div key={i} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] rounded-lg border px-3 py-2 ${
                  isUser
                    ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)]'
                    : 'border-transparent bg-[var(--color-bg-tertiary)]'
                }`}
              >
                <p className="whitespace-pre-line text-[13px] leading-relaxed text-text-primary">{m.text}</p>
                <p className="mt-1 font-mono text-[11px] text-text-tertiary">
                  {isUser ? 'You' : 'Coach'} · {new Date(m.timestamp).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                </p>
                {m.suggestions && m.suggestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.suggestions.map((s, j) => (
                      <button
                        key={j}
                        type="button"
                        onClick={() => handleSuggestion(s)}
                        className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2 py-1 text-[12px] text-text-primary hover:bg-[var(--color-bg-secondary)]"
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <div className="border-t border-[var(--color-border)] p-3">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && send(input)}
            placeholder="Ask about settlement, next step, opening line"
            aria-label="Question for the coach"
            className="flex-1 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => send(input)}
            disabled={!input.trim()}
            className="inline-flex h-9 items-center rounded-md bg-[var(--color-action)] px-3 text-[13px] font-medium text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
};

export default RecoveryCoachPanel;
