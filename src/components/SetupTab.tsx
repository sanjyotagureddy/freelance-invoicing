import React, { useEffect, useState } from 'react';
import {
  Check,
  FileText,
  GearSix,
  PencilSimple,
  PlusCircle,
  Power,
  Star,
  Trash,
  Users,
} from '@phosphor-icons/react';
import { INDIAN_STATES } from '../../shared/indianStates';
import type {
  BankAccountPublic,
  CatalogItemKind,
  Client,
  GstRate,
  GstTaxabilityType,
  InvoiceTemplate,
  InvoiceTemplateLayoutStyle,
  ServiceItem,
  TdsDeductionMode,
  TdsRule,
} from '../../shared/types';
import { apiRequest } from '../api';
import { paiseToInput, parseRupeesToPaise } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select, Switch, Textarea } from './ui/input';
import { TabsList } from './ui/tabs';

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
  const [subTab, setSubTab] = useState<'clients' | 'services' | 'templates'>('clients');
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Client form (add or manage existing client)
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [deletingClient, setDeletingClient] = useState<Client | null>(null);
  const [cName, setCName] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cState, setCState] = useState('27');
  const [cPan, setCPan] = useState('');
  const [cGstin, setCGstin] = useState('');
  const [cTreatment, setCTreatment] = useState<Client['gst_treatment']>('REGISTERED');
  const [cGstRateId, setCGstRateId] = useState('');
  const [cTdsRuleId, setCTdsRuleId] = useState('');
  const [cTdsMode, setCTdsMode] = useState<string>('');
  const [cBankId, setCBankId] = useState('');
  const [cIsActive, setCIsActive] = useState(true);

  // Service form (add or configure existing preset)
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [sName, setSName] = useState('');
  const [sDesc, setSDesc] = useState('');
  const [sItemKind, setSItemKind] = useState<CatalogItemKind>('SERVICE');
  const [sSac, setSSac] = useState('998314');
  const [sPrice, setSPrice] = useState('25000');
  const [sGstRateId, setSGstRateId] = useState('');
  const [sTaxability, setSTaxability] = useState<GstTaxabilityType>('TAXABLE');
  const [priceDrafts, setPriceDrafts] = useState<Record<number, string>>({});
  const [savingServiceId, setSavingServiceId] = useState<number | null>(null);
  const [footerDrafts, setFooterDrafts] = useState<Record<number, string>>({});

  useEffect(() => {
    setEditingClient(null);
    setDeletingClient(null);
    setEditingService(null);
  }, [businessId]);

  useEffect(() => {
    const next: Record<number, string> = {};
    for (const s of services) {
      next[s.id] = paiseToInput(s.default_unit_price_paise);
    }
    setPriceDrafts(next);
  }, [services]);

  const startEditClient = (c: Client) => {
    setEditingClient(c);
    setCName(c.name);
    setCEmail(c.email || '');
    setCPhone(c.phone || '');
    setCAddress(c.billing_address);
    setCState(c.state_code);
    setCPan(c.pan || '');
    setCGstin(c.gstin || '');
    setCTreatment(c.gst_treatment);
    setCGstRateId(c.default_gst_rate_id ? String(c.default_gst_rate_id) : '');
    setCTdsRuleId(c.default_tds_rule_id ? String(c.default_tds_rule_id) : '');
    setCTdsMode(c.tds_override_mode || '');
    setCBankId(c.preferred_bank_account_id ? String(c.preferred_bank_account_id) : '');
    setCIsActive(c.is_active === 1);
    setMsg(null);
  };

  const resetClientForm = () => {
    setEditingClient(null);
    setCName('');
    setCEmail('');
    setCPhone('');
    setCAddress('');
    setCState('27');
    setCPan('');
    setCGstin('');
    setCTreatment('REGISTERED');
    setCGstRateId('');
    setCTdsRuleId('');
    setCTdsMode('');
    setCBankId('');
    setCIsActive(true);
  };

  const saveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const payload = {
      name: cName.trim(),
      email: cEmail.trim() || null,
      phone: cPhone.trim() || null,
      billing_address: cAddress.trim(),
      state_code: cState,
      pan: cPan.trim() || null,
      gstin: cGstin.trim() || null,
      gst_treatment: cTreatment,
      default_gst_rate_id: cGstRateId ? Number(cGstRateId) : null,
      default_tds_rule_id: cTdsRuleId ? Number(cTdsRuleId) : null,
      tds_override_mode: (cTdsMode as TdsDeductionMode) || null,
      preferred_bank_account_id: cBankId ? Number(cBankId) : null,
      is_active: cIsActive,
    };
    try {
      if (editingClient) {
        await apiRequest(`/businesses/${businessId}/clients/${editingClient.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMsg({ type: 'success', text: `Updated client "${payload.name}".` });
      } else {
        await apiRequest(`/businesses/${businessId}/clients`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMsg({ type: 'success', text: 'Client created with GST, TDS, and bank preferences.' });
      }
      resetClientForm();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleClientActive = async (c: Client) => {
    setMsg(null);
    try {
      const nextActive = c.is_active !== 1;
      await apiRequest(`/businesses/${businessId}/clients/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: nextActive }),
      });
      if (editingClient?.id === c.id) {
        setCIsActive(nextActive);
      }
      setMsg({
        type: 'success',
        text: `Client "${c.name}" ${nextActive ? 'activated' : 'deactivated'}.`,
      });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const confirmDeleteClient = async () => {
    if (!deletingClient) return;
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/clients/${deletingClient.id}`, {
        method: 'DELETE',
      });
      if (editingClient?.id === deletingClient.id) {
        resetClientForm();
      }
      setMsg({ type: 'success', text: `Deleted client "${deletingClient.name}".` });
      setDeletingClient(null);
      onRefresh();
    } catch (err: any) {
      setDeletingClient(null);
      setMsg({ type: 'error', text: err.message });
    }
  };

  const startEditService = (s: ServiceItem) => {
    setEditingService(s);
    setSName(s.name);
    setSDesc(s.description || '');
    setSItemKind(s.item_kind === 'EXPENSE' ? 'EXPENSE' : 'SERVICE');
    setSSac(s.sac_code || '');
    setSPrice(paiseToInput(s.default_unit_price_paise));
    setSGstRateId(s.gst_rate_id ? String(s.gst_rate_id) : '');
    setSTaxability(s.gst_taxability);
    setMsg(null);
  };

  const resetServiceForm = () => {
    setEditingService(null);
    setSName('');
    setSDesc('');
    setSItemKind('SERVICE');
    setSSac('998314');
    setSPrice('25000');
    setSGstRateId('');
    setSTaxability('TAXABLE');
  };

  const saveService = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const cleanedPrice = sPrice.replace(/,/g, '').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(cleanedPrice)) {
      setMsg({ type: 'error', text: 'Enter a valid non-negative INR unit price.' });
      return;
    }
    const payload = {
      name: sName,
      description: sDesc.trim() || null,
      item_kind: sItemKind,
      sac_code: sSac.trim() || null,
      default_unit_price_paise: parseRupeesToPaise(cleanedPrice),
      gst_rate_id: sGstRateId ? Number(sGstRateId) : null,
      gst_taxability: sTaxability,
    };
    try {
      if (editingService) {
        await apiRequest(`/businesses/${businessId}/services/${editingService.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMsg({ type: 'success', text: `Updated "${sName}".` });
      } else {
        await apiRequest(`/businesses/${businessId}/services`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMsg({ type: 'success', text: 'Service or expense item added.' });
      }
      resetServiceForm();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const saveQuickServicePrice = async (s: ServiceItem) => {
    const raw = (priceDrafts[s.id] ?? paiseToInput(s.default_unit_price_paise)).replace(/,/g, '').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
      setMsg({ type: 'error', text: `Enter a valid INR rate for "${s.name}".` });
      return;
    }
    setMsg(null);
    setSavingServiceId(s.id);
    try {
      await apiRequest(`/businesses/${businessId}/services/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ default_unit_price_paise: parseRupeesToPaise(raw) }),
      });
      setMsg({ type: 'success', text: `Updated "${s.name}" default rate to ₹${raw}.` });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setSavingServiceId(null);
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

  const setTemplateDefault = async (tmpl: InvoiceTemplate) => {
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/templates/${tmpl.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_default: true }),
      });
      setMsg({ type: 'success', text: `"${tmpl.name}" set as the default invoice template.` });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const updateTemplateMeta = async (
    tmpl: InvoiceTemplate,
    patch: { layout_style?: InvoiceTemplateLayoutStyle; footer_notes?: string | null }
  ) => {
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/templates/${tmpl.id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setMsg({ type: 'success', text: `Updated "${tmpl.name}".` });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}

      <TabsList
        ariaLabel="Clients, Services and Templates"
        value={subTab}
        onChange={setSubTab}
        items={[
          {
            id: 'clients',
            label: 'Clients Directory',
            icon: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: clients.length,
          },
          {
            id: 'services',
            label: 'Services & SAC Catalog',
            icon: <GearSix className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: services.length,
          },
          {
            id: 'templates',
            label: 'Invoice PDF Templates',
            icon: <FileText className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: templates.length,
          },
        ]}
      />

      {subTab === 'clients' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <Card className="xl:col-span-5">
            <CardHeader>
              <CardTitle>
                {editingClient
                  ? `Manage Client: ${editingClient.name}`
                  : 'Add Client (GST, TDS & Bank Defaults)'}
              </CardTitle>
              <CardDescription>Auto-fills place of supply, tax treatment, and preferred account</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveClient} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="c-name">Client Name *</Label>
                    <Input id="c-name" value={cName} onChange={(e) => setCName(e.target.value)} required />
                  </div>
                  <div>
                    <Label htmlFor="c-email">Email</Label>
                    <Input id="c-email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="c-phone">Phone</Label>
                    <Input id="c-phone" value={cPhone} onChange={(e) => setCPhone(e.target.value)} />
                  </div>
                </div>

                <div>
                  <Label htmlFor="c-addr">Billing Address</Label>
                  <Input id="c-addr" value={cAddress} onChange={(e) => setCAddress(e.target.value)} required />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="c-state">State (POS)</Label>
                    <Select id="c-state" value={cState} onChange={(e) => setCState(e.target.value)}>
                      {INDIAN_STATES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} - {s.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="c-pan">PAN</Label>
                    <Input
                      id="c-pan"
                      value={cPan}
                      onChange={(e) => setCPan(e.target.value.toUpperCase())}
                      placeholder="AABCS1234K"
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label htmlFor="c-gstin">GSTIN</Label>
                    <Input
                      id="c-gstin"
                      value={cGstin}
                      onChange={(e) => setCGstin(e.target.value.toUpperCase())}
                      placeholder="Optional"
                      className="font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <Label htmlFor="c-treat">Client GST Treatment</Label>
                    <Select
                      id="c-treat"
                      value={cTreatment}
                      onChange={(e) => setCTreatment(e.target.value as Client['gst_treatment'])}
                    >
                      <option value="REGISTERED">Registered</option>
                      <option value="UNREGISTERED">Unregistered</option>
                      <option value="COMPOSITION">Composition</option>
                      <option value="SEZ">SEZ (Zero-Rated)</option>
                      <option value="EXPORT">Export (Zero-Rated)</option>
                      <option value="EXEMPT">Exempt</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="c-gstrate">Client Default GST Rate</Label>
                    <Select
                      id="c-gstrate"
                      value={cGstRateId}
                      onChange={(e) => setCGstRateId(e.target.value)}
                    >
                      <option value="">Use Service / Default</option>
                      {gstRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="c-tds">Default TDS Rule</Label>
                    <Select
                      id="c-tds"
                      value={cTdsRuleId}
                      onChange={(e) => setCTdsRuleId(e.target.value)}
                    >
                      <option value="">Business Default</option>
                      {tdsRules.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.section} - {r.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="c-tdsmode">Client TDS Mode</Label>
                    <Select
                      id="c-tdsmode"
                      value={cTdsMode}
                      onChange={(e) => setCTdsMode(e.target.value)}
                    >
                      <option value="">Rule Default</option>
                      <option value="EXCLUSIVE_OF_GST">Exclusive of GST</option>
                      <option value="INCLUSIVE_OF_GST">Inclusive of GST</option>
                      <option value="NO_TDS">No TDS</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="c-bank">Preferred Bank</Label>
                    <Select id="c-bank" value={cBankId} onChange={(e) => setCBankId(e.target.value)}>
                      <option value="">Business Default</option>
                      {bankAccounts.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bank_name} ({b.masked_account_number})
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {editingClient && (
                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <Switch checked={cIsActive} onCheckedChange={setCIsActive} />
                    <span>Client is active for new invoices</span>
                  </label>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" type="submit">
                    {editingClient ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <PlusCircle className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{editingClient ? 'Save Client Changes' : 'Add Client'}</span>
                  </Button>
                  {editingClient && (
                    <Button type="button" variant="outline" onClick={resetClientForm}>
                      Cancel Edit
                    </Button>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="xl:col-span-7">
            <CardHeader>
              <CardTitle>Clients ({clients.length})</CardTitle>
              <CardDescription>
                Manage client billing details, GST/TDS defaults, or active status
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {clients.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No clients yet"
                  description="Add your first client on the left to speed up invoicing."
                />
              ) : (
                <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                  {clients.map((c) => (
                    <div
                      key={c.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-sm text-[var(--text-primary)]">{c.name}</strong>
                          <Badge variant={c.is_active === 1 ? 'success' : 'neutral'}>
                            {c.is_active === 1 ? 'Active' : 'Inactive'}
                          </Badge>
                          <Badge variant="neutral">{c.gst_treatment}</Badge>
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {c.billing_address} &bull; {c.state_code} ({c.state_name})
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]">
                          PAN: {c.pan || '-'} &bull; GSTIN: {c.gstin || 'Unregistered'}
                          {c.email ? ` • ${c.email}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant={editingClient?.id === c.id ? 'primary' : 'outline'}
                          onClick={() => startEditClient(c)}
                        >
                          <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void toggleClientActive(c)}
                        >
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{c.is_active === 1 ? 'Deactivate' : 'Activate'}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setDeletingClient(c)}
                          title={`Delete ${c.name}`}
                        >
                          <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'services' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <Card className="xl:col-span-5">
            <CardHeader>
              <CardTitle>
                {editingService
                  ? `Configure Item: ${editingService.name}`
                  : 'Add Service, Charge or Expense'}
              </CardTitle>
              <CardDescription>
                Pre-configured Consultant Charges, Special Charges, Food &amp; Travel items can be
                edited here or new presets added.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveService} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <Label htmlFor="s-name">Item Name *</Label>
                    <Input id="s-name" value={sName} onChange={(e) => setSName(e.target.value)} required />
                  </div>
                  <div>
                    <Label htmlFor="s-kind">Category Type *</Label>
                    <Select
                      id="s-kind"
                      value={sItemKind}
                      onChange={(e) => {
                        const next = e.target.value as CatalogItemKind;
                        setSItemKind(next);
                        if (next === 'EXPENSE') {
                          setSTaxability('NON_GST');
                          setSGstRateId('');
                        } else if (sTaxability === 'NON_GST') {
                          setSTaxability('TAXABLE');
                        }
                      }}
                    >
                      <option value="SERVICE">Service (Consultancy / Fee)</option>
                      <option value="EXPENSE">Expense (Reimbursable + Sub-items)</option>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label htmlFor="s-desc">Description</Label>
                  <Input id="s-desc" value={sDesc} onChange={(e) => setSDesc(e.target.value)} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <Label htmlFor="s-sac">SAC Code</Label>
                    <Input
                      id="s-sac"
                      value={sSac}
                      onChange={(e) => setSSac(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label htmlFor="s-price">Default Unit Price (INR)</Label>
                    <Input id="s-price" value={sPrice} onChange={(e) => setSPrice(e.target.value)} required />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <Label htmlFor="s-gst">Service GST Rate</Label>
                    <Select
                      id="s-gst"
                      value={sGstRateId}
                      onChange={(e) => setSGstRateId(e.target.value)}
                    >
                      <option value="">Use Client / Default</option>
                      {gstRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="s-tax">Taxability</Label>
                    <Select
                      id="s-tax"
                      value={sTaxability}
                      onChange={(e) => setSTaxability(e.target.value as GstTaxabilityType)}
                    >
                      <option value="TAXABLE">Taxable</option>
                      <option value="EXEMPT">Exempt</option>
                      <option value="ZERO_RATED">Zero-Rated</option>
                      <option value="NON_GST">Non-GST</option>
                    </Select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" type="submit">
                    {editingService ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <PlusCircle className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{editingService ? 'Save Changes' : 'Add Service'}</span>
                  </Button>
                  {editingService && (
                    <Button type="button" variant="outline" onClick={resetServiceForm}>
                      Cancel Edit
                    </Button>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="xl:col-span-7">
            <CardHeader>
              <CardTitle>Services, Charges &amp; Expenses ({services.length})</CardTitle>
              <CardDescription>
                Edit any tenant default rate inline in ₹ below, or click Edit for full SAC &amp; tax rules
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {services.length === 0 ? (
                <EmptyState
                  icon={<GearSix className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No services configured"
                  description="Add recurring services with SAC codes and default pricing on the left."
                />
              ) : (
                <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                  {services.map((s) => {
                    const draft = priceDrafts[s.id] ?? paiseToInput(s.default_unit_price_paise);
                    const cleaned = draft.replace(/,/g, '').trim();
                    const isDirty =
                      /^\d+(?:\.\d{1,2})?$/.test(cleaned) &&
                      parseRupeesToPaise(cleaned) !== s.default_unit_price_paise;
                    return (
                      <div
                        key={s.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <strong className="text-sm text-[var(--text-primary)]">{s.name}</strong>
                            <Badge variant={s.item_kind === 'EXPENSE' ? 'amber' : 'info'}>
                              {s.item_kind === 'EXPENSE' ? 'Expense' : 'Service'}
                            </Badge>
                            {s.sac_code && (
                              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                                SAC {s.sac_code}
                              </span>
                            )}
                            <Badge variant="neutral">{s.gst_taxability}</Badge>
                          </div>
                          {s.description && (
                            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                              {s.description}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-semibold text-[var(--text-secondary)]">₹</span>
                            <Input
                              aria-label={`Default rate for ${s.name}`}
                              className="w-24 h-8 text-right font-mono text-xs"
                              value={draft}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                              }
                            />
                          </div>
                          <Button
                            size="sm"
                            variant={isDirty ? 'primary' : 'outline'}
                            disabled={savingServiceId === s.id}
                            onClick={() => void saveQuickServicePrice(s)}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{savingServiceId === s.id ? 'Saving...' : 'Save Rate'}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant={editingService?.id === s.id ? 'primary' : 'outline'}
                            onClick={() => startEditService(s)}
                          >
                            <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'templates' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((t) => {
              const style = t.layout_style || 'EXECUTIVE_BAND';
              const accentColor =
                style === 'PRINTER_FRIENDLY'
                  ? '#4b5563'
                  : style === 'CLASSIC_LEDGER'
                    ? '#475569'
                    : style === 'MINIMAL_SLATE'
                      ? '#0f766e'
                      : '#2563eb';
              const softColor =
                style === 'PRINTER_FRIENDLY'
                  ? '#ffffff'
                  : style === 'CLASSIC_LEDGER'
                    ? '#f1f5f9'
                    : style === 'MINIMAL_SLATE'
                      ? '#f0fdfa'
                      : '#eff6ff';
              const styleLabel =
                style === 'PRINTER_FRIENDLY'
                  ? 'B&W Ink-Saver (Zero Shading)'
                  : style === 'CLASSIC_LEDGER'
                    ? 'Light Boxed Ledger Grid'
                    : style === 'MINIMAL_SLATE'
                      ? 'Open Minimal Mint Layout'
                      : 'Light Executive Soft Blue';

              return (
                <Card
                  key={t.id}
                  className={
                    t.is_default === 1
                      ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/30'
                      : ''
                  }
                >
                  <CardHeader className="pb-3 space-y-3">
                    {/* Miniature Light Paper Vector Layout Wireframe */}
                    <div className="rounded-lg border border-[var(--border-default)] bg-white p-2.5 shadow-inner">
                      <svg
                        viewBox="0 0 180 96"
                        className="w-full h-24"
                        role="img"
                        aria-label={`${t.name} layout preview`}
                      >
                        {style !== 'PRINTER_FRIENDLY' && (
                          <rect x="0" y="0" width="180" height="3" fill={softColor} />
                        )}
                        {style === 'CLASSIC_LEDGER' ? (
                          <>
                            <rect x="6" y="8" width="168" height="10" fill={softColor} stroke="#64748b" strokeWidth="0.7" />
                            <rect x="6" y="18" width="96" height="22" fill="#ffffff" stroke="#64748b" strokeWidth="0.7" />
                            <rect x="102" y="18" width="72" height="22" fill="#ffffff" stroke="#64748b" strokeWidth="0.7" />
                            <rect x="6" y="42" width="168" height="26" fill="#ffffff" stroke="#64748b" strokeWidth="0.7" />
                            <line x1="88" y1="42" x2="88" y2="68" stroke="#94a3b8" strokeWidth="0.5" />
                            <line x1="126" y1="42" x2="126" y2="68" stroke="#94a3b8" strokeWidth="0.5" />
                            <rect x="6" y="70" width="96" height="20" fill="#ffffff" stroke="#64748b" strokeWidth="0.7" />
                            <rect x="102" y="70" width="72" height="20" fill={softColor} stroke="#64748b" strokeWidth="0.7" />
                          </>
                        ) : style === 'MINIMAL_SLATE' || style === 'PRINTER_FRIENDLY' ? (
                          <>
                            <rect x="8" y="10" width="68" height="6" rx="1" fill="#334155" />
                            <rect x="122" y="10" width="50" height="6" rx="1" fill={accentColor} />
                            <rect x="8" y="21" width="164" height="11" rx="2" fill={softColor} stroke={style === 'PRINTER_FRIENDLY' ? '#6b7280' : '#99f6e4'} strokeWidth="0.6" />
                            <line x1="8" y1="40" x2="172" y2="40" stroke={accentColor} strokeWidth="1" />
                            <rect x="8" y="45" width="164" height="5" fill={style === 'PRINTER_FRIENDLY' ? '#ffffff' : '#f8fafc'} stroke={style === 'PRINTER_FRIENDLY' ? '#9ca3af' : 'none'} strokeWidth="0.4" />
                            <rect x="8" y="54" width="164" height="5" fill="#ffffff" />
                            <line x1="8" y1="63" x2="172" y2="63" stroke="#cbd5e1" strokeWidth="0.6" />
                            <rect x="8" y="68" width="22" height="22" rx="1" fill="#ffffff" stroke="#9ca3af" strokeWidth="0.6" />
                            <rect x="106" y="68" width="66" height="12" rx="2" fill={softColor} stroke="#9ca3af" strokeWidth="0.6" />
                          </>
                        ) : (
                          <>
                            <rect x="8" y="10" width="66" height="6" rx="1" fill="#334155" />
                            <rect x="112" y="9" width="60" height="20" rx="2" fill="#ffffff" stroke="#93c5fd" strokeWidth="0.6" />
                            <rect x="112" y="9" width="60" height="6" fill={softColor} />
                            <rect x="8" y="33" width="80" height="15" rx="2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.6" />
                            <rect x="92" y="33" width="80" height="15" rx="2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.6" />
                            <rect x="8" y="52" width="164" height="7" fill={softColor} stroke="#93c5fd" strokeWidth="0.5" />
                            <rect x="8" y="60" width="164" height="8" fill="#ffffff" />
                            <rect x="8" y="72" width="20" height="18" rx="1" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="0.5" />
                            <rect x="102" y="72" width="70" height="18" rx="2" fill={softColor} stroke="#93c5fd" strokeWidth="0.6" />
                          </>
                        )}
                      </svg>
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                          <span>{t.name}</span>
                          {t.is_default === 1 && <Badge variant="info">Default</Badge>}
                        </CardTitle>
                        <CardDescription className="mt-0.5">{styleLabel}</CardDescription>
                      </div>
                      {t.is_default !== 1 && (
                        <Button size="sm" variant="primary" onClick={() => void setTemplateDefault(t)}>
                          <Star className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
                          <span>Set Default</span>
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                </Card>
              );
            })}
          </div>

          {templates.map((t) => (
            <Card key={t.id}>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <span>{t.name}</span>
                    {t.is_default === 1 && <Badge variant="info">Default Template</Badge>}
                  </CardTitle>
                  <CardDescription>
                    Customize layout style, footer note, and visible tax/QR/signature sections
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    aria-label={`${t.name} Layout Style`}
                    className="h-8 text-xs py-1 w-52"
                    value={t.layout_style || 'EXECUTIVE_BAND'}
                    onChange={(e) =>
                      void updateTemplateMeta(t, {
                        layout_style: e.target.value as InvoiceTemplateLayoutStyle,
                      })
                    }
                  >
                    <option value="EXECUTIVE_BAND">Executive Clean (Light Blue)</option>
                    <option value="CLASSIC_LEDGER">Classic Tax Ledger (Light Grid)</option>
                    <option value="MINIMAL_SLATE">Minimal Studio Light</option>
                    <option value="PRINTER_FRIENDLY">Printer-Friendly (B&amp;W)</option>
                  </Select>
                  {t.is_default !== 1 && (
                    <Button size="sm" variant="outline" onClick={() => void setTemplateDefault(t)}>
                      <Star className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Make Default</span>
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex-1 min-w-[260px]">
                    <Label htmlFor={`tmpl-footer-${t.id}`}>
                      Payment Terms &amp; Conditions (Printed on Invoice PDF)
                    </Label>
                    <Textarea
                      id={`tmpl-footer-${t.id}`}
                      rows={4}
                      className="text-xs leading-relaxed"
                      value={footerDrafts[t.id] ?? (t.footer_notes || '')}
                      onChange={(e) =>
                        setFooterDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                      }
                      placeholder="1. Payment due on or before the due date..."
                    />
                  </div>
                  <Button
                    size="md"
                    variant="outline"
                    onClick={() =>
                      void updateTemplateMeta(t, {
                        footer_notes: (footerDrafts[t.id] ?? (t.footer_notes || '')).trim() || null,
                      })
                    }
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Save Terms</span>
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {(
                    [
                      ['show_tax_section', 'Tax Section (GSTIN / CGST / SGST / IGST)'],
                      ['show_bank_section', 'Bank Account Details'],
                      ['show_upi', 'UPI Payment ID'],
                      ['show_tds_section', 'TDS Breakdown Section'],
                      ['show_sac_code', 'SAC Code Column'],
                      ['show_place_of_supply', 'Place of Supply'],
                      ['show_rounding_adjustment', 'Rounding Adjustment Line'],
                      ['show_amount_in_words', 'Net Payable in Words'],
                      ['show_signature', 'Authorised Signatory Block'],
                      ['show_qr_code', 'Vector QR Code (UPI / Verify)'],
                    ] as const
                  ).map(([key, label]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5"
                    >
                      <span className="text-xs font-medium text-[var(--text-primary)] pr-2">{label}</span>
                      <Switch
                        aria-label={`${t.name}: ${label}`}
                        checked={t[key] === 1}
                        onCheckedChange={() => toggleTemplateFlag(t, key, t[key])}
                      />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {/* Delete Client Confirmation Dialog */}
      <Dialog
        open={Boolean(deletingClient)}
        onOpenChange={(open) => {
          if (!open) setDeletingClient(null);
        }}
        labelledBy="delete-client-title"
        maxWidthClassName="max-w-md"
      >
        <DialogHeader
          titleId="delete-client-title"
          title="Delete Client"
          subtitle={deletingClient ? `${deletingClient.name} (${deletingClient.state_name})` : undefined}
          onClose={() => setDeletingClient(null)}
        />
        {deletingClient && (
          <>
            <DialogBody className="text-xs space-y-3">
              <Alert variant="warning" title="Confirm Client Removal">
                Deleting <strong>{deletingClient.name}</strong> permanently removes this client
                record. Clients with existing invoices, payments, or TDS entries cannot be deleted
                — deactivate them instead.
              </Alert>
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeletingClient(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => void confirmDeleteClient()}>
                <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete Client</span>
              </Button>
            </DialogFooter>
          </>
        )}
      </Dialog>
    </div>
  );
};

export { paiseToInput };
