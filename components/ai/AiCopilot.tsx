import React, { useState, useRef, useEffect } from 'react';
import { EnrichedCase, User } from '../../types';
import { formatCurrency } from '../../utils';
import { processAIChat, AIChatResponse } from '../../src/ai/brain';

interface Props {
  allCases: EnrichedCase[];
  coordinators: User[];
  onSelectCase: (id: string) => void;
  currentUser: User;
}

const AiCopilot: React.FC<Props> = ({ allCases, coordinators, onSelectCase, currentUser }) => {
  const [query, setQuery] = useState('');
  const [chatHistory, setChatHistory] = useState<{ query: string; response: AIChatResponse }[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const handleSubmit = (q: string) => {
    if (!q.trim()) return;
    const response = processAIChat(q, allCases, coordinators, currentUser);
    setChatHistory(prev => [...prev, { query: q, response }]);
    setQuery('');
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setIsOpen(true);
        setTimeout(() => inputRef.current?.focus(), 100);
      }
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (!isOpen) {
    return (
      <button onClick={() => { setIsOpen(true); setTimeout(() => inputRef.current?.focus(), 100); }}
        aria-label="Ask about cases"
        aria-keyshortcuts="Control+K"
        className="no-print fixed bottom-4 right-4 z-40 hidden h-9 sm:flex items-center gap-2 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 text-[13px] font-medium text-text-secondary shadow-raised hover:text-text-primary">
        Ask <kbd className="rv-key-hint font-mono text-[11px] text-text-tertiary">Ctrl K</kbd>
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-[var(--color-scrim)] pt-[10vh]" onClick={() => setIsOpen(false)}>
      <div className="w-full max-w-2xl mx-4 animate-fade-in-up" style={{ animationDuration: '0.15s' }} onClick={e => e.stopPropagation()}>
        <div role="dialog" aria-modal="true" aria-label="Ask about cases" className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-floating">

          {/* Header */}
          <div className="flex items-center gap-3 border-b border-[var(--color-border)] px-5 py-3">
            <div>
              <p className="text-sm font-semibold text-text-primary">Ask about cases</p>
              <p className="text-[12px] text-text-tertiary">Searches the cases loaded in this session by keyword. Answers are rule-based.</p>
            </div>
            <kbd className="rv-key-hint ml-auto rounded-sm bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 font-mono text-[11px] text-text-tertiary">Esc</kbd>
          </div>

          {/* Chat History */}
          <div className="max-h-[50vh] overflow-y-auto p-4 space-y-4" style={{ minHeight: chatHistory.length > 0 ? '200px' : '0' }}>
            {chatHistory.map((entry, i) => (
              <div key={i} className="space-y-2">
                {/* User query */}
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-md bg-[var(--color-action)] px-3 py-2 text-xs text-[var(--color-on-action)]">
                    {entry.query}
                  </div>
                </div>
                {/* AI response */}
                <div className="flex justify-start">
                  <div className="px-3 py-2 rounded-md text-xs max-w-[90%] bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]">
                    <div className="whitespace-pre-wrap" style={{ lineHeight: '1.6' }}>
                      {entry.response.text.split('**').map((part, j) =>
                        j % 2 === 1 ? <strong key={j}>{part}</strong> : <span key={j}>{part}</span>
                      )}
                    </div>
                    {/* Clickable case results */}
                    {entry.response.data && entry.response.data.length > 0 && (
                      <div className="mt-2 space-y-1 border-t border-[var(--color-border)] pt-2">
                        {entry.response.data.slice(0, 5).map(c => (
                          <button key={c.id} onClick={() => { onSelectCase(c.id); setIsOpen(false); }}
                            className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-[var(--color-bg-secondary)] transition text-left">
                            <span className="text-[11px] font-semibold">{c.debtor.name}</span>
                            <span className="font-mono text-[11px] text-text-primary">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Quick Suggestions (when empty) */}
          {chatHistory.length === 0 && (
            <div className="px-5 py-4 space-y-2">
              <p className="text-[12px] text-text-tertiary">Try asking</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  'Show PTP cases due today',
                  'Cases above 100K',
                  'How is our portfolio doing?',
                  'Stale cases no contact 7 days',
                  'Top 5 highest balance',
                  'Non-contactable cases',
                ].map(s => (
                  <button key={s} onClick={() => { setQuery(s); handleSubmit(s); }}
                    className="text-left text-[11px] text-[var(--color-text-secondary)] hover:text-[var(--color-accent)] px-3 py-2 rounded-lg border border-[var(--color-border)] hover:border-[var(--color-accent)] transition">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Input */}
          <form onSubmit={e => { e.preventDefault(); handleSubmit(query); }} className="flex items-center gap-2 px-4 py-3 border-t border-[var(--color-border)]">
            <input
              ref={inputRef}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Ask about your cases"
              aria-label="Question"
              className="flex-1 bg-transparent border-none outline-none text-sm text-[var(--color-text-primary)]"
              autoFocus
            />
            <button type="submit" disabled={!query.trim()} className="h-8 rounded-md bg-[var(--color-action)] px-3 text-xs font-medium text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)] disabled:opacity-40">
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default AiCopilot;
