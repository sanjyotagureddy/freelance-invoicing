import { useState } from 'react';
import {
  ArrowsInLineHorizontal,
  CaretDown,
  CaretUp,
  Check,
  Palette,
  TextAa,
} from '@phosphor-icons/react';
import { ThemeSwitcher } from '../../components/ThemeSwitcher';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Select } from '../../components/ui/input';
import {
  FONT_OPTIONS,
  FONT_SIZE_MAP,
  FONT_WEIGHT_MAP,
  THEME_OPTIONS,
  useTheme,
  type AppFont,
  type AppFontSize,
  type AppFontWeight,
  type Density,
} from '../../lib/theme';

const DENSITY_OPTIONS: Array<{ id: Density; label: string; description: string }> = [
  {
    id: 'compact',
    label: 'Compact',
    description: 'Tighter rows and padding to fit more invoices and ledger data on screen.',
  },
  {
    id: 'comfortable',
    label: 'Comfortable',
    description: 'Balanced spacing for everyday invoicing and review.',
  },
  {
    id: 'spacious',
    label: 'Spacious',
    description: 'Generous whitespace and taller controls for relaxed reading.',
  },
];

export function DisplayPreferencesSection() {
  const {
    theme,
    setTheme,
    density,
    setDensity,
    font,
    setFont,
    fontSize,
    setFontSize,
    fontWeight,
    setFontWeight,
  } = useTheme();
  const [themesExpanded, setThemesExpanded] = useState(false);
  const [fontsExpanded, setFontsExpanded] = useState(false);

  return (
    <div className="space-y-4">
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
            saved for your account on this workstation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-3">
          <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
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
              <div className="flex items-center gap-2">
                <ThemeSwitcher />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-expanded={themesExpanded}
                  onClick={() => setThemesExpanded((prev) => !prev)}
                >
                  <span>{themesExpanded ? 'Hide themes' : 'Browse themes'}</span>
                  {themesExpanded ? (
                    <CaretUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <CaretDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
              </div>
            </div>

            {themesExpanded && (
              <div
                role="radiogroup"
                aria-label="Color theme previews"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 border-t border-[var(--border-default)] pt-3 animate-tab-in"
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
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 p-4">
            <div className="flex items-center gap-2">
              <ArrowsInLineHorizontal
                className="h-4 w-4 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Display density
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Changes apply immediately across the application and are saved for your account.
                </div>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-label="Display density"
              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              {DENSITY_OPTIONS.map((opt) => {
                const selected = opt.id === density;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setDensity(opt.id)}
                    className={`text-left rounded-xl border p-3.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                      selected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-[var(--bl-shadow-sm)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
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
                      {opt.id === 'compact' && <Badge variant="info">Default</Badge>}
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <TextAa className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    Typography (Offline Google Fonts)
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Bundled locally for offline use with crisp tabular numerals for Indian Rupee (₹)
                  amounts.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Interface font family"
                  className="w-40 h-8 text-xs"
                  value={font}
                  onChange={(e) => setFont(e.target.value as AppFont)}
                >
                  {FONT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Interface font size"
                  className="w-36 h-8 text-xs"
                  value={fontSize}
                  onChange={(e) => setFontSize(e.target.value as AppFontSize)}
                >
                  {(Object.keys(FONT_SIZE_MAP) as AppFontSize[]).map((sz) => (
                    <option key={sz} value={sz}>
                      {FONT_SIZE_MAP[sz].label}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Interface font weight"
                  className="w-36 h-8 text-xs"
                  value={fontWeight}
                  onChange={(e) => setFontWeight(e.target.value as AppFontWeight)}
                >
                  {(Object.keys(FONT_WEIGHT_MAP) as AppFontWeight[]).map((wt) => (
                    <option key={wt} value={wt}>
                      {FONT_WEIGHT_MAP[wt].label}
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-expanded={fontsExpanded}
                  onClick={() => setFontsExpanded((prev) => !prev)}
                >
                  <span>{fontsExpanded ? 'Hide fonts' : 'Browse fonts'}</span>
                  {fontsExpanded ? (
                    <CaretUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <CaretDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
              </div>
            </div>

            {fontsExpanded && (
              <div
                role="radiogroup"
                aria-label="Interface font family previews"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 border-t border-[var(--border-default)] pt-3 animate-tab-in"
              >
                {FONT_OPTIONS.map((opt) => {
                  const selected = opt.id === font;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setFont(opt.id)}
                      style={{ fontFamily: opt.stack }}
                      className={`text-left rounded-xl border p-3 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                        selected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-[var(--bl-shadow-sm)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)]'
                      }`}
                    >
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
                        <span className="text-xs font-bold tabular-nums text-[var(--accent-primary)]">
                          ₹1,25,000.00
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">{opt.description}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
