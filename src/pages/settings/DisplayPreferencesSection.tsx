import { ArrowsInLineHorizontal, Check, Palette } from '@phosphor-icons/react';
import { DensitySwitcher } from '../../components/DensitySwitcher';
import { ThemeSwitcher } from '../../components/ThemeSwitcher';
import { Badge } from '../../components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { THEME_OPTIONS, useTheme } from '../../lib/theme';

export function DisplayPreferencesSection() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ArrowsInLineHorizontal
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            Display Preferences
          </CardTitle>
          <CardDescription>
            Choose a 60–30–10 color theme and layout density. Preferences apply immediately and are
            saved on this workstation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Color theme
                </span>
              </div>
              <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Forest (default), Ocean, Plum, Sand, or Graphite dark mode.
              </div>
            </div>
            <ThemeSwitcher />
          </div>

          <div
            role="radiogroup"
            aria-label="Color theme previews"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
          >
            {THEME_OPTIONS.map((opt) => {
              const selected = opt.id === theme;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setTheme(opt.id)}
                  className={`text-left rounded-xl border p-3 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-[var(--bl-shadow-sm)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  {/* 60-30-10 proportional preview bar */}
                  <div
                    className="h-7 w-full rounded-lg overflow-hidden border border-[var(--border-default)] flex mb-2.5"
                    aria-hidden="true"
                  >
                    <span
                      className="h-full w-[60%]"
                      style={{ backgroundColor: opt.canvasSwatch }}
                    />
                    <span
                      className="h-full w-[30%]"
                      style={{ backgroundColor: opt.sidebarSwatch }}
                    />
                    <span
                      className="h-full w-[10%]"
                      style={{ backgroundColor: opt.accentSwatch }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <span>{opt.label}</span>
                      {selected && (
                        <Check
                          className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <Badge variant={opt.isDark ? 'neutral' : 'info'}>
                      {opt.isDark ? 'Dark' : opt.id === 'forest' ? 'Default' : 'Light'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">{opt.personality}</p>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-3">
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Display density
              </div>
              <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Changes apply immediately across the application and are saved on this computer.
              </div>
            </div>
            <DensitySwitcher />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
