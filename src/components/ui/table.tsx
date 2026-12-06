import * as React from 'react';
import { CaretDown, CaretLeft, CaretRight, CaretUp } from '@phosphor-icons/react';
import { cn } from '../../lib/utils';
import { Button } from './button';

export function Table({
  className,
  containerClassName,
  children,
  ...props
}: React.TableHTMLAttributes<HTMLTableElement> & { containerClassName?: string }) {
  return (
    <div
      className={cn(
        'overflow-x-auto overflow-y-auto max-h-[620px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]',
        containerClassName
      )}
    >
      <table className={cn('w-full border-collapse text-left text-sm', className)} {...props}>
        {children}
      </table>
    </div>
  );
}

export function TableHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn(
        'sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-surface-muted)]/95 backdrop-blur-sm text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]',
        className
      )}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn('divide-y divide-[var(--border-default)]', className)} {...props} />;
}

export function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        'transition-colors hover:bg-[var(--bg-surface-muted)]/60 motion-reduce:transition-none',
        className
      )}
      {...props}
    />
  );
}

export function TableHead({
  className,
  scope = 'col',
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope={scope}
      className={cn('px-3.5 py-2.5 font-semibold whitespace-nowrap', className)}
      {...props}
    />
  );
}

export function SortableTableHead({
  label,
  active,
  direction,
  onClick,
  align = 'left',
  className,
}: {
  label: string;
  active: boolean;
  direction: 'asc' | 'desc';
  onClick: () => void;
  align?: 'left' | 'right';
  className?: string;
}) {
  return (
    <TableHead
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(align === 'right' && 'text-right', className)}
    >
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'inline-flex items-center gap-1 uppercase tracking-wider font-semibold hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded',
          align === 'right' && 'flex-row-reverse'
        )}
      >
        <span>{label}</span>
        {active ? (
          direction === 'asc' ? (
            <CaretUp className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
          ) : (
            <CaretDown className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
          )
        ) : null}
      </button>
    </TableHead>
  );
}

export function PaginationBar({
  page,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const selectId = React.useId();
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
      <div>
        Showing{' '}
        <strong className="text-[var(--text-primary)] tabular-nums">
          {start}–{end}
        </strong>{' '}
        of <strong className="text-[var(--text-primary)] tabular-nums">{totalItems}</strong>
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={selectId} className="sr-only">
          Rows per page
        </label>
        <select
          id={selectId}
          className="h-7 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
        >
          <option value={15}>15 / page</option>
          <option value={25}>25 / page</option>
          <option value={50}>50 / page</option>
        </select>
        <Button
          size="sm"
          variant="outline"
          disabled={safePage <= 1}
          aria-label="Previous page"
          onClick={() => onPageChange(safePage - 1)}
        >
          <CaretLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        <span className="tabular-nums font-medium text-[var(--text-primary)]">
          {safePage} / {totalPages}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={safePage >= totalPages}
          aria-label="Next page"
          onClick={() => onPageChange(safePage + 1)}
        >
          <CaretRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn('px-3.5 py-2.5 align-middle text-[var(--text-primary)]', className)}
      {...props}
    />
  );
}

export function sortTableRows<T, K extends string>(
  rows: readonly T[],
  sortKey: K,
  sortDir: 'asc' | 'desc',
  getValue: (row: T, key: K) => string | number
): T[] {
  return [...rows].sort((a, b) => {
    const av = getValue(a, sortKey);
    const bv = getValue(b, sortKey);
    const cmp =
      typeof av === 'number' && typeof bv === 'number'
        ? av - bv
        : String(av).localeCompare(String(bv), undefined, { numeric: true });
    return sortDir === 'asc' ? cmp : -cmp;
  });
}
