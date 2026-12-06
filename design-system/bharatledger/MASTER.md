# BharatLedger Design System — Master Specification

Generated using `ui-ux-pro-max`, `design-system`, `brand`, and `ui-styling` skill guidelines.

## 1. Brand & Visual Direction

- **Product**: BharatLedger — Offline Indian GST, TDS & Banking Desktop Suite
- **Visual Style**: Swiss Fintech Precision — crisp high-contrast surfaces, trust-navy navigation rail, royal blue primary actions, gold-amber tax-credit accents (harmonized with the BharatLedger folded-corner Rupee emblem), and emerald settlement indicators.
- **Density**: Dashboard-calibrated (4px / 8px base rhythm, compact tables, tabular-numerals on all financial columns).

## 2. Three-Layer Token Architecture

- **Layer 1 (Primitives)**: `--bl-navy-950`, `--bl-blue-600`, `--bl-amber-600`, `--bl-emerald-600`, `--bl-red-600`, `--bl-slate-*`, `--bl-space-*`, `--bl-radius-*`.
- **Layer 2 (Semantic)**: `--bg-canvas`, `--bg-surface`, `--bg-surface-muted`, `--text-primary`, `--text-secondary`, `--text-muted`, `--border-default`, `--accent-primary`, `--accent-secondary`, `--status-success`, `--status-warning`, `--status-danger`, `--focus-ring`.
- **Layer 3 (Component)**: `--btn-height`, `--btn-radius`, `--card-bg`, `--card-border`, `--card-radius`, `--input-bg`, `--input-border`, `--sidebar-bg`, `--sidebar-fg`.
- **Theme Parity**: Full Light and Dark mode semantic token sets in `src/index.css` (`:root` and `.dark`), maintaining >= 4.5:1 text contrast and >= 3:1 UI/icon boundary contrast.

## 3. Typography & Hierarchy

- **UI Sans**: `'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, sans-serif`
- **Financial / Code Mono**: `'JetBrains Mono', 'Cascadia Code', Consolas, monospace`
- **Numeric Discipline**: `font-variant-numeric: tabular-nums` on every currency, rate, GSTIN, PAN, SAC, and balance column.

## 4. Iconography & Accessibility Rules

- **Icon Library**: `@phosphor-icons/react` exclusively (`duotone` for KPI & empty-state anchors, `regular` for navigation & action controls). Zero structural emojis.
- **Accessibility**:
  - Skip-to-content link (`#main-content`)
  - Visible `focus-visible:ring-2` on every interactive control and modal element
  - `aria-hidden="true"` on decorative icons beside visible text; `aria-label` on icon-only controls
  - Accessible modal dialogs (`role="dialog"`, `aria-modal="true"`, Escape-to-close)
  - Reduced-motion support (`motion-reduce:transition-none`)
  - Inline error alerts with retry actions and preserved form state on failed saves
