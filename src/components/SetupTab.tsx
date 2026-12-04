import React, { useState } from 'react';
import { INDIAN_STATES } from '../../shared/indianStates';
import type {
  BankAccountPublic,
  Client,
  GstRate,
  GstTaxabilityType,
  InvoiceTemplate,
  ServiceItem,
  TdsDeductionMode,
  TdsRule,
} from '../../shared/types';
import { apiRequest } from '../api';
import { formatInr, paiseToInput, parseRupeesToPaise } from '../utils/format';

interface Props {
  businessId: number;
  clients: Client[];
  services: ServiceItem[];
  templates: InvoiceTemplate[];
  gstRates: GstRate[];
  tdsRules: TdsRule[];
  bankAccounts: BankAccountPublic[];
  onRefresh: () => void;
}

export const SetupTab: React.FC<Props> = ({
  businessId,
  clients,
  services,
  templates,
  gstRates,
  tdsRules,
  bankAccounts,
  onRefresh,
}) => {
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Client form
  const [cName, setCName] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cState, setCState] = useState('27');
  const [cPan, setCPan] = useState('');
  const [cGstin, setCGstin] = useState('');
  const [cTreatment, setCTreatment] = useState<Client['gst_treatment']>('REGISTERED');
  const [cGstRateId, setCGstRateId] = useState('');
  const [cTdsRuleId, setCTdsRuleId] = useState('');
  const [cTdsMode, setCTdsMode] = useState<string>('');
  const [cBankId, setCBankId] = useState('');

  // Service form
  const [sName, setSName] = useState('');
  const [sDesc, setSDesc] = useState('');
  const [sSac, setSSac] = useState('998314');
  const [sPrice, setSPrice] = useState('50000');
  const [sGstRateId, setSGstRateId] = useState('');
  const [sTaxability, setSTaxability] = useState<GstTaxabilityType>('TAXABLE');

  const createClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/clients`, {
        method: 'POST',
        body: JSON.stringify({
          name: cName,
          email: cEmail.trim() || null,
          billing_address: cAddress,
          state_code: cState,
          pan: cPan.trim() || null,
          gstin: cGstin.trim() || null,
          gst_treatment: cTreatment,
          default_gst_rate_id: cGstRateId ? Number(cGstRateId) : null,
          default_tds_rule_id: cTdsRuleId ? Number(cTdsRuleId) : null,
          tds_override_mode: (cTdsMode as TdsDeductionMode) || null,
          preferred_bank_account_id: cBankId ? Number(cBankId) : null,
        }),
      });
      setCName('');
      setCEmail('');
      setCAddress('');
      setCPan('');
      setCGstin('');
      setMsg({ type: 'success', text: 'Client created with GST, TDS, and bank preferences.' });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const createService = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/services`, {
        method: 'POST',
        body: JSON.stringify({
          name: sName,
          description: sDesc.trim() || null,
          sac_code: sSac.trim() || null,
          default_unit_price_paise: parseRupeesToPaise(sPrice),
          gst_rate_id: sGstRateId ? Number(sGstRateId) : null,
          gst_taxability: sTaxability,
        }),
      });
      setSName('');
      setSDesc('');
      setMsg({ type: 'success', text: 'Service item added.' });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleTemplateFlag = async (
    tmpl: InvoiceTemplate,
    field: keyof InvoiceTemplate,
    currentVal: number
  ) => {
    try {
      await apiRequest(`/businesses/${businessId}/templates/${tmpl.id}`, {
        method: 'PUT',
        body: JSON.stringify({ [field]: currentVal !== 1 }),
      });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  return (
    <div>
      {msg && (
        <div className={`alert ${msg.type === 'success' ? 'alert-success' : 'alert-error'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Add Client (GST, TDS &amp; Preferred Bank)</h2>
          </div>
          <form onSubmit={createClient}>
            <div className="grid-2">
              <div className="field">
                <label>Client Name</label>
                <input value={cName} onChange={(e) => setCName(e.target.value)} required />
              </div>
              <div className="field">
                <label>Email</label>
                <input value={cEmail} onChange={(e) => setCEmail(e.target.value)} />
              </div>
            </div>
            <div className="field">
              <label>Billing Address</label>
              <input value={cAddress} onChange={(e) => setCAddress(e.target.value)} required />
            </div>
            <div className="grid-3">
              <div className="field">
                <label>State (Place of Supply)</label>
                <select value={cState} onChange={(e) => setCState(e.target.value)}>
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
                  value={cPan}
                  onChange={(e) => setCPan(e.target.value.toUpperCase())}
                  placeholder="AABCS1234K"
                />
              </div>
              <div className="field">
                <label>GSTIN</label>
                <input
                  value={cGstin}
                  onChange={(e) => setCGstin(e.target.value.toUpperCase())}
                  placeholder="Optional"
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Client GST Treatment</label>
                <select
                  value={cTreatment}
                  onChange={(e) => setCTreatment(e.target.value as Client['gst_treatment'])}
                >
                  <option value="REGISTERED">Registered</option>
                  <option value="UNREGISTERED">Unregistered</option>
                  <option value="COMPOSITION">Composition</option>
                  <option value="SEZ">SEZ (Zero-Rated)</option>
                  <option value="EXPORT">Export (Zero-Rated)</option>
                  <option value="EXEMPT">Exempt</option>
                </select>
              </div>
              <div className="field">
                <label>Client Default GST Rate</label>
                <select value={cGstRateId} onChange={(e) => setCGstRateId(e.target.value)}>
                  <option value="">Use Service / Business Default</option>
                  {gstRates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Client Default TDS Rule</label>
                <select value={cTdsRuleId} onChange={(e) => setCTdsRuleId(e.target.value)}>
                  <option value="">Use Business Default</option>
                  {tdsRules.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.section} - {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Client TDS Mode</label>
                <select value={cTdsMode} onChange={(e) => setCTdsMode(e.target.value)}>
                  <option value="">Use Rule / Business Default</option>
                  <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                  <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                  <option value="NO_TDS">No TDS</option>
                </select>
              </div>
              <div className="field">
                <label>Preferred Bank Account</label>
                <select value={cBankId} onChange={(e) => setCBankId(e.target.value)}>
                  <option value="">Use Business Default</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name} ({b.masked_account_number})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button className="btn btn-primary" type="submit">
              Add Client
            </button>
          </form>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Add Service (SAC &amp; Tax Settings)</h2>
          </div>
          <form onSubmit={createService}>
            <div className="field">
              <label>Service Name</label>
              <input value={sName} onChange={(e) => setSName(e.target.value)} required />
            </div>
            <div className="field">
              <label>Description</label>
              <input value={sDesc} onChange={(e) => setSDesc(e.target.value)} />
            </div>
            <div className="grid-2">
              <div className="field">
                <label>SAC Code</label>
                <input value={sSac} onChange={(e) => setSSac(e.target.value)} />
              </div>
              <div className="field">
                <label>Default Unit Price (INR)</label>
                <input value={sPrice} onChange={(e) => setSPrice(e.target.value)} required />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Service GST Rate</label>
                <select value={sGstRateId} onChange={(e) => setSGstRateId(e.target.value)}>
                  <option value="">Use Client / Business Default</option>
                  {gstRates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Taxability</label>
                <select
                  value={sTaxability}
                  onChange={(e) => setSTaxability(e.target.value as GstTaxabilityType)}
                >
                  <option value="TAXABLE">Taxable</option>
                  <option value="EXEMPT">Exempt</option>
                  <option value="ZERO_RATED">Zero-Rated</option>
                  <option value="NON_GST">Non-GST</option>
                </select>
              </div>
            </div>
            <button className="btn btn-primary" type="submit">
              Add Service
            </button>
          </form>

          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '18px 0' }} />
          <h3 className="card-title" style={{ marginBottom: 10 }}>
            Invoice PDF Templates (Toggle Sections)
          </h3>
          {templates.map((t) => (
            <div
              key={t.id}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: 12,
                marginBottom: 10,
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 8 }}>
                {t.name} {t.is_default === 1 && <span className="badge badge-blue">Default</span>}
              </div>
              <div className="grid-3">
                {(
                  [
                    ['show_tax_section', 'Tax Section (GSTIN/CGST/SGST/IGST)'],
                    ['show_bank_section', 'Bank Details'],
                    ['show_upi', 'UPI ID'],
                    ['show_tds_section', 'TDS Section'],
                    ['show_sac_code', 'SAC Code Column'],
                    ['show_place_of_supply', 'Place of Supply'],
                    ['show_rounding_adjustment', 'Rounding Adjustment'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={t[key] === 1}
                      onChange={() => toggleTemplateFlag(t, key, t[key])}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Clients ({clients.length})</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>State</th>
                  <th>PAN / GSTIN</th>
                  <th>Treatment</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                    </td>
                    <td>
                      {c.state_code} - {c.state_name}
                    </td>
                    <td>
                      {c.pan || '-'} / {c.gstin || 'Unregistered'}
                    </td>
                    <td>{c.gst_treatment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Services ({services.length})</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Service</th>
                  <th>SAC</th>
                  <th className="num">Default Price</th>
                  <th>Taxability</th>
                </tr>
              </thead>
              <tbody>
                {services.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.name}</strong>
                      <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                        {s.description}
                      </div>
                    </td>
                    <td>{s.sac_code || '-'}</td>
                    <td className="num">{formatInr(s.default_unit_price_paise)}</td>
                    <td>{s.gst_taxability}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export { paiseToInput };
