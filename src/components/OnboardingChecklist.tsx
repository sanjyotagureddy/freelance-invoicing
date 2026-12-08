import { Buildings, Check, FileText, HardDrive, UserPlus, X } from '@phosphor-icons/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';

export function OnboardingChecklist({
  hasBusiness,
  hasClient,
  backupConfigured,
  onCreateBusiness,
  onAddClient,
  onCreateInvoice,
  onDismiss,
}: {
  hasBusiness: boolean;
  hasClient: boolean;
  backupConfigured: boolean;
  onCreateBusiness: () => void;
  onAddClient: () => void;
  onCreateInvoice: () => void;
  onDismiss: () => void;
}) {
  const steps = [
    {
      label: 'Create your account',
      detail: 'Completed securely',
      complete: true,
      icon: Check,
    },
    {
      label: 'Configure recovery',
      detail: backupConfigured
        ? 'Backup folder configured'
        : 'Safe to defer; reminders remain active',
      complete: backupConfigured,
      icon: HardDrive,
    },
    {
      label: 'Add a business profile',
      detail: hasBusiness ? 'Business ready' : 'GST and non-GST businesses are supported',
      complete: hasBusiness,
      icon: Buildings,
    },
    {
      label: 'Add a client',
      detail: hasClient ? 'Client ready' : 'Optional until you create an invoice',
      complete: hasClient,
      icon: UserPlus,
    },
    {
      label: 'Create your first invoice',
      detail: hasBusiness ? 'Open the guided invoice workflow' : 'Available after business setup',
      complete: false,
      icon: FileText,
    },
  ];

  return (
    <Card className="border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)]/35">
      <CardHeader className="flex-row items-start justify-between gap-4 pb-2">
        <div>
          <CardTitle>Finish setting up your workspace</CardTitle>
          <CardDescription>
            Only the steps needed for your first invoice are required. You can safely defer
            backup-folder or client setup.
          </CardDescription>
        </div>
        <button
          type="button"
          aria-label="Dismiss onboarding checklist"
          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)]"
          onClick={onDismiss}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </CardHeader>
      <CardContent className="grid gap-3 pt-3 lg:grid-cols-5">
        {steps.map((step, index) => {
          const Icon = step.icon;
          const isActionable = index === 2 || index === 3 || index === 4;
          const isNext =
            (!hasBusiness && index === 2) ||
            (hasBusiness && !hasClient && index === 3) ||
            (hasBusiness && hasClient && index === 4);
          return (
            <div
              key={step.label}
              className={`rounded-xl border p-3 ${
                isNext
                  ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] shadow-pastel-sm'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)]/70'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                    step.complete
                      ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--accent-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {index + 1}. {step.label}
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {step.detail}
              </p>
              {isNext && isActionable && (
                <Button
                  className="mt-3 w-full"
                  size="sm"
                  variant="primary"
                  onClick={
                    index === 2 ? onCreateBusiness : index === 3 ? onAddClient : onCreateInvoice
                  }
                >
                  Continue
                </Button>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
