import React, { useState } from 'react';
import { Building2, CheckCircle2, Edit, Plus, Shield, Users } from 'lucide-react';
import { INDIAN_STATES } from '../../shared/indianStates';
import type { Business, UserBusinessAccessDTO, UserDTO, UserRole } from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from '../lib/toast';
import { formatInr } from '../utils/format';

interface Props {
  currentUser: UserDTO;
  businesses: Business[];
  activeBusiness: Business | null;
  onSelectBusiness: (bizId: number) => void;
  onRefresh: () => Promise<void>;
}

export const BusinessesPage: React.FC<Props> = ({
  currentUser,
  businesses,
  activeBusiness,
  onSelectBusiness,
  onRefresh,
}) => {
  const { notify } = useToast();
  const isAdmin = currentUser.role === 'admin';

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Business | null>(null);

  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [stateCode, setStateCode] = useState('27');
  const [address, setAddress] = useState('');
  const [pan, setPan] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [nextSeq, setNextSeq] = useState('1');
  const [seqPadding, setSeqPadding] = useState('4');
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [gstEnabled, setGstEnabled] = useState(true);
  const [gstin, setGstin] = useState('');

  // Access management modal
  const [accessBiz, setAccessBiz] = useState<Business | null>(null);
  const [allUsers, setAllUsers] = useState<UserDTO[]>([]);
  const [accessMap, setAccessMap] = useState<Record<number, UserRole | 'none'>>({});

  const openModal = (biz?: Business) => {
    if (biz) {
      setEditing(biz);
      setName(biz.name);
      setLegalName(biz.legal_name);
      setStateCode(biz.state_code);
      setAddress(biz.address);
      setPan(biz.pan || '');
      setEmail(biz.email || '');
      setPhone(biz.phone || '');
      setCurrency(biz.base_currency);
      setInvoicePrefix(biz.invoice_prefix);
      setNextSeq(String(biz.next_invoice_seq));
      setSeqPadding(String(biz.seq_padding));
      setIsDefault(biz.is_default === 1);
      setIsActive(biz.is_active === 1);
    } else {
      setEditing(null);
      setName('');
      setLegalName('');
      setStateCode('27');
      setAddress('');
      setPan('');
      setEmail('');
      setPhone('');
      setCurrency('INR');
      setInvoicePrefix('INV');
      setNextSeq('1');
      setSeqPadding('4');
      setIsDefault(false);
      setIsActive(true);
      setGstEnabled(true);
      setGstin('');
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/businesses/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name,
            legal_name: legalName || name,
            state_code: stateCode,
            address,
            pan: pan.trim() || null,
            email: email.trim() || null,
            phone: phone.trim() || null,
            base_currency: currency,
            invoice_prefix: invoicePrefix.trim().toUpperCase() || 'INV',
            next_invoice_seq: Math.max(1, Number(nextSeq) || 1),
            seq_padding: Math.min(8, Math.max(2, Number(seqPadding) || 4)),
            is_default: isDefault,
            is_active: isActive,
          }),
        });
        notify({ type: 'success', title: 'Business Updated', description: name });
      } else {
        const res = await apiRequest<{ business: Business }>('/businesses', {
          method: 'POST',
          body: JSON.stringify({
            name,
            legal_name: legalName || name,
            state_code: stateCode,
            address,
            pan: pan.trim() || null,
            email: email.trim() || null,
            phone: phone.trim() || null,
            base_currency: currency,
            invoice_prefix: invoicePrefix.trim().toUpperCase() || 'INV',
            next_invoice_seq: Math.max(1, Number(nextSeq) || 1),
            seq_padding: Math.min(8, Math.max(2, Number(seqPadding) || 4)),
            is_default: isDefault,
            is_active: isActive,
            gst_enabled: gstEnabled,
            gstin: gstEnabled ? gstin.trim() || null : null,
            registration_type: gstEnabled ? 'REGULAR' : 'UNREGISTERED',
          }),
        });
        notify({ type: 'success', title: 'Business Created', description: res.business.name });
        onSelectBusiness(res.business.id);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      notify({ type: 'error', title: 'Save Failed', description: err.message });
    }
  };

  const handleActivate = async (biz: Business) => {
    try {
      await apiRequest(`/businesses/${biz.id}/activate`, { method: 'POST' });
      onSelectBusiness(biz.id);
      await onRefresh();
      notify({ type: 'success', title: 'Active Tenant Switched', description: biz.name });
    } catch (err: any) {
      notify({ type: 'error', title: 'Switch Failed', description: err.message });
    }
  };

  const openAccessModal = async (biz: Business) => {
    try {
      const [uRes, aRes] = await Promise.all([
        apiRequest<{ users: UserDTO[] }>('/users'),
        apiRequest<{ access: UserBusinessAccessDTO[] }>(`/businesses/${biz.id}/access`),
      ]);
      setAllUsers(uRes.users.filter((u) => u.role !== 'admin'));
      const map: Record<number, UserRole | 'none'> = {};
      for (const u of uRes.users) {
        if (u.role === 'admin') continue;
        const found = aRes.access.find((a) => a.userId === u.id);
        map[u.id] = found ? found.businessRole : 'none';
      }
      setAccessMap(map);
      setAccessBiz(biz);
    } catch (err: any) {
      notify({ type: 'error', title: 'Unable to Load Access', description: err.message });
    }
  };

  const saveAccess = async () => {
    if (!accessBiz) return;
    try {
      const assignments = Object.entries(accessMap)
        .filter(([, role]) => role !== 'none')
        .map(([uid, role]) => ({ userId: Number(uid), role: role as UserRole }));
      await apiRequest(`/businesses/${accessBiz.id}/access`, {
        method: 'PUT',
        body: JSON.stringify({ assignments }),
      });
      notify({
        type: 'success',
        title: 'Tenant Permissions Updated',
        description:
          assignments.length === 0
            ? 'All active non-admin users retain default access.'
            : `${assignments.length} explicit assignment(s) saved.`,
      });
      setAccessBiz(null);
    } catch (err: any) {
      notify({ type: 'error', title: 'Failed to Update Access', description: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Businesses &amp; Tenant Management
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage independent business entities, invoice numbering sequences, status, and user access
          </p>
        </div>
        {isAdmin && (
          <button type="button" className="btn btn-primary" onClick={() => openModal()}>
            <Plus className="h-4 w-4" /> Add Business Entity
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {businesses.map((biz) => {
          const isCurrent = activeBusiness?.id === biz.id;
          return (
            <div
              key={biz.id}
              className={`bg-white rounded-xl border p-5 shadow-sm transition-all ${
                isCurrent ? 'border-blue-600 ring-1 ring-blue-600/20' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isCurrent ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-900 truncate">{biz.name}</h3>
                      {isCurrent && <span className="badge badge-blue">Active Workspace</span>}
                      {biz.is_default === 1 && <span className="badge badge-gray">Default</span>}
                      <span className={`badge ${biz.is_active === 1 ? 'badge-green' : 'badge-red'}`}>
                        {biz.is_active === 1 ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">{biz.legal_name}</div>
                    <div className="text-xs text-slate-600 mt-1">
                      State: {biz.state_code} ({biz.state_name})
                      {biz.pan ? ` • PAN: ${biz.pan}` : ''}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">{biz.address}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 mt-4 pt-3 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-400 text-[10px] uppercase font-semibold">Format</div>
                  <div className="font-mono font-semibold text-slate-800">
                    {biz.invoice_prefix}-{String(biz.next_invoice_seq).padStart(biz.seq_padding, '0')}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400 text-[10px] uppercase font-semibold">Clients</div>
                  <div className="font-semibold text-slate-800">{biz.stats?.clientCount ?? 0}</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[10px] uppercase font-semibold">Invoices</div>
                  <div className="font-semibold text-slate-800">{biz.stats?.invoiceCount ?? 0}</div>
                </div>
                <div>
                  <div className="text-slate-400 text-[10px] uppercase font-semibold">Pending</div>
                  <div className="font-semibold text-amber-700">
                    {formatInr(biz.stats?.pendingBalancePaise ?? 0)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100">
                <div className="flex gap-2">
                  {!isCurrent && biz.is_active === 1 && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleActivate(biz)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Switch to Business
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => openModal(biz)}
                    >
                      <Edit className="h-3.5 w-3.5" /> Edit Tenant
                    </button>
                  )}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void openAccessModal(biz)}
                  >
                    <Users className="h-3.5 w-3.5" /> User Access
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Business Modal */}
      {modalOpen && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <div className="card-header">
              <h3 className="card-title">
                {editing ? `Edit Tenant: ${editing.name}` : 'Create Business Entity'}
              </h3>
              <button type="button" className="btn btn-sm" onClick={() => setModalOpen(false)}>
                Close
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid-2">
                <div className="field">
                  <label>Display Name *</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Legal Name *</label>
                  <input value={legalName} onChange={(e) => setLegalName(e.target.value)} />
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label>State *</label>
                  <select value={stateCode} onChange={(e) => setStateCode(e.target.value)}>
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
                    value={pan}
                    onChange={(e) => setPan(e.target.value.toUpperCase())}
                    placeholder="Optional"
                  />
                </div>
                <div className="field">
                  <label>Base Currency</label>
                  <input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
                </div>
              </div>
              <div className="field">
                <label>Registered Address *</label>
                <input value={address} onChange={(e) => setAddress(e.target.value)} required />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Email</label>
                  <input value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="field">
                  <label>Phone</label>
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label>Invoice Prefix</label>
                  <input
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                    required
                  />
                </div>
                <div className="field">
                  <label>Next Invoice Seq</label>
                  <input
                    type="number"
                    min={1}
                    value={nextSeq}
                    onChange={(e) => setNextSeq(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Sequence Padding</label>
                  <input
                    type="number"
                    min={2}
                    max={8}
                    value={seqPadding}
                    onChange={(e) => setSeqPadding(e.target.value)}
                    required
                  />
                </div>
              </div>

              {!editing && (
                <div className="grid-2">
                  <div className="field">
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={gstEnabled}
                        onChange={(e) => setGstEnabled(e.target.checked)}
                      />
                      GST Enabled for this Business
                    </label>
                  </div>
                  {gstEnabled && (
                    <div className="field">
                      <label>Initial GSTIN (Optional)</label>
                      <input
                        value={gstin}
                        onChange={(e) => setGstin(e.target.value.toUpperCase())}
                        placeholder="27XXXXX0000X1Z5"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-5 pt-1">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                  />
                  Set as Default Startup Business
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                  />
                  Active Business
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  {editing ? 'Save Tenant Changes' : 'Create Business & Seed Tax Defaults'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* User Access Assignment Modal */}
      {accessBiz && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-lg">
            <div className="card-header">
              <h3 className="card-title flex items-center gap-2">
                <Shield className="h-4 w-4 text-blue-700" /> User Access: {accessBiz.name}
              </h3>
              <button type="button" className="btn btn-sm" onClick={() => setAccessBiz(null)}>
                Close
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Global Administrators always have full access. Assign explicit per-business roles for
              non-admin users below (leave all unset to allow default global roles).
            </p>
            {allUsers.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">No non-admin local users found.</div>
            ) : (
              <div className="space-y-2 mb-4">
                {allUsers.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between border border-slate-200 rounded-lg px-3 py-2"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{u.fullName}</div>
                      <div className="text-xs text-slate-500">
                        @{u.username} &bull; Global: {u.role}
                      </div>
                    </div>
                    <select
                      className="text-xs border border-slate-300 rounded-lg px-2 py-1.5"
                      value={accessMap[u.id] || 'none'}
                      onChange={(e) =>
                        setAccessMap((prev) => ({
                          ...prev,
                          [u.id]: e.target.value as UserRole | 'none',
                        }))
                      }
                    >
                      <option value="none">Not Explicitly Assigned</option>
                      <option value="admin">Tenant Admin</option>
                      <option value="accountant">Accountant (Read/Write)</option>
                      <option value="viewer">Viewer (Read-Only)</option>
                    </select>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => setAccessBiz(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void saveAccess()}>
                Save Access Rules
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
