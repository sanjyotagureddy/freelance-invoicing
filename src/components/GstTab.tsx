import React, { useEffect, useMemo, useState } from 'react';
import { Check, PencilSimple, Percent, PlusCircle } from '@phosphor-icons/react';
import { INDIAN_STATES, extractStateCodeFromGstin } from '../../shared/indianStates';
import type {
  GstConfiguration,
  GstRate,
  GstRegistrationType,
  GstTaxabilityType,
  PricingMode,
  RoundingMode,
} from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from '../lib/toast';
import { bpsToInput, formatBps, parsePercentToBps } from '../utils/format';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { Input, Label, Select, Switch, Textarea } from './ui/input';
import {
  PaginationBar,
  SortableTableHead,
  sortTableRows,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';

interface Props {
  businessId: number;
  gstConfig: GstConfiguration | null;
  gstRates: GstRate[];
  onRefresh: () => void;
}

export const GstTab: React.FC<Props> = ({ businessId, gstConfig, gstRates, onRefresh }) => {
  const { notify } = useToast();
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isRateModalOpen, setIsRateModalOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'rate_bps' | 'effective_from'>('rate_bps');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [gstEnabled, setGstEnabled] = useState(true);
  const [gstin, setGstin] = useState('');
  const [lutArn, setLutArn] = useState('');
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
      setLutArn(gstConfig.lut_arn || '');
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
          lut_arn: lutArn.trim() || null,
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
      setIsConfigModalOpen(false);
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
      setIsRateModalOpen(false);
      setMsg({ type: 'success', text: 'GST rate added.' });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleRateActive = async (rate: GstRate) => {
    const nextActive = rate.is_active !== 1;
    try {
      await apiRequest(`/businesses/${businessId}/gst-rates/${rate.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: nextActive }),
      });
      onRefresh();
      notify({
        type: 'success',
        title: `GST Rate ${nextActive ? 'Activated' : 'Deactivated'}`,
        description: rate.name,
        action: {
          label: 'Undo',
          onClick: async () => {
            await apiRequest(`/businesses/${businessId}/gst-rates/${rate.id}`, {
              method: 'PUT',
              body: JSON.stringify({ is_active: !nextActive }),
            });
            onRefresh();
          },
        },
      });
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleSort = (key: 'name' | 'rate_bps' | 'effective_from') => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const sortedRates = useMemo(
    () =>
      sortTableRows(gstRates, sortBy, sortDir, (r, key) =>
        key === 'rate_bps' ? r.rate_bps : key === 'effective_from' ? r.effective_from : r.name
      ),
    [gstRates, sortBy, sortDir]
  );

  const pagedRates = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedRates.slice(start, start + pageSize);
  }, [sortedRates, page, pageSize]);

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
    <div className="space-y-5">
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}

      <Alert variant="info" title="Period & Calculation Basis">
        GST figures are calculated on an accrual basis (invoice date) from non-cancelled tax
        invoices net of credit notes. Workspace summaries assist with review and reconciliation and
        do not submit directly to the GST portal.
      </Alert>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Business GST Registration &amp; Defaults</CardTitle>
              <Badge variant={gstEnabled ? 'success' : 'neutral'}>
                {gstEnabled ? 'GST Enabled' : 'GST Disabled'}
              </Badge>
            </div>
            <CardDescription>
              Place-of-origin state code, GSTIN &amp; default tax calculation preferences
            </CardDescription>
          </div>
          <Button
            variant="outline"
            onClick={() => {
              setMsg(null);
              setIsConfigModalOpen(true);
            }}
          >
            <PencilSimple className="h-4 w-4" aria-hidden="true" />
            <span>Edit Configuration</span>
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
              <div className="text-[var(--text-muted)]">Registration &amp; GSTIN</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                {registrationType}
                {gstin ? <span className="font-mono"> &bull; {gstin}</span> : ' • No GSTIN'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
              <div className="text-[var(--text-muted)]">Place of Origin</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                {stateCode} - {INDIAN_STATES.find((s) => s.code === stateCode)?.name || 'State'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
              <div className="text-[var(--text-muted)]">Default GST Rate</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)] truncate">
                {(() => {
                  const found = gstRates.find((r) => String(r.id) === defaultRateId);
                  return found ? `${found.name} (${formatBps(found.rate_bps)})` : 'None selected';
                })()}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 px-3 py-2.5">
              <div className="text-[var(--text-muted)]">Pricing &amp; Rounding</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                {pricingMode === 'INCLUSIVE' ? 'Inclusive' : 'Exclusive'} &bull;{' '}
                {roundingMode === 'NEAREST_RUPEE'
                  ? 'Nearest ₹'
                  : roundingMode === 'UP_RUPEE'
                    ? 'Round Up'
                    : roundingMode === 'DOWN_RUPEE'
                      ? 'Round Down'
                      : 'Exact Paise'}
              </div>
            </div>
          </div>
          {(registeredAddress || lutArn) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
              {registeredAddress && (
                <span>
                  <strong className="text-[var(--text-primary)]">Registered Address:</strong>{' '}
                  {registeredAddress}
                </span>
              )}
              {lutArn && (
                <span className="font-mono">
                  <strong className="font-sans text-[var(--text-primary)]">LUT ARN:</strong>{' '}
                  {lutArn}
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Percent
                className="h-4 w-4 text-[var(--accent-primary)]"
                weight="duotone"
                aria-hidden="true"
              />
              <span>Configured GST Rates &amp; Taxability Rules ({gstRates.length})</span>
            </CardTitle>
            <CardDescription>
              Auto-splits total rate cleanly into CGST + SGST (Intra) or IGST (Inter)
            </CardDescription>
          </div>
          <Button
            variant="primary"
            onClick={() => {
              setMsg(null);
              setIsRateModalOpen(true);
            }}
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Add GST Rate</span>
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <tr>
                <SortableTableHead
                  label="Name"
                  active={sortBy === 'name'}
                  direction={sortDir}
                  onClick={() => toggleSort('name')}
                />
                <TableHead>Taxability</TableHead>
                <SortableTableHead
                  label="Total Rate"
                  align="right"
                  active={sortBy === 'rate_bps'}
                  direction={sortDir}
                  onClick={() => toggleSort('rate_bps')}
                />
                <TableHead className="text-right">CGST / SGST / IGST</TableHead>
                <TableHead>SAC</TableHead>
                <SortableTableHead
                  label="Effective From"
                  active={sortBy === 'effective_from'}
                  direction={sortDir}
                  onClick={() => toggleSort('effective_from')}
                />
                <TableHead>Status</TableHead>
                <TableHead>Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {pagedRates.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <strong className="text-[var(--text-primary)]">{r.name}</strong>{' '}
                    {r.is_default === 1 && <Badge variant="info">Default</Badge>}
                  </TableCell>
                  <TableCell>
                    <Badge variant="neutral">{r.taxability_type}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {bpsToInput(r.rate_bps)}%
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs text-[var(--text-secondary)]">
                    {formatBps(r.cgst_bps)} / {formatBps(r.sgst_bps)} / {formatBps(r.igst_bps)}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{r.sac_code || '-'}</TableCell>
                  <TableCell className="tabular-nums text-xs text-[var(--text-secondary)]">
                    {r.effective_from}
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.is_active === 1 ? 'success' : 'neutral'}>
                      {r.is_active === 1 ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      {r.is_default !== 1 && r.is_active === 1 && (
                        <Button size="sm" variant="outline" onClick={() => setAsDefaultRate(r)}>
                          Make Default
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => toggleRateActive(r)}>
                        {r.is_active === 1 ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {sortedRates.length > pageSize && (
            <PaginationBar
              page={page}
              totalItems={sortedRates.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(n) => {
                setPageSize(n);
                setPage(1);
              }}
            />
          )}
        </CardContent>
      </Card>

      <Dialog
        open={isConfigModalOpen}
        onOpenChange={(open) => {
          if (!open) setIsConfigModalOpen(false);
        }}
        labelledBy="gst-config-dialog-title"
        maxWidthClassName="max-w-2xl"
      >
        <DialogHeader
          titleId="gst-config-dialog-title"
          title="Business GST Registration &amp; Defaults"
          subtitle="Place-of-origin state code, GSTIN & default tax calculation preferences"
          onClose={() => setIsConfigModalOpen(false)}
        />
        <form onSubmit={saveConfig}>
          <DialogBody className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5">
              <label
                htmlFor="gst-enabled-switch"
                className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Enable GST calculation for this business
              </label>
              <Switch
                id="gst-enabled-switch"
                checked={gstEnabled}
                onCheckedChange={setGstEnabled}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="gst-reg-type">Registration Type</Label>
                <Select
                  id="gst-reg-type"
                  value={registrationType}
                  onChange={(e) => setRegistrationType(e.target.value as GstRegistrationType)}
                >
                  <option value="REGULAR">Regular</option>
                  <option value="COMPOSITION">Composition</option>
                  <option value="UNREGISTERED">Unregistered</option>
                  <option value="SEZ">SEZ</option>
                  <option value="EXPORT">Export / LUT</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="gst-gstin">GSTIN</Label>
                <Input
                  id="gst-gstin"
                  value={gstin}
                  onChange={(e) => handleGstinChange(e.target.value)}
                  placeholder="27AAFFA1234K1Z5"
                  className="font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="gst-state">Registered State (Place of Origin)</Label>
                <Select
                  id="gst-state"
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="gst-eff">Effective From</Label>
                <Input
                  id="gst-eff"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <Label htmlFor="gst-addr">Registered Business Address</Label>
              <Textarea
                id="gst-addr"
                rows={2}
                value={registeredAddress}
                onChange={(e) => setRegisteredAddress(e.target.value)}
                required
              />
            </div>

            {(registrationType === 'EXPORT' || registrationType === 'SEZ' || Boolean(lutArn)) && (
              <div>
                <Label htmlFor="gst-lut-arn">LUT ARN (Export / SEZ without IGST)</Label>
                <Input
                  id="gst-lut-arn"
                  value={lutArn}
                  onChange={(e) => setLutArn(e.target.value)}
                  placeholder="e.g. AD270426001234A"
                  className="font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <Label htmlFor="gst-def-rate">Default GST Rate</Label>
                <Select
                  id="gst-def-rate"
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
                </Select>
              </div>
              <div>
                <Label htmlFor="gst-pricing">Default Pricing Mode</Label>
                <Select
                  id="gst-pricing"
                  value={pricingMode}
                  onChange={(e) => setPricingMode(e.target.value as PricingMode)}
                >
                  <option value="EXCLUSIVE">Exclusive of GST</option>
                  <option value="INCLUSIVE">Inclusive of GST</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="gst-rounding">Invoice Rounding</Label>
                <Select
                  id="gst-rounding"
                  value={roundingMode}
                  onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
                >
                  <option value="NEAREST_RUPEE">Nearest Rupee</option>
                  <option value="UP_RUPEE">Round Up Rupee</option>
                  <option value="DOWN_RUPEE">Round Down Rupee</option>
                  <option value="NONE">Exact Paise (None)</option>
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="gst-reason">Audit Reason (optional)</Label>
              <Input
                id="gst-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Updated GSTIN or rounding preference"
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsConfigModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Save GST Configuration</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog
        open={isRateModalOpen}
        onOpenChange={(open) => {
          if (!open) setIsRateModalOpen(false);
        }}
        labelledBy="gst-rate-dialog-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="gst-rate-dialog-title"
          title="Add Custom GST Rate / SAC Preset"
          subtitle="Create slab presets (0%, 5%, 12%, 18%, 28%, Exempt, SEZ LUT)"
          onClose={() => setIsRateModalOpen(false)}
        />
        <form onSubmit={addRate}>
          <DialogBody className="space-y-4">
            <div>
              <Label htmlFor="rate-label">Rate Label</Label>
              <Input
                id="rate-label"
                value={rateName}
                onChange={(e) => setRateName(e.target.value)}
                placeholder="e.g. GST 18% - SaaS Consulting"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="rate-taxability">Taxability Type</Label>
                <Select
                  id="rate-taxability"
                  value={taxability}
                  onChange={(e) => setTaxability(e.target.value as GstTaxabilityType)}
                >
                  <option value="TAXABLE">Taxable</option>
                  <option value="EXEMPT">Exempt</option>
                  <option value="ZERO_RATED">Zero-Rated (Export/SEZ)</option>
                  <option value="NON_GST">Non-GST</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="rate-pct">Total GST Rate (%)</Label>
                <Input
                  id="rate-pct"
                  value={taxability === 'TAXABLE' ? ratePct : '0'}
                  onChange={(e) => setRatePct(e.target.value)}
                  disabled={taxability !== 'TAXABLE'}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="rate-sac">Default SAC Code</Label>
                <Input
                  id="rate-sac"
                  value={sacCode}
                  onChange={(e) => setSacCode(e.target.value)}
                  placeholder="998314"
                  className="font-mono"
                />
              </div>
              <div>
                <Label htmlFor="rate-eff">Effective From</Label>
                <Input
                  id="rate-eff"
                  type="date"
                  value={rateEffectiveFrom}
                  onChange={(e) => setRateEffectiveFrom(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5">
              <label
                htmlFor="rate-default"
                className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Set as default GST rate for this business
              </label>
              <Switch
                id="rate-default"
                checked={rateIsDefault}
                onCheckedChange={setRateIsDefault}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsRateModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Add GST Rate</span>
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
};
