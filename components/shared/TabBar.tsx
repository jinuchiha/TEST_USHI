import React, { useEffect, useRef, useState } from 'react';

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

type FadeEdge = 'none' | 'start' | 'end' | 'both';

/** Which edges hide more tabs. Rounded with 1px slack so sub-pixel widths do not flicker the fade. */
function readFadeEdge(list: HTMLElement): FadeEdge {
  const offset = Math.abs(list.scrollLeft);
  const hasStart = offset > 1;
  const hasEnd = offset + list.clientWidth < list.scrollWidth - 1;
  if (hasStart && hasEnd) return 'both';
  if (hasStart) return 'start';
  return hasEnd ? 'end' : 'none';
}

/**
 * Underline tabs. Arrow keys move between tabs, as the ARIA tabs pattern expects.
 * On a narrow screen the row scrolls sideways; an edge fades where more tabs are hidden,
 * so a label is never cut mid-word without a hint that the row continues.
 */
export function TabBar<T extends string>({ tabs, active, onChange, label }: TabBarProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const [fadeEdge, setFadeEdge] = useState<FadeEdge>('none');

  useEffect(() => {
    const list = listRef.current;
    if (!list) return undefined;
    const update = () => setFadeEdge(readFadeEdge(list));
    update();
    list.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      list.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [tabs]);

  // Keep the selected tab in view when it changes (keyboard, or a tab chosen from elsewhere).
  useEffect(() => {
    const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    selected?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active]);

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
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
      data-fade={fadeEdge}
      className="rv-tabs -mb-px flex gap-5 overflow-x-auto overscroll-x-contain"
    >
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
            className={`flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13.5px] ${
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
