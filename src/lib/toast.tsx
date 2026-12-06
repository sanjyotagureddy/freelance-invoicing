import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { CheckCircle, Warning, Info, X } from '@phosphor-icons/react';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastInput {
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<{ notify: (t: ToastInput) => void }>({
  notify: () => {},
});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());
  const seqRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const notify = useCallback((t: ToastInput) => {
    seqRef.current += 1;
    const id = Date.now() * 1000 + (seqRef.current % 1000);
    setItems((prev) => [...prev, { ...t, id }]);
    const duration = t.durationMs ?? (t.action ? 7000 : 4500);
    const timer = window.setTimeout(() => {
      timersRef.current.delete(id);
      setItems((prev) => prev.filter((x) => x.id !== id));
    }, duration);
    timersRef.current.set(id, timer);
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
                  : 'border-[var(--accent-primary-border)]'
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
                <div className="text-xs text-[var(--text-secondary)] mt-0.5 break-words">
                  {item.description}
                </div>
              )}
              {item.action && (
                <button
                  type="button"
                  onClick={() => {
                    const fn = item.action?.onClick;
                    dismiss(item.id);
                    if (fn) void fn();
                  }}
                  className="mt-1.5 inline-flex items-center rounded border border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  {item.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
              onClick={() => dismiss(item.id)}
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
