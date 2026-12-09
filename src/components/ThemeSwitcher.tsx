import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from '@phosphor-icons/react';
import { THEME_OPTIONS, useTheme, type Theme } from '../lib/theme';
import { useToast } from '../lib/toast';

export function ThemeSwitcher({ hero = false }: { hero?: boolean }) {
  const { theme, themeMeta, setTheme } = useTheme();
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

  const lightThemes = THEME_OPTIONS.filter((t) => !t.isDark);
  const darkThemes = THEME_OPTIONS.filter((t) => t.isDark);

  const renderThemeGroup = (items: typeof THEME_OPTIONS) =>
    items.map((opt) => {
      const active = opt.id === theme;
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
                className="h-3.5 w-3.5 rounded-full border border-[var(--border-strong)]"
                style={{ backgroundColor: opt.canvasSwatch }}
              />
              <span
                className="h-3.5 w-3.5 rounded-full border border-[var(--bg-surface)]"
                style={{ backgroundColor: opt.sidebarSwatch }}
              />
              <span
                className="h-3.5 w-3.5 rounded-full border border-[var(--bg-surface)]"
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
            ? 'inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]'
            : 'inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]'
        }
      >
        <span
          className="h-3 w-3 rounded-full border border-[var(--border-strong)] shrink-0 shadow-inner"
          style={{ backgroundColor: themeMeta.primarySwatch }}
          aria-hidden="true"
        />
        <Palette className="h-3.5 w-3.5 shrink-0" weight="duotone" aria-hidden="true" />
        <span className="hidden sm:inline">{themeMeta.label}</span>
      </button>

      {open && (
        <div
          role="region"
          aria-label="Color themes"
          className="absolute right-0 mt-2 w-60 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 shadow-[var(--bl-shadow-lg)] z-50 text-[var(--text-primary)] space-y-2"
        >
          <div>
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
              <Sun className="h-3 w-3 text-[var(--status-warning)]" aria-hidden="true" />
              <span>Light Themes</span>
            </div>
            <div className="space-y-0.5">{renderThemeGroup(lightThemes)}</div>
          </div>

          <div className="border-t border-[var(--border-default)] pt-1.5">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
              <Moon className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>Dark Theme</span>
            </div>
            <div className="space-y-0.5">{renderThemeGroup(darkThemes)}</div>
          </div>
        </div>
      )}
    </div>
  );
}
