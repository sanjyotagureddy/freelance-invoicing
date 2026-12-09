import { useState } from 'react';
import { CurrencyInr, FileText, PlusCircle, Receipt } from '@phosphor-icons/react';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription } from '../components/ui/card';
import { Combobox } from '../components/ui/combobox';
import { DatePicker } from '../components/ui/date-picker';
import { MonthPicker } from '../components/ui/month-picker';
import {
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
} from '../components/ui/dialog';
import { Drawer } from '../components/ui/drawer';
import { EmptyState } from '../components/ui/empty-state';
import { FilterBar } from '../components/ui/filter-bar';
import { Input, Label } from '../components/ui/input';
import { PageContainer, PageHeader, PageSection } from '../components/ui/layout';
import { CardSkeleton } from '../components/ui/skeleton';
import { StatCard } from '../components/ui/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { Timeline } from '../components/ui/timeline';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { useToast } from '../lib/toast';

export function DesignSystemPage() {
  const { notify } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [period, setPeriod] = useState('month');
  const [date, setDate] = useState('');
  const [month, setMonth] = useState('');

  return (
    <div className="min-h-screen w-screen max-w-[100vw] overflow-x-hidden bg-[var(--bg-canvas)] p-6 text-[var(--text-primary)]">
      <PageContainer>
        <PageHeader
          eyebrow="Internal reference"
          title="Lekhyra Design System"
          description="Structured 60–30–10 semantic tokens across Forest (default), Ocean, Plum, Sand and Graphite dark themes."
          actions={<ThemeSwitcher />}
        />

        <PageSection
          title="60–30–10 Brand Colour Hierarchy"
          description="Main canvas (60%), secondary navigation/panels (30%), and primary/brand accent highlights (10%), kept distinct from semantic status colours."
        >
          <Card>
            <CardContent className="grid gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-[var(--border-default)] p-3 bg-[var(--bg-canvas)]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  60% Main Canvas
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                  --bg-canvas
                </div>
              </div>
              <div className="rounded-xl border border-[var(--sidebar-border)] p-3 bg-[var(--sidebar-bg)]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sidebar-text-muted)]">
                  30% Secondary
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--sidebar-heading)]">
                  --sidebar-bg
                </div>
              </div>
              <div className="rounded-xl border border-transparent p-3 bg-[var(--accent-primary)]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary-foreground)] opacity-85">
                  Primary Action
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--accent-primary-foreground)]">
                  --accent-primary
                </div>
              </div>
              <div className="rounded-xl border border-[var(--brand-accent-border)] p-3 bg-[var(--brand-accent-soft)]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--brand-accent)' }}
                    aria-hidden="true"
                  />
                  <span>10% Brand Accent</span>
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--brand-accent-foreground)]">
                  --brand-accent
                </div>
              </div>
              <div className="rounded-xl border border-[var(--status-danger-border)] p-3 bg-[var(--status-danger-bg)]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--status-danger)]">
                  Semantic Error
                </div>
                <div className="mt-1 text-sm font-semibold text-[var(--status-danger)]">
                  --status-danger
                </div>
              </div>
            </CardContent>
          </Card>
        </PageSection>

        <PageSection
          title="Actions"
          description="32px compact, 40px standard and 44px large controls."
        >
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 pt-5">
              <Button size="sm" variant="primary">
                Compact
              </Button>
              <Button variant="primary">Primary</Button>
              <Button size="lg" variant="primary">
                Large primary
              </Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Danger</Button>
              <Button size="icon" aria-label="Create">
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button loading>Saving</Button>
            </CardContent>
          </Card>
        </PageSection>

        <PageSection title="Fields and filters">
          <FilterBar>
            <div className="min-w-56 flex-1">
              <Label htmlFor="showcase-search">Search</Label>
              <Input id="showcase-search" placeholder="Search invoices..." />
            </div>
            <div className="w-48">
              <Label htmlFor="showcase-period">Period</Label>
              <Combobox
                id="showcase-period"
                value={period}
                onChange={setPeriod}
                searchable
                options={[
                  { value: 'month', label: 'This month', description: 'Current calendar month' },
                  { value: 'quarter', label: 'This quarter', description: 'Current quarter' },
                  { value: 'year', label: 'Financial year', description: 'Current FY range' },
                ]}
              />
            </div>
            <div className="w-40">
              <Label htmlFor="showcase-date">Date</Label>
              <DatePicker
                id="showcase-date"
                value={date}
                onChange={setDate}
                aria-label="Choose invoice date"
              />
            </div>
            <div className="w-40">
              <Label htmlFor="showcase-month">Month</Label>
              <MonthPicker
                id="showcase-month"
                value={month}
                onChange={setMonth}
                aria-label="Choose billing month"
              />
            </div>
            <Button variant="primary">Apply</Button>
          </FilterBar>
        </PageSection>

        <PageSection title="Financial cards">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Outstanding"
              value="₹58,000.00"
              detail="2 open invoices"
              tone="warning"
              icon={<CurrencyInr className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Collected"
              value="₹1,08,000.00"
              detail="This financial year"
              tone="success"
              icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="Invoices"
              value="12"
              detail="2 drafts"
              icon={<FileText className="h-5 w-5" aria-hidden="true" />}
            />
            <StatCard
              label="TDS pending"
              value="₹11,000.00"
              detail="1 certificate pending"
              tone="neutral"
            />
          </div>
        </PageSection>

        <PageSection title="Status and alerts">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge>Neutral</Badge>
              <Badge variant="info">Issued</Badge>
              <Badge variant="success">Paid</Badge>
              <Badge variant="warning">Partial</Badge>
              <Badge variant="danger">Overdue</Badge>
            </div>
            <Alert variant="info" title="Information">
              Use informational alerts for context without blocking the task.
            </Alert>
            <Alert variant="success" title="Saved">
              The record and its financial totals were persisted successfully.
            </Alert>
            <Alert variant="warning" title="Needs attention">
              A TDS certificate is still awaiting reconciliation.
            </Alert>
            <Alert variant="danger" title="Unable to save" onRetry={() => {}}>
              Preserve form state and provide an explicit retry.
            </Alert>
          </div>
        </PageSection>

        <div className="grid gap-5 xl:grid-cols-2">
          <PageSection title="Standard table">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell>INV-2026-27-0002</TableCell>
                  <TableCell>Placeholder Cloud Systems</TableCell>
                  <TableCell className="text-right tabular-nums">₹58,000.00</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </PageSection>

          <PageSection title="Activity timeline">
            <Card>
              <CardContent className="pt-5">
                <Timeline
                  items={[
                    {
                      id: 1,
                      title: 'Invoice issued',
                      meta: '08 Dec 2026 · admin',
                      tone: 'primary',
                    },
                    {
                      id: 2,
                      title: 'Partial payment recorded',
                      description: '₹50,000.00 allocated',
                      tone: 'success',
                    },
                    {
                      id: 3,
                      title: 'Form 16A pending',
                      description: 'Certificate not yet received',
                      tone: 'warning',
                    },
                  ]}
                />
              </CardContent>
            </Card>
          </PageSection>
        </div>

        <PageSection title="Overlays and feedback">
          <Card>
            <CardContent className="flex flex-wrap gap-3 pt-5">
              <Button onClick={() => setDialogOpen(true)}>Open dialog</Button>
              <Button onClick={() => setConfirmOpen(true)}>Open confirmation</Button>
              <Button onClick={() => setDrawerOpen(true)}>Open drawer</Button>
              <Button
                onClick={() =>
                  notify({
                    type: 'success',
                    title: 'Toast saved',
                    description: 'Shared feedback pattern.',
                  })
                }
              >
                Show toast
              </Button>
            </CardContent>
          </Card>
        </PageSection>

        <div className="grid gap-5 lg:grid-cols-2">
          <PageSection title="Empty state">
            <Card>
              <EmptyState
                icon={<FileText className="h-6 w-6" aria-hidden="true" />}
                title="No invoices yet"
                description="Create an invoice or import a workflow into this business."
                action={<Button variant="primary">Create invoice</Button>}
              />
            </Card>
          </PageSection>
          <PageSection title="Loading state">
            <CardSkeleton />
          </PageSection>
        </div>
      </PageContainer>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} labelledBy="showcase-dialog-title">
        <DialogHeader
          title="Shared dialog"
          titleId="showcase-dialog-title"
          subtitle="Keyboard trapped, Escape-aware and focus restored."
          onClose={() => setDialogOpen(false)}
        />
        <DialogBody>
          <CardDescription>Dialog content uses the same surface and border tokens.</CardDescription>
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => setDialogOpen(false)}>Close</Button>
        </DialogFooter>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Issue invoice?"
        description="This status-changing action creates the permanent invoice identity."
        confirmLabel="Issue invoice"
        onConfirm={() => setConfirmOpen(false)}
      />

      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen} title="Payment detail">
        <Timeline
          items={[
            { id: 1, title: 'Payment received', description: '₹58,000.00 via NEFT' },
            { id: 2, title: 'Allocated to invoice', meta: 'INV-2026-27-0002', tone: 'success' },
          ]}
        />
      </Drawer>
    </div>
  );
}
