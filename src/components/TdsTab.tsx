import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Check,
  FileText,
  GearSix,
  PencilSimple,
  PlusCircle,
  Receipt,
  ShieldCheck,
} from '@phosphor-icons/react';
import type {
  Client,
  TdsCertificate,
  TdsConfiguration,
  TdsDeductionMode,
  TdsReconciliationStatus,
  TdsRule,
} from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from '../lib/toast';
import {
  bpsToInput,
  formatBps,
  formatInr,
  paiseToInput,
  parsePercentToBps,
  parseRupeesToPaise,
} from '../utils/format';
import { Alert } from './ui/alert';
import { AnimatedNumber } from './ui/animated-number';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select, Switch } from './ui/input';
import {
  PaginationBar,
  SortableTableHead,
  sortTableRows,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';
import { TabsList, TabsPanel } from './ui/tabs';

interface TdsLedgerRow {
  id: number;
  client_id: number;
  invoice_id: number;
  invoice_number: string;
  client_name: string;
  tds_section: string;
  tds_rate_bps: number;
  deduction_base_paise: number;
  deducted_amount_paise: number;
  deduction_date: string;
  financial_year: string;
  client_pan: string | null;
  form_16a_received: number;
  certificate_id: number | null;
  certificate_reference: string | null;
  linked_certificate_number: string | null;
  reconciliation_status: TdsReconciliationStatus;
}

interface Props {
  businessId: number;
  tdsConfig: TdsConfiguration | null;
  tdsRules: TdsRule[];
  clients: Client[];
  onRefresh: () => void;
}

export const TdsTab: React.FC<Props> = ({
  businessId,
  tdsConfig,
  tdsRules,
  clients,
  onRefresh,
}) => {
  const { notify } = useToast();
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isCertModalOpen, setIsCertModalOpen] = useState(false);
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const tabsId = useId();
  const [subTab, setSubTab] = useState<'ledger' | 'rules'>('ledger');
  const [ledgerSortBy, setLedgerSortBy] = useState<
    'invoice_number' | 'tds_section' | 'deducted_amount_paise'
  >('invoice_number');
  const [ledgerSortDir, setLedgerSortDir] = useState<'asc' | 'desc'>('desc');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(15);
  const [ruleSortBy, setRuleSortBy] = useState<'section' | 'rate_bps' | 'threshold_paise'>(
    'section'
  );
  const [ruleSortDir, setRuleSortDir] = useState<'asc' | 'desc'>('asc');
  const [rulePage, setRulePage] = useState(1);
  const [rulePageSize, setRulePageSize] = useState(15);
  const [tdsEnabled, setTdsEnabled] = useState(true);
  const [defaultRuleId, setDefaultRuleId] = useState('');
  const [defaultMode, setDefaultMode] = useState<TdsDeductionMode>('EXCLUSIVE_OF_GST');
  const [tanNumber, setTanNumber] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('2025-04-01');
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);

  // Rule form (create or edit)
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [rName, setRName] = useState('');
  const [rSection, setRSection] = useState('194J');
  const [rDesc, setRDesc] = useState('');
  const [rRatePct, setRRatePct] = useState('10');
  const [rThreshold, setRThreshold] = useState('30000');
  const [rSingleThreshold, setRSingleThreshold] = useState('30000');
  const [rEffectiveFrom, setREffectiveFrom] = useState('2025-04-01');
  const [rEffectiveTo, setREffectiveTo] = useState('');
  const [rBasis, setRBasis] = useState<TdsDeductionMode>('EXCLUSIVE_OF_GST');
  const [rFy, setRFy] = useState('2026-27');

  // TDS Ledger & Certificates
  const [ledger, setLedger] = useState<TdsLedgerRow[]>([]);
  const [certs, setCerts] = useState<(TdsCertificate & { client_name?: string })[]>([]);
  const [fyFilter, setFyFilter] = useState('');

  // Form 16A certificate modal/form
  const [certClientId, setCertClientId] = useState('');
  const [certNumber, setCertNumber] = useState('');
  const [certFy, setCertFy] = useState('2026-27');
  const [certQuarter, setCertQuarter] = useState<'Q1' | 'Q2' | 'Q3' | 'Q4'>('Q1');
  const [certIssueDate, setCertIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [certAmount, setCertAmount] = useState('');
  const [certTan, setCertTan] = useState('');
  const [selectedTxIds, setSelectedTxIds] = useState<number[]>([]);

  useEffect(() => {
    if (tdsConfig) {
      setTdsEnabled(tdsConfig.tds_enabled === 1);
      setDefaultRuleId(tdsConfig.default_tds_rule_id ? String(tdsConfig.default_tds_rule_id) : '');
      setDefaultMode(tdsConfig.default_deduction_mode);
      setTanNumber(tdsConfig.tan_number || '');
      setEffectiveFrom(tdsConfig.effective_from);
    }
  }, [tdsConfig]);

  const loadLedgerAndCerts = async () => {
    setLoadFailed(null);
    const q = fyFilter ? `?financialYear=${encodeURIComponent(fyFilter)}` : '';
    const [lRes, cRes] = await Promise.allSettled([
      apiRequest<{ transactions: TdsLedgerRow[] }>(`/businesses/${businessId}/tds-ledger${q}`),
      apiRequest<{ certificates: (TdsCertificate & { client_name?: string })[] }>(
        `/businesses/${businessId}/tds-certificates`
      ),
    ]);
    const failures: string[] = [];
    if (lRes.status === 'fulfilled') {
      setLedger(lRes.value.transactions);
    } else {
      failures.push(`TDS Ledger (${lRes.reason?.message || 'failed'})`);
    }
    if (cRes.status === 'fulfilled') {
      setCerts(cRes.value.certificates);
    } else {
      failures.push(`Form 16A Certificates (${cRes.reason?.message || 'failed'})`);
    }
    if (failures.length > 0) {
      setLoadFailed(`Failed to load: ${failures.join('; ')}`);
    }
  };

  useEffect(() => {
    void loadLedgerAndCerts();
  }, [businessId, fyFilter, tdsRules.length]);

  const saveTdsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/tds-config`, {
        method: 'PUT',
        body: JSON.stringify({
          tds_enabled: tdsEnabled,
          default_tds_rule_id: defaultRuleId ? Number(defaultRuleId) : null,
          default_deduction_mode: defaultMode,
          tan_number: tanNumber.trim() || null,
          effective_from: effectiveFrom,
        }),
      });
      setIsConfigModalOpen(false);
      setMsg({ type: 'success', text: 'TDS configuration updated.' });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const startEditRule = (rule: TdsRule) => {
    setEditingRuleId(rule.id);
    setRName(rule.name);
    setRSection(rule.section);
    setRDesc(rule.description || '');
    setRRatePct(bpsToInput(rule.rate_bps));
    setRThreshold(paiseToInput(rule.threshold_paise));
    setRSingleThreshold(
      rule.single_transaction_threshold_paise != null
        ? paiseToInput(rule.single_transaction_threshold_paise)
        : ''
    );
    setREffectiveFrom(rule.effective_from);
    setREffectiveTo(rule.effective_to || '');
    setRBasis(rule.deduction_basis);
    setRFy(rule.financial_year);
    setMsg(null);
    setIsRuleModalOpen(true);
  };

  const resetRuleForm = () => {
    setIsRuleModalOpen(false);
    setEditingRuleId(null);
    setRName('');
    setRSection('194J');
    setRDesc('');
    setRRatePct('10');
    setRThreshold('30000');
    setRSingleThreshold('30000');
    setREffectiveFrom('2025-04-01');
    setREffectiveTo('');
    setRBasis('EXCLUSIVE_OF_GST');
    setRFy('2026-27');
  };

  const saveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const payload = {
      name: rName,
      section: rSection,
      description: rDesc.trim() || null,
      rate_bps: parsePercentToBps(rRatePct),
      threshold_paise: parseRupeesToPaise(rThreshold),
      single_transaction_threshold_paise: rSingleThreshold.trim()
        ? parseRupeesToPaise(rSingleThreshold)
        : null,
      effective_from: rEffectiveFrom,
      effective_to: rEffectiveTo.trim() || null,
      deduction_basis: rBasis,
      financial_year: rFy,
    };
    try {
      if (editingRuleId) {
        await apiRequest(`/businesses/${businessId}/tds-rules/${editingRuleId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMsg({ type: 'success', text: 'TDS rule updated in database.' });
      } else {
        await apiRequest(`/businesses/${businessId}/tds-rules`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMsg({ type: 'success', text: 'Custom TDS rule added to database.' });
      }
      resetRuleForm();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleRuleActive = async (rule: TdsRule) => {
    const nextActive = rule.is_active !== 1;
    try {
      await apiRequest(`/businesses/${businessId}/tds-rules/${rule.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: nextActive }),
      });
      onRefresh();
      notify({
        type: 'success',
        title: `TDS Rule ${nextActive ? 'Activated' : 'Deactivated'}`,
        description: `${rule.section} — ${rule.name}`,
        action: {
          label: 'Undo',
          onClick: async () => {
            await apiRequest(`/businesses/${businessId}/tds-rules/${rule.id}`, {
              method: 'PUT',
              body: JSON.stringify({ is_active: !nextActive }),
            });
            onRefresh();
          },
        },
      });
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const updateLedgerStatus = async (
    tx: TdsLedgerRow,
    status: TdsReconciliationStatus,
    form16a: boolean
  ) => {
    const prevStatus = tx.reconciliation_status;
    const prevForm16a = tx.form_16a_received === 1;
    try {
      await apiRequest(`/businesses/${businessId}/tds-ledger/${tx.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          reconciliation_status: status,
          form_16a_received: form16a,
        }),
      });
      await loadLedgerAndCerts();
      notify({
        type: 'success',
        title: 'TDS Status Updated',
        description: `${tx.invoice_number} → ${status}`,
        action: {
          label: 'Undo',
          onClick: async () => {
            await apiRequest(`/businesses/${businessId}/tds-ledger/${tx.id}`, {
              method: 'PUT',
              body: JSON.stringify({
                reconciliation_status: prevStatus,
                form_16a_received: prevForm16a,
              }),
            });
            await loadLedgerAndCerts();
          },
        },
      });
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleLedgerSort = (key: 'invoice_number' | 'tds_section' | 'deducted_amount_paise') => {
    if (ledgerSortBy === key) {
      setLedgerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setLedgerSortBy(key);
      setLedgerSortDir('asc');
    }
    setLedgerPage(1);
  };

  const toggleRuleSort = (key: 'section' | 'rate_bps' | 'threshold_paise') => {
    if (ruleSortBy === key) {
      setRuleSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setRuleSortBy(key);
      setRuleSortDir('asc');
    }
    setRulePage(1);
  };

  const sortedLedger = useMemo(
    () => sortTableRows(ledger, ledgerSortBy, ledgerSortDir, (tx, key) => tx[key]),
    [ledger, ledgerSortBy, ledgerSortDir]
  );

  const pagedLedger = useMemo(() => {
    const start = (ledgerPage - 1) * ledgerPageSize;
    return sortedLedger.slice(start, start + ledgerPageSize);
  }, [sortedLedger, ledgerPage, ledgerPageSize]);

  const sortedRules = useMemo(
    () => sortTableRows(tdsRules, ruleSortBy, ruleSortDir, (r, key) => r[key]),
    [tdsRules, ruleSortBy, ruleSortDir]
  );

  const pagedRules = useMemo(() => {
    const start = (rulePage - 1) * rulePageSize;
    return sortedRules.slice(start, start + rulePageSize);
  }, [sortedRules, rulePage, rulePageSize]);

  const createCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/tds-certificates`, {
        method: 'POST',
        body: JSON.stringify({
          client_id: Number(certClientId),
          certificate_number: certNumber,
          financial_year: certFy,
          quarter: certQuarter,
          issue_date: certIssueDate,
          total_tds_amount_paise: parseRupeesToPaise(certAmount),
          tan_of_deductor: certTan.trim() || null,
          verification_status: 'VERIFIED',
          transaction_ids: selectedTxIds,
        }),
      });
      setCertNumber('');
      setCertAmount('');
      setSelectedTxIds([]);
      setIsCertModalOpen(false);
      setMsg({
        type: 'success',
        text: 'Form 16A certificate recorded and linked TDS entries reconciled.',
      });
      await loadLedgerAndCerts();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const totalTdsCredit = ledger.reduce((a, b) => a + b.deducted_amount_paise, 0);
  const reconciledTds = ledger
    .filter((t) => t.reconciliation_status === 'RECONCILED')
    .reduce((a, b) => a + b.deducted_amount_paise, 0);
  const pendingTds = totalTdsCredit - reconciledTds;

  return (
    <div className="space-y-5">
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}
      {loadFailed && (
        <Alert
          variant="danger"
          title="Partial Load Error"
          onRetry={() => void loadLedgerAndCerts()}
        >
          {loadFailed}
        </Alert>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="stat-card">
          <div className="stat-label">TDS Credit Receivable (Asset)</div>
          <div className="stat-value text-[var(--accent-primary)] tabular-nums">
            <AnimatedNumber value={totalTdsCredit} format={formatInr} />
          </div>
          <div className="text-xs text-[var(--text-secondary)] mt-1">
            Tracked as tax credit receivable, not business expense
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Form 16A Reconciled</div>
          <div className="stat-value text-[var(--status-success)] tabular-nums">
            <AnimatedNumber value={reconciledTds} format={formatInr} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Reconciliation</div>
          <div className="stat-value text-[var(--status-warning)] tabular-nums">
            <AnimatedNumber value={pendingTds} format={formatInr} />
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList
          baseId={tabsId}
          ariaLabel="TDS Sections"
          value={subTab}
          onChange={setSubTab}
          items={[
            {
              id: 'ledger',
              label: 'TDS Ledger & Form 16A',
              icon: <Receipt className="h-3.5 w-3.5" aria-hidden="true" />,
              badge: ledger.length,
            },
            {
              id: 'rules',
              label: 'Rules & Business Config',
              icon: <GearSix className="h-3.5 w-3.5" aria-hidden="true" />,
              badge: tdsRules.length,
            },
          ]}
        />
      </div>

      {subTab === 'ledger' ? (
        <TabsPanel baseId={tabsId} id="ledger">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <Card className="xl:col-span-7">
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3">
                <div>
                  <CardTitle>TDS Receivable Ledger</CardTitle>
                  <CardDescription>
                    Select deductions on the left to match with a Form 16A certificate
                  </CardDescription>
                </div>
                <Input
                  aria-label="Filter TDS Ledger by Financial Year"
                  className="w-40 h-8 text-xs"
                  placeholder="Filter FY (2026-27)"
                  value={fyFilter}
                  onChange={(e) => setFyFilter(e.target.value)}
                />
              </CardHeader>
              <CardContent className="pt-0">
                {ledger.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                    title="No TDS transactions recorded"
                    description="TDS receivable entries appear here automatically whenever an invoice has TDS deducted."
                  />
                ) : (
                  <>
                    <Table>
                      <TableHeader>
                        <tr>
                          <TableHead className="w-10">Sel</TableHead>
                          <SortableTableHead
                            label="Invoice / Client"
                            active={ledgerSortBy === 'invoice_number'}
                            direction={ledgerSortDir}
                            onClick={() => toggleLedgerSort('invoice_number')}
                          />
                          <SortableTableHead
                            label="Section"
                            active={ledgerSortBy === 'tds_section'}
                            direction={ledgerSortDir}
                            onClick={() => toggleLedgerSort('tds_section')}
                          />
                          <SortableTableHead
                            label="Base / TDS"
                            align="right"
                            active={ledgerSortBy === 'deducted_amount_paise'}
                            direction={ledgerSortDir}
                            onClick={() => toggleLedgerSort('deducted_amount_paise')}
                          />
                          <TableHead>Form 16A</TableHead>
                          <TableHead>Status</TableHead>
                        </tr>
                      </TableHeader>
                      <TableBody>
                        {pagedLedger.map((tx) => (
                          <TableRow key={tx.id}>
                            <TableCell>
                              <input
                                type="checkbox"
                                aria-label={`Select invoice ${tx.invoice_number} for Form 16A matching`}
                                checked={selectedTxIds.includes(tx.id)}
                                onChange={(e) => {
                                  setSelectedTxIds((prev) =>
                                    e.target.checked
                                      ? [...prev, tx.id]
                                      : prev.filter((id) => id !== tx.id)
                                  );
                                  if (e.target.checked && !certClientId) {
                                    setCertClientId(String(tx.client_id));
                                  }
                                }}
                              />
                            </TableCell>
                            <TableCell>
                              <strong className="text-[var(--text-primary)]">
                                {tx.invoice_number}
                              </strong>
                              <div className="text-xs text-[var(--text-secondary)]">
                                {tx.client_name} ({tx.client_pan || 'No PAN'})
                              </div>
                            </TableCell>
                            <TableCell className="text-xs font-medium">
                              {tx.tds_section} ({formatBps(tx.tds_rate_bps)})
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              <div className="font-semibold">
                                {formatInr(tx.deducted_amount_paise)}
                              </div>
                              <div className="text-xs text-[var(--text-muted)]">
                                on {formatInr(tx.deduction_base_paise)}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              {tx.form_16a_received === 1 ? (
                                <Badge variant="success">
                                  {tx.linked_certificate_number ||
                                    tx.certificate_reference ||
                                    'Yes'}
                                </Badge>
                              ) : (
                                <Badge variant="amber">Pending</Badge>
                              )}
                            </TableCell>
                            <TableCell>
                              <Select
                                aria-label={`Reconciliation status for ${tx.invoice_number}`}
                                className="h-8 text-xs py-1 min-w-[125px]"
                                value={tx.reconciliation_status}
                                onChange={(e) =>
                                  updateLedgerStatus(
                                    tx,
                                    e.target.value as TdsReconciliationStatus,
                                    e.target.value === 'RECONCILED'
                                  )
                                }
                              >
                                <option value="PENDING">PENDING</option>
                                <option value="PARTIAL">PARTIAL</option>
                                <option value="RECONCILED">RECONCILED</option>
                                <option value="DISPUTED">DISPUTED</option>
                              </Select>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {sortedLedger.length > ledgerPageSize && (
                      <PaginationBar
                        page={ledgerPage}
                        totalItems={sortedLedger.length}
                        pageSize={ledgerPageSize}
                        onPageChange={setLedgerPage}
                        onPageSizeChange={(n) => {
                          setLedgerPageSize(n);
                          setLedgerPage(1);
                        }}
                      />
                    )}
                  </>
                )}
              </CardContent>
            </Card>

            <div className="xl:col-span-5 space-y-5">
              <Card>
                <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2">
                  <div>
                    <CardTitle>Recorded Form 16A Certificates ({certs.length})</CardTitle>
                    <CardDescription>
                      Selected TDS Ledger entries to link: <strong>{selectedTxIds.length}</strong>
                    </CardDescription>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setMsg(null);
                      setIsCertModalOpen(true);
                    }}
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Record Form 16A</span>
                  </Button>
                </CardHeader>
                <CardContent className="pt-0">
                  {certs.length === 0 ? (
                    <EmptyState
                      icon={<ShieldCheck className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                      title="No Form 16A certificates recorded"
                      description="Select pending TDS entries on the left and record a Form 16A certificate to reconcile."
                      action={
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setMsg(null);
                            setIsCertModalOpen(true);
                          }}
                        >
                          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                          <span>Record Form 16A</span>
                        </Button>
                      }
                    />
                  ) : (
                    <Table>
                      <TableHeader>
                        <tr>
                          <TableHead>Certificate #</TableHead>
                          <TableHead>Client</TableHead>
                          <TableHead>FY / Qtr</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead>Status</TableHead>
                        </tr>
                      </TableHeader>
                      <TableBody>
                        {certs.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell className="font-mono text-xs font-semibold">
                              {c.certificate_number}
                            </TableCell>
                            <TableCell>{c.client_name}</TableCell>
                            <TableCell className="text-xs">
                              {c.financial_year} {c.quarter}
                            </TableCell>
                            <TableCell className="text-right tabular-nums font-medium">
                              {formatInr(c.total_tds_amount_paise)}
                            </TableCell>
                            <TableCell>
                              <Badge variant="success">{c.verification_status}</Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-3.5 py-2.5 space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Ledger status legend
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[var(--text-secondary)]">
                  <div className="flex items-center gap-2">
                    <Badge variant="amber">PENDING</Badge>
                    <span>Awaiting Form 16A</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="info">PARTIAL</Badge>
                    <span>Partially matched</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="success">RECONCILED</Badge>
                    <span>Matched to Form 16A</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="danger">DISPUTED</Badge>
                    <span>Amount mismatch</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </TabsPanel>
      ) : (
        <TabsPanel baseId={tabsId} id="rules">
          <div className="space-y-5">
            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Business TDS Configuration</CardTitle>
                    <Badge variant={tdsEnabled ? 'success' : 'neutral'}>
                      {tdsEnabled ? 'TDS Enabled' : 'TDS Disabled'}
                    </Badge>
                  </div>
                  <CardDescription>
                    Default section, TAN &amp; base calculation mode
                  </CardDescription>
                </div>
                <Button
                  variant="outline"
                  onClick={() => {
                    setMsg(null);
                    setIsConfigModalOpen(true);
                  }}
                >
                  <PencilSimple className="h-4 w-4" aria-hidden="true" />
                  <span>Edit Configuration</span>
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
                    <div className="text-[var(--text-muted)]">Default TDS Rule</div>
                    <div className="mt-0.5 font-medium text-[var(--text-primary)] truncate">
                      {(() => {
                        const found = tdsRules.find((r) => String(r.id) === defaultRuleId);
                        return found
                          ? `${found.section} - ${found.name} (${formatBps(found.rate_bps)})`
                          : 'None selected';
                      })()}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
                    <div className="text-[var(--text-muted)]">Default Deduction Mode</div>
                    <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                      {defaultMode.replace(/_/g, ' ')}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
                    <div className="text-[var(--text-muted)]">Business TAN</div>
                    <div className="mt-0.5 font-mono font-medium text-[var(--text-primary)]">
                      {tanNumber || 'Not set'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
                    <div className="text-[var(--text-muted)]">Effective From</div>
                    <div className="mt-0.5 font-mono font-medium text-[var(--text-primary)]">
                      {effectiveFrom || '—'}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle>Configured TDS Rules ({tdsRules.length})</CardTitle>
                  <CardDescription>
                    Database-driven &amp; editable statutory TDS sections
                  </CardDescription>
                </div>
                <Button
                  variant="primary"
                  onClick={() => {
                    resetRuleForm();
                    setMsg(null);
                    setIsRuleModalOpen(true);
                  }}
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Add TDS Rule</span>
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                <Table>
                  <TableHeader>
                    <tr>
                      <SortableTableHead
                        label="Section"
                        active={ruleSortBy === 'section'}
                        direction={ruleSortDir}
                        onClick={() => toggleRuleSort('section')}
                      />
                      <TableHead>Name</TableHead>
                      <SortableTableHead
                        label="Rate"
                        align="right"
                        active={ruleSortBy === 'rate_bps'}
                        direction={ruleSortDir}
                        onClick={() => toggleRuleSort('rate_bps')}
                      />
                      <SortableTableHead
                        label="Threshold"
                        align="right"
                        active={ruleSortBy === 'threshold_paise'}
                        direction={ruleSortDir}
                        onClick={() => toggleRuleSort('threshold_paise')}
                      />
                      <TableHead>Basis</TableHead>
                      <TableHead>FY / Effective</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Actions</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {pagedRules.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-mono font-bold text-[var(--accent-primary)]">
                          {r.section}
                        </TableCell>
                        <TableCell>
                          <span>{r.name}</span>
                          {r.is_preset === 1 && (
                            <Badge variant="neutral" className="ml-2">
                              Preset
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-medium">
                          {formatBps(r.rate_bps)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatInr(r.threshold_paise)}
                        </TableCell>
                        <TableCell className="text-xs text-[var(--text-secondary)]">
                          {r.deduction_basis}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums text-[var(--text-secondary)]">
                          {r.financial_year} ({r.effective_from})
                        </TableCell>
                        <TableCell>
                          <Badge variant={r.is_active === 1 ? 'success' : 'neutral'}>
                            {r.is_active === 1 ? 'Active' : 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <Button size="sm" variant="outline" onClick={() => startEditRule(r)}>
                              <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => toggleRuleActive(r)}>
                              {r.is_active === 1 ? 'Deactivate' : 'Activate'}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {sortedRules.length > rulePageSize && (
                  <PaginationBar
                    page={rulePage}
                    totalItems={sortedRules.length}
                    pageSize={rulePageSize}
                    onPageChange={setRulePage}
                    onPageSizeChange={(n) => {
                      setRulePageSize(n);
                      setRulePage(1);
                    }}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </TabsPanel>
      )}

      <Dialog
        open={isConfigModalOpen}
        onOpenChange={(open) => {
          if (!open) setIsConfigModalOpen(false);
        }}
        labelledBy="tds-config-dialog-title"
        maxWidthClassName="max-w-xl"
      >
        <DialogHeader
          titleId="tds-config-dialog-title"
          title="Business TDS Configuration"
          subtitle="Default section, TAN & base calculation mode"
          onClose={() => setIsConfigModalOpen(false)}
        />
        <form onSubmit={saveTdsConfig}>
          <DialogBody className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5">
              <label
                htmlFor="tds-enabled"
                className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Enable TDS tracking for this business
              </label>
              <Switch id="tds-enabled" checked={tdsEnabled} onCheckedChange={setTdsEnabled} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="tds-def-rule">Default TDS Rule</Label>
                <Select
                  id="tds-def-rule"
                  value={defaultRuleId}
                  onChange={(e) => setDefaultRuleId(e.target.value)}
                >
                  <option value="">None</option>
                  {tdsRules
                    .filter((r) => r.is_active === 1)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.section} - {r.name} ({formatBps(r.rate_bps)})
                      </option>
                    ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="tds-def-mode">Default Deduction Mode</Label>
                <Select
                  id="tds-def-mode"
                  value={defaultMode}
                  onChange={(e) => setDefaultMode(e.target.value as TdsDeductionMode)}
                >
                  <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                  <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                  <option value="CUSTOM_BASE">Custom Taxable Base</option>
                  <option value="NO_TDS">No TDS</option>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="tds-tan">Business TAN (Optional)</Label>
                <Input
                  id="tds-tan"
                  value={tanNumber}
                  onChange={(e) => setTanNumber(e.target.value.toUpperCase())}
                  className="font-mono"
                />
              </div>
              <div>
                <Label htmlFor="tds-eff">Effective From</Label>
                <Input
                  id="tds-eff"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsConfigModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Save TDS Config</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog
        open={isCertModalOpen}
        onOpenChange={(open) => {
          if (!open) setIsCertModalOpen(false);
        }}
        labelledBy="tds-cert-dialog-title"
        maxWidthClassName="max-w-xl"
      >
        <DialogHeader
          titleId="tds-cert-dialog-title"
          title="Record Form 16A Certificate &amp; Reconcile"
          subtitle={`Selected TDS Ledger entries to link: ${selectedTxIds.length}`}
          onClose={() => setIsCertModalOpen(false)}
        />
        <form onSubmit={createCertificate}>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="cert-client">Client</Label>
                <Select
                  id="cert-client"
                  value={certClientId}
                  onChange={(e) => setCertClientId(e.target.value)}
                  required
                >
                  <option value="">-- Select Client --</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="cert-num">Form 16A Certificate #</Label>
                <Input
                  id="cert-num"
                  value={certNumber}
                  onChange={(e) => setCertNumber(e.target.value)}
                  placeholder="F16A-Q2-2026-014"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="cert-fy">Financial Year</Label>
                <Input
                  id="cert-fy"
                  value={certFy}
                  onChange={(e) => setCertFy(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="cert-qtr">Quarter</Label>
                <Select
                  id="cert-qtr"
                  value={certQuarter}
                  onChange={(e) => setCertQuarter(e.target.value as 'Q1' | 'Q2' | 'Q3' | 'Q4')}
                >
                  <option value="Q1">Q1</option>
                  <option value="Q2">Q2</option>
                  <option value="Q3">Q3</option>
                  <option value="Q4">Q4</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="cert-date">Issue Date</Label>
                <Input
                  id="cert-date"
                  type="date"
                  value={certIssueDate}
                  onChange={(e) => setCertIssueDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="cert-amt">Certificate TDS Amount (INR)</Label>
                <Input
                  id="cert-amt"
                  value={certAmount}
                  onChange={(e) => setCertAmount(e.target.value)}
                  placeholder="10000.00"
                  required
                />
              </div>
              <div>
                <Label htmlFor="cert-tan">Deductor TAN</Label>
                <Input
                  id="cert-tan"
                  value={certTan}
                  onChange={(e) => setCertTan(e.target.value.toUpperCase())}
                  className="font-mono"
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsCertModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Save Certificate &amp; Reconcile</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog
        open={isRuleModalOpen}
        onOpenChange={(open) => {
          if (!open) resetRuleForm();
        }}
        labelledBy="tds-rule-dialog-title"
        maxWidthClassName="max-w-2xl"
      >
        <DialogHeader
          titleId="tds-rule-dialog-title"
          title={editingRuleId ? 'Edit TDS Rule' : 'Add Custom TDS Rule'}
          subtitle="Stored in database & immediately available in Invoice Builder"
          onClose={resetRuleForm}
        />
        <form onSubmit={saveRule}>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="r-name">TDS Name</Label>
                <Input
                  id="r-name"
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  placeholder="e.g. Section 194J - Consulting"
                  required
                />
              </div>
              <div>
                <Label htmlFor="r-sec">Section</Label>
                <Input
                  id="r-sec"
                  value={rSection}
                  onChange={(e) => setRSection(e.target.value.toUpperCase())}
                  placeholder="194C / 194J / 194H / 194I"
                  className="font-mono"
                  required
                />
              </div>
            </div>

            <div>
              <Label htmlFor="r-desc">Description</Label>
              <Input id="r-desc" value={rDesc} onChange={(e) => setRDesc(e.target.value)} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="r-rate">Rate (%)</Label>
                <Input
                  id="r-rate"
                  value={rRatePct}
                  onChange={(e) => setRRatePct(e.target.value)}
                  placeholder="10 or 0.1"
                  required
                />
              </div>
              <div>
                <Label htmlFor="r-thresh">Annual Threshold (INR)</Label>
                <Input
                  id="r-thresh"
                  value={rThreshold}
                  onChange={(e) => setRThreshold(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="r-single">Single Txn Threshold</Label>
                <Input
                  id="r-single"
                  value={rSingleThreshold}
                  onChange={(e) => setRSingleThreshold(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="r-basis">Deduction Basis</Label>
                <Select
                  id="r-basis"
                  value={rBasis}
                  onChange={(e) => setRBasis(e.target.value as TdsDeductionMode)}
                >
                  <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                  <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                  <option value="CUSTOM_BASE">Custom Base</option>
                  <option value="NO_TDS">No TDS</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="r-fy">Financial Year</Label>
                <Input id="r-fy" value={rFy} onChange={(e) => setRFy(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="r-eff">Effective From</Label>
                <Input
                  id="r-eff"
                  type="date"
                  value={rEffectiveFrom}
                  onChange={(e) => setREffectiveFrom(e.target.value)}
                  required
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={resetRuleForm}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>{editingRuleId ? 'Update TDS Rule' : 'Create TDS Rule'}</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};
