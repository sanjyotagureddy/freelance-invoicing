import React from 'react';
import { CheckCircle, Info, Warning, ArrowsClockwise } from '@phosphor-icons/react';
import { cn } from '../../lib/utils';
import { Button } from './button';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

const variantStyles: Record<AlertVariant, string> = {
  info: 'border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]',
  success:
    'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success)]',
  warning:
    'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)]',
  danger:
    'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger)]',
};

const icons: Record<AlertVariant, React.ReactNode> = {
  info: <Info className="h-4 w-4 shrink-0 mt-0.5" weight="duotone" aria-hidden="true" />,
  success: <CheckCircle className="h-4 w-4 shrink-0 mt-0.5" weight="duotone" aria-hidden="true" />,
  warning: <Warning className="h-4 w-4 shrink-0 mt-0.5" weight="duotone" aria-hidden="true" />,
  danger: <Warning className="h-4 w-4 shrink-0 mt-0.5" weight="duotone" aria-hidden="true" />,
};

export function Alert({
  variant = 'info',
  title,
  children,
  onRetry,
  retrying,
  action,
  className,
}: {
  variant?: AlertVariant;
  title?: string;
  children?: React.ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role={variant === 'danger' || variant === 'warning' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm',
        variantStyles[variant],
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        {icons[variant]}
        <div className="min-w-0 flex-1 space-y-0.5">
          {title && <p className="font-semibold text-xs uppercase tracking-wide">{title}</p>}
          <div className="text-xs leading-relaxed opacity-95">{children}</div>
        </div>
      </div>
      {(onRetry || action) && (
        <div className="flex items-center gap-2 shrink-0">
          {onRetry && (
            <Button size="sm" variant="outline" onClick={onRetry} disabled={retrying}>
              <ArrowsClockwise
                className={cn('h-3.5 w-3.5', retrying && 'animate-spin')}
                aria-hidden="true"
              />
              {retrying ? 'Retrying...' : 'Retry'}
            </Button>
          )}
          {action}
        </div>
      )}
    </div>
  );
}
