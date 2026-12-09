import { useEffect, useId, useRef, useState } from 'react';
import { CalendarBlank, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { cn } from '../../lib/utils';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonth(value: string): string {
  const [year, month] = value.split('-').map(Number);
  if (!year || !month) return '';
  return `${MONTHS[month - 1]} ${year}`;
}

export function MonthPicker({
  id,
  value,
  onChange,
  disabled = false,
  className,
  'aria-label': ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const generatedId = useId();
  const controlId = id || generatedId;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const initialYear = Number(value.slice(0, 4)) || new Date().getFullYear();
  const [year, setYear] = useState(initialYear);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div ref={wrapperRef} className={cn('relative w-full', className)}>
      <button
        id={controlId}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        className={cn(
          'flex h-[var(--density-control-height)] w-full items-center justify-between gap-2 rounded-lg border bg-[var(--bg-surface)] px-3 text-left text-xs',
          open
            ? 'border-[var(--accent-primary)]'
            : 'border-[var(--border-strong)] hover:border-[var(--text-muted)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50'
        )}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={value ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}>
          {value ? formatMonth(value) : 'Choose month'}
        </span>
        <CalendarBlank className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose month"
          className="absolute right-0 top-[calc(100%+6px)] z-[70] w-72 overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--bl-shadow-md)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-3 py-2.5">
            <button
              type="button"
              aria-label="Previous year"
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              onClick={() => setYear((current) => current - 1)}
            >
              <CaretLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {year}
            </span>
            <button
              type="button"
              aria-label="Next year"
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              onClick={() => setYear((current) => current + 1)}
            >
              <CaretRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5 p-3">
            {MONTHS.map((label, index) => {
              const next = `${year}-${String(index + 1).padStart(2, '0')}`;
              return (
                <button
                  key={label}
                  type="button"
                  className={cn(
                    'rounded-lg px-2 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                    value === next
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-foreground)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--accent-primary-soft)] hover:text-[var(--accent-primary)]'
                  )}
                  onClick={() => {
                    onChange(next);
                    setOpen(false);
                    document.getElementById(controlId)?.focus();
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between border-t border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 px-3 py-2">
            <button
              type="button"
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              onClick={() => {
                const now = new Date();
                const next = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                onChange(next);
                setYear(now.getFullYear());
                setOpen(false);
              }}
            >
              This month
            </button>
            <button
              type="button"
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
