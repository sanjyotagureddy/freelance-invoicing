import type { ReactNode } from 'react';

export interface TimelineItem {
  id: string | number;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  tone?: 'primary' | 'success' | 'warning' | 'danger';
}

export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="space-y-0">
      {items.map((item, index) => {
        const dotClass =
          item.tone === 'success'
            ? 'bg-[var(--status-success)]'
            : item.tone === 'warning'
              ? 'bg-[var(--status-warning)]'
              : item.tone === 'danger'
                ? 'bg-[var(--status-danger)]'
                : 'bg-[var(--accent-primary)]';
        return (
          <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
            {index < items.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute left-[5px] top-3 h-full w-px bg-[var(--border-default)]"
              />
            )}
            <span className={`relative mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`} />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text-primary)]">{item.title}</p>
              {item.description && (
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{item.description}</p>
              )}
              {item.meta && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">{item.meta}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
