import { PropsWithChildren } from 'react';

type ShellPanelProps = PropsWithChildren<{
  className?: string;
  title: string;
  description?: string;
}>;

export function ShellPanel({
  className = '',
  title,
  description,
  children,
}: ShellPanelProps) {
  return (
    <aside
      className={`shell-panel flex min-h-0 min-w-0 flex-col overflow-hidden border border-[var(--color-border)] bg-transparent ${className}`}
    >
      <header className="shell-panel__header shrink-0 border-b border-[var(--color-border)]">
        <p className="text-xs uppercase tracking-[0.24em] text-[var(--color-muted)]">Panel</p>
        <h2 className="shell-panel__title mt-2 font-semibold tracking-[-0.02em] text-[var(--color-text-strong)]">
          {title}
        </h2>
        {description ? (
          <p className="panel-copy mt-1 text-[var(--color-text-soft)]">{description}</p>
        ) : null}
      </header>
      <div className="shell-panel__body min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="shell-panel__sections grid">{children}</div>
      </div>
    </aside>
  );
}
