import React, { useState } from 'react';
import { FileText, GearSix, PlusCircle, Users } from '@phosphor-icons/react';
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
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select, Switch } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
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
              <CardTitle>Add Client (GST, TDS &amp; Bank Defaults)</CardTitle>
              <CardDescription>Auto-fills place of supply, tax treatment, and preferred account</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={createClient} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <Label htmlFor="c-name">Client Name</Label>
                    <Input id="c-name" value={cName} onChange={(e) => setCName(e.target.value)} required />
                  </div>
                  <div>
                    <Label htmlFor="c-email">Email</Label>
                    <Input id="c-email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} />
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

                <Button variant="primary" type="submit">
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Add Client</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="xl:col-span-7">
            <CardHeader>
              <CardTitle>Clients ({clients.length})</CardTitle>
              <CardDescription>Active client entities scoped to the selected business</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {clients.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No clients yet"
                  description="Add your first client on the left to speed up invoicing."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <tr>
                      <TableHead>Name</TableHead>
                      <TableHead>State</TableHead>
                      <TableHead>PAN / GSTIN</TableHead>
                      <TableHead>Treatment</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {clients.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell>
                          <strong className="text-[var(--text-primary)]">{c.name}</strong>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate max-w-xs">
                            {c.billing_address}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {c.state_code} - {c.state_name}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[var(--text-secondary)]">
                          {c.pan || '-'} / {c.gstin || 'Unregistered'}
                        </TableCell>
                        <TableCell>
                          <Badge variant="neutral">{c.gst_treatment}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'services' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <Card className="xl:col-span-5">
            <CardHeader>
              <CardTitle>Add Service (SAC &amp; Tax Settings)</CardTitle>
              <CardDescription>Reusable line-item presets with SAC code and default pricing</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={createService} className="space-y-4">
                <div>
                  <Label htmlFor="s-name">Service Name</Label>
                  <Input id="s-name" value={sName} onChange={(e) => setSName(e.target.value)} required />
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
                <Button variant="primary" type="submit">
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Add Service</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="xl:col-span-7">
            <CardHeader>
              <CardTitle>Services Catalog ({services.length})</CardTitle>
              <CardDescription>Select these presets inside the Invoice Builder line items</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {services.length === 0 ? (
                <EmptyState
                  icon={<GearSix className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                  title="No services configured"
                  description="Add recurring services with SAC codes and default pricing on the left."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <tr>
                      <TableHead>Service</TableHead>
                      <TableHead>SAC</TableHead>
                      <TableHead className="text-right">Default Price</TableHead>
                      <TableHead>Taxability</TableHead>
                    </tr>
                  </TableHeader>
                  <TableBody>
                    {services.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          <strong className="text-[var(--text-primary)]">{s.name}</strong>
                          {s.description && (
                            <div className="text-[11px] text-[var(--text-secondary)]">{s.description}</div>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{s.sac_code || '-'}</TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">
                          {formatInr(s.default_unit_price_paise)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="neutral">{s.gst_taxability}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'templates' && (
        <div className="space-y-4">
          {templates.map((t) => (
            <Card key={t.id}>
              <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <span>{t.name}</span>
                    {t.is_default === 1 && <Badge variant="info">Default</Badge>}
                  </CardTitle>
                  <CardDescription>Toggle statutory &amp; payment sections printed on generated PDFs</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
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
    </div>
  );
};

export { paiseToInput };
