import { ArrowsInLineHorizontal, Palette } from '@phosphor-icons/react';
import { DensitySwitcher } from '../../components/DensitySwitcher';
import { ThemeSwitcher } from '../../components/ThemeSwitcher';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';

export function DisplayPreferencesSection() {
  return (
    <div className="max-w-2xl">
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
            Personalize the interface theme and spacing. Preferences are saved on this computer and
            apply immediately.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Color theme
                </span>
              </div>
              <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Soft Sage, Soft Sky, or Soft Peach. All supported themes are light and accessible.
              </div>
            </div>
            <ThemeSwitcher />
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
