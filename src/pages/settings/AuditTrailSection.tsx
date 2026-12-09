import React from 'react';
import { ArrowsClockwise, Clock, MagnifyingGlass } from '@phosphor-icons/react';
import type { AuditChainStatusDTO } from '../../../shared/types';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import {
  PaginationBar,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';

export interface AuditRow {
  id: number;
  business_id: number | null;
  entity_type: string;
  entity_id: number;
  action: string;
  changed_by: string;
  reason: string | null;
  new_values_json: string | null;
  created_at: string;
}

interface AuditTrailSectionProps {
  isAdmin: boolean;
  logs: AuditRow[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  chainStatus: AuditChainStatusDTO | null;
  onSearchChange: (nextSearch: string) => void;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
  onRefresh: () => void;
}

export const AuditTrailSection: React.FC<AuditTrailSectionProps> = ({
  isAdmin,
  logs,
  total,
  page,
  pageSize,
  search,
  chainStatus,
  onSearchChange,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}) => {
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-3">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Clock
              className="h-4 w-4 text-[var(--accent-primary)]"
              weight="duotone"
              aria-hidden="true"
            />
            <span>
              {isAdmin ? 'System & Tax Audit Trail' : 'My Audit History'} ({total})
            </span>
            {chainStatus && (
              <Badge variant={chainStatus.valid ? 'success' : 'danger'}>
                {chainStatus.valid
                  ? `Hash Chain Verified (${chainStatus.checkedEntries})`
                  : `Hash Chain Mismatch (#${chainStatus.brokenAtId ?? '?'})`}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            {isAdmin
              ? 'Append-only hash-chained log of authentication, backups, bank reveals, and overrides'
              : 'Append-only history of actions recorded under your account'}
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <MagnifyingGlass
              className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              aria-label="Search audit trail"
              className="pl-8 h-8 w-52 text-xs"
              placeholder={
                isAdmin ? 'Filter user, action, or details...' : 'Filter action or details...'
              }
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>
          <Button size="sm" variant="outline" onClick={onRefresh}>
            <ArrowsClockwise className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <Table>
          <TableHeader>
            <tr>
              <TableHead>Timestamp</TableHead>
              <TableHead>User</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Entity</TableHead>
              <TableHead>Reason / Details</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {logs.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="text-center py-8 text-xs text-[var(--text-muted)]"
                >
                  No matching audit entries found.
                </TableCell>
              </TableRow>
            ) : (
              logs.map((log) => (
                <TableRow key={log.id}>
                  <TableCell className="text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                    {log.created_at.slice(0, 19).replace('T', ' ')}
                  </TableCell>
                  <TableCell className="text-xs font-semibold">{log.changed_by}</TableCell>
                  <TableCell>
                    <Badge variant="info">{log.action}</Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {log.entity_type}
                    {log.entity_id ? ` #${log.entity_id}` : ''}
                  </TableCell>
                  <TableCell className="text-xs font-mono text-[var(--text-secondary)] max-w-md truncate">
                    {log.reason || log.new_values_json || '-'}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <PaginationBar
          page={page}
          totalItems={total}
          pageSize={pageSize}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      </CardContent>
    </Card>
  );
};
