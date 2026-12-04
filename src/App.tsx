import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  FileBarChart2,
  FileSpreadsheet,
  Landmark,
  Percent,
  Plus,
  ReceiptIndianRupee,
  Settings2,
} from 'lucide-react';
import { INDIAN_STATES } from '../shared/indianStates';
import {
  STATUTORY_DISCLAIMER,
  type BankAccountPublic,
  type Business,
  type Client,
  type GstConfiguration,
  type GstRate,
  type InvoiceTemplate,
  type ServiceItem,
  type TdsConfiguration,
  type TdsRule,
} from '../shared/types';
import { apiRequest } from './api';
import { BankingTab } from './components/BankingTab';
import { GstTab } from './components/GstTab';
import { InvoicesTab } from './components/InvoicesTab';
import { ReportsTab } from './components/ReportsTab';
import { SetupTab } from './components/SetupTab';
import { TdsTab } from './components/TdsTab';

type TabId = 'invoices' | 'gst' | 'tds' | 'banking' | 'setup' | 'reports';

export function App() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('invoices');
  const [error, setError] = useState<string | null>(null);

  // Scoped state for selected business only
  const [gstConfig, setGstConfig] = useState<GstConfiguration | null>(null);
  const [gstRates, setGstRates] = useState<GstRate[]>([]);
  const [tdsConfig, setTdsConfig] = useState<TdsConfiguration | null>(null);
  const [tdsRules, setTdsRules] = useState<TdsRule[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountPublic[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [templates, setTemplates] = useState<InvoiceTemplate[]>([]);

  // New Business modal
  const [showNewBiz, setShowNewBiz] = useState(false);
  const [bName, setBName] = useState('');
  const [bLegal, setBLegal] = useState('');
  const [bState, setBState] = useState('27');
  const [bAddress, setBAddress] = useState('');
  const [bPan, setBPan] = useState('');
  const [bGstin, setBGstin] = useState('');
  const [bGstEnabled, setBGstEnabled] = useState(true);

  const loadBusinesses = useCallback(async () => {
    try {
      const res = await apiRequest<{ businesses: Business[] }>('/businesses');
      setBusinesses(res.businesses);
      if (res.businesses.length > 0 && !selectedBusinessId) {
        setSelectedBusinessId(res.businesses[0].id);
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [selectedBusinessId]);

  const loadBusinessContext = useCallback(async (bizId: number) => {
    setError(null);
    try {
      const [gc, gr, tc, tr, ba, cl, sv, tp] = await Promise.all([
        apiRequest<{ config: GstConfiguration | null }>(`/businesses/${bizId}/gst-config`),
        apiRequest<{ rates: GstRate[] }>(`/businesses/${bizId}/gst-rates`),
        apiRequest<{ config: TdsConfiguration | null }>(`/businesses/${bizId}/tds-config`),
        apiRequest<{ rules: TdsRule[] }>(`/businesses/${bizId}/tds-rules`),
        apiRequest<{ bankAccounts: BankAccountPublic[] }>(`/businesses/${bizId}/bank-accounts`),
        apiRequest<{ clients: Client[] }>(`/businesses/${bizId}/clients`),
        apiRequest<{ services: ServiceItem[] }>(`/businesses/${bizId}/services`),
        apiRequest<{ templates: InvoiceTemplate[] }>(`/businesses/${bizId}/templates`),
      ]);
      setGstConfig(gc.config);
      setGstRates(gr.rates);
      setTdsConfig(tc.config);
      setTdsRules(tr.rules);
      setBankAccounts(ba.bankAccounts);
      setClients(cl.clients);
      setServices(sv.services);
      setTemplates(tp.templates);
    } catch (err: any) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadBusinesses();
  }, [loadBusinesses]);

  useEffect(() => {
    if (selectedBusinessId) {
      loadBusinessContext(selectedBusinessId);
    }
  }, [selectedBusinessId, loadBusinessContext]);

  const createBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ business: Business }>('/businesses', {
        method: 'POST',
        body: JSON.stringify({
          name: bName,
          legal_name: bLegal || bName,
          state_code: bState,
          address: bAddress,
          pan: bPan.trim() || null,
          gst_enabled: bGstEnabled,
          gstin: bGstEnabled ? bGstin.trim() || null : null,
          registration_type: bGstEnabled ? 'REGULAR' : 'UNREGISTERED',
        }),
      });
      setShowNewBiz(false);
      setBName('');
      setBLegal('');
      setBAddress('');
      setBPan('');
      setBGstin('');
      await loadBusinesses();
      setSelectedBusinessId(res.business.id);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const activeBusiness = businesses.find((b) => b.id === selectedBusinessId) || null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img
            src="/logo.png"
            alt="BharatLedger Logo"
            style={{ width: 40, height: 40, borderRadius: 8, flexShrink: 0 }}
          />
          <div>
            <h1>BharatLedger Invoicing</h1>
            <span>Multi-Business Indian GST, TDS &amp; Banking Suite</span>
          </div>
        </div>

        <div className="biz-switcher">
          <Building2 size={16} color="#94a3b8" />
          <select
            aria-label="Active Business Entity"
            value={selectedBusinessId ?? ''}
            onChange={(e) => setSelectedBusinessId(Number(e.target.value))}
          >
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.state_name})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowNewBiz(true)}
            style={{ background: '#1e293b', color: '#fff', borderColor: '#334155' }}
          >
            <Plus size={14} /> New Business
          </button>
        </div>
      </header>

      <nav className="nav-tabs">
        <button
          className={`nav-tab ${activeTab === 'invoices' ? 'active' : ''}`}
          onClick={() => setActiveTab('invoices')}
        >
          <FileSpreadsheet size={15} /> Invoices &amp; Engine
        </button>
        <button
          className={`nav-tab ${activeTab === 'gst' ? 'active' : ''}`}
          onClick={() => setActiveTab('gst')}
        >
          <Percent size={15} /> GST Config &amp; Rates
        </button>
        <button
          className={`nav-tab ${activeTab === 'tds' ? 'active' : ''}`}
          onClick={() => setActiveTab('tds')}
        >
          <ReceiptIndianRupee size={15} /> TDS Rules &amp; Reconciliation
        </button>
        <button
          className={`nav-tab ${activeTab === 'banking' ? 'active' : ''}`}
          onClick={() => setActiveTab('banking')}
        >
          <Landmark size={15} /> Bank Accounts
        </button>
        <button
          className={`nav-tab ${activeTab === 'setup' ? 'active' : ''}`}
          onClick={() => setActiveTab('setup')}
        >
          <Settings2 size={15} /> Clients, Services &amp; Templates
        </button>
        <button
          className={`nav-tab ${activeTab === 'reports' ? 'active' : ''}`}
          onClick={() => setActiveTab('reports')}
        >
          <FileBarChart2 size={15} /> Reports &amp; Audit
        </button>
      </nav>

      <main className="main-content">
        {error && <div className="alert alert-error">{error}</div>}

        {activeBusiness && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 14,
              fontSize: '0.83rem',
              color: 'var(--muted)',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div>
              Active Entity: <strong style={{ color: 'var(--text)' }}>{activeBusiness.legal_name}</strong>{' '}
              • State: {activeBusiness.state_code} ({activeBusiness.state_name})
              {gstConfig?.gst_enabled === 1 && gstConfig.gstin
                ? ` • GSTIN: ${gstConfig.gstin}`
                : ' • GST Disabled / Unregistered'}
            </div>
            <div>Bank Accounts Isolated to Business #{activeBusiness.id}</div>
          </div>
        )}

        {selectedBusinessId && (
          <>
            {activeTab === 'invoices' && (
              <InvoicesTab
                businessId={selectedBusinessId}
                clients={clients}
                services={services}
                gstRates={gstRates}
                tdsRules={tdsRules}
                bankAccounts={bankAccounts}
                templates={templates}
                onRefresh={() => loadBusinessContext(selectedBusinessId)}
              />
            )}
            {activeTab === 'gst' && (
              <GstTab
                businessId={selectedBusinessId}
                gstConfig={gstConfig}
                gstRates={gstRates}
                onRefresh={() => loadBusinessContext(selectedBusinessId)}
              />
            )}
            {activeTab === 'tds' && (
              <TdsTab
                businessId={selectedBusinessId}
                tdsConfig={tdsConfig}
                tdsRules={tdsRules}
                clients={clients}
                onRefresh={() => loadBusinessContext(selectedBusinessId)}
              />
            )}
            {activeTab === 'banking' && (
              <BankingTab
                businessId={selectedBusinessId}
                bankAccounts={bankAccounts}
                onRefresh={() => loadBusinessContext(selectedBusinessId)}
              />
            )}
            {activeTab === 'setup' && (
              <SetupTab
                businessId={selectedBusinessId}
                clients={clients}
                services={services}
                templates={templates}
                gstRates={gstRates}
                tdsRules={tdsRules}
                bankAccounts={bankAccounts}
                onRefresh={() => loadBusinessContext(selectedBusinessId)}
              />
            )}
            {activeTab === 'reports' && (
              <ReportsTab businessId={selectedBusinessId} clients={clients} />
            )}
          </>
        )}
      </main>

      <footer className="disclaimer-footer">{STATUTORY_DISCLAIMER}</footer>

      {showNewBiz && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <div className="card-header">
              <h3 className="card-title">Create Independent Business Entity</h3>
              <button className="btn btn-sm" type="button" onClick={() => setShowNewBiz(false)}>
                Close
              </button>
            </div>
            <form onSubmit={createBusiness}>
              <div className="grid-2">
                <div className="field">
                  <label>Display Name</label>
                  <input value={bName} onChange={(e) => setBName(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Legal Name</label>
                  <input value={bLegal} onChange={(e) => setBLegal(e.target.value)} />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>State</label>
                  <select value={bState} onChange={(e) => setBState(e.target.value)}>
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.code} - {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>PAN</label>
                  <input
                    value={bPan}
                    onChange={(e) => setBPan(e.target.value.toUpperCase())}
                    placeholder="Optional"
                  />
                </div>
              </div>
              <div className="field">
                <label>Registered Address</label>
                <input value={bAddress} onChange={(e) => setBAddress(e.target.value)} required />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={bGstEnabled}
                      onChange={(e) => setBGstEnabled(e.target.checked)}
                    />
                    GST Registered / Enabled
                  </label>
                </div>
                {bGstEnabled && (
                  <div className="field">
                    <label>GSTIN</label>
                    <input
                      value={bGstin}
                      onChange={(e) => setBGstin(e.target.value.toUpperCase())}
                      placeholder="27XXXXX0000X1Z5"
                    />
                  </div>
                )}
              </div>
              <button className="btn btn-primary" type="submit">
                Create Business &amp; Seed Configurable Presets
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
