import React from 'react';
import { Keyboard } from '@phosphor-icons/react';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Button } from './ui/button';

interface ShortcutRow {
  keys: string[];
  label: string;
}

const SHORTCUT_GROUPS: Array<{ title: string; items: ShortcutRow[] }> = [
  {
    title: 'Actions',
    items: [
      { keys: ['Ctrl / ⌘', 'K'], label: 'Open command palette' },
      { keys: ['/'], label: 'Open global search & command palette' },
      { keys: ['N'], label: 'New invoice' },
      { keys: ['P'], label: 'Record payment' },
      { keys: ['C'], label: 'New client' },
      { keys: ['Ctrl', 'Shift', 'L'], label: 'Lock workspace (when Quick Lock enabled)' },
      { keys: ['?'], label: 'Show keyboard shortcuts' },
      { keys: ['Esc'], label: 'Close open dialog or drawer' },
    ],
  },
  {
    title: 'Navigation (press G then key)',
    items: [
      { keys: ['G', 'O'], label: 'Go to Overview' },
      { keys: ['G', 'I'], label: 'Go to Invoices' },
      { keys: ['G', 'R'], label: 'Go to Payments & Receivables' },
      { keys: ['G', 'C'], label: 'Go to Clients & Services' },
      { keys: ['G', 'G'], label: 'Go to GST' },
      { keys: ['G', 'T'], label: 'Go to TDS' },
      { keys: ['G', 'B'], label: 'Go to Banking' },
      { keys: ['G', 'P'], label: 'Go to Reports' },
      { keys: ['G', 'S'], label: 'Go to Settings & Security' },
    ],
  },
];

export const KeyboardShortcutsDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ open, onOpenChange }) => {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClassName="max-w-xl"
      labelledBy="keyboard-shortcuts-title"
    >
      <DialogHeader
        titleId="keyboard-shortcuts-title"
        title={
          <span className="inline-flex items-center gap-2">
            <Keyboard className="h-5 w-5 text-[var(--accent-primary)]" weight="duotone" />
            <span>Keyboard Shortcuts</span>
          </span>
        }
        subtitle="Navigate faster across workspaces, invoices, and receivables."
        onClose={() => onOpenChange(false)}
      />
      <DialogBody className="space-y-5">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {group.title}
            </h3>
            <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
              {group.items.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-sm"
                >
                  <span className="text-[var(--text-primary)]">{item.label}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.keys.map((k, idx) => (
                      <React.Fragment key={`${item.label}-${k}`}>
                        {idx > 0 && <span className="text-xs text-[var(--text-muted)]">+</span>}
                        <kbd className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--text-primary)] shadow-sm">
                          {k}
                        </kbd>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
