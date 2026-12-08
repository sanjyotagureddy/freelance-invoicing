import type { ReactNode } from 'react';
import { Card, CardContent } from './card';

export function StatCard({
  label,
  value,
  detail,
  icon,
  tone = 'primary',
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral';
}) {
  const toneClass =
    tone === 'success'
      ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
      : tone === 'warning'
        ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
        : tone === 'danger'
          ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
          : tone === 'neutral'
            ? 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
            : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]';

  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-4 pt-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {label}
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-primary)]">{value}</p>
          {detail && <p className="mt-1 text-xs text-[var(--text-secondary)]">{detail}</p>}
        </div>
        {icon && (
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${toneClass}`}
          >
            {icon}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
