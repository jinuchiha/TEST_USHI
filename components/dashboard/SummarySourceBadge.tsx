import React from 'react';

interface SummarySourceBadgeProps {
  isLoading: boolean;
  /** True when the server summary failed and the tiles show the in-browser computation. */
  isEstimate: boolean;
  className?: string;
}

/**
 * Tiny status marker for KPI tiles backed by usePortfolioSummary: "updating…" while the server numbers
 * load and "offline estimate" when they could not be fetched (tiles then show client-side values).
 */
const SummarySourceBadge: React.FC<SummarySourceBadgeProps> = ({ isLoading, isEstimate, className = '' }) => {
  if (isEstimate) {
    return (
      <span
        role="status"
        title="Live totals could not be loaded; figures are estimated from the cases loaded in this browser."
        className={`inline-block rounded-sm bg-[var(--color-warning-light)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-warning)] ${className}`}
      >
        offline estimate
      </span>
    );
  }
  if (isLoading) {
    return (
      <span role="status" className={`inline-block text-[11px] text-text-tertiary ${className}`}>
        updating…
      </span>
    );
  }
  return null;
};

export default SummarySourceBadge;
