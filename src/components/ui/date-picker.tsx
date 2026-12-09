import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarBlank, CaretLeft, CaretRight, X } from '@phosphor-icons/react';
import { cn } from '../../lib/utils';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function toLocalDate(value: string): Date | null {
  if (!value) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDate(value: string): string {
  const date = toLocalDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = 'Choose a date',
  disabled = false,
  className,
  'aria-label': ariaLabel,
  editable = false,
  required = false,
  name,
  'aria-invalid': ariaInvalid,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  editable?: boolean;
  required?: boolean;
  name?: string;
  'aria-invalid'?: boolean | 'false' | 'true' | 'grammar' | 'spelling';
}) {
  const generatedId = useId();
  const triggerId = id || generatedId;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const selected = toLocalDate(value);
  const initial = selected || new Date();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => new Date(initial.getFullYear(), initial.getMonth(), 1));

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const days = useMemo(() => {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const start = new Date(year, monthIndex, 1);
    const mondayOffset = (start.getDay() + 6) % 7;
    const count = new Date(year, monthIndex + 1, 0).getDate();
    return [
      ...Array.from({ length: mondayOffset }, () => null),
      ...Array.from({ length: count }, (_, index) => new Date(year, monthIndex, index + 1)),
    ];
  }, [month]);

  const isDisabled = (date: Date) => {
    const iso = toIsoDate(date);
    return (min ? iso < min : false) || (max ? iso > max : false);
  };

  const isCompact = Boolean(className && /\bh-8\b/.test(className));
  const wrapperClassName = className
    ? className.replace(/\b(h-8|px-[\d.]+|py-[\d.]+|text-xs)\b/g, '').trim()
    : '';

  return (
    <div ref={wrapperRef} className={cn('relative w-full', wrapperClassName)}>
      {required && (
        <input
          tabIndex={-1}
          className="sr-only"
          id={triggerId ? `${triggerId}-native` : undefined}
          name={name}
          value={value}
          onChange={() => {}}
          required
          aria-hidden="true"
        />
      )}
      <div
        className={cn(
          'flex w-full items-center rounded-lg border bg-[var(--bg-surface)] transition-colors',
          isCompact ? 'h-8' : 'h-[var(--density-control-height)]',
          open
            ? 'border-[var(--accent-primary)]'
            : 'border-[var(--border-strong)] hover:border-[var(--text-muted)]'
        )}
      >
        {editable ? (
          <input
            id={triggerId}
            type="text"
            inputMode="numeric"
            aria-label={ariaLabel}
            value={value}
            placeholder="YYYY-MM-DD"
            disabled={disabled}
            maxLength={10}
            aria-invalid={ariaInvalid}
            className={cn(
              'min-w-0 flex-1 bg-transparent tabular-nums text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] disabled:cursor-not-allowed',
              isCompact ? 'px-2.5 text-xs' : 'px-3 text-sm'
            )}
            onChange={(event) => {
              const next = event.target.value.replace(/[^0-9-]/g, '').slice(0, 10);
              if (next === '' || /^\d{0,4}(?:-\d{0,2}){0,2}$/.test(next)) onChange(next);
            }}
          />
        ) : (
          <span
            id={triggerId}
            className={cn(
              'min-w-0 flex-1 truncate',
              isCompact ? 'px-2.5 text-xs' : 'px-3 text-sm',
              value ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
            )}
          >
            {value ? formatDate(value) : placeholder}
          </span>
        )}
        <button
          type="button"
          aria-label={`${ariaLabel || 'Date'} calendar`}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'flex shrink-0 items-center justify-center rounded-md text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50',
            isCompact ? 'mr-1 h-6 w-6' : 'mr-1 h-8 w-8'
          )}
          onClick={() => setOpen((current) => !current)}
        >
          <CalendarBlank className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Choose date"
          className="absolute left-0 top-[calc(100%+6px)] z-50 w-72 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 shadow-[var(--bl-shadow-md)]"
        >
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
              onClick={() =>
                setMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))
              }
            >
              <CaretLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {MONTHS[month.getMonth()]} {month.getFullYear()}
            </p>
            <button
              type="button"
              aria-label="Next month"
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
              onClick={() =>
                setMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))
              }
            >
              <CaretRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2 grid grid-cols-7 text-center">
            {WEEKDAYS.map((day) => (
              <span key={day} className="py-1 text-[10px] font-semibold text-[var(--text-muted)]">
                {day}
              </span>
            ))}
            {days.map((date, index) =>
              date ? (
                <button
                  key={toIsoDate(date)}
                  type="button"
                  disabled={isDisabled(date)}
                  aria-label={formatDate(toIsoDate(date))}
                  className={cn(
                    'mx-auto flex h-8 w-8 items-center justify-center rounded-lg text-xs transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-30',
                    value === toIsoDate(date)
                      ? 'bg-[var(--accent-primary)] font-semibold text-[var(--accent-primary-foreground)]'
                      : toIsoDate(date) === toIsoDate(new Date())
                        ? 'border border-[var(--accent-primary-border)] text-[var(--accent-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  )}
                  onClick={() => {
                    onChange(toIsoDate(date));
                    setOpen(false);
                    document.getElementById(triggerId)?.focus();
                  }}
                >
                  {date.getDate()}
                </button>
              ) : (
                <span key={`empty-${index}`} className="h-8" />
              )
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--border-default)] pt-2">
            <button
              type="button"
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
              onClick={() => {
                const today = new Date();
                onChange(toIsoDate(today));
                setMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                setOpen(false);
              }}
            >
              Today
            </button>
            {value && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                <X className="h-3 w-3" aria-hidden="true" />
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
