import React, { useEffect, useState, useCallback } from 'react';

interface Notification {
  id: string;
  type: 'ptp_breach' | 'new_assignment' | 'manager_message' | 'payment_received' | 'workflow_triggered';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
}

interface PushNotificationToastProps {
  notifications: Notification[];
  onDismiss: (id: string) => void;
  onClickNotification: (id: string) => void;
}

const AUTO_DISMISS_MS = 8000;

/** Edge mark. State colours only where the event is a state (breach, payment); the rest are ink. */
const TYPE_MARK_CLASS: Record<Notification['type'], string> = {
  ptp_breach: 'bg-[var(--color-danger)]',
  payment_received: 'bg-[var(--color-success)]',
  new_assignment: 'bg-[var(--color-text-tertiary)]',
  workflow_triggered: 'bg-[var(--color-text-tertiary)]',
  manager_message: 'bg-[var(--color-accent)]',
};

const TYPE_LABELS: Record<Notification['type'], string> = {
  ptp_breach: 'PTP breach',
  new_assignment: 'New assignment',
  payment_received: 'Payment received',
  workflow_triggered: 'Workflow triggered',
  manager_message: 'Manager message',
};

const PushNotificationToast: React.FC<PushNotificationToastProps> = ({
  notifications,
  onDismiss,
  onClickNotification,
}) => {
  const [dismissing, setDismissing] = useState<Set<string>>(new Set());

  const handleDismiss = useCallback((id: string) => {
    setDismissing(prev => new Set(prev).add(id));
    setTimeout(() => {
      onDismiss(id);
      setDismissing(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 300);
  }, [onDismiss]);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    notifications.filter(n => !n.read).forEach(n => {
      const timer = setTimeout(() => handleDismiss(n.id), AUTO_DISMISS_MS);
      timers.push(timer);
    });
    return () => timers.forEach(clearTimeout);
  }, [notifications, handleDismiss]);

  const unread = notifications.filter(n => !n.read).slice(0, 5);
  if (unread.length === 0) return null;

  const formatTime = (ts: string) => {
    try {
      const d = new Date(ts);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
  };

  return (
    <div className="no-print pointer-events-none fixed right-4 top-[4.25rem] z-[var(--z-toast)] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
      {unread.map(n => (
        <div
          key={n.id}
          role="status"
          className={`pointer-events-auto flex items-stretch overflow-hidden rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] shadow-floating ${dismissing.has(n.id) ? 'opacity-0' : 'animate-fade-in-up'}`}
        >
          <span className={`w-[3px] shrink-0 ${TYPE_MARK_CLASS[n.type]}`} aria-hidden="true" />
          <button type="button" onClick={() => onClickNotification(n.id)} className="min-w-0 flex-1 px-3 py-2.5 text-left">
            <span className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-text-tertiary">{TYPE_LABELS[n.type]}</span>
              <span className="font-mono text-[11px] text-text-tertiary">{formatTime(n.timestamp)}</span>
            </span>
            <span className="mt-0.5 block truncate text-[13.5px] font-medium text-text-primary">{n.title}</span>
            <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-text-secondary">{n.message}</span>
          </button>
          <button
            type="button"
            onClick={() => handleDismiss(n.id)}
            aria-label="Dismiss"
            className="m-1.5 grid h-6 w-6 shrink-0 place-items-center rounded text-text-tertiary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
};

export default PushNotificationToast;
