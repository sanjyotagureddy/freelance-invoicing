import React, { createContext, useContext, useEffect, useState } from 'react';

export type Theme = 'forest' | 'ocean' | 'plum' | 'sand' | 'graphite';

export interface ThemeMeta {
  id: Theme;
  label: string;
  personality: string;
  isDark: boolean;
  canvasSwatch: string;
  sidebarSwatch: string;
  primarySwatch: string;
  accentSwatch: string;
  surfaceSwatch: string;
}

export type Density = 'compact' | 'comfortable' | 'spacious';
const DENSITY_KEY = 'lekhyra_density';

export const DEFAULT_THEME: Theme = 'forest';

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'forest',
    label: 'Forest',
    personality: 'Oat Milk, Deep Forest & Tomato Red',
    isDark: false,
    canvasSwatch: '#F6F5EF',
    sidebarSwatch: '#173B2F',
    primarySwatch: '#367456',
    accentSwatch: '#E85A45',
    surfaceSwatch: '#FFFFFF',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    personality: 'Gypsum White, Prussian Blue & Sky',
    isDark: false,
    canvasSwatch: '#F5F7F8',
    sidebarSwatch: '#213A5C',
    primarySwatch: '#416B8A',
    accentSwatch: '#8EBDD5',
    surfaceSwatch: '#FFFFFF',
  },
  {
    id: 'plum',
    label: 'Plum',
    personality: 'Pavlova Cream, Rhubarb & Soft Rose',
    isDark: false,
    canvasSwatch: '#F2E8D8',
    sidebarSwatch: '#A83F65',
    primarySwatch: '#80546E',
    accentSwatch: '#D99AA8',
    surfaceSwatch: '#FFFFFF',
  },
  {
    id: 'sand',
    label: 'Sand',
    personality: 'Warm Ivory, Earth Brown & Soft Amber',
    isDark: false,
    canvasSwatch: '#FAF7F0',
    sidebarSwatch: '#51432E',
    primarySwatch: '#927044',
    accentSwatch: '#D5AD68',
    surfaceSwatch: '#FFFFFF',
  },
  {
    id: 'graphite',
    label: 'Graphite',
    personality: 'Deep Graphite, Charcoal & Soft Green (Dark)',
    isDark: true,
    canvasSwatch: '#151C19',
    sidebarSwatch: '#26332D',
    primarySwatch: '#82B99A',
    accentSwatch: '#A7D2B6',
    surfaceSwatch: '#202925',
  },
];

const THEME_MAP = new Map<string, ThemeMeta>(THEME_OPTIONS.map((theme) => [theme.id, theme]));

const LEGACY_THEME_MAP: Record<string, Theme> = {
  sage: 'forest',
  sky: 'ocean',
  peach: 'plum',
};

const THEME_KEY = 'lekhyra_theme';
const LEGACY_THEME_KEY = 'bharatledger_theme';

export function normalizeThemePreference(raw: string | null | undefined): Theme {
  if (!raw) return DEFAULT_THEME;
  const trimmed = raw.trim().toLowerCase();
  if (THEME_MAP.has(trimmed)) return trimmed as Theme;
  if (trimmed in LEGACY_THEME_MAP) return LEGACY_THEME_MAP[trimmed];
  return DEFAULT_THEME;
}

const ThemeContext = createContext<{
  theme: Theme;
  themeMeta: ThemeMeta;
  density: Density;
  setTheme: (theme: Theme) => void;
  setDensity: (density: Density) => void;
}>({
  theme: DEFAULT_THEME,
  themeMeta: THEME_OPTIONS[0],
  density: 'compact',
  setTheme: () => {},
  setDensity: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [density, setDensity] = useState<Density>(() => {
    try {
      const saved = localStorage.getItem(DENSITY_KEY);
      if (saved === 'comfortable' || saved === 'spacious') return saved;
    } catch {
      // ignore
    }
    return 'compact';
  });

  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY);
      const resolved = normalizeThemePreference(saved);
      if (saved && saved !== resolved) {
        localStorage.setItem(THEME_KEY, resolved);
      }
      return resolved;
    } catch {
      return DEFAULT_THEME;
    }
  });

  const setTheme = (nextTheme: Theme) => {
    setThemeState(normalizeThemePreference(nextTheme));
  };

  const themeMeta = THEME_MAP.get(theme) || THEME_OPTIONS[0];

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'graphite');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
    try {
      localStorage.setItem(DENSITY_KEY, density);
    } catch {
      // ignore
    }
  }, [density]);

  return (
    <ThemeContext.Provider value={{ theme, themeMeta, density, setTheme, setDensity }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
