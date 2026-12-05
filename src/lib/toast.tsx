import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle, Warning, Info, X } from '@phosphor-icons/react';

export interface ToastInput {
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<{ notify: (t: ToastInput) => void }>({
  notify: () => {},
});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const notify = useCallback((t: ToastInput) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev, { ...t, id }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((x) => x.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[100] flex w-full max-w-sm flex-col gap-2 pointer-events-none"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border p-3.5 shadow-lg bg-[var(--bg-surface)] ${
              item.type === 'success'
                ? 'border-[var(--status-success-border)]'
                : item.type === 'error'
                  ? 'border-[var(--status-danger-border)]'
                  : 'border-indigo-200 dark:border-indigo-800/70'
            }`}
          >
            {item.type === 'success' && (
              <CheckCircle
                className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
                weight="duotone"
                aria-hidden="true"
              />
            )}
            {item.type === 'error' && (
              <Warning
                className="h-4 w-4 text-[var(--status-danger)] shrink-0 mt-0.5"
                weight="duotone"
                aria-hidden="true"
              />
            )}
            {item.type === 'info' && (
              <Info
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
                weight="duotone"
                aria-hidden="true"
              />
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)]">{item.title}</div>
              {item.description && (
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 break-words">
                  {item.description}
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
