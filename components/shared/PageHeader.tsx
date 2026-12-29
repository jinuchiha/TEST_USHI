import React from 'react';

type PageHeaderProps = {
  title: string;
  /** Small label above the title, e.g. the section the page belongs to. */
  eyebrow?: string;
  /** Sits under the title: data-source badge, record counts, a short description. */
  meta?: React.ReactNode;
  /** Right-aligned controls: buttons, period pickers. */
  actions?: React.ReactNode;
  /** Rendered under the title row, inside the header: KPI strip, tab bar. */
  children?: React.ReactNode;
};

/**
 * The one page header. Paper surface, ink title, hairline underneath. No banner, no gradient.
 *
 * Contract, the same on every screen:
 * - Actions sit on the title line (sm and up); on a phone they drop under the meta line.
 * - The meta line always occupies one line of height, so the band does not jump between screens.
 * - Children (KPI strip, tab bar) render inside the band, above the hairline. Give a KPI strip
 *   `mb-4`; a TabBar goes last and sits flush on the hairline.
 */
export function PageHeader({ title, eyebrow, meta, actions, children }: PageHeaderProps) {
  return (
    <header className="-mx-4 -mt-4 border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 pt-5 sm:-mx-6 sm:px-6">
      <div className={`grid grid-cols-1 gap-x-4 sm:grid-cols-[minmax(0,1fr)_auto] ${children ? 'mb-4' : 'pb-4'}`}>
        {eyebrow && (
          <p className="mb-1 font-mono text-[11px] tracking-[0.04em] text-text-tertiary sm:col-span-2">{eyebrow}</p>
        )}
        <h1 className="min-w-0 self-center text-[26px] font-semibold leading-9 tracking-tight text-text-primary">{title}</h1>
        {actions && (
          <div className="order-last mt-3 flex min-h-9 flex-wrap items-center gap-2 sm:order-none sm:mt-0 sm:justify-end">
            {actions}
          </div>
        )}
        <div className="mt-1 min-h-5 text-[13px] leading-5 text-text-secondary sm:col-span-2">{meta}</div>
      </div>
      {children}
    </header>
  );
}

/** Header button. `primary` is the single filled action on a page; the rest are quiet. */
export function HeaderButton({
  primary = false,
  className = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  const tone = primary
    ? 'bg-[var(--color-action)] text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)]'
    : 'border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] text-text-primary hover:bg-[var(--color-bg-tertiary)]';
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 ${tone} ${className}`}
    />
  );
}

export default PageHeader;
