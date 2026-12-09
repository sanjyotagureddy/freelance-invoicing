import React, { useCallback, useEffect, useState } from 'react';
import { ArrowsClockwise, Pause, Play, Plus, Trash } from '@phosphor-icons/react';
import type { RecurringInvoiceDTO } from '../../../shared/types';
import { apiRequest } from '../../api';
import { formatInr } from '../../utils/format';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { EmptyState } from '../ui/empty-state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';

interface Props {
  businessId: number;
  refreshTrigger?: number;
  onNewScheduleInBuilder: () => void;
  onDraftsGenerated: (count: number) => void;
}

export const RecurringSection: React.FC<Props> = ({
  businessId,
  refreshTrigger,
  onNewScheduleInBuilder,
  onDraftsGenerated,
}) => {
  const [schedules, setSchedules] = useState<RecurringInvoiceDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [runningDue, setRunningDue] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ recurringInvoices: RecurringInvoiceDTO[] }>(
        `/businesses/${businessId}/recurring-invoices`
      );
      setSchedules(res.recurringInvoices);
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules, refreshTrigger]);

  const handleRunDueNow = async () => {
    setMsg(null);
    setRunningDue(true);
    try {
      const res = await apiRequest<{
        count: number;
        generated: Array<{ invoiceNumber: string; title: string }>;
      }>(`/businesses/${businessId}/recurring-invoices/run-due`, {
        method: 'POST',
        body: '{}',
      });
      await loadSchedules();
      if (res.count > 0) {
        onDraftsGenerated(res.count);
        setMsg({
          type: 'success',
          text: `Generated ${res.count} due invoice(s): ${res.generated.map((g) => g.invoiceNumber).join(', ')}.`,
        });
      } else {
        setMsg({ type: 'success', text: 'No recurring schedules are due as of today.' });
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setRunningDue(false);
    }
  };

  const handleToggleActive = async (sched: RecurringInvoiceDTO) => {
    setMsg(null);
    setBusyId(sched.id);
    try {
      await apiRequest(`/businesses/${businessId}/recurring-invoices/${sched.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: sched.is_active !== 1 }),
      });
      await loadSchedules();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (sched: RecurringInvoiceDTO) => {
    setMsg(null);
    setBusyId(sched.id);
    try {
      await apiRequest(`/businesses/${businessId}/recurring-invoices/${sched.id}`, {
        method: 'DELETE',
      });
      setMsg({ type: 'success', text: `Deleted recurring schedule "${sched.title}".` });
      await loadSchedules();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle>Recurring Invoices ({schedules.length})</CardTitle>
            <CardDescription>
              Offline auto-draft schedules: Lekhyra automatically generates due drafts when you open
              your workspace.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" disabled={runningDue} onClick={() => void handleRunDueNow()}>
              <ArrowsClockwise className="h-4 w-4" aria-hidden="true" />
              <span>{runningDue ? 'Checking...' : 'Generate Due Drafts Now'}</span>
            </Button>
            <Button variant="primary" onClick={onNewScheduleInBuilder}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New Recurring Schedule</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="pt-0">
          {loading && schedules.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
              Loading recurring schedules...
            </div>
          ) : schedules.length === 0 ? (
            <EmptyState
              icon={<ArrowsClockwise className="h-6 w-6" weight="duotone" aria-hidden="true" />}
              title="No recurring schedules yet"
              description="Configure a retainer or subscription in the Invoice Builder and click Save as Recurring Schedule."
              action={
                <Button variant="primary" onClick={onNewScheduleInBuilder}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create Recurring Schedule</span>
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>Schedule &amp; Client</TableHead>
                  <TableHead>Cadence</TableHead>
                  <TableHead>Next Run Date</TableHead>
                  <TableHead className="text-right">Est. Gross</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {schedules.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <div className="font-semibold text-sm text-[var(--text-primary)]">
                        {s.title}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {s.client_name || `Client #${s.client_id}`}
                        {s.last_run_date ? ` • Last generated ${s.last_run_date}` : ''}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="info">{s.frequency}</Badge>
                      <div className="text-[11px] text-[var(--text-muted)] mt-1">
                        {s.auto_issue === 1 ? 'Auto-issue' : 'Creates Draft'} • Due +{s.due_days}d
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums text-xs">
                      <div className="font-medium text-[var(--text-primary)]">
                        {s.next_run_date}
                      </div>
                      {s.end_date && (
                        <div className="text-[var(--text-muted)]">Ends {s.end_date}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {formatInr(s.estimated_gross_paise)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={s.is_active === 1 ? 'success' : 'neutral'}>
                        {s.is_active === 1 ? 'Active' : 'Paused'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === s.id}
                          onClick={() => void handleToggleActive(s)}
                        >
                          {s.is_active === 1 ? (
                            <>
                              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Resume</span>
                            </>
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          aria-label={`Delete schedule ${s.title}`}
                          disabled={busyId === s.id}
                          onClick={() => void handleDelete(s)}
                        >
                          <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
