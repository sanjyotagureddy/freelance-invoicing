import type { ReactNode } from 'react';

export function AuthenticatedLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen w-screen max-w-[100vw] min-w-0 overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-lg focus:bg-[var(--accent-primary)] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-[var(--accent-primary-foreground)] focus:shadow-lg"
      >
        Skip to main content
      </a>
      {children}
    </div>
  );
}
