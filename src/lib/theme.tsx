import React, { createContext, useContext, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'emerald' | 'warm-paper' | 'ocean' | 'forest';

export interface ThemeMeta {
  id: Theme;
  label: string;
  mode: 'light' | 'dark';
  canvasSwatch: string;
  accentSwatch: string;
  sidebarSwatch: string;
}

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'light',
    label: 'Crisp Slate',
    mode: 'light',
    canvasSwatch: '#f8fafc',
    accentSwatch: '#1d4ed8',
    sidebarSwatch: '#0b1120',
  },
  {
    id: 'emerald',
    label: 'Ledger Mint',
    mode: 'light',
    canvasSwatch: '#f2faf6',
    accentSwatch: '#047857',
    sidebarSwatch: '#063326',
  },
  {
    id: 'warm-paper',
    label: 'Warm Paper',
    mode: 'light',
    canvasSwatch: '#faf5eb',
    accentSwatch: '#b45309',
    sidebarSwatch: '#231710',
  },
  {
    id: 'dark',
    label: 'Midnight Navy',
    mode: 'dark',
    canvasSwatch: '#090e1a',
    accentSwatch: '#3b82f6',
    sidebarSwatch: '#050811',
  },
  {
    id: 'ocean',
    label: 'Deep Nebula',
    mode: 'dark',
    canvasSwatch: '#0b0c1e',
    accentSwatch: '#0ea5e9',
    sidebarSwatch: '#060714',
  },
  {
    id: 'forest',
    label: 'Pine Night',
    mode: 'dark',
    canvasSwatch: '#07140f',
    accentSwatch: '#10b981',
    sidebarSwatch: '#040b08',
  },
];

const THEME_MAP = new Map<string, ThemeMeta>(THEME_OPTIONS.map((t) => [t.id, t]));

const THEME_KEY = 'lekhyra_theme';
const LEGACY_THEME_KEY = 'bharatledger_theme';

const ThemeContext = createContext<{
  theme: Theme;
  isDark: boolean;
  themeMeta: ThemeMeta;
  toggleTheme: () => void;
  setTheme: (t: Theme) => void;
}>({
  theme: 'light',
  isDark: false,
  themeMeta: THEME_OPTIONS[0],
  toggleTheme: () => {},
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY);
      if (saved && THEME_MAP.has(saved)) return saved as Theme;
    } catch {
      // ignore storage errors
    }
    return 'light';
  });

  const themeMeta = THEME_MAP.get(theme) || THEME_OPTIONS[0];
  const isDark = themeMeta.mode === 'dark';

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme, isDark]);

  const toggleTheme = () =>
    setThemeState((t) => (THEME_MAP.get(t)?.mode === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider
      value={{ theme, isDark, themeMeta, toggleTheme, setTheme: setThemeState }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
