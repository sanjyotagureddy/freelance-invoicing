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

export type AppFont =
  | 'manrope'
  | 'inter'
  | 'ibm-plex-sans'
  | 'plus-jakarta-sans'
  | 'dm-sans'
  | 'nunito-sans'
  | 'roboto'
  | 'ubuntu';
const FONT_KEY = 'lekhyra_font';

export type AppFontSize = 'sm' | 'md' | 'lg';
const FONT_SIZE_KEY = 'lekhyra_font_size';

export type AppFontWeight = 'regular' | 'medium' | 'semibold';
const FONT_WEIGHT_KEY = 'lekhyra_font_weight';

export const FONT_SIZE_MAP: Record<AppFontSize, { label: string; rootPx: string }> = {
  sm: { label: 'Small (14.5px)', rootPx: '14.5px' },
  md: { label: 'Default (16px)', rootPx: '16px' },
  lg: { label: 'Large (17.5px)', rootPx: '17.5px' },
};

export const FONT_WEIGHT_MAP: Record<AppFontWeight, { label: string; weight: string }> = {
  regular: { label: 'Regular (400)', weight: '400' },
  medium: { label: 'Medium (500)', weight: '500' },
  semibold: { label: 'Semibold (600)', weight: '600' },
};

export interface FontMeta {
  id: AppFont;
  label: string;
  description: string;
  stack: string;
}

export const FONT_OPTIONS: FontMeta[] = [
  {
    id: 'manrope',
    label: 'Manrope',
    description: 'Default geometric sans — balanced for dashboards and ₹ figures',
    stack: "'Manrope', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'inter',
    label: 'Inter',
    description: 'High-legibility UI & tabular numbers for dense financial tables',
    stack: "'Inter', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'ibm-plex-sans',
    label: 'IBM Plex Sans',
    description: 'Crisp accounting & ledger typeface with clear digit distinction',
    stack: "'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'plus-jakarta-sans',
    label: 'Plus Jakarta Sans',
    description: 'Modern, warm studio sans for calm workspace ergonomics',
    stack: "'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'dm-sans',
    label: 'DM Sans',
    description: 'Crisp fintech geometric sans with clean spacing at small sizes',
    stack: "'DM Sans', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'nunito-sans',
    label: 'Nunito Sans',
    description: 'Balanced humanist sans for long invoices and dense tables',
    stack: "'Nunito Sans', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'roboto',
    label: 'Roboto',
    description: 'Clean, neutral Google sans built for crisp UIs and numeric clarity',
    stack: "'Roboto', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'ubuntu',
    label: 'Ubuntu',
    description: 'Distinctive humanist sans with smooth curves and readable figures',
    stack: "'Ubuntu', 'Segoe UI', system-ui, sans-serif",
  },
];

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
  font: AppFont;
  fontSize: AppFontSize;
  fontWeight: AppFontWeight;
  setTheme: (theme: Theme) => void;
  setDensity: (density: Density) => void;
  setFont: (font: AppFont) => void;
  setFontSize: (size: AppFontSize) => void;
  setFontWeight: (weight: AppFontWeight) => void;
}>({
  theme: DEFAULT_THEME,
  themeMeta: THEME_OPTIONS[0],
  density: 'compact',
  font: 'manrope',
  fontSize: 'md',
  fontWeight: 'regular',
  setTheme: () => {},
  setDensity: () => {},
  setFont: () => {},
  setFontSize: () => {},
  setFontWeight: () => {},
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

  const [font, setFontState] = useState<AppFont>(() => {
    try {
      const saved = localStorage.getItem(FONT_KEY);
      if (
        saved === 'manrope' ||
        saved === 'inter' ||
        saved === 'ibm-plex-sans' ||
        saved === 'plus-jakarta-sans' ||
        saved === 'dm-sans' ||
        saved === 'nunito-sans' ||
        saved === 'roboto' ||
        saved === 'ubuntu'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'manrope';
  });

  const setFont = (nextFont: AppFont) => {
    setFontState(nextFont);
  };

  const [fontSize, setFontSize] = useState<AppFontSize>(() => {
    try {
      const saved = localStorage.getItem(FONT_SIZE_KEY);
      if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved;
    } catch {
      // ignore
    }
    return 'md';
  });

  const [fontWeight, setFontWeight] = useState<AppFontWeight>(() => {
    try {
      const saved = localStorage.getItem(FONT_WEIGHT_KEY);
      if (saved === 'regular' || saved === 'medium' || saved === 'semibold') return saved;
    } catch {
      // ignore
    }
    return 'regular';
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

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.font = font;
    const fontMeta = FONT_OPTIONS.find((f) => f.id === font) || FONT_OPTIONS[0];
    root.style.setProperty('--font-sans', fontMeta.stack);
    try {
      localStorage.setItem(FONT_KEY, font);
    } catch {
      // ignore
    }
  }, [font]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.fontSize = fontSize;
    root.style.fontSize = FONT_SIZE_MAP[fontSize].rootPx;
    try {
      localStorage.setItem(FONT_SIZE_KEY, fontSize);
    } catch {
      // ignore
    }
  }, [fontSize]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.fontWeight = fontWeight;
    root.style.setProperty('--font-weight-body', FONT_WEIGHT_MAP[fontWeight].weight);
    try {
      localStorage.setItem(FONT_WEIGHT_KEY, fontWeight);
    } catch {
      // ignore
    }
  }, [fontWeight]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        themeMeta,
        density,
        font,
        fontSize,
        fontWeight,
        setTheme,
        setDensity,
        setFont,
        setFontSize,
        setFontWeight,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
