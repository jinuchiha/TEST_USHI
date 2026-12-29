import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type ToastType = 'success' | 'error' | 'info';

export type ConfirmOptions = {
  title: string;
  message?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** Draws the confirm button in the danger tone: deleting, removing, sending to many people. */
  isDestructive?: boolean;
};

type ToastEntry = { id: number; message: string; type: ToastType };
type PendingConfirm = ConfirmOptions & { resolve: (isConfirmed: boolean) => void };

type FeedbackContextValue = {
  showToast: (message: string, type?: ToastType) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  reset: () => void;
};

const SUCCESS_TOAST_MS = 3000;
/** Errors stay longer so they can be read. */
const ERROR_TOAST_MS = 7000;
const MAX_VISIBLE_TOASTS = 3;

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

const TOAST_MARK_CLASS: Record<ToastType, string> = {
  success: 'bg-[var(--color-success)]',
  error: 'bg-[var(--color-danger)]',
  info: 'bg-[var(--color-info)]',
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type DialogFocusOptions = {
  isOpen: boolean;
  onClose: () => void;
  /** Focused when the dialog opens. Falls back to the first focusable element inside it. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
};

/**
 * Modal-dialog keyboard behaviour for the element the returned ref is attached to:
 * focus moves in on open, Tab and Shift+Tab stay inside, Escape closes from anywhere on the page,
 * and focus goes back to whatever opened the dialog when it closes.
 */
export function useDialogFocus<T extends HTMLElement>({ isOpen, onClose, initialFocusRef }: DialogFocusOptions) {
  const dialogRef = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const opener = document.activeElement as HTMLElement | null;
    const listFocusable = () =>
      Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []);

    (initialFocusRef?.current ?? listFocusable()[0])?.focus();

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = listFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      const isOutside = !dialogRef.current?.contains(current);
      if (event.shiftKey && (current === first || isOutside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || isOutside)) {
        event.preventDefault();
        first.focus();
      }
    };
    // Capture phase on the document: runs even when focus has left the dialog.
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('keydown', handleKey, true);
      if (opener?.isConnected) opener.focus();
    };
  }, [isOpen, initialFocusRef]);

  return dialogRef;
}

function ConfirmDialog({ pending, onSettle }: { pending: PendingConfirm; onSettle: (isConfirmed: boolean) => void }) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancel = useCallback(() => onSettle(false), [onSettle]);
  const dialogRef = useDialogFocus<HTMLDivElement>({ isOpen: true, onClose: cancel, initialFocusRef: confirmRef });

  const confirmTone = pending.isDestructive
    ? 'bg-[var(--color-danger)] text-[var(--color-on-accent)] hover:opacity-90'
    : 'bg-[var(--color-action)] text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)]';

  return (
    <div
      className="fixed inset-0 z-[var(--z-overlay)] flex items-center justify-center bg-[var(--color-scrim)] p-4"
      onClick={() => onSettle(false)}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={pending.message ? 'confirm-message' : undefined}
        className="w-full max-w-[420px] rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-floating"
        onClick={event => event.stopPropagation()}
      >
        <div className="px-5 pb-4 pt-5">
          <h2 id="confirm-title" className="text-[17px] font-semibold text-text-primary">{pending.title}</h2>
          {pending.message && (
            <div id="confirm-message" className="mt-2 text-sm leading-relaxed text-text-secondary">{pending.message}</div>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-5 py-3">
          <button
            type="button"
            onClick={() => onSettle(false)}
            className="h-9 rounded-md border border-[var(--color-border-strong)] px-3 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)]"
          >
            {pending.cancelText ?? 'Cancel'}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={() => onSettle(true)}
            className={`h-9 rounded-md px-3 text-[13px] font-medium active:translate-y-px ${confirmTone}`}
          >
            {pending.confirmText ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** App-wide feedback: stacked toasts and a promise-based confirm dialog. Replaces window.alert/confirm. */
export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const nextIdRef = useRef(1);
  const timersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) clearTimeout(timer);
    timersRef.current.delete(id);
    setToasts(current => current.filter(toast => toast.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    const id = nextIdRef.current++;
    setToasts(current => [...current, { id, message, type }].slice(-MAX_VISIBLE_TOASTS));
    timersRef.current.set(id, setTimeout(() => dismissToast(id), type === 'error' ? ERROR_TOAST_MS : SUCCESS_TOAST_MS));
  }, [dismissToast]);

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>(resolve => {
    setPending(current => {
      // A second request while one is open cancels the first: never leave a promise hanging.
      current?.resolve(false);
      return { ...options, resolve };
    });
  }), []);

  const settle = useCallback((isConfirmed: boolean) => {
    setPending(current => {
      current?.resolve(isConfirmed);
      return null;
    });
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(timer => clearTimeout(timer));
  }, []);

  /** Session ended: cancel any open confirm and drop toasts so nothing carries over to the next user. */
  const reset = useCallback(() => {
    setPending(current => {
      current?.resolve(false);
      return null;
    });
    timersRef.current.forEach(timer => clearTimeout(timer));
    timersRef.current.clear();
    setToasts([]);
  }, []);

  const value = useMemo(() => ({ showToast, confirm, reset }), [showToast, confirm, reset]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="no-print pointer-events-none fixed bottom-16 right-4 z-[var(--z-toast)] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2"
      >
        {toasts.map(toast => (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex animate-fade-in-up items-start gap-3 overflow-hidden rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] py-2.5 pl-0 pr-2 shadow-floating"
          >
            <span className={`w-[3px] self-stretch ${TOAST_MARK_CLASS[toast.type]}`} aria-hidden="true" />
            <p className="flex-1 text-[13.5px] leading-snug text-text-primary">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss"
              className="grid h-6 w-6 shrink-0 place-items-center rounded text-text-tertiary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary"
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}
      </div>
      {pending && <ConfirmDialog pending={pending} onSettle={settle} />}
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackContextValue {
  const context = useContext(FeedbackContext);
  if (!context) throw new Error('useFeedback must be used inside <FeedbackProvider>');
  return context;
}
