import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from '@phosphor-icons/react';
import { cn } from '../../lib/utils';
import { Button } from './button';

const DialogContext = createContext<{ requestClose: () => void } | null>(null);

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      (el.getAttribute('aria-hidden') !== 'true' && el.offsetParent !== null) ||
      el === document.activeElement ||
      getComputedStyle(el).position === 'fixed'
  );
}

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  maxWidthClassName?: string;
  labelledBy?: string;
  dirty?: boolean;
  discardPrompt?: string;
  closeOnBackdrop?: boolean;
}

export function Dialog({
  open,
  onOpenChange,
  children,
  maxWidthClassName = 'max-w-3xl',
  labelledBy,
  dirty = false,
  discardPrompt = 'You have unsaved changes. Are you sure you want to close and discard them?',
  closeOnBackdrop = false,
}: DialogProps) {
  const portalRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const discardTitleId = useId();

  useEffect(() => {
    if (!open) {
      setConfirmingDiscard(false);
    }
  }, [open]);

  const requestClose = useCallback(() => {
    if (dirty) {
      setConfirmingDiscard(true);
      return;
    }
    onOpenChange(false);
  }, [dirty, onOpenChange]);

  // Move focus into dialog when opened and restore previously focused element on close
  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const raf = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const autoFocusTarget = panel.querySelector<HTMLElement>('[data-autofocus="true"]');
      if (autoFocusTarget) {
        autoFocusTarget.focus();
        return;
      }
      const focusables = getFocusableElements(panel);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        panel.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && document.contains(prev)) {
        prev.focus();
      }
    };
  }, [open]);

  // Focus Keep Editing button when unsaved changes confirmation appears
  useEffect(() => {
    if (confirmingDiscard) {
      keepEditingRef.current?.focus();
    }
  }, [confirmingDiscard]);

  // Make background siblings inert and hidden from assistive technology while dialog is open
  useEffect(() => {
    if (!open) return;
    const portalNode = portalRef.current;
    const restored: Array<{
      el: HTMLElement;
      prevAriaHidden: string | null;
      prevInert: boolean;
    }> = [];

    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child === portalNode) continue;
      if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE') continue;
      const prevAriaHidden = child.getAttribute('aria-hidden');
      const prevInert = Boolean((child as HTMLElement & { inert?: boolean }).inert);
      child.setAttribute('aria-hidden', 'true');
      if ('inert' in child) {
        (child as HTMLElement & { inert: boolean }).inert = true;
      }
      restored.push({ el: child, prevAriaHidden, prevInert });
    }

    return () => {
      for (const item of restored) {
        if (item.prevAriaHidden === null) {
          item.el.removeAttribute('aria-hidden');
        } else {
          item.el.setAttribute('aria-hidden', item.prevAriaHidden);
        }
        if ('inert' in item.el) {
          (item.el as HTMLElement & { inert: boolean }).inert = item.prevInert;
        }
      }
    };
  }, [open]);

  // Handle Escape and Tab focus trap
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmingDiscard) {
          setConfirmingDiscard(false);
        } else {
          requestClose();
        }
        return;
      }

      if (e.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          e.preventDefault();
          panel.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !panel.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !panel.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmingDiscard, requestClose]);

  if (!open) return null;

  return createPortal(
    <DialogContext.Provider value={{ requestClose }}>
      <div
        ref={portalRef}
        className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop-scrim)] p-4 backdrop-blur-[2px] animate-fade-in"
        onMouseDown={(e) => {
          if (closeOnBackdrop && e.target === e.currentTarget) {
            requestClose();
          }
        }}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={labelledBy}
          tabIndex={-1}
          className={cn(
            'w-full max-h-[90vh] overflow-y-auto rounded-[var(--dialog-radius)] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--bl-shadow-md)] focus:outline-none animate-dialog-in',
            maxWidthClassName
          )}
        >
          {confirmingDiscard && (
            <div
              role="alertdialog"
              aria-labelledby={discardTitleId}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-6 py-3 text-xs text-[var(--status-warning)]"
            >
              <span id={discardTitleId} className="font-semibold">
                {discardPrompt}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  ref={keepEditingRef}
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmingDiscard(false)}
                >
                  Keep Editing
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setConfirmingDiscard(false);
                    onOpenChange(false);
                  }}
                >
                  Discard Changes
                </Button>
              </div>
            </div>
          )}
          {children}
        </div>
      </div>
    </DialogContext.Provider>,
    document.body
  );
}

export function DialogHeader({
  title,
  subtitle,
  titleId,
  onClose,
  badge,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  titleId?: string;
  onClose?: () => void;
  badge?: React.ReactNode;
}) {
  const ctx = useContext(DialogContext);
  const handleClose = () => {
    if (ctx) {
      ctx.requestClose();
    } else {
      onClose?.();
    }
  };

  return (
    <div className="flex items-start justify-between gap-4 border-b border-[var(--border-default)] px-6 py-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 id={titleId} className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
            {title}
          </h2>
          {badge}
        </div>
        {subtitle && <p className="mt-1 text-xs text-[var(--text-secondary)]">{subtitle}</p>}
      </div>
      {(onClose || ctx) && (
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close dialog"
          className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-6 space-y-5', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 px-6 py-3.5',
        className
      )}
      {...props}
    />
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  onConfirm,
  danger = false,
  busy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  danger?: boolean;
  busy?: boolean;
}) {
  const titleId = useId();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      labelledBy={titleId}
      maxWidthClassName="max-w-md"
    >
      <DialogHeader title={title} titleId={titleId} onClose={() => onOpenChange(false)} />
      <DialogBody>
        <div className="text-sm leading-relaxed text-[var(--text-secondary)]">{description}</div>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          loading={busy}
          onClick={() => void onConfirm()}
        >
          {confirmLabel}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
