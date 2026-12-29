import React from 'react';

interface RecoveryScoreBadgeProps {
  score: number;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}

/**
 * Ring for a 0-100 recovery score. The score is a rule-based weighting, not a measured
 * probability, so it is drawn in ink: the band is read from the label, not from a colour.
 */
const RecoveryScoreBadge: React.FC<RecoveryScoreBadgeProps> = ({
  score,
  size = 'md',
  showLabel = true,
}) => {
  const getLabel = (s: number) => {
    if (s >= 80) return 'Very high';
    if (s >= 60) return 'High';
    if (s >= 40) return 'Medium';
    if (s >= 20) return 'Low';
    return 'Very low';
  };

  const label = getLabel(score);

  const dims = {
    sm: { w: 36, h: 36, strokeWidth: 3, fontSize: 'text-xs', r: 14 },
    md: { w: 48, h: 48, strokeWidth: 4, fontSize: 'text-sm', r: 18 },
    lg: { w: 64, h: 64, strokeWidth: 5, fontSize: 'text-base', r: 24 },
  }[size];

  const circumference = 2 * Math.PI * dims.r;
  const progress = circumference - (score / 100) * circumference;

  return (
    <div className="flex items-center gap-2">
      <div className="relative" style={{ width: dims.w, height: dims.h }}>
        <svg width={dims.w} height={dims.h} className="-rotate-90">
          <circle
            cx={dims.w / 2}
            cy={dims.h / 2}
            r={dims.r}
            fill="none"
            stroke="currentColor"
            strokeWidth={dims.strokeWidth}
            className="text-[var(--color-border)]"
          />
          <circle
            cx={dims.w / 2}
            cy={dims.h / 2}
            r={dims.r}
            fill="none"
            style={{ stroke: 'var(--color-primary)' }}
            strokeWidth={dims.strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={progress}
            strokeLinecap="round"
          />
        </svg>
        <span className={`absolute inset-0 flex items-center justify-center font-mono font-medium text-text-primary ${dims.fontSize}`}>
          {score}
        </span>
      </div>
      {showLabel && (
        <div className="flex flex-col">
          <span className="text-xs font-medium text-text-primary">{label}</span>
          <span className="text-[11px] text-text-tertiary">Rule-based score</span>
        </div>
      )}
    </div>
  );
};

export default RecoveryScoreBadge;
