import React from 'react';

export type TabItem<T extends string> = {
  id: T;
  label: string;
  /** Shown as a count next to the label when greater than zero. */
  count?: number;
  /** Draws the count in the danger tone (things that need attention). */
  isAlert?: boolean;
};

type TabBarProps<T extends string> = {
  tabs: readonly TabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  label: string;
};

/** Underline tabs. Arrow keys move between tabs, as the ARIA tabs pattern expects. */
export function TabBar<T extends string>({ tabs, active, onChange, label }: TabBarProps<T>) {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = tabs.findIndex(tab => tab.id === active);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = tabs[(index + step + tabs.length) % tabs.length];
    onChange(next.id);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons[(index + step + tabs.length) % tabs.length]?.focus();
  };

  return (
    <div role="tablist" aria-label={label} onKeyDown={handleKeyDown} className="-mb-px flex gap-5 overflow-x-auto">
      {tabs.map(tab => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13.5px] ${
              isActive
                ? 'border-[var(--color-accent)] font-medium text-text-primary'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            {tab.label}
            {tab.count !== undefined && tab.count > 0 && (
              <span
                className={`rounded-sm px-1 font-mono text-[11px] ${
                  tab.isAlert
                    ? 'bg-[var(--color-danger-light)] text-[var(--color-danger)]'
                    : 'bg-[var(--color-bg-tertiary)] text-text-secondary'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export default TabBar;
