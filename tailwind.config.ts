import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'Manrope', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'monospace'],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        'surface-muted': 'var(--bg-surface-muted)',
        brand: {
          navy: 'var(--bl-navy-950)',
          primary: 'var(--accent-primary)',
          hover: 'var(--accent-primary-hover)',
          amber: 'var(--accent-amber)',
        },
        maxWidth: {
          page: 'var(--content-max-width)',
        },
        boxShadow: {
          'pastel-sm': 'var(--bl-shadow-sm)',
          'pastel-md': 'var(--bl-shadow-md)',
        },
      },
    },
  },
  plugins: [],
};

export default config;
