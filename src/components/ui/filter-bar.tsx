import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

export function FilterBar({
  children,
  className,
  label = 'Filters',
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <div
      role="search"
      aria-label={label}
      className={cn(
        'flex flex-wrap items-end gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5',
        className
      )}
    >
      {children}
    </div>
  );
}
