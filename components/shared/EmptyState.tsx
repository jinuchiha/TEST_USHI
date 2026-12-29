import React from 'react';

type EmptyStateProps = {
  /** One plain sentence, sentence case: "No cases match these filters". */
  title: string;
  description?: React.ReactNode;
  /** One optional button or link. */
  action?: React.ReactNode;
  /** @deprecated Ignored. The ledger empty state has no icon tile. Kept so older call sites still compile. */
  icon?: React.ReactNode;
  /** Less padding, for use inside a small panel or a table body. */
  isCompact?: boolean;
  className?: string;
};

/** The one empty state: a quiet sentence, an optional line of help, an optional action. No icon, no emoji. */
export function EmptyState({ title, description, action, isCompact = false, className = '' }: EmptyStateProps) {
  return (
    <div className={`flex flex-col items-center justify-center px-4 text-center ${isCompact ? 'py-8' : 'py-12'} ${className}`}>
      <p className="text-[14px] font-medium text-text-primary">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-text-secondary">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export default EmptyState;
