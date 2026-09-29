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
        className={`inline-block text-[9px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 ${className}`}
        style={{ color: '#FBBF24', background: 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.3)' }}
      >
        offline estimate
      </span>
    );
  }
  if (isLoading) {
    return (
      <span role="status" className={`inline-block text-[9px] uppercase tracking-wider opacity-60 ${className}`} style={{ color: 'var(--color-text-tertiary)' }}>
        updating…
      </span>
    );
  }
  return null;
};

export default SummarySourceBadge;
