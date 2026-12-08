import React, { createContext, useContext, useEffect, useState } from 'react';

export type Theme = 'sage' | 'sky' | 'peach';

export interface ThemeMeta {
  id: Theme;
  label: string;
  canvasSwatch: string;
  accentSwatch: string;
  sidebarSwatch: string;
}

export type Density = 'compact' | 'comfortable' | 'spacious';
const DENSITY_KEY = 'lekhyra_density';

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'sage',
    label: 'Soft Sage',
    canvasSwatch: '#f7faf8',
    accentSwatch: '#49765e',
    sidebarSwatch: '#e6f1ea',
  },
  {
    id: 'sky',
    label: 'Soft Sky',
    canvasSwatch: '#f7fbfd',
    accentSwatch: '#557d95',
    sidebarSwatch: '#e5f1f6',
  },
  {
    id: 'peach',
    label: 'Soft Peach',
    canvasSwatch: '#fffaf6',
    accentSwatch: '#a36c4f',
    sidebarSwatch: '#f8e9dd',
  },
];

const THEME_MAP = new Map<string, ThemeMeta>(THEME_OPTIONS.map((theme) => [theme.id, theme]));

const THEME_KEY = 'lekhyra_theme';
const LEGACY_THEME_KEY = 'bharatledger_theme';

const ThemeContext = createContext<{
  theme: Theme;
  themeMeta: ThemeMeta;
  density: Density;
  setTheme: (theme: Theme) => void;
  setDensity: (density: Density) => void;
}>({
  theme: 'sage',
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
      if (saved && THEME_MAP.has(saved)) return saved as Theme;
      if (saved) localStorage.setItem(THEME_KEY, 'sage');
    } catch {
      // ignore storage errors
    }
    return 'sage';
  });

  const themeMeta = THEME_MAP.get(theme) || THEME_OPTIONS[0];

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.remove('dark');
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
    <ThemeContext.Provider
      value={{ theme, themeMeta, density, setTheme: setThemeState, setDensity }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
