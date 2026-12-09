import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, Check, MagnifyingGlass } from '@phosphor-icons/react';
import { cn } from '../../lib/utils';

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
}

function TruncatedText({ text, className }: { text: string; className?: string }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);

  useLayoutEffect(() => {
    const element = textRef.current;
    if (!element) return;

    const measure = () => setTruncated(element.scrollWidth > element.clientWidth);
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  return (
    <span
      ref={textRef}
      className={cn('block truncate', className)}
      title={truncated ? text : undefined}
    >
      {text}
    </span>
  );
}

export function Combobox({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option',
  disabled = false,
  searchable = false,
  className,
  'aria-label': ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const generatedId = useId();
  const triggerId = id || generatedId;
  const listId = `${triggerId}-list`;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const updateMenuPosition = useCallback(() => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 280 && rect.top > spaceBelow;
    setMenuStyle({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      left: rect.left,
      width: rect.width,
      openUp,
    });
  }, []);
  const selected = options.find((option) => option.value === value);
  const filtered = searchable
    ? options.filter((option) =>
        `${option.label} ${option.description || ''}`.toLowerCase().includes(query.toLowerCase())
      )
    : options;
  const activeIndex = Math.max(
    0,
    filtered.findIndex((option) => option.value === value)
  );

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!wrapperRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onReposition = () => updateMenuPosition();
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
    };
  }, [open, updateMenuPosition]);

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery('');
    window.requestAnimationFrame(() => document.getElementById(triggerId)?.focus());
  };

  return (
    <div ref={wrapperRef} className={cn('relative w-full', className)}>
      <button
        id={triggerId}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        disabled={disabled}
        className={cn(
          'flex h-[var(--density-control-height)] w-full items-center justify-between gap-3 rounded-lg border bg-[var(--bg-surface)] px-3 text-left text-sm text-[var(--text-primary)] transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50',
          open
            ? 'border-[var(--accent-primary)]'
            : 'border-[var(--border-strong)] hover:border-[var(--text-muted)]'
        )}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
            window.requestAnimationFrame(() => optionRefs.current[activeIndex]?.focus());
          }
          if (event.key === 'Escape') setOpen(false);
        }}
      >
        <TruncatedText
          text={selected?.label || placeholder}
          className={cn('min-w-0 flex-1', !selected && 'text-[var(--text-muted)]')}
        />
        <CaretDown
          className={cn(
            'h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform',
            open && 'rotate-180'
          )}
          aria-hidden="true"
        />
      </button>

      {open &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: menuStyle.openUp ? undefined : menuStyle.top,
              bottom: menuStyle.openUp ? window.innerHeight - menuStyle.top : undefined,
              left: menuStyle.left,
              width: menuStyle.width,
            }}
            className="z-[9999] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--bl-shadow-md)]"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setOpen(false);
                document.getElementById(triggerId)?.focus();
              }
            }}
          >
            {searchable && (
              <div className="relative border-b border-[var(--border-default)] p-2">
                <MagnifyingGlass
                  className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  autoFocus
                  aria-label="Search options"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-primary)]"
                  placeholder="Search..."
                />
              </div>
            )}
            <div id={listId} role="listbox" className="max-h-64 overflow-y-auto p-1.5">
              {filtered.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-[var(--text-muted)]">
                  No matching options
                </div>
              ) : (
                filtered.map((option, index) => {
                  const active = option.value === value;
                  return (
                    <button
                      key={option.value}
                      ref={(node) => {
                        optionRefs.current[index] = node;
                      }}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors',
                        active
                          ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] focus:bg-[var(--bg-surface-muted)]'
                      )}
                      onClick={() => choose(option.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'ArrowDown') {
                          event.preventDefault();
                          optionRefs.current[(index + 1) % filtered.length]?.focus();
                        }
                        if (event.key === 'ArrowUp') {
                          event.preventDefault();
                          optionRefs.current[
                            (index - 1 + filtered.length) % filtered.length
                          ]?.focus();
                        }
                      }}
                    >
                      <span className="min-w-0">
                        <TruncatedText text={option.label} className="font-medium" />
                        {option.description && (
                          <TruncatedText
                            text={option.description}
                            className="text-[11px] text-[var(--text-muted)]"
                          />
                        )}
                      </span>
                      {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
