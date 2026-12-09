import React, { useId, useRef } from 'react';
import { cn } from '../../lib/utils';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

function getTabDomId(baseId: string, id: string): string {
  return `${baseId}-tab-${id}`;
}

function getPanelDomId(baseId: string, id: string): string {
  return `${baseId}-panel-${id}`;
}

export function TabsList<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = 'Section tabs',
  baseId,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  baseId?: string;
}) {
  const autoId = useId();
  const resolvedBase = baseId || autoId;
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const focusAndSelect = (nextIndex: number) => {
    const item = items[nextIndex];
    if (!item) return;
    onChange(item.id);
    buttonRefs.current[nextIndex]?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (items.length === 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusAndSelect((currentIndex + 1) % items.length);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusAndSelect((currentIndex - 1 + items.length) % items.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusAndSelect(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusAndSelect(items.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-1"
    >
      {items.map((item, idx) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            id={getTabDomId(resolvedBase, item.id)}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={active && baseId ? getPanelDomId(resolvedBase, item.id) : undefined}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]',
              active
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm border border-[var(--border-default)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            )}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums',
                  active
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'bg-[var(--border-default)] text-[var(--text-secondary)]'
                )}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function TabsPanel({
  baseId,
  id,
  className,
  children,
}: {
  baseId: string;
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      id={getPanelDomId(baseId, id)}
      role="tabpanel"
      aria-labelledby={getTabDomId(baseId, id)}
      tabIndex={0}
      className={cn('focus:outline-none animate-tab-in', className)}
    >
      {children}
    </div>
  );
}
