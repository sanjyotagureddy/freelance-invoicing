import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from '@phosphor-icons/react';
import { THEME_OPTIONS, useTheme, type Theme } from '../lib/theme';
import { useToast } from '../lib/toast';

export function ThemeSwitcher({ hero = false }: { hero?: boolean }) {
  const { theme, isDark, themeMeta, setTheme } = useTheme();
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelect = (nextId: Theme) => {
    if (nextId === theme) {
      setOpen(false);
      return;
    }
    const prev = theme;
    const nextMeta = THEME_OPTIONS.find((t) => t.id === nextId);
    setTheme(nextId);
    setOpen(false);
    if (!hero && nextMeta) {
      notify({
        type: 'info',
        title: `Theme: ${nextMeta.label}`,
        action: {
          label: 'Undo',
          onClick: () => setTheme(prev),
        },
      });
    }
  };

  const lightThemes = THEME_OPTIONS.filter((t) => t.mode === 'light');
  const darkThemes = THEME_OPTIONS.filter((t) => t.mode === 'dark');

  const renderThemeGroup = (items: typeof THEME_OPTIONS) =>
    items.map((opt) => {
      const active = opt.id === theme;
      const borderClass = opt.mode === 'dark' ? 'border-white/25' : 'border-black/15';
      return (
        <button
          key={opt.id}
          type="button"
          aria-pressed={active}
          onClick={() => handleSelect(opt.id)}
          className={`w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
            active
              ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="flex items-center -space-x-1 shrink-0" aria-hidden="true">
              <span
                className={`h-3.5 w-3.5 rounded-full border ${borderClass}`}
                style={{ backgroundColor: opt.canvasSwatch }}
              />
              <span
                className="h-3.5 w-3.5 rounded-full border border-white/50"
                style={{ backgroundColor: opt.accentSwatch }}
              />
            </span>
            <span className="truncate">{opt.label}</span>
          </span>
          {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
        </button>
      );
    });

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Change color theme (current: ${themeMeta.label})`}
        title={`Theme: ${themeMeta.label}`}
        className={
          hero
            ? 'inline-flex items-center gap-1.5 rounded-lg border border-[var(--sidebar-card-border)] bg-[var(--sidebar-card)] px-3 py-1.5 text-xs font-medium text-[var(--sidebar-text)] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]'
            : 'inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]'
        }
      >
        <span
          className="h-3 w-3 rounded-full border border-white/40 shrink-0 shadow-inner"
          style={{ backgroundColor: themeMeta.accentSwatch }}
          aria-hidden="true"
        />
        <Palette className="h-3.5 w-3.5 shrink-0" weight="duotone" aria-hidden="true" />
        <span className="hidden sm:inline">{themeMeta.label}</span>
      </button>

      {open && (
        <div
          role="region"
          aria-label="Color themes"
          className="absolute right-0 mt-2 w-56 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 shadow-xl z-50 text-[var(--text-primary)]"
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
            <Sun className="h-3 w-3 text-amber-500" aria-hidden="true" />
            <span>Light Themes</span>
          </div>
          <div className="space-y-0.5 mb-2">{renderThemeGroup(lightThemes)}</div>

          <div className="border-t border-[var(--border-default)] pt-1.5">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
              <Moon className="h-3 w-3 text-sky-400" aria-hidden="true" />
              <span>Dark Themes</span>
            </div>
            <div className="space-y-0.5">{renderThemeGroup(darkThemes)}</div>
          </div>

          <div className="mt-1.5 pt-1.5 border-t border-[var(--border-default)] flex items-center justify-between px-2 text-[11px] text-[var(--text-muted)]">
            <span>Quick switch</span>
            <button
              type="button"
              onClick={() => handleSelect(isDark ? 'light' : 'dark')}
              className="font-semibold text-[var(--accent-primary)] hover:underline"
            >
              {isDark ? 'Default Light' : 'Default Dark'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
