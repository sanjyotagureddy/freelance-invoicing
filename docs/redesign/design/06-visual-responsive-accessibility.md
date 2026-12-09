# Visual, Responsive and Accessibility Specification

## Visual direction

The visual language is calm, trustworthy and lightly distinctive. It should not look like a generic admin template, but it must not use decoration at the expense of financial clarity.

Use the approved five-theme system (`Forest` as default, plus `Ocean`, `Plum`, `Sand`, and dark `Graphite`, migrating legacy `sage`, `sky`, and `peach` values):

- Neutral, readable surfaces; large accent blocks must not compete with financial data.
- Consistent Lekhyra mark; no alternate logo treatments.
- Semantic tokens include `--border-strong` (3:1 control borders), `--brand-accent-strong` (3:1 icon/marker contrast), and `--text-link` (4.5:1 link contrast on canvas and selected rows).

Polish comes from alignment, whitespace, type hierarchy and consistent components—not gradients, excessive shadows or a different card style on every page.

## Typography

Use bundled Manrope to preserve local/offline behavior.

| Role                    | Target                 |
| ----------------------- | ---------------------- |
| Page title              | 24–28px, semibold/bold |
| Section title           | 17–18px, semibold      |
| Body/form value         | 14px                   |
| Table content           | 13–14px                |
| Metadata/helper         | 12px                   |
| KPI amount              | 26–32px, semibold/bold |
| Dense financial figures | Tabular numerals       |

Use approved font weights only. Financial amounts align consistently and use standard currency formatting.

## Layout and spacing

Use a 4px spacing scale. Align headers, filters, tables and cards to a shared grid.

Recommended standards:

- Standard input/select: 40px desktop.
- Large primary action: 44px desktop.
- Touch-oriented control: 48px where practical.
- Icon-only target: minimum 40px desktop, 44px touch.
- Table row: 48px desktop; 56px or card treatment on touch.
- Card radius: 10–12px.
- Dialog radius: 14–16px.
- Card padding: 16–20px.
- Form section gap: 20–24px.

Compact density is a preference, not permission to make hit targets inaccessible.

## Semantic colors

Use semantic tokens for primary, muted, border, surface, focus and status colors. Avoid raw hex values scattered through components.

- Paid/success: green.
- Due/attention: amber.
- Overdue/error: red.
- Informational/selected: blue or primary.
- Draft/neutral: grey.

Every status combines color with text and/or icon/shape. Color alone never communicates state. Meet WCAG AA text contrast and keep control/focus boundaries distinguishable.

## Shared component inventory

Create consistent primitives for PageContainer, PageHeader, SectionHeader, Button, IconButton, Input, CurrencyInput, Select/Combobox, DatePicker, FilterBar, SavedViewTabs, DataTable, Pagination, ResponsiveRecordCard, StatusBadge, StatCard, EmptyState, Skeleton, RetryAlert, Dialog, ConfirmDialog, Drawer, Timeline and Toast.

A shared component owns focus, disabled, loading, error and accessible-label behavior. Pages compose components rather than reimplementing them.

## Motion and micro-interactions

Motion should make the interface feel responsive and alive without distracting from financial data or slowing down workflows:

- **Button and control feedback:** `Button` and `IconButton` primitives must provide tactile click/press feedback (e.g., subtle `active` press/scale compression) alongside smooth hover, focus-ring and loading-state transitions (120–180ms).
- **Numeric count-up and count-down:** When KPI figures (`StatCard`) or live summary totals change, animate smoothly from the previous value to the new value over a short, bounded duration (250–400ms ease-out). Pair with `tabular-nums` so digits do not jitter horizontally, animate only from authoritative values, and never block user input.
- **Overlays and feedback:** `Dialog`, `ConfirmDialog`, `Drawer`, dropdowns/popovers and `Toast` notifications use subtle enter/exit transitions (opacity with slight slide or scale, 150–220ms).
- **Navigation, tabs and lists:** `SavedViewTabs`, navigation items, expandable sections, `DataTable` rows and `ResponsiveRecordCard`s use subtle state transitions for hover, active selection and expand/collapse; loading states use calm `Skeleton` placeholders rather than abrupt layout jumps.
- **Reduced motion:** Under `prefers-reduced-motion: reduce`, skip count-up/down interpolation (display the target number immediately) and disable transform/slide animations in favor of instant or minimal opacity transitions.

## Responsive breakpoints

| Target       |       Width | Expected behavior                                               |
| ------------ | ----------: | --------------------------------------------------------------- |
| Wide desktop |     1440px+ | Full sidebar, multi-column KPIs, wide tables                    |
| Laptop       | 1024–1439px | Compact sidebar, narrower content, no squeezed forms            |
| Tablet       |  768–1023px | Drawer navigation, two-column cards, stacked forms              |
| Mobile       |   390–767px | Single-column content, record cards, full-width primary actions |
| Small mobile |   320–389px | No horizontal page overflow; essential actions visible          |

Do not scale down a wide desktop table on mobile. Convert records into compact cards with the most important fields and a clear action. Put secondary filters in a drawer/sheet. Keep invoice summary readable and scrollable without a nested PDF pane.

## Ergonomics

- Persistent labels; placeholders do not replace labels.
- Predictable tab order matching reading order.
- Primary actions in consistent locations.
- **List-first directory & management screens:** Pages such as Banking, Clients, Services & Items, Businesses, and other catalog/management lists must default to the record list (or an `EmptyState` with a primary Create action when no records exist). Do not render a persistent inline creation box on the main view; open a `Dialog` (modal popup) from the primary Create/Add button to create or edit records.
- Do not make a whole card clickable when it contains multiple actions.
- Clear hover, pressed, focus, disabled and loading states.
- Destructive actions separated from primary actions.
- Confirm irreversible lifecycle changes.
- Preserve form data after server errors.
- Inline field errors plus summary for long forms.
- No success feedback before server confirmation.
- Shortcuts are discoverable and never the only way to perform an action.

## Accessibility baseline

Target WCAG 2.2 AA for critical workflows:

- Keyboard-only navigation across shell, lists, dialogs and forms.
- Visible focus not obscured by sticky elements.
- Correct labels, names, roles and announced validation errors.
- Dialog focus trap, initial focus and focus restoration.
- 200% zoom without loss of functionality.
- 320 CSS pixel reflow without page-level horizontal scrolling.
- 4.5:1 contrast for normal text; 3:1 for large text and essential non-text UI boundaries/indicators.
- Reduced-motion preference respected.
- Charts have text/table equivalents.
- Tables have proper headers and accessible row/action names.
- Status is not color-only.
- Touch targets are comfortably operable.

## Visual QA

For each redesigned page, capture at 1440, 1024, 768 and 390px. Inspect alignment, density, truncation, focus, overflow and action hierarchy. Test realistic large data, long names/descriptions, empty data and API failure. Test theme variants and high zoom.

A screenshot proves appearance, not behavior. Pair visual review with interaction tests.
