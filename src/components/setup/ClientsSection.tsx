import React, { useEffect, useState } from 'react';
import {
  Check,
  MagnifyingGlass,
  PencilSimple,
  PlusCircle,
  Power,
  Tag,
  Trash,
  Users,
  X,
} from '@phosphor-icons/react';
import { INDIAN_STATES } from '../../../shared/indianStates';
import type {
  BankAccountPublic,
  Client,
  ClientContactDTO,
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
import { Input, Label, Select, Switch, Textarea } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';

interface ClientsSectionProps {
  businessId: number;
  clients: Client[];
  gstRates: GstRate[];
  tdsRules: TdsRule[];
  bankAccounts: BankAccountPublic[];
  onRefresh: () => void;
  onMessage: (msg: { type: 'success' | 'error'; text: string } | null) => void;
  onOpenClient?: (clientId: number) => void;
  openCreateTrigger?: number;
}

export const ClientsSection: React.FC<ClientsSectionProps> = ({
  businessId,
  clients,
  gstRates,
  tdsRules,
  bankAccounts,
  onRefresh,
  onMessage,
  onOpenClient,
  openCreateTrigger,
}) => {
  const { notify } = useToast();
  const [isFormOpen, setIsFormOpen] = useState(false);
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
  const [cNotes, setCNotes] = useState('');
  const [cTags, setCTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [cContacts, setCContacts] = useState<
    Array<{
      name: string;
      role_title: string;
      email: string;
      phone: string;
      is_primary: boolean;
    }>
  >([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTagFilter, setSelectedTagFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');

  useEffect(() => {
    setIsFormOpen(false);
    setEditingClient(null);
    setDeletingClient(null);
    setSearchQuery('');
    setSelectedTagFilter('');
  }, [businessId]);

  useEffect(() => {
    if (openCreateTrigger && openCreateTrigger > 0) {
      resetClientForm();
      onMessage(null);
      setIsFormOpen(true);
    }
  }, [openCreateTrigger]);

  const openCreateModal = () => {
    resetClientForm();
    onMessage(null);
    setIsFormOpen(true);
  };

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
    setCNotes(c.notes || '');
    setCTags(c.tags ? [...c.tags] : []);
    setTagInput('');
    setCContacts(
      (c.contacts || []).map((ct) => ({
        name: ct.name || '',
        role_title: ct.role_title || '',
        email: ct.email || '',
        phone: ct.phone || '',
        is_primary: Boolean(ct.is_primary),
      }))
    );
    onMessage(null);
    setIsFormOpen(true);
  };

  const resetClientForm = () => {
    setIsFormOpen(false);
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
    setCNotes('');
    setCTags([]);
    setTagInput('');
    setCContacts([]);
  };

  const parseTagsInput = (raw: string, existing: string[]): string[] => {
    const next = [...existing];
    const seen = new Set(existing.map((t) => t.toLowerCase()));
    for (const part of raw.split(',')) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (!seen.has(lower) && next.length < 20) {
        seen.add(lower);
        next.push(cleaned.slice(0, 40));
      }
    }
    return next;
  };

  const handleAddTags = () => {
    if (!tagInput.trim()) return;
    setCTags((prev) => parseTagsInput(tagInput, prev));
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setCTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const addContactRow = () => {
    setCContacts((prev) => [
      ...prev,
      { name: '', role_title: '', email: '', phone: '', is_primary: prev.length === 0 },
    ]);
  };

  const updateContactRow = (
    idx: number,
    patch: Partial<{
      name: string;
      role_title: string;
      email: string;
      phone: string;
      is_primary: boolean;
    }>
  ) => {
    setCContacts((prev) =>
      prev.map((row, i) => {
        if (patch.is_primary === true) {
          return i === idx ? { ...row, ...patch, is_primary: true } : { ...row, is_primary: false };
        }
        return i === idx ? { ...row, ...patch } : row;
      })
    );
  };

  const removeContactRow = (idx: number) => {
    setCContacts((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length > 0 && !next.some((c) => c.is_primary)) {
        next[0] = { ...next[0], is_primary: true };
      }
      return next;
    });
  };

  const saveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    onMessage(null);
    const mergedTags = tagInput.trim() ? parseTagsInput(tagInput, cTags) : cTags;
    const cleanedContacts: ClientContactDTO[] = cContacts
      .filter((ct) => ct.name.trim().length > 0)
      .map((ct) => ({
        name: ct.name.trim(),
        role_title: ct.role_title.trim() || null,
        email: ct.email.trim() || null,
        phone: ct.phone.trim() || null,
        is_primary: ct.is_primary,
      }));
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
      notes: cNotes.trim() || null,
      tags: mergedTags,
      contacts: cleanedContacts,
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
      <Card className="max-w-6xl">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle>Clients ({clients.length})</CardTitle>
            <CardDescription>
              Manage client billing details, contacts, tags, GST/TDS defaults, or active status
            </CardDescription>
          </div>
          <Button variant="primary" onClick={openCreateModal}>
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Add Client</span>
          </Button>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          {clients.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <MagnifyingGlass
                    className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    id="client-directory-search"
                    aria-label="Search clients"
                    className="pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by client name, GSTIN, PAN, contact, note, or tag..."
                  />
                </div>
                <Select
                  aria-label="Filter clients by status"
                  className="sm:w-36"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
                >
                  <option value="ALL">All Status</option>
                  <option value="ACTIVE">Active</option>
                  <option value="ARCHIVED">Archived</option>
                </Select>
              </div>
              {(() => {
                const allTags = Array.from(new Set(clients.flatMap((c) => c.tags || []))).sort(
                  (a, b) => a.localeCompare(b)
                );
                if (allTags.length === 0) return null;
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[var(--text-muted)] mr-1">
                      Filter by tag:
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant={selectedTagFilter === '' ? 'primary' : 'outline'}
                      onClick={() => setSelectedTagFilter('')}
                    >
                      All
                    </Button>
                    {allTags.map((tag) => (
                      <Button
                        key={tag}
                        type="button"
                        size="sm"
                        variant={selectedTagFilter === tag ? 'primary' : 'outline'}
                        onClick={() => setSelectedTagFilter((prev) => (prev === tag ? '' : tag))}
                      >
                        {tag}
                      </Button>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}

          {clients.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" weight="duotone" aria-hidden="true" />}
              title="No clients yet"
              description="Add your first client to speed up invoicing."
              action={
                <Button variant="primary" onClick={openCreateModal}>
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Add Client</span>
                </Button>
              }
            />
          ) : (
            (() => {
              const q = searchQuery.trim().toLowerCase();
              const filteredClients = clients.filter((c) => {
                if (statusFilter === 'ACTIVE' && c.is_active !== 1) return false;
                if (statusFilter === 'ARCHIVED' && c.is_active === 1) return false;
                if (selectedTagFilter && !(c.tags || []).includes(selectedTagFilter)) {
                  return false;
                }
                if (!q) return true;
                const haystack = [
                  c.name,
                  c.email || '',
                  c.phone || '',
                  c.gstin || '',
                  c.pan || '',
                  c.notes || '',
                  ...(c.tags || []),
                  ...(c.contacts || []).flatMap((ct) => [
                    ct.name,
                    ct.role_title || '',
                    ct.email || '',
                    ct.phone || '',
                  ]),
                ]
                  .join(' ')
                  .toLowerCase();
                return haystack.includes(q);
              });

              if (filteredClients.length === 0) {
                return (
                  <EmptyState
                    icon={<Users className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                    title="No matching clients"
                    description="Try clearing your search query or selected tag filter."
                  />
                );
              }

              return (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Client</TableHead>
                      <TableHead>Tax &amp; GSTIN</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredClients.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="align-top min-w-[260px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {c.name}
                            </span>
                            <Badge variant="neutral">GST: {c.gst_treatment}</Badge>
                            {(c.tags || []).map((tag) => (
                              <Badge key={tag} variant="info">
                                {tag}
                              </Badge>
                            ))}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                            {c.billing_address} &bull; {c.state_code} ({c.state_name})
                            {c.email ? ` • ${c.email}` : ''}
                          </div>
                          {c.contacts && c.contacts.length > 0 && (
                            <div className="text-xs text-[var(--text-muted)] mt-0.5">
                              Contacts:{' '}
                              {c.contacts
                                .map(
                                  (ct) =>
                                    `${ct.name}${ct.role_title ? ` (${ct.role_title})` : ''}${ct.is_primary ? ' ★' : ''}`
                                )
                                .join(', ')}
                            </div>
                          )}
                          {c.notes && (
                            <div className="text-xs text-[var(--text-muted)] italic mt-0.5">
                              Note: {c.notes}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          <div className="font-mono text-xs text-[var(--text-secondary)]">
                            GSTIN: {c.gstin || 'Unregistered'}
                          </div>
                          <div className="font-mono text-xs text-[var(--text-muted)] mt-0.5">
                            PAN: {c.pan || '—'}
                          </div>
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          <Badge variant={c.is_active === 1 ? 'success' : 'neutral'}>
                            {c.is_active === 1 ? 'Active' : 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                            {onOpenClient && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => onOpenClient(c.id)}
                              >
                                <span>Details</span>
                              </Button>
                            )}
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
                              aria-label={
                                c.is_active === 1 ? `Deactivate ${c.name}` : `Activate ${c.name}`
                              }
                              title={c.is_active === 1 ? 'Deactivate client' : 'Activate client'}
                              onClick={() => void toggleClientActive(c)}
                            >
                              <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              aria-label={`Delete ${c.name}`}
                              title={`Delete ${c.name}`}
                              onClick={() => setDeletingClient(c)}
                            >
                              <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              );
            })()
          )}
        </CardContent>
      </Card>

      <Dialog
        open={isFormOpen}
        onOpenChange={(open) => {
          if (!open) resetClientForm();
        }}
        labelledBy="client-form-dialog-title"
        maxWidthClassName="max-w-3xl"
      >
        <DialogHeader
          titleId="client-form-dialog-title"
          title={
            editingClient
              ? `Manage Client: ${editingClient.name}`
              : 'Add Client (GST, TDS & Bank Defaults)'
          }
          subtitle="Auto-fills place of supply, tax treatment, and preferred account"
          onClose={resetClientForm}
        />
        <form onSubmit={saveClient}>
          <DialogBody className="space-y-4">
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

            <div className="space-y-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Additional Contacts
                  </span>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Add billing, finance, or project stakeholders for this customer.
                  </p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={addContactRow}>
                  <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Contact</span>
                </Button>
              </div>

              {cContacts.length > 0 && (
                <div className="space-y-2 pt-1">
                  {cContacts.map((ct, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <Label htmlFor={`c-contact-name-${idx}`}>Contact Name *</Label>
                          <Input
                            id={`c-contact-name-${idx}`}
                            value={ct.name}
                            onChange={(e) => updateContactRow(idx, { name: e.target.value })}
                            placeholder="e.g. Priya Sharma"
                          />
                        </div>
                        <div>
                          <Label htmlFor={`c-contact-role-${idx}`}>Role / Department</Label>
                          <Input
                            id={`c-contact-role-${idx}`}
                            value={ct.role_title}
                            onChange={(e) => updateContactRow(idx, { role_title: e.target.value })}
                            placeholder="e.g. Accounts Payable"
                          />
                        </div>
                        <div>
                          <Label htmlFor={`c-contact-email-${idx}`}>Email</Label>
                          <Input
                            id={`c-contact-email-${idx}`}
                            type="email"
                            value={ct.email}
                            onChange={(e) => updateContactRow(idx, { email: e.target.value })}
                            placeholder="ap@client.com"
                          />
                        </div>
                        <div>
                          <Label htmlFor={`c-contact-phone-${idx}`}>Phone</Label>
                          <Input
                            id={`c-contact-phone-${idx}`}
                            value={ct.phone}
                            onChange={(e) => updateContactRow(idx, { phone: e.target.value })}
                            placeholder="+91 98..."
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                          <input
                            type="radio"
                            name="primary-client-contact"
                            checked={ct.is_primary}
                            onChange={() => updateContactRow(idx, { is_primary: true })}
                          />
                          <span>Primary contact</span>
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => removeContactRow(idx)}
                        >
                          <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove Contact</span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="c-tag-input">Customer Tags</Label>
              <div className="flex gap-2">
                <Input
                  id="c-tag-input"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      handleAddTags();
                    }
                  }}
                  placeholder="Type tag (e.g. Retainer, Enterprise) and press Enter"
                />
                <Button type="button" size="sm" variant="outline" onClick={handleAddTags}>
                  <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Tag</span>
                </Button>
              </div>
              {cTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {cTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-primary)]"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        aria-label={`Remove tag ${tag}`}
                        className="rounded-full p-0.5 hover:bg-[var(--border-default)]/60"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <Label htmlFor="c-notes">Internal Notes</Label>
              <Textarea
                id="c-notes"
                rows={2}
                value={cNotes}
                onChange={(e) => setCNotes(e.target.value)}
                placeholder="Private payment preferences, contract reminders, or billing instructions (not shown on invoices)"
              />
            </div>

            {editingClient && (
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <Switch checked={cIsActive} onCheckedChange={setCIsActive} />
                <span>Client is active for new invoices</span>
              </label>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={resetClientForm}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              {editingClient ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{editingClient ? 'Save Client Changes' : 'Add Client'}</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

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
