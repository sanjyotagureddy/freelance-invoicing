import React, { useEffect, useState } from 'react';
import {
  Check,
  GearSix,
  MagnifyingGlass,
  PencilSimple,
  PlusCircle,
  Power,
} from '@phosphor-icons/react';
import type {
  CatalogItemKind,
  GstRate,
  GstTaxabilityType,
  ServiceItem,
} from '../../../shared/types';
import { apiRequest } from '../../api';
import { paiseToInput, parseRupeesToPaise } from '../../utils/format';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../ui/dialog';
import { EmptyState } from '../ui/empty-state';
import { Input, Label, Select } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';

interface ServicesSectionProps {
  businessId: number;
  services: ServiceItem[];
  gstRates: GstRate[];
  onRefresh: () => void;
  onMessage: (msg: { type: 'success' | 'error'; text: string } | null) => void;
}

export const ServicesSection: React.FC<ServicesSectionProps> = ({
  businessId,
  services,
  gstRates,
  onRefresh,
  onMessage,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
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
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'ALL' | 'SERVICE' | 'EXPENSE'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');

  useEffect(() => {
    setIsFormOpen(false);
    setEditingService(null);
  }, [businessId]);

  useEffect(() => {
    const next: Record<number, string> = {};
    for (const s of services) {
      next[s.id] = paiseToInput(s.default_unit_price_paise);
    }
    setPriceDrafts(next);
  }, [services]);

  const openCreateModal = () => {
    resetServiceForm();
    onMessage(null);
    setIsFormOpen(true);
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
    onMessage(null);
    setIsFormOpen(true);
  };

  const resetServiceForm = () => {
    setIsFormOpen(false);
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
    onMessage(null);
    const cleanedPrice = sPrice.replace(/,/g, '').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(cleanedPrice)) {
      onMessage({ type: 'error', text: 'Enter a valid non-negative INR unit price.' });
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
        onMessage({ type: 'success', text: `Updated "${sName}".` });
      } else {
        await apiRequest(`/businesses/${businessId}/services`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onMessage({ type: 'success', text: 'Service or expense item added.' });
      }
      resetServiceForm();
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    }
  };

  const saveQuickServicePrice = async (s: ServiceItem) => {
    const raw = (priceDrafts[s.id] ?? paiseToInput(s.default_unit_price_paise))
      .replace(/,/g, '')
      .trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
      onMessage({ type: 'error', text: `Enter a valid INR rate for "${s.name}".` });
      return;
    }
    onMessage(null);
    setSavingServiceId(s.id);
    try {
      await apiRequest(`/businesses/${businessId}/services/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ default_unit_price_paise: parseRupeesToPaise(raw) }),
      });
      onMessage({ type: 'success', text: `Updated "${s.name}" default rate to ₹${raw}.` });
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    } finally {
      setSavingServiceId(null);
    }
  };

  const toggleServiceActive = async (s: ServiceItem) => {
    onMessage(null);
    try {
      await apiRequest(`/businesses/${businessId}/services/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: s.is_active !== 1 }),
      });
      onMessage({
        type: 'success',
        text: `${s.name} ${s.is_active === 1 ? 'archived' : 'restored'}.`,
      });
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    }
  };

  const filteredServices = services.filter((s) => {
    if (kindFilter !== 'ALL' && (s.item_kind || 'SERVICE') !== kindFilter) return false;
    if (statusFilter === 'ACTIVE' && s.is_active !== 1) return false;
    if (statusFilter === 'ARCHIVED' && s.is_active === 1) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return [s.name, s.description || '', s.sac_code || '', s.gst_taxability]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  return (
    <>
      <Card className="max-w-6xl">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle>Services, Charges &amp; Expenses ({services.length})</CardTitle>
            <CardDescription>
              Edit any tenant default rate inline in ₹ below, or click Edit for full SAC &amp; tax
              rules
            </CardDescription>
          </div>
          <Button variant="primary" onClick={openCreateModal}>
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Add Service</span>
          </Button>
        </CardHeader>
        <CardContent className="pt-0 space-y-4">
          {services.length > 0 && (
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <MagnifyingGlass
                  className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  id="service-directory-search"
                  aria-label="Search services"
                  className="pl-9"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by item name, description, or SAC code..."
                />
              </div>
              <Select
                aria-label="Filter by item kind"
                className="sm:w-36"
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'ALL' | 'SERVICE' | 'EXPENSE')}
              >
                <option value="ALL">All Types</option>
                <option value="SERVICE">Services</option>
                <option value="EXPENSE">Expenses</option>
              </Select>
              <Select
                aria-label="Filter by item status"
                className="sm:w-36"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
              >
                <option value="ALL">All Status</option>
                <option value="ACTIVE">Active</option>
                <option value="ARCHIVED">Archived</option>
              </Select>
            </div>
          )}

          {services.length === 0 ? (
            <EmptyState
              icon={<GearSix className="h-6 w-6" weight="duotone" aria-hidden="true" />}
              title="No services configured"
              description="Add recurring services or expense items with SAC codes and default pricing."
              action={
                <Button variant="primary" onClick={openCreateModal}>
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Add Service</span>
                </Button>
              }
            />
          ) : filteredServices.length === 0 ? (
            <EmptyState
              icon={<GearSix className="h-6 w-6" weight="duotone" aria-hidden="true" />}
              title="No matching items"
              description="Try clearing your search query or filters."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Service / Item</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>SAC</TableHead>
                  <TableHead>Taxability</TableHead>
                  <TableHead align="right">Default Rate (₹)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredServices.map((s) => {
                  const draft = priceDrafts[s.id] ?? paiseToInput(s.default_unit_price_paise);
                  const cleaned = draft.replace(/,/g, '').trim();
                  const isDirty =
                    /^\d+(?:\.\d{1,2})?$/.test(cleaned) &&
                    parseRupeesToPaise(cleaned) !== s.default_unit_price_paise;
                  return (
                    <TableRow key={s.id}>
                      <TableCell className="max-w-xs">
                        <div className="font-semibold text-[var(--text-primary)]">{s.name}</div>
                        {s.description && (
                          <div className="text-xs text-[var(--text-secondary)] truncate">
                            {s.description}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={s.item_kind === 'EXPENSE' ? 'amber' : 'info'}>
                          {s.item_kind === 'EXPENSE' ? 'Expense' : 'Service'}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-[var(--text-secondary)]">
                        {s.sac_code || '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="neutral">{s.gst_taxability}</Badge>
                      </TableCell>
                      <TableCell align="right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <span className="text-xs text-[var(--text-muted)]">₹</span>
                          <Input
                            aria-label={`Default rate for ${s.name}`}
                            className="w-24 h-8 text-right font-mono text-xs"
                            value={draft}
                            onChange={(e) =>
                              setPriceDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && isDirty) {
                                e.preventDefault();
                                void saveQuickServicePrice(s);
                              }
                            }}
                          />
                          {isDirty && (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={savingServiceId === s.id}
                              onClick={() => void saveQuickServicePrice(s)}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{savingServiceId === s.id ? 'Saving...' : 'Save'}</span>
                            </Button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={s.is_active === 1 ? 'success' : 'neutral'}>
                          {s.is_active === 1 ? 'Active' : 'Archived'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant={editingService?.id === s.id ? 'primary' : 'outline'}
                            onClick={() => startEditService(s)}
                          >
                            <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void toggleServiceActive(s)}
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{s.is_active === 1 ? 'Archive' : 'Restore'}</span>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={isFormOpen}
        onOpenChange={(open) => {
          if (!open) resetServiceForm();
        }}
        labelledBy="service-form-dialog-title"
        maxWidthClassName="max-w-xl"
      >
        <DialogHeader
          titleId="service-form-dialog-title"
          title={
            editingService
              ? `Configure Item: ${editingService.name}`
              : 'Add Service, Charge or Expense'
          }
          subtitle="Pre-configured Consultant Charges, Special Charges, Food & Travel items can be edited here or new presets added."
          onClose={resetServiceForm}
        />
        <form onSubmit={saveService}>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="s-name">Item Name *</Label>
                <Input
                  id="s-name"
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  required
                />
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
                <Input
                  id="s-price"
                  value={sPrice}
                  onChange={(e) => setSPrice(e.target.value)}
                  required
                />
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
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={resetServiceForm}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              {editingService ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{editingService ? 'Save Changes' : 'Add Service'}</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </>
  );
};
