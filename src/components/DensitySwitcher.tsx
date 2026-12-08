import { ArrowsInLineHorizontal } from '@phosphor-icons/react';
import { useTheme, type Density } from '../lib/theme';
import { cn } from '../lib/utils';

export function DensitySwitcher() {
  const { density, setDensity } = useTheme();
  const options: Array<{ value: Density; label: string }> = [
    { value: 'compact', label: 'Compact' },
    { value: 'comfortable', label: 'Comfortable' },
    { value: 'spacious', label: 'Spacious' },
  ];

  return (
    <div className="flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5">
      <span
        className="hidden px-1.5 text-[var(--text-muted)] lg:inline-flex"
        title="Display density"
      >
        <ArrowsInLineHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={density === option.value}
          aria-label={`${option.label} display density`}
          onClick={() => setDensity(option.value)}
          className={cn(
            'rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
            density === option.value
              ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
