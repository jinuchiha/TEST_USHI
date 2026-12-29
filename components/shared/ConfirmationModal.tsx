import React from 'react';
import { useDialogFocus } from '../../src/contexts/FeedbackContext';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: React.ReactNode;
  confirmText?: string;
  confirmButtonClass?: string;
}

/** Legacy prop-driven confirm dialog. New code should call `useFeedback().confirm()` instead. */
const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirm',
  confirmButtonClass = 'btn-primary'
}) => {
  const dialogRef = useDialogFocus<HTMLDivElement>({ isOpen, onClose });
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[var(--z-overlay)] flex items-center justify-center bg-[var(--color-scrim)] p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirmation-modal-title"
        className="w-full max-w-[420px] rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-floating"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 pb-4 pt-5">
          <h2 id="confirmation-modal-title" className="text-[17px] font-semibold text-text-primary">{title}</h2>
          <div className="mt-2 text-sm leading-relaxed text-text-secondary">{message}</div>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-md border border-[var(--color-border-strong)] px-3 text-[13px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`h-9 rounded-md px-3 text-[13px] font-medium ${confirmButtonClass}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmationModal;
