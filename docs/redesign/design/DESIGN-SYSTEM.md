# Lekhyra v2.0 Design System

**Status:** Phase 2 implementation draft  
**Visual direction:** Soft pastel, fully light  
**Default theme:** Soft Sage

## Brand rules

- Use the pastel SVG mark from `public/logo.svg` in application UI.
- Keep clear space equal to one quarter of the logo width on every side.
- Minimum logo size: 24px for navigation; 40px for onboarding and branded
  surfaces.
- Never place the logo on a dark background or add a dark badge behind it.
- Do not stretch, outline, recolor individual elements or add gradients inside
  the mark.

## Pastel themes

| Theme      | Default use                       | Primary   |
| ---------- | --------------------------------- | --------- |
| Soft Sage  | Canonical/default                 | `#49765e` |
| Soft Sky   | User-selectable light alternative | `#557d95` |
| Soft Peach | User-selectable light alternative | `#a36c4f` |

Legacy dark and removed theme preferences migrate to Soft Sage. Dark mode is
not supported in v2.0.

## Typography

Manrope is bundled locally through `@fontsource/manrope`; no runtime Google
request is required. This preserves offline use and the existing
Content-Security-Policy.

| Use                | Size/weight       | Tailwind examples        |
| ------------------ | ----------------- | ------------------------ |
| Page title         | 24px / 700        | `text-2xl font-bold`     |
| Section/card title | 16–18px / 600–700 | `text-base` or `text-lg` |
| Body               | 14px / 400–500    | `text-sm`                |
| Label/caption      | 12px / 500–600    | `text-xs`                |
| Financial values   | 14–20px / 600–700 | `tabular-nums`           |

Allowed Manrope weights: 400, 500, 600 and 700. Do not introduce additional
weights or font families without a design-system exception.

## Display density

Settings & Security → Display Preferences provides a persisted density control:

| Mode        | Intended screen/use                                        |
| ----------- | ---------------------------------------------------------- |
| Compact     | Default for 13–14 inch laptops and dense desktop workflows |
| Comfortable | Larger laptops or mixed-density preference                 |
| Spacious    | Large monitors and touch-oriented use                      |

Density controls page gutters, card padding, shared control height, section
gaps and table-row height. It does not change financial values, behavior or
information hierarchy.

## Iconography

- Library: Phosphor React.
- Navigation and standard actions use `regular`.
- KPI and empty-state anchors may use `duotone`.
- Standard icon size: 16px (`h-4 w-4`).
- KPI/empty-state icon size: 20–24px.
- Decorative icons beside visible labels use `aria-hidden="true"`.
- Icon-only controls require `aria-label` and a 40px target.
- Do not use emoji or mixed icon libraries.

## Spacing and sizing

The spacing system is a 4px scale:

| Token           | Size |
| --------------- | ---: |
| `--bl-space-1`  |  4px |
| `--bl-space-2`  |  8px |
| `--bl-space-3`  | 12px |
| `--bl-space-4`  | 16px |
| `--bl-space-5`  | 20px |
| `--bl-space-6`  | 24px |
| `--bl-space-8`  | 32px |
| `--bl-space-10` | 40px |
| `--bl-space-12` | 48px |

Frozen component dimensions:

| Element                      | Height/size |
| ---------------------------- | ----------: |
| Compact button               |        32px |
| Standard button/input/select |        40px |
| Large button                 |        44px |
| Sidebar item                 |        40px |
| Standard table row           |        48px |
| Card padding                 |        20px |
| Card radius                  |        12px |
| Dialog radius                |        16px |
| Default content maximum      |      1440px |

## Borders, depth and motion

- Default border: semantic `--border-default`.
- Strong/control border: semantic `--border-strong`.
- Card and control radius: 8–12px.
- Dialog and major overlay radius: 16px.
- Use soft shadows only; avoid dark heavy elevation.
- Standard transition: 150ms color/opacity.
- Respect `prefers-reduced-motion` with `motion-reduce`.
- Do not animate financial values or page state without a usability reason.

## Semantic colors

Never hard-code status meaning when a semantic token exists:

| Meaning        | Tokens                                                               |
| -------------- | -------------------------------------------------------------------- |
| Success        | `--status-success`, `--status-success-bg`, `--status-success-border` |
| Warning        | `--status-warning`, `--status-warning-bg`, `--status-warning-border` |
| Danger         | `--status-danger`, `--status-danger-bg`, `--status-danger-border`    |
| Primary/action | `--accent-primary`, hover/soft/border variants                       |
| Focus          | `--focus-ring`                                                       |

Status must combine text, icon or shape with color. Color alone is not enough.
Core primary and text-muted foregrounds meet at least 4.5:1 contrast against
white in all approved themes. Control boundaries are verified at 3:1 or above
during page visual QA.

## Component inventory

| Component                            | Location                            |
| ------------------------------------ | ----------------------------------- |
| PageContainer/PageHeader/PageSection | `src/components/ui/layout.tsx`      |
| Button                               | `src/components/ui/button.tsx`      |
| Input/Select/Textarea/Switch         | `src/components/ui/input.tsx`       |
| Custom Combobox                      | `src/components/ui/combobox.tsx`    |
| DatePicker                           | `src/components/ui/date-picker.tsx` |
| Badge                                | `src/components/ui/badge.tsx`       |
| Card                                 | `src/components/ui/card.tsx`        |
| StatCard                             | `src/components/ui/stat-card.tsx`   |
| Table/Pagination                     | `src/components/ui/table.tsx`       |
| FilterBar                            | `src/components/ui/filter-bar.tsx`  |
| EmptyState                           | `src/components/ui/empty-state.tsx` |
| Skeleton/CardSkeleton                | `src/components/ui/skeleton.tsx`    |
| Alert with retry                     | `src/components/ui/alert.tsx`       |
| Dialog/ConfirmDialog                 | `src/components/ui/dialog.tsx`      |
| Drawer                               | `src/components/ui/drawer.tsx`      |
| Toast                                | `src/lib/toast.tsx`                 |
| Timeline                             | `src/components/ui/timeline.tsx`    |

## Showcase

Open `/design-system` in web development to view all major components and
theme variants. The page is an internal reference and must not appear in
end-user navigation until explicitly approved for diagnostics.

The showcase includes:

- Actions and icon controls
- Inputs, selects, date and filters
- KPI cards
- Status badges and alerts
- Standard table
- Loading and empty states
- Confirmation, dialog and drawer patterns
- Toast feedback
- Activity timeline
- Theme switching

## Safe migration plan

Migrate in vertical slices:

1. Shell and navigation
2. Overview
3. Invoice list and detail
4. Invoice builder
5. Clients/services
6. Receivables/payments
7. Tax, banking and reports
8. Administration and recovery

Each slice must:

- Replace page headers with `PageHeader`.
- Wrap content with `PageContainer` and `PageSection`.
- Reuse shared controls, table and feedback states.
- Remove now-unused compatibility classes only after the page no longer uses
  them.
- Preserve server requests and domain behavior.
- Run the focused UI tests and a pastel screenshot at the page's supported
  widths.

Do not combine component migration with financial rule or schema changes.
