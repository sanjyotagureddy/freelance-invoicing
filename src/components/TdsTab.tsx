import React, { useEffect, useState } from 'react';
import type {
  Client,
  TdsCertificate,
  TdsConfiguration,
  TdsDeductionMode,
  TdsReconciliationStatus,
  TdsRule,
} from '../../shared/types';
import { apiRequest } from '../api';
import {
  bpsToInput,
  formatBps,
  formatInr,
  paiseToInput,
  parsePercentToBps,
  parseRupeesToPaise,
} from '../utils/format';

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
  const [tdsEnabled, setTdsEnabled] = useState(true);
  const [defaultRuleId, setDefaultRuleId] = useState('');
  const [defaultMode, setDefaultMode] = useState<TdsDeductionMode>('EXCLUSIVE_OF_GST');
  const [tanNumber, setTanNumber] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('2025-04-01');
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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
      setMsg({ type: 'error', text: `Failed to load: ${failures.join('; ')}` });
    }
  };

  useEffect(() => {
    loadLedgerAndCerts();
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
  };

  const resetRuleForm = () => {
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
    try {
      await apiRequest(`/businesses/${businessId}/tds-rules/${rule.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: rule.is_active !== 1 }),
      });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const updateLedgerStatus = async (
    tx: TdsLedgerRow,
    status: TdsReconciliationStatus,
    form16a: boolean
  ) => {
    try {
      await apiRequest(`/businesses/${businessId}/tds-ledger/${tx.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          reconciliation_status: status,
          form_16a_received: form16a,
        }),
      });
      loadLedgerAndCerts();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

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
      setMsg({
        type: 'success',
        text: 'Form 16A certificate recorded and linked TDS entries reconciled.',
      });
      loadLedgerAndCerts();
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
    <div>
      {msg && (
        <div className={`alert ${msg.type === 'success' ? 'alert-success' : 'alert-error'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid-3" style={{ marginBottom: 16 }}>
        <div className="stat-card">
          <div className="stat-label">TDS Credit Receivable (Asset)</div>
          <div className="stat-value" style={{ color: 'var(--primary)' }}>
            {formatInr(totalTdsCredit)}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
            Tracked as tax credit receivable, not business expense
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Form 16A Reconciled</div>
          <div className="stat-value" style={{ color: 'var(--success)' }}>
            {formatInr(reconciledTds)}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Reconciliation</div>
          <div className="stat-value" style={{ color: 'var(--warning)' }}>
            {formatInr(pendingTds)}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Business TDS Configuration</h2>
          </div>
          <form onSubmit={saveTdsConfig}>
            <div className="field">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={tdsEnabled}
                  onChange={(e) => setTdsEnabled(e.target.checked)}
                />
                Enable TDS tracking for this business
              </label>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Default TDS Rule</label>
                <select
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
                </select>
              </div>
              <div className="field">
                <label>Default Deduction Mode</label>
                <select
                  value={defaultMode}
                  onChange={(e) => setDefaultMode(e.target.value as TdsDeductionMode)}
                >
                  <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                  <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                  <option value="CUSTOM_BASE">Custom Taxable Base</option>
                  <option value="NO_TDS">No TDS</option>
                </select>
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Business TAN (Optional)</label>
                <input
                  value={tanNumber}
                  onChange={(e) => setTanNumber(e.target.value.toUpperCase())}
                />
              </div>
              <div className="field">
                <label>Effective From</label>
                <input
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
            </div>
            <button className="btn btn-primary" type="submit">
              Save TDS Config
            </button>
          </form>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              {editingRuleId ? 'Edit TDS Rule' : 'Add Custom TDS Rule'}
            </h2>
            {editingRuleId && (
              <button className="btn btn-sm" type="button" onClick={resetRuleForm}>
                Cancel Edit
              </button>
            )}
          </div>
          <form onSubmit={saveRule}>
            <div className="grid-2">
              <div className="field">
                <label>TDS Name</label>
                <input
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  placeholder="e.g. Section 194J - Consulting"
                  required
                />
              </div>
              <div className="field">
                <label>Section</label>
                <input
                  value={rSection}
                  onChange={(e) => setRSection(e.target.value.toUpperCase())}
                  placeholder="194C / 194J / 194H / 194I / 194Q"
                  required
                />
              </div>
            </div>
            <div className="field">
              <label>Description</label>
              <input value={rDesc} onChange={(e) => setRDesc(e.target.value)} />
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Rate (%)</label>
                <input
                  value={rRatePct}
                  onChange={(e) => setRRatePct(e.target.value)}
                  placeholder="10 or 0.1"
                  required
                />
              </div>
              <div className="field">
                <label>Annual Threshold (INR)</label>
                <input
                  value={rThreshold}
                  onChange={(e) => setRThreshold(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Single Txn Threshold</label>
                <input
                  value={rSingleThreshold}
                  onChange={(e) => setRSingleThreshold(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Deduction Basis</label>
                <select
                  value={rBasis}
                  onChange={(e) => setRBasis(e.target.value as TdsDeductionMode)}
                >
                  <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                  <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                  <option value="CUSTOM_BASE">Custom Base</option>
                  <option value="NO_TDS">No TDS</option>
                </select>
              </div>
              <div className="field">
                <label>Financial Year</label>
                <input value={rFy} onChange={(e) => setRFy(e.target.value)} required />
              </div>
              <div className="field">
                <label>Effective From</label>
                <input
                  type="date"
                  value={rEffectiveFrom}
                  onChange={(e) => setREffectiveFrom(e.target.value)}
                  required
                />
              </div>
            </div>
            <button className="btn btn-primary" type="submit">
              {editingRuleId ? 'Update TDS Rule' : 'Create TDS Rule'}
            </button>
          </form>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Configured TDS Rules (Database-Driven &amp; Editable)</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Section</th>
                <th>Name</th>
                <th className="num">Rate</th>
                <th className="num">Threshold</th>
                <th>Basis</th>
                <th>FY / Effective</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tdsRules.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.section}</strong>
                  </td>
                  <td>
                    {r.name}
                    {r.is_preset === 1 && (
                      <span className="badge badge-gray" style={{ marginLeft: 6 }}>
                        Preset
                      </span>
                    )}
                  </td>
                  <td className="num">{formatBps(r.rate_bps)}</td>
                  <td className="num">{formatInr(r.threshold_paise)}</td>
                  <td>{r.deduction_basis}</td>
                  <td>
                    {r.financial_year} ({r.effective_from})
                  </td>
                  <td>
                    <span className={`badge ${r.is_active === 1 ? 'badge-green' : 'badge-gray'}`}>
                      {r.is_active === 1 ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-sm"
                        type="button"
                        onClick={() => startEditRule(r)}
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-sm"
                        type="button"
                        onClick={() => toggleRuleActive(r)}
                      >
                        {r.is_active === 1 ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">TDS Receivable Ledger</h2>
            <input
              style={{ width: 140 }}
              placeholder="Filter FY (2026-27)"
              value={fyFilter}
              onChange={(e) => setFyFilter(e.target.value)}
            />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Sel</th>
                  <th>Invoice / Client</th>
                  <th>Section</th>
                  <th className="num">Base / TDS</th>
                  <th>Form 16A</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((tx) => (
                  <tr key={tx.id}>
                    <td>
                      <input
                        type="checkbox"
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
                    </td>
                    <td>
                      <strong>{tx.invoice_number}</strong>
                      <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                        {tx.client_name} ({tx.client_pan || 'No PAN'})
                      </div>
                    </td>
                    <td>
                      {tx.tds_section} ({formatBps(tx.tds_rate_bps)})
                    </td>
                    <td className="num">
                      <div>{formatInr(tx.deducted_amount_paise)}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                        on {formatInr(tx.deduction_base_paise)}
                      </div>
                    </td>
                    <td>
                      {tx.form_16a_received === 1
                        ? tx.linked_certificate_number || tx.certificate_reference || 'Yes'
                        : 'Pending'}
                    </td>
                    <td>
                      <select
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
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Record Form 16A Certificate &amp; Reconcile</h2>
          </div>
          <form onSubmit={createCertificate}>
            <div className="grid-2">
              <div className="field">
                <label>Client</label>
                <select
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
                </select>
              </div>
              <div className="field">
                <label>Form 16A Certificate #</label>
                <input
                  value={certNumber}
                  onChange={(e) => setCertNumber(e.target.value)}
                  placeholder="F16A-Q2-2026-014"
                  required
                />
              </div>
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Financial Year</label>
                <input value={certFy} onChange={(e) => setCertFy(e.target.value)} required />
              </div>
              <div className="field">
                <label>Quarter</label>
                <select
                  value={certQuarter}
                  onChange={(e) =>
                    setCertQuarter(e.target.value as 'Q1' | 'Q2' | 'Q3' | 'Q4')
                  }
                >
                  <option value="Q1">Q1</option>
                  <option value="Q2">Q2</option>
                  <option value="Q3">Q3</option>
                  <option value="Q4">Q4</option>
                </select>
              </div>
              <div className="field">
                <label>Issue Date</label>
                <input
                  type="date"
                  value={certIssueDate}
                  onChange={(e) => setCertIssueDate(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Certificate TDS Amount (INR)</label>
                <input
                  value={certAmount}
                  onChange={(e) => setCertAmount(e.target.value)}
                  placeholder="10000.00"
                  required
                />
              </div>
              <div className="field">
                <label>Deductor TAN</label>
                <input
                  value={certTan}
                  onChange={(e) => setCertTan(e.target.value.toUpperCase())}
                />
              </div>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginBottom: 10 }}>
              Selected TDS Ledger entries to link: <strong>{selectedTxIds.length}</strong>
            </div>
            <button className="btn btn-primary" type="submit">
              Save Certificate &amp; Reconcile
            </button>
          </form>

          {certs.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h3 className="card-title" style={{ marginBottom: 8 }}>
                Recorded Form 16A Certificates ({certs.length})
              </h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Certificate #</th>
                      <th>Client</th>
                      <th>FY / Qtr</th>
                      <th className="num">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {certs.map((c) => (
                      <tr key={c.id}>
                        <td>{c.certificate_number}</td>
                        <td>{c.client_name}</td>
                        <td>
                          {c.financial_year} {c.quarter}
                        </td>
                        <td className="num">{formatInr(c.total_tds_amount_paise)}</td>
                        <td>
                          <span className="badge badge-green">{c.verification_status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
