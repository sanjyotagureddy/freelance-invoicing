import React, { useEffect, useState } from 'react';
import { INDIAN_STATES, extractStateCodeFromGstin } from '../../shared/indianStates';
import type { GstConfiguration, GstRate, GstRegistrationType, GstTaxabilityType, PricingMode, RoundingMode } from '../../shared/types';
import { apiRequest } from '../api';
import { bpsToInput, formatBps, parsePercentToBps } from '../utils/format';

interface Props {
  businessId: number;
  gstConfig: GstConfiguration | null;
  gstRates: GstRate[];
  onRefresh: () => void;
}

export const GstTab: React.FC<Props> = ({ businessId, gstConfig, gstRates, onRefresh }) => {
  const [gstEnabled, setGstEnabled] = useState(true);
  const [gstin, setGstin] = useState('');
  const [registeredAddress, setRegisteredAddress] = useState('');
  const [stateCode, setStateCode] = useState('27');
  const [registrationType, setRegistrationType] = useState<GstRegistrationType>('REGULAR');
  const [defaultRateId, setDefaultRateId] = useState<string>('');
  const [pricingMode, setPricingMode] = useState<PricingMode>('EXCLUSIVE');
  const [roundingMode, setRoundingMode] = useState<RoundingMode>('NEAREST_RUPEE');
  const [effectiveFrom, setEffectiveFrom] = useState('2025-04-01');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Custom / new rate form
  const [rateName, setRateName] = useState('');
  const [ratePct, setRatePct] = useState('18');
  const [sacCode, setSacCode] = useState('');
  const [taxability, setTaxability] = useState<GstTaxabilityType>('TAXABLE');
  const [rateEffectiveFrom, setRateEffectiveFrom] = useState('2025-04-01');
  const [rateIsDefault, setRateIsDefault] = useState(false);

  useEffect(() => {
    if (gstConfig) {
      setGstEnabled(gstConfig.gst_enabled === 1);
      setGstin(gstConfig.gstin || '');
      setRegisteredAddress(gstConfig.registered_address);
      setStateCode(gstConfig.state_code);
      setRegistrationType(gstConfig.registration_type);
      setDefaultRateId(gstConfig.default_gst_rate_id ? String(gstConfig.default_gst_rate_id) : '');
      setPricingMode(gstConfig.default_pricing_mode);
      setRoundingMode(gstConfig.rounding_mode);
      setEffectiveFrom(gstConfig.effective_from);
    }
  }, [gstConfig]);

  const handleGstinChange = (val: string) => {
    const upper = val.toUpperCase();
    setGstin(upper);
    const derived = extractStateCodeFromGstin(upper);
    if (derived) setStateCode(derived);
  };

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/gst-config`, {
        method: 'PUT',
        body: JSON.stringify({
          gst_enabled: gstEnabled,
          gstin: gstin.trim() || null,
          registered_address: registeredAddress,
          state_code: stateCode,
          registration_type: registrationType,
          default_gst_rate_id: defaultRateId ? Number(defaultRateId) : null,
          default_pricing_mode: pricingMode,
          rounding_mode: roundingMode,
          effective_from: effectiveFrom,
          reason: reason.trim() || 'Updated GST configuration',
        }),
      });
      setReason('');
      setMsg({ type: 'success', text: 'GST configuration saved with audit entry.' });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const addRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/gst-rates`, {
        method: 'POST',
        body: JSON.stringify({
          name: rateName,
          rate_bps: taxability === 'TAXABLE' ? parsePercentToBps(ratePct) : 0,
          sac_code: sacCode.trim() || null,
          taxability_type: taxability,
          effective_from: rateEffectiveFrom,
          is_default: rateIsDefault,
        }),
      });
      setRateName('');
      setSacCode('');
      setRateIsDefault(false);
      setMsg({ type: 'success', text: 'GST rate added.' });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleRateActive = async (rate: GstRate) => {
    try {
      await apiRequest(`/businesses/${businessId}/gst-rates/${rate.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: rate.is_active !== 1 }),
      });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const setAsDefaultRate = async (rate: GstRate) => {
    try {
      await apiRequest(`/businesses/${businessId}/gst-rates/${rate.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_default: true }),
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
            <h2 className="card-title">Business GST Registration &amp; Defaults</h2>
            <span className={`badge ${gstEnabled ? 'badge-green' : 'badge-gray'}`}>
              {gstEnabled ? 'GST Enabled' : 'GST Disabled'}
            </span>
          </div>
          <form onSubmit={saveConfig}>
            <div className="field">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={gstEnabled}
                  onChange={(e) => setGstEnabled(e.target.checked)}
                />
                Enable GST calculation for this business
              </label>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Registration Type</label>
                <select
                  value={registrationType}
                  onChange={(e) => setRegistrationType(e.target.value as GstRegistrationType)}
                >
                  <option value="REGULAR">Regular</option>
                  <option value="COMPOSITION">Composition</option>
                  <option value="UNREGISTERED">Unregistered</option>
                  <option value="SEZ">SEZ</option>
                  <option value="EXPORT">Export / LUT</option>
                </select>
              </div>
              <div className="field">
                <label>GSTIN</label>
                <input
                  value={gstin}
                  onChange={(e) => handleGstinChange(e.target.value)}
                  placeholder="27AAFFA1234K1Z5"
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Registered State (Place of Origin)</label>
                <select value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Effective From</label>
                <input
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label>Registered Business Address</label>
              <textarea
                rows={2}
                value={registeredAddress}
                onChange={(e) => setRegisteredAddress(e.target.value)}
                required
              />
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Default GST Rate</label>
                <select
                  value={defaultRateId}
                  onChange={(e) => setDefaultRateId(e.target.value)}
                >
                  <option value="">-- Select Default --</option>
                  {gstRates
                    .filter((r) => r.is_active === 1)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({formatBps(r.rate_bps)})
                      </option>
                    ))}
                </select>
              </div>
              <div className="field">
                <label>Default Pricing Mode</label>
                <select
                  value={pricingMode}
                  onChange={(e) => setPricingMode(e.target.value as PricingMode)}
                >
                  <option value="EXCLUSIVE">Exclusive of GST</option>
                  <option value="INCLUSIVE">Inclusive of GST</option>
                </select>
              </div>
              <div className="field">
                <label>Invoice Rounding</label>
                <select
                  value={roundingMode}
                  onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
                >
                  <option value="NEAREST_RUPEE">Nearest Rupee</option>
                  <option value="UP_RUPEE">Round Up Rupee</option>
                  <option value="DOWN_RUPEE">Round Down Rupee</option>
                  <option value="NONE">Exact Paise (None)</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label>Audit Reason (optional)</label>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Updated GSTIN or rounding preference"
              />
            </div>
            <button className="btn btn-primary" type="submit">
              Save GST Configuration
            </button>
          </form>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Add Custom GST Rate / SAC Preset</h2>
          </div>
          <form onSubmit={addRate}>
            <div className="field">
              <label>Rate Label</label>
              <input
                value={rateName}
                onChange={(e) => setRateName(e.target.value)}
                placeholder="e.g. GST 18% - SaaS Consulting"
                required
              />
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Taxability Type</label>
                <select
                  value={taxability}
                  onChange={(e) => setTaxability(e.target.value as GstTaxabilityType)}
                >
                  <option value="TAXABLE">Taxable</option>
                  <option value="EXEMPT">Exempt</option>
                  <option value="ZERO_RATED">Zero-Rated (Export/SEZ)</option>
                  <option value="NON_GST">Non-GST</option>
                </select>
              </div>
              <div className="field">
                <label>Total GST Rate (%)</label>
                <input
                  value={taxability === 'TAXABLE' ? ratePct : '0'}
                  onChange={(e) => setRatePct(e.target.value)}
                  disabled={taxability !== 'TAXABLE'}
                />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Default SAC Code</label>
                <input
                  value={sacCode}
                  onChange={(e) => setSacCode(e.target.value)}
                  placeholder="998314"
                />
              </div>
              <div className="field">
                <label>Effective From</label>
                <input
                  type="date"
                  value={rateEffectiveFrom}
                  onChange={(e) => setRateEffectiveFrom(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={rateIsDefault}
                  onChange={(e) => setRateIsDefault(e.target.checked)}
                />
                Set as default GST rate for this business
              </label>
            </div>
            <button className="btn btn-primary" type="submit">
              Add GST Rate
            </button>
          </form>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Configured GST Rates &amp; Taxability Rules</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Taxability</th>
                <th className="num">Total Rate</th>
                <th className="num">CGST / SGST / IGST</th>
                <th>SAC</th>
                <th>Effective From</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {gstRates.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name}</strong>{' '}
                    {r.is_default === 1 && <span className="badge badge-blue">Default</span>}
                  </td>
                  <td>{r.taxability_type}</td>
                  <td className="num">{bpsToInput(r.rate_bps)}%</td>
                  <td className="num">
                    {formatBps(r.cgst_bps)} / {formatBps(r.sgst_bps)} / {formatBps(r.igst_bps)}
                  </td>
                  <td>{r.sac_code || '-'}</td>
                  <td>{r.effective_from}</td>
                  <td>
                    <span className={`badge ${r.is_active === 1 ? 'badge-green' : 'badge-gray'}`}>
                      {r.is_active === 1 ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {r.is_default !== 1 && r.is_active === 1 && (
                        <button
                          className="btn btn-sm"
                          type="button"
                          onClick={() => setAsDefaultRate(r)}
                        >
                          Make Default
                        </button>
                      )}
                      <button
                        className="btn btn-sm"
                        type="button"
                        onClick={() => toggleRateActive(r)}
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
    </div>
  );
};
