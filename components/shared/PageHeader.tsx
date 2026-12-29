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

/** The one page header. Paper surface, ink title, hairline underneath. No banner, no gradient. */
export function PageHeader({ title, eyebrow, meta, actions, children }: PageHeaderProps) {
  return (
    <header className="-mx-4 -mt-4 border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 pt-5 sm:-mx-6 sm:px-6">
      <div className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between ${children ? 'mb-4' : 'pb-4'}`}>
        <div className="min-w-0">
          {eyebrow && (
            <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-text-tertiary">{eyebrow}</p>
          )}
          <h1 className="text-[26px] font-semibold leading-tight tracking-tight text-text-primary">{title}</h1>
          {meta && <div className="mt-1.5 text-[13px] text-text-secondary">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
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
    ? 'bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-light)] dark:text-[#14100B]'
    : 'border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] text-text-primary hover:bg-[var(--color-bg-tertiary)]';
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 ${tone} ${className}`}
    />
  );
}

export default PageHeader;
