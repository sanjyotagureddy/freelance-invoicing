import React, { useEffect, useMemo, useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { cn } from '../lib/utils';
import { Dialog, DialogBody, DialogHeader } from './ui/dialog';
import { Input } from './ui/input';

export interface CommandPaletteItem {
  id: string;
  group: 'Actions' | 'Navigation';
  label: string;
  description?: string;
  keywords?: string;
  shortcut?: string[];
  icon?: React.ReactNode;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: CommandPaletteItem[];
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onOpenChange, items }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const haystack = [item.label, item.description || '', item.keywords || '', item.group]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runItem = (item: CommandPaletteItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    item.onSelect();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((idx) => (idx - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(filtered.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(filtered[activeIndex]);
    }
  };

  const activeItem = filtered[activeIndex];
  const groups: Array<'Actions' | 'Navigation'> = ['Actions', 'Navigation'];

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidthClassName="max-w-lg"
      labelledBy="command-palette-title"
      closeOnBackdrop
    >
      <DialogHeader
        titleId="command-palette-title"
        title="Command Palette"
        subtitle="Jump to any workspace or run quick actions"
        onClose={() => onOpenChange(false)}
      />
      <DialogBody className="space-y-3 pt-3">
        <div className="relative">
          <MagnifyingGlass
            className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            data-autofocus="true"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeItem ? `cmd-opt-${activeItem.id}` : undefined}
            aria-label="Search commands and destinations"
            className="pl-9"
            placeholder="Type a command or destination (e.g. New invoice, Payment, Overview)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>

        <div
          id="command-palette-listbox"
          role="listbox"
          aria-label="Commands"
          className="max-h-80 overflow-y-auto space-y-3 pr-0.5"
        >
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              No matching commands found.
            </div>
          ) : (
            groups.map((groupName) => {
              const groupItems = filtered.filter((i) => i.group === groupName);
              if (groupItems.length === 0) return null;
              return (
                <div key={groupName} className="space-y-1">
                  <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {groupName}
                  </div>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const idx = filtered.indexOf(item);
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={item.id}
                          id={`cmd-opt-${item.id}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => runItem(item)}
                          className={cn(
                            'w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                            isActive
                              ? 'bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]/70'
                          )}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {item.icon && (
                              <span
                                className={cn(
                                  'shrink-0',
                                  isActive
                                    ? 'text-[var(--accent-primary)]'
                                    : 'text-[var(--text-muted)]'
                                )}
                              >
                                {item.icon}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-[var(--text-primary)] truncate">
                                {item.label}
                              </div>
                              {item.description && (
                                <div className="text-[11px] text-[var(--text-muted)] truncate">
                                  {item.description}
                                </div>
                              )}
                            </div>
                          </div>
                          {item.shortcut && item.shortcut.length > 0 && (
                            <div className="flex items-center gap-1 shrink-0">
                              {item.shortcut.map((key, keyIdx) => (
                                <React.Fragment key={`${item.id}-${keyIdx}`}>
                                  {keyIdx > 0 && (
                                    <span className="text-[10px] text-[var(--text-muted)]">→</span>
                                  )}
                                  <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)] shadow-xs">
                                    {key}
                                  </kbd>
                                </React.Fragment>
                              ))}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogBody>
    </Dialog>
  );
};
