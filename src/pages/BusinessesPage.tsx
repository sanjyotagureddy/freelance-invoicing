import React, { useState } from 'react';
import {
  Bank,
  Buildings,
  CheckCircle,
  CurrencyInr,
  DownloadSimple,
  PencilSimple,
  Plus,
  ShieldCheck,
  Trash,
  Users,
} from '@phosphor-icons/react';
import { INDIAN_STATES } from '../../shared/indianStates';
import { extractPanFromGstin } from '../../shared/amountInWords';
import type { Business, UserBusinessAccessDTO, UserDTO, UserRole } from '../../shared/types';
import { apiRequest, downloadAuthenticatedFile, getFieldErrorMap } from '../api';
import { TenantServicesModal } from '../components/TenantServicesModal';
import { useToast } from '../lib/toast';
import { formatInr } from '../utils/format';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../components/ui/dialog';
import { Input, Label, Select, Switch } from '../components/ui/input';

interface Props {
  currentUser: UserDTO;
  businesses: Business[];
  activeBusiness: Business | null;
  onSelectBusiness: (bizId: number) => void;
  onNavigateTab?: (tab: 'setup' | 'banking') => void;
  onRefresh: () => Promise<void>;
  onServicesUpdated?: () => Promise<void>;
}

export const BusinessesPage: React.FC<Props> = ({
  currentUser,
  businesses,
  activeBusiness,
  onSelectBusiness,
  onNavigateTab,
  onRefresh,
  onServicesUpdated,
}) => {
  const { notify } = useToast();
  const isAdmin = currentUser.role === 'admin';
  const canWrite = currentUser.role !== 'viewer';

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Business | null>(null);

  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [stateCode, setStateCode] = useState('27');
  const [address, setAddress] = useState('');
  const [pan, setPan] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [signatureImageData, setSignatureImageData] = useState<string | null>(null);
  const [showStamp, setShowStamp] = useState(true);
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
  const [bizFormErrors, setBizFormErrors] = useState<Record<string, string>>({});

  // Access management modal
  const [accessBiz, setAccessBiz] = useState<Business | null>(null);
  const [allUsers, setAllUsers] = useState<UserDTO[]>([]);
  const [accessMap, setAccessMap] = useState<Record<number, UserRole | 'none'>>({});

  // Archive / soft-delete tenant confirmation modal
  const [deleteBiz, setDeleteBiz] = useState<Business | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteExported, setDeleteExported] = useState(false);
  const [exportingArchive, setExportingArchive] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Per-tenant default service/expense rates modal
  const [servicesBiz, setServicesBiz] = useState<Business | null>(null);

  const openModal = (biz?: Business) => {
    setBizFormErrors({});
    if (biz) {
      setEditing(biz);
      setName(biz.name);
      setLegalName(biz.legal_name);
      setStateCode(biz.state_code);
      setAddress(biz.address);
      setPan(biz.pan || '');
      setSignatoryName(biz.signatory_name || '');
      setSignatureImageData(biz.signature_image_data || null);
      setShowStamp((biz.show_stamp ?? 1) === 1);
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
      setSignatoryName('');
      setSignatureImageData(null);
      setShowStamp(true);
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
            signatory_name: signatoryName.trim() || null,
            signature_image_data: signatureImageData,
            show_stamp: showStamp,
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
            signatory_name: signatoryName.trim() || null,
            signature_image_data: signatureImageData,
            show_stamp: showStamp,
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
      setBizFormErrors(getFieldErrorMap(err));
    }
  };

  const handleActivate = async (biz: Business) => {
    try {
      await apiRequest(`/businesses/${biz.id}/activate`, { method: 'POST' });
      onSelectBusiness(biz.id);
      await onRefresh();
      notify({ type: 'success', title: 'Active Business Switched', description: biz.name });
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
        title: 'Business Permissions Updated',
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

  const handleExportBeforeArchive = async () => {
    if (!deleteBiz) return;
    setExportingArchive(true);
    try {
      const slug =
        deleteBiz.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') || `business-${deleteBiz.id}`;
      await downloadAuthenticatedFile(
        `/businesses/${deleteBiz.id}/export`,
        `lekhyra-archive-${slug}.json`
      );
      setDeleteExported(true);
      notify({
        type: 'success',
        title: 'Business Archive Downloaded',
        description: `Saved statutory archive for ${deleteBiz.name}. You may now confirm archiving.`,
      });
    } catch (err: any) {
      notify({ type: 'error', title: 'Export Failed', description: err.message });
    } finally {
      setExportingArchive(false);
    }
  };

  const handleDeleteTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteBiz) return;
    setDeleting(true);
    try {
      await apiRequest(`/businesses/${deleteBiz.id}`, {
        method: 'DELETE',
        body: JSON.stringify({
          confirmName: deleteConfirmName.trim(),
          reason:
            deleteReason.trim() ||
            `Archived business ${deleteBiz.name} via UI after statutory archive export`,
        }),
      });
      notify({
        type: 'info',
        title: 'Business Archived',
        description: `${deleteBiz.name} was archived and hidden from active workflows. Historical invoices, payments, and audit logs remain preserved locally for statutory retention.`,
      });
      setDeleteBiz(null);
      setDeleteConfirmName('');
      setDeleteReason('');
      setDeleteExported(false);
      await onRefresh();
    } catch (err: any) {
      notify({ type: 'error', title: 'Archive Failed', description: err.message });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-[1680px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            My Businesses
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Manage independent business entities, invoice numbering sequences, status, and user
            access
          </p>
        </div>
        {isAdmin && (
          <Button variant="primary" size="sm" onClick={() => openModal()}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Business Entity</span>
          </Button>
        )}
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] gap-4">
        {businesses.map((biz) => {
          const isCurrent = activeBusiness?.id === biz.id;
          return (
            <Card
              key={biz.id}
              className={`p-5 flex flex-col justify-between transition-all ${
                isCurrent
                  ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/30 shadow-sm'
                  : 'border-[var(--border-strong)] hover:border-[var(--accent-primary)]/60'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
                      isCurrent
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Buildings className="h-5 w-5" weight="duotone" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-[var(--text-primary)] truncate">
                        {biz.name}
                      </h3>
                      {isCurrent && <Badge variant="info">Active Workspace</Badge>}
                      {biz.is_default === 1 && <Badge variant="neutral">Default</Badge>}
                      <Badge variant={biz.is_active === 1 ? 'success' : 'danger'}>
                        {biz.is_active === 1 ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {biz.legal_name}
                    </div>
                    <div className="text-xs text-[var(--text-primary)] mt-1">
                      State: {biz.state_code} ({biz.state_name}) &bull;{' '}
                      <span className={biz.pan ? 'font-mono' : 'text-[var(--status-warning)]'}>
                        PAN: {biz.pan || 'Not set'}
                      </span>
                      {biz.signatory_name ? ` • Signatory: ${biz.signatory_name}` : ''}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                      {biz.address}
                    </div>
                  </div>
                </div>
                {!isCurrent && biz.is_active === 1 && (
                  <Button
                    size="sm"
                    variant="primary"
                    className="shrink-0"
                    onClick={() => void handleActivate(biz)}
                  >
                    <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Switch Workspace</span>
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 px-3.5 py-2.5 text-xs">
                <div>
                  <div className="text-[var(--text-muted)] text-xs uppercase font-semibold">
                    Format
                  </div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {biz.invoice_prefix}-
                    {String(biz.next_invoice_seq).padStart(biz.seq_padding, '0')}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)] text-xs uppercase font-semibold">
                    Clients
                  </div>
                  <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {biz.stats?.clientCount ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)] text-xs uppercase font-semibold">
                    Invoices
                  </div>
                  <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {biz.stats?.invoiceCount ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)] text-xs uppercase font-semibold">
                    Pending
                  </div>
                  <div className="font-semibold text-[var(--status-warning)] tabular-nums">
                    {formatInr(biz.stats?.pendingBalancePaise ?? 0)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-[var(--border-default)]">
                {isAdmin && (
                  <Button size="sm" variant="outline" onClick={() => openModal(biz)}>
                    <PencilSimple
                      className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>Edit Business</span>
                  </Button>
                )}
                {canWrite && (
                  <Button size="sm" variant="outline" onClick={() => setServicesBiz(biz)}>
                    <CurrencyInr
                      className="h-3.5 w-3.5 text-[var(--status-success)]"
                      aria-hidden="true"
                    />
                    <span>Default Rates</span>
                  </Button>
                )}
                {onNavigateTab && biz.is_active === 1 && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        if (!isCurrent) await handleActivate(biz);
                        onNavigateTab('setup');
                      }}
                    >
                      <Users
                        className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      <span>Manage Clients</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        if (!isCurrent) await handleActivate(biz);
                        onNavigateTab('banking');
                      }}
                    >
                      <Bank
                        className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      <span>Bank Accounts</span>
                    </Button>
                  </>
                )}
                {isAdmin && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => void openAccessModal(biz)}>
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      <span>User Access</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      className="sm:ml-auto"
                      disabled={businesses.length <= 1}
                      title={
                        businesses.length <= 1
                          ? 'Cannot delete the last remaining business entity'
                          : `Delete ${biz.name}`
                      }
                      onClick={() => {
                        setDeleteBiz(biz);
                        setDeleteConfirmName('');
                        setDeleteReason('');
                        setDeleteExported(false);
                      }}
                    >
                      <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Archive</span>
                    </Button>
                  </>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Create / Edit Business Dialog */}
      <Dialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        labelledBy="biz-modal-title"
        maxWidthClassName="max-w-2xl"
        dirty={Boolean(
          modalOpen &&
          (editing
            ? name !== editing.name ||
              legalName !== editing.legal_name ||
              address !== editing.address ||
              pan !== (editing.pan || '') ||
              invoicePrefix !== editing.invoice_prefix ||
              showStamp !== ((editing.show_stamp ?? 1) === 1)
            : name.trim() !== '' || legalName.trim() !== '' || address.trim() !== '')
        )}
      >
        <DialogHeader
          titleId="biz-modal-title"
          title={editing ? `Edit Business: ${editing.name}` : 'Create Business Entity'}
          onClose={() => setModalOpen(false)}
        />
        <form onSubmit={handleSave}>
          <DialogBody>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="biz-name">Display Name *</Label>
                <Input
                  id="biz-name"
                  aria-invalid={Boolean(bizFormErrors.name)}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
                {bizFormErrors.name && (
                  <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                    {bizFormErrors.name}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="biz-legal">Legal Name *</Label>
                <Input
                  id="biz-legal"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <Label htmlFor="biz-state">State *</Label>
                <Select
                  id="biz-state"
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
                <Label htmlFor="biz-pan">Business PAN (10-char)</Label>
                <Input
                  id="biz-pan"
                  value={pan}
                  maxLength={10}
                  onChange={(e) => setPan(e.target.value.toUpperCase())}
                  placeholder="e.g. AABCS1234K"
                  className="font-mono"
                />
              </div>
              <div>
                <Label htmlFor="biz-curr">Base Currency</Label>
                <Input
                  id="biz-curr"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="biz-signatory">Authorised Signatory Name (for Invoice PDF)</Label>
              <Input
                id="biz-signatory"
                value={signatoryName}
                onChange={(e) => setSignatoryName(e.target.value)}
                placeholder="e.g. Sandeep Pralhad Agureddy (optional)"
              />
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/35 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label htmlFor="biz-sig-img" className="mb-0">
                    Stamp / Signature Image (Optional PNG/JPEG)
                  </Label>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Printed inside the large stamp &amp; signatory box on invoice PDFs (max 500 KB).
                  </p>
                </div>
                {signatureImageData && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSignatureImageData(null)}
                  >
                    Remove Image
                  </Button>
                )}
              </div>
              <input
                id="biz-sig-img"
                type="file"
                accept="image/png,image/jpeg"
                className="block w-full text-xs text-[var(--text-secondary)] file:mr-3 file:rounded-md file:border file:border-[var(--border-default)] file:bg-[var(--bg-surface)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--text-primary)]"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 512_000) {
                    notify({
                      type: 'error',
                      title: 'Image Too Large',
                      description: 'Please upload a PNG or JPEG under 500 KB.',
                    });
                    return;
                  }
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      setSignatureImageData(reader.result);
                    }
                  };
                  reader.readAsDataURL(file);
                }}
              />
              {signatureImageData && (
                <div className="rounded-lg border border-[var(--border-default)] bg-white p-2 inline-block">
                  <img
                    src={signatureImageData}
                    alt="Uploaded stamp or signature preview"
                    className="max-h-14 w-auto object-contain block"
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-default)]">
                <div>
                  <span className="text-xs font-medium text-[var(--text-primary)] block">
                    Show Company Stamp / Seal on Invoice PDFs
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    Authorised Signature always stays visible; toggle off to hide the stamp slot.
                  </span>
                </div>
                <Switch
                  aria-label="Show Company Stamp / Seal on Invoice PDFs"
                  checked={showStamp}
                  onCheckedChange={setShowStamp}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="biz-addr">Registered Address *</Label>
              <Input
                id="biz-addr"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <Label htmlFor="biz-email">Email</Label>
                <Input id="biz-email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="biz-phone">Phone</Label>
                <Input id="biz-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <Label htmlFor="biz-prefix">Invoice Prefix</Label>
                <Input
                  id="biz-prefix"
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                  className="font-mono"
                  required
                />
              </div>
              <div>
                <Label htmlFor="biz-seq">Next Invoice Seq</Label>
                <Input
                  id="biz-seq"
                  type="number"
                  min={1}
                  value={nextSeq}
                  onChange={(e) => setNextSeq(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="biz-pad">Sequence Padding</Label>
                <Input
                  id="biz-pad"
                  type="number"
                  min={2}
                  max={8}
                  value={seqPadding}
                  onChange={(e) => setSeqPadding(e.target.value)}
                  required
                />
              </div>
            </div>

            {(() => {
              const previewSample = `${invoicePrefix.trim().toUpperCase() || 'INV'}-2026-27-${String(
                Math.max(1, Number(nextSeq) || 1)
              ).padStart(Math.min(8, Math.max(2, Number(seqPadding) || 4)), '0')}`;
              const tooLong = previewSample.length > 16;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3 py-2 text-xs">
                  <span className="text-[var(--text-secondary)]">
                    Sample GST Invoice #:{' '}
                    <code className="font-mono font-semibold text-[var(--text-primary)]">
                      {previewSample}
                    </code>
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      tooLong
                        ? 'text-[var(--status-danger)] font-semibold'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {previewSample.length}/16 chars (Rule 46 limit{tooLong ? ' exceeded' : ''})
                  </span>
                </div>
              );
            })()}

            {!editing && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center">
                <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5">
                  <label
                    htmlFor="biz-gst"
                    className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    GST Enabled for this Business
                  </label>
                  <Switch id="biz-gst" checked={gstEnabled} onCheckedChange={setGstEnabled} />
                </div>
                {gstEnabled && (
                  <div>
                    <Label htmlFor="biz-gstin">Initial GSTIN (Optional)</Label>
                    <Input
                      id="biz-gstin"
                      value={gstin}
                      onChange={(e) => {
                        const upper = e.target.value.toUpperCase();
                        setGstin(upper);
                        if (!pan.trim()) {
                          const inferredPan = extractPanFromGstin(upper);
                          if (inferredPan) setPan(inferredPan);
                        }
                      }}
                      placeholder="27XXXXX0000X1Z5"
                      className="font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5">
                <label
                  htmlFor="biz-default"
                  className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Default Startup Business
                </label>
                <Switch id="biz-default" checked={isDefault} onCheckedChange={setIsDefault} />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5">
                <label
                  htmlFor="biz-active"
                  className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Active Business
                </label>
                <Switch id="biz-active" checked={isActive} onCheckedChange={setIsActive} />
              </div>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editing ? 'Save Business Changes' : 'Create Business & Seed Tax Defaults'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* User Access Assignment Dialog */}
      <Dialog
        open={Boolean(accessBiz)}
        onOpenChange={(open) => {
          if (!open) setAccessBiz(null);
        }}
        labelledBy="access-modal-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="access-modal-title"
          title={
            <span className="inline-flex items-center gap-2">
              <ShieldCheck
                className="h-5 w-5 text-[var(--accent-primary)]"
                weight="duotone"
                aria-hidden="true"
              />
              <span>User Access: {accessBiz?.name}</span>
            </span>
          }
          onClose={() => setAccessBiz(null)}
        />
        <DialogBody>
          <p className="text-xs text-[var(--text-secondary)]">
            Global Administrators always have full access. Non-admin users only see businesses to
            which they are explicitly assigned below.
          </p>
          {allUsers.length === 0 ? (
            <div className="text-xs text-[var(--text-muted)] py-4">
              No non-admin local users found.
            </div>
          ) : (
            <div className="space-y-2.5">
              {allUsers.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-3 border border-[var(--border-default)] rounded-xl px-3.5 py-2.5 bg-[var(--bg-surface-muted)]/40"
                >
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {u.fullName}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      @{u.username} &bull; Global: {u.role}
                    </div>
                  </div>
                  <Select
                    aria-label={`Role for ${u.fullName}`}
                    className="w-48 h-8 text-xs py-1"
                    value={accessMap[u.id] || 'none'}
                    onChange={(e) =>
                      setAccessMap((prev) => ({
                        ...prev,
                        [u.id]: e.target.value as UserRole | 'none',
                      }))
                    }
                  >
                    <option value="none">No Access (Restricted)</option>
                    <option value="admin">Business Admin</option>
                    <option value="accountant">Accountant (Read/Write)</option>
                    <option value="viewer">Viewer (Read-Only)</option>
                  </Select>
                </div>
              ))}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAccessBiz(null)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void saveAccess()}>
            Save Access Rules
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Archive Tenant Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteBiz)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteBiz(null);
            setDeleteConfirmName('');
            setDeleteReason('');
            setDeleteExported(false);
          }
        }}
        labelledBy="delete-biz-title"
        maxWidthClassName="max-w-lg"
      >
        <DialogHeader
          titleId="delete-biz-title"
          title="Archive Business Entity"
          subtitle={deleteBiz ? `${deleteBiz.name} (${deleteBiz.state_name})` : undefined}
          onClose={() => {
            setDeleteBiz(null);
            setDeleteConfirmName('');
            setDeleteReason('');
            setDeleteExported(false);
          }}
        />
        {deleteBiz && (
          <form onSubmit={handleDeleteTenant}>
            <DialogBody className="space-y-4">
              <Alert variant="warning" title="Statutory Record Retention & Soft-Delete">
                Archiving hides <strong>{deleteBiz.name}</strong> from active invoicing and tenant
                selectors, while preserving its{' '}
                <strong>{deleteBiz.stats?.clientCount ?? 0} client(s)</strong>,{' '}
                <strong>{deleteBiz.stats?.invoiceCount ?? 0} invoice(s)</strong>, payment ledgers,
                and append-only audit trail in your local SQLite database. Under Indian GST (CGST
                Act Section 36: 72 months / 6 years) and Income Tax rules (Rule 6F / Section 149:
                6–8 financial years), financial records and audit logs should be retained alongside
                an offline archive export.
              </Alert>

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 p-3 space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Step 1 (Required): Export Business Records Archive
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Download a portable JSON archive of invoices, items, GST/TDS details, payments,
                  and audit history before archiving this entity.
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={deleteExported ? 'outline' : 'primary'}
                    disabled={exportingArchive}
                    onClick={() => void handleExportBeforeArchive()}
                  >
                    <DownloadSimple className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {exportingArchive
                        ? 'Exporting...'
                        : deleteExported
                          ? 'Archive Downloaded (Download Again)'
                          : 'Download Business Archive (.json)'}
                    </span>
                  </Button>
                  {deleteExported && <Badge variant="success">Exported</Badge>}
                </div>
              </div>

              <div>
                <Label htmlFor="delete-biz-confirm">
                  Step 2 (Required): Type <strong>{deleteBiz.name}</strong> to confirm archiving
                </Label>
                <Input
                  id="delete-biz-confirm"
                  autoFocus
                  value={deleteConfirmName}
                  onChange={(e) => setDeleteConfirmName(e.target.value)}
                  placeholder={deleteBiz.name}
                  required
                />
              </div>

              <div>
                <Label htmlFor="delete-biz-reason">Reason for Archiving (Optional)</Label>
                <Input
                  id="delete-biz-reason"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="e.g. Entity closed / consolidated into new firm"
                />
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setDeleteBiz(null);
                  setDeleteConfirmName('');
                  setDeleteReason('');
                  setDeleteExported(false);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                disabled={
                  deleting || !deleteExported || deleteConfirmName.trim() !== deleteBiz.name.trim()
                }
              >
                <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{deleting ? 'Archiving...' : 'Archive Business'}</span>
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>
      {/* Per-Tenant Default Service & Expense Rates Dialog */}
      <TenantServicesModal
        open={Boolean(servicesBiz)}
        onOpenChange={(open) => {
          if (!open) setServicesBiz(null);
        }}
        business={servicesBiz}
        onUpdated={onServicesUpdated}
      />
    </div>
  );
};
