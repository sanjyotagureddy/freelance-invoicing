import React, { useEffect, useState } from 'react';
import { Check, PencilSimple, PlusCircle } from '@phosphor-icons/react';
import type { CatalogItemKind, GstRate, GstTaxabilityType, ServiceItem } from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from '../lib/toast';
import { paiseToInput, parseRupeesToPaise } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Input, Label, Select } from './ui/input';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  business: { id: number; name: string } | null;
  onUpdated?: () => Promise<void> | void;
}

const cleanAmountInput = (raw: string): string => raw.replace(/,/g, '').trim();

const isValidAmount = (raw: string): boolean => /^\d+(?:\.\d{1,2})?$/.test(cleanAmountInput(raw));

export const TenantServicesModal: React.FC<Props> = ({
  open,
  onOpenChange,
  business,
  onUpdated,
}) => {
  const { notify } = useToast();
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [gstRates, setGstRates] = useState<GstRate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [priceDrafts, setPriceDrafts] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);

  // Full detail edit or add state
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [fName, setFName] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fItemKind, setFItemKind] = useState<CatalogItemKind>('SERVICE');
  const [fSac, setFSac] = useState('998314');
  const [fPrice, setFPrice] = useState('25000');
  const [fGstRateId, setFGstRateId] = useState('');
  const [fTaxability, setFTaxability] = useState<GstTaxabilityType>('TAXABLE');
  const [submittingForm, setSubmittingForm] = useState(false);

  const loadData = async (bizId: number) => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, gRes] = await Promise.all([
        apiRequest<{ services: ServiceItem[] }>(`/businesses/${bizId}/services`),
        apiRequest<{ rates: GstRate[] }>(`/businesses/${bizId}/gst/rates`),
      ]);
      setServices(sRes.services);
      setGstRates(gRes.rates);
      const drafts: Record<number, string> = {};
      for (const s of sRes.services) {
        drafts[s.id] = paiseToInput(s.default_unit_price_paise);
      }
      setPriceDrafts(drafts);
    } catch (err: any) {
      setError(err?.message || 'Unable to load business default rates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && business) {
      setEditing(null);
      setShowAdd(false);
      void loadData(business.id);
    }
  }, [open, business?.id]);

  const saveQuickPrice = async (s: ServiceItem) => {
    if (!business) return;
    const raw = priceDrafts[s.id] ?? paiseToInput(s.default_unit_price_paise);
    if (!isValidAmount(raw)) {
      setError(`Enter a valid non-negative INR amount for "${s.name}".`);
      return;
    }
    setError(null);
    setSavingId(s.id);
    try {
      const nextPaise = parseRupeesToPaise(cleanAmountInput(raw));
      const res = await apiRequest<{ service: ServiceItem }>(
        `/businesses/${business.id}/services/${s.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({ default_unit_price_paise: nextPaise }),
        }
      );
      setServices((prev) => prev.map((it) => (it.id === s.id ? res.service : it)));
      setPriceDrafts((prev) => ({
        ...prev,
        [s.id]: paiseToInput(res.service.default_unit_price_paise),
      }));
      notify({
        type: 'success',
        title: `${business.name}: Rate Updated`,
        description: `${s.name} default set to ₹${paiseToInput(res.service.default_unit_price_paise)}`,
      });
      if (onUpdated) await onUpdated();
    } catch (err: any) {
      setError(err?.message || 'Failed to update default rate');
    } finally {
      setSavingId(null);
    }
  };

  const openDetailsEditor = (s: ServiceItem) => {
    setShowAdd(false);
    setEditing(s);
    setFName(s.name);
    setFDesc(s.description || '');
    setFItemKind(s.item_kind === 'EXPENSE' ? 'EXPENSE' : 'SERVICE');
    setFSac(s.sac_code || '');
    setFPrice(priceDrafts[s.id] ?? paiseToInput(s.default_unit_price_paise));
    setFGstRateId(s.gst_rate_id ? String(s.gst_rate_id) : '');
    setFTaxability(s.gst_taxability);
    setError(null);
  };

  const openAddForm = () => {
    setEditing(null);
    setShowAdd(true);
    setFName('');
    setFDesc('');
    setFItemKind('SERVICE');
    setFSac('998314');
    setFPrice('25000');
    setFGstRateId('');
    setFTaxability('TAXABLE');
    setError(null);
  };

  const saveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business) return;
    if (!isValidAmount(fPrice)) {
      setError('Enter a valid default unit price in INR.');
      return;
    }
    setError(null);
    setSubmittingForm(true);
    const payload = {
      name: fName.trim(),
      description: fDesc.trim() || null,
      item_kind: fItemKind,
      sac_code: fSac.trim() || null,
      default_unit_price_paise: parseRupeesToPaise(cleanAmountInput(fPrice)),
      gst_rate_id: fGstRateId ? Number(fGstRateId) : null,
      gst_taxability: fTaxability,
    };
    try {
      if (editing) {
        await apiRequest(`/businesses/${business.id}/services/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notify({
          type: 'success',
          title: 'Service Updated',
          description: `${payload.name} saved for ${business.name}`,
        });
      } else {
        await apiRequest(`/businesses/${business.id}/services`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify({
          type: 'success',
          title: 'Service Added',
          description: `${payload.name} added to ${business.name}`,
        });
      }
      setEditing(null);
      setShowAdd(false);
      await loadData(business.id);
      if (onUpdated) await onUpdated();
    } catch (err: any) {
      setError(err?.message || 'Unable to save service');
    } finally {
      setSubmittingForm(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      labelledBy="tenant-services-title"
      maxWidthClassName="max-w-4xl"
    >
      <DialogHeader
        titleId="tenant-services-title"
        title={
          business ? `${business.name} — Default Service & Expense Rates` : 'Default Service Rates'
        }
        subtitle="Each business maintains its own independent default rates (e.g. Consultant Charges, Retainer, Special Charges, Travel & Food)."
        onClose={() => onOpenChange(false)}
      />
      <DialogBody className="space-y-4">
        {error && <Alert variant="danger">{error}</Alert>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-secondary)]">
            Adjust any default unit price in ₹ below and click <strong>Save Rate</strong>, or click{' '}
            <strong>Edit Details</strong> for SAC code and GST rules.
          </p>
          <Button size="sm" variant="outline" onClick={openAddForm}>
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Custom Service / Expense</span>
          </Button>
        </div>

        {(editing || showAdd) && (
          <form
            onSubmit={saveForm}
            className="rounded-xl border border-[var(--accent-primary)]/40 bg-[var(--bg-surface-muted)]/60 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                {editing ? `Editing "${editing.name}"` : 'New Service or Expense Preset'}
              </h4>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditing(null);
                  setShowAdd(false);
                }}
              >
                Close
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="tsm-name">Service / Expense Name *</Label>
                <Input
                  id="tsm-name"
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="tsm-kind">Category Type *</Label>
                <Select
                  id="tsm-kind"
                  value={fItemKind}
                  onChange={(e) => {
                    const next = e.target.value as CatalogItemKind;
                    setFItemKind(next);
                    if (next === 'EXPENSE') {
                      setFTaxability('NON_GST');
                      setFGstRateId('');
                    } else if (fTaxability === 'NON_GST') {
                      setFTaxability('TAXABLE');
                    }
                  }}
                >
                  <option value="SERVICE">Service (Consultancy / Fee)</option>
                  <option value="EXPENSE">Expense (Reimbursable + Sub-items)</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="tsm-desc">Description</Label>
                <Input id="tsm-desc" value={fDesc} onChange={(e) => setFDesc(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <Label htmlFor="tsm-price">Default Rate (INR) *</Label>
                <Input
                  id="tsm-price"
                  value={fPrice}
                  onChange={(e) => setFPrice(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="tsm-sac">SAC Code</Label>
                <Input
                  id="tsm-sac"
                  value={fSac}
                  onChange={(e) => setFSac(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div>
                <Label htmlFor="tsm-gst">GST Rate</Label>
                <Select
                  id="tsm-gst"
                  value={fGstRateId}
                  onChange={(e) => setFGstRateId(e.target.value)}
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
                <Label htmlFor="tsm-tax">Taxability</Label>
                <Select
                  id="tsm-tax"
                  value={fTaxability}
                  onChange={(e) => setFTaxability(e.target.value as GstTaxabilityType)}
                >
                  <option value="TAXABLE">Taxable</option>
                  <option value="EXEMPT">Exempt</option>
                  <option value="ZERO_RATED">Zero-Rated</option>
                  <option value="NON_GST">Non-GST</option>
                </Select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="submit" size="sm" variant="primary" disabled={submittingForm}>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {submittingForm ? 'Saving...' : editing ? 'Save Details' : 'Create Item'}
                </span>
              </Button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="py-8 text-center text-sm text-[var(--text-secondary)]">
            Loading business rates...
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            {services.map((s) => {
              const draft = priceDrafts[s.id] ?? paiseToInput(s.default_unit_price_paise);
              const isDirty =
                isValidAmount(draft) &&
                parseRupeesToPaise(cleanAmountInput(draft)) !== s.default_unit_price_paise;
              return (
                <div
                  key={s.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-[var(--text-primary)]">
                        {s.name}
                      </span>
                      <Badge variant={s.item_kind === 'EXPENSE' ? 'amber' : 'info'}>
                        {s.item_kind === 'EXPENSE' ? 'Expense' : 'Service'}
                      </Badge>
                      {s.sac_code && (
                        <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                          SAC {s.sac_code}
                        </span>
                      )}
                      <Badge variant="neutral">{s.gst_taxability}</Badge>
                    </div>
                    {s.description && (
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                        {s.description}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--text-secondary)]">₹</span>
                      <Input
                        aria-label={`Default rate for ${s.name}`}
                        className="w-28 h-8 text-right font-mono text-xs"
                        value={draft}
                        onChange={(e) =>
                          setPriceDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                        }
                      />
                    </div>
                    <Button
                      size="sm"
                      variant={isDirty ? 'primary' : 'outline'}
                      disabled={savingId === s.id}
                      onClick={() => void saveQuickPrice(s)}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{savingId === s.id ? 'Saving...' : 'Save Rate'}</span>
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openDetailsEditor(s)}>
                      <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit Details</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Done
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
