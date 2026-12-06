import React, { useEffect, useState } from 'react';
import { Check, PencilSimple, PlusCircle, Power, Trash, Users } from '@phosphor-icons/react';
import { INDIAN_STATES } from '../../../shared/indianStates';
import type {
  BankAccountPublic,
  Client,
  GstRate,
  TdsDeductionMode,
  TdsRule,
} from '../../../shared/types';
import { apiRequest } from '../../api';
import { useToast } from '../../lib/toast';
import { Alert } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../ui/dialog';
import { EmptyState } from '../ui/empty-state';
import { Input, Label, Select, Switch } from '../ui/input';

interface ClientsSectionProps {
  businessId: number;
  clients: Client[];
  gstRates: GstRate[];
  tdsRules: TdsRule[];
  bankAccounts: BankAccountPublic[];
  onRefresh: () => void;
  onMessage: (msg: { type: 'success' | 'error'; text: string } | null) => void;
}

export const ClientsSection: React.FC<ClientsSectionProps> = ({
  businessId,
  clients,
  gstRates,
  tdsRules,
  bankAccounts,
  onRefresh,
  onMessage,
}) => {
  const { notify } = useToast();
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

  useEffect(() => {
    setEditingClient(null);
    setDeletingClient(null);
  }, [businessId]);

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
    onMessage(null);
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
    onMessage(null);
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
        onMessage({ type: 'success', text: `Updated client "${payload.name}".` });
      } else {
        await apiRequest(`/businesses/${businessId}/clients`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onMessage({ type: 'success', text: 'Client created with GST, TDS, and bank preferences.' });
      }
      resetClientForm();
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    }
  };

  const toggleClientActive = async (c: Client) => {
    onMessage(null);
    try {
      const nextActive = c.is_active !== 1;
      await apiRequest(`/businesses/${businessId}/clients/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: nextActive }),
      });
      if (editingClient?.id === c.id) {
        setCIsActive(nextActive);
      }
      onMessage({
        type: 'success',
        text: `Client "${c.name}" ${nextActive ? 'activated' : 'deactivated'}.`,
      });
      notify({
        type: 'success',
        title: `Client ${nextActive ? 'Activated' : 'Deactivated'}`,
        description: c.name,
        action: {
          label: 'Undo',
          onClick: async () => {
            await apiRequest(`/businesses/${businessId}/clients/${c.id}`, {
              method: 'PUT',
              body: JSON.stringify({ is_active: !nextActive }),
            });
            onRefresh();
          },
        },
      });
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    }
  };

  const confirmDeleteClient = async () => {
    if (!deletingClient) return;
    onMessage(null);
    try {
      await apiRequest(`/businesses/${businessId}/clients/${deletingClient.id}`, {
        method: 'DELETE',
      });
      if (editingClient?.id === deletingClient.id) {
        resetClientForm();
      }
      onMessage({ type: 'success', text: `Deleted client "${deletingClient.name}".` });
      setDeletingClient(null);
      onRefresh();
    } catch (err: any) {
      setDeletingClient(null);
      onMessage({ type: 'error', text: err.message });
    }
  };

  return (
    <>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <Card className="xl:col-span-5">
          <CardHeader>
            <CardTitle>
              {editingClient
                ? `Manage Client: ${editingClient.name}`
                : 'Add Client (GST, TDS & Bank Defaults)'}
            </CardTitle>
            <CardDescription>
              Auto-fills place of supply, tax treatment, and preferred account
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveClient} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label htmlFor="c-name">Client Name *</Label>
                  <Input
                    id="c-name"
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                    required
                  />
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
                <Input
                  id="c-addr"
                  value={cAddress}
                  onChange={(e) => setCAddress(e.target.value)}
                  required
                />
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
                      <div className="text-xs text-[var(--text-secondary)] truncate">
                        {c.billing_address} &bull; {c.state_code} ({c.state_name})
                      </div>
                      <div className="text-xs font-mono text-[var(--text-muted)]">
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
          subtitle={
            deletingClient ? `${deletingClient.name} (${deletingClient.state_name})` : undefined
          }
          onClose={() => setDeletingClient(null)}
        />
        {deletingClient && (
          <>
            <DialogBody className="text-xs space-y-3">
              <Alert variant="warning" title="Confirm Client Removal">
                Deleting <strong>{deletingClient.name}</strong> permanently removes this client
                record. Clients with existing invoices, payments, or TDS entries cannot be deleted —
                deactivate them instead.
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
    </>
  );
};
