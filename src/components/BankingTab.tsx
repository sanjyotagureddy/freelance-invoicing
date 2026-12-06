import React, { useEffect, useState } from 'react';
import {
  Bank,
  Check,
  Eye,
  EyeSlash,
  PencilSimple,
  PlusCircle,
  Star,
  Trash,
} from '@phosphor-icons/react';
import type { BankAccountPublic, BankAccountType } from '../../shared/types';
import { apiRequest } from '../api';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from './ui/dialog';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select, Switch, Textarea } from './ui/input';

interface Props {
  businessId: number;
  bankAccounts: BankAccountPublic[];
  onRefresh: () => void;
}

export const BankingTab: React.FC<Props> = ({ businessId, bankAccounts, onRefresh }) => {
  const [editingAccount, setEditingAccount] = useState<BankAccountPublic | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<BankAccountPublic | null>(null);
  const [accountHolder, setAccountHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [branch, setBranch] = useState('');
  const [accountType, setAccountType] = useState<BankAccountType>('CURRENT');
  const [upiId, setUpiId] = useState('');
  const [swiftBic, setSwiftBic] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [instructions, setInstructions] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const [revealed, setRevealed] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const resetForm = () => {
    setEditingAccount(null);
    setAccountHolder('');
    setBankName('');
    setAccountNumber('');
    setIfsc('');
    setBranch('');
    setAccountType('CURRENT');
    setUpiId('');
    setSwiftBic('');
    setCurrency('INR');
    setInstructions('');
    setIsDefault(false);
    setIsActive(true);
  };

  useEffect(() => {
    resetForm();
    setDeletingAccount(null);
    setRevealed({});
  }, [businessId]);

  const startEditAccount = (acc: BankAccountPublic) => {
    setEditingAccount(acc);
    setAccountHolder(acc.account_holder);
    setBankName(acc.bank_name);
    setAccountNumber('');
    setIfsc(acc.ifsc);
    setBranch(acc.branch || '');
    setAccountType(acc.account_type);
    setUpiId(acc.upi_id || '');
    setSwiftBic(acc.swift_bic || '');
    setCurrency(acc.currency || 'INR');
    setInstructions(acc.payment_instructions || '');
    setIsDefault(acc.is_default === 1);
    setIsActive(acc.is_active === 1);
    setMsg(null);
  };

  const saveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const basePayload = {
        account_holder: accountHolder.trim(),
        bank_name: bankName.trim(),
        ifsc: ifsc.trim(),
        branch: branch.trim() || null,
        account_type: accountType,
        upi_id: upiId.trim() || null,
        swift_bic: swiftBic.trim() || null,
        currency: currency.trim() || 'INR',
        payment_instructions: instructions.trim() || null,
        is_default: isDefault,
        is_active: isActive,
      };
      if (editingAccount) {
        const updatePayload = accountNumber.trim()
          ? { ...basePayload, account_number: accountNumber.trim() }
          : basePayload;
        await apiRequest(`/businesses/${businessId}/bank-accounts/${editingAccount.id}`, {
          method: 'PUT',
          body: JSON.stringify(updatePayload),
        });
        setMsg({
          type: 'success',
          text: `Updated bank account "${basePayload.bank_name}".`,
        });
      } else {
        await apiRequest(`/businesses/${businessId}/bank-accounts`, {
          method: 'POST',
          body: JSON.stringify({
            ...basePayload,
            account_number: accountNumber.trim(),
          }),
        });
        setMsg({ type: 'success', text: 'Bank account encrypted locally and added.' });
      }
      resetForm();
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const confirmDeleteAccount = async () => {
    if (!deletingAccount) return;
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/bank-accounts/${deletingAccount.id}`, {
        method: 'DELETE',
      });
      if (editingAccount?.id === deletingAccount.id) {
        resetForm();
      }
      setMsg({
        type: 'success',
        text: `Deleted bank account "${deletingAccount.bank_name} (${deletingAccount.masked_account_number})".`,
      });
      setDeletingAccount(null);
      onRefresh();
    } catch (err: any) {
      setDeletingAccount(null);
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleReveal = async (accountId: number) => {
    if (revealed[accountId]) {
      const next = { ...revealed };
      delete next[accountId];
      setRevealed(next);
      return;
    }
    try {
      const res = await apiRequest<{ accountNumber: string }>(
        `/businesses/${businessId}/bank-accounts/${accountId}/reveal`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'User clicked reveal in banking tab' }),
        }
      );
      setRevealed((prev) => ({ ...prev, [accountId]: res.accountNumber }));
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const setDefaultAccount = async (accountId: number) => {
    try {
      await apiRequest(`/businesses/${businessId}/bank-accounts/${accountId}`, {
        method: 'PUT',
        body: JSON.stringify({ is_default: true }),
      });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  const toggleActive = async (acc: BankAccountPublic) => {
    try {
      await apiRequest(`/businesses/${businessId}/bank-accounts/${acc.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: acc.is_active !== 1 }),
      });
      onRefresh();
    } catch (err: any) {
      setMsg({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <Alert variant="info" title="AES-256-GCM Local Encryption">
        Account numbers are AES-256-GCM encrypted at rest locally, masked in the UI, and strictly
        isolated to the active business entity. Reveals are recorded in the security audit trail.
      </Alert>

      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <Card>
          <CardHeader>
            <CardTitle>Business Bank Accounts ({bankAccounts.length})</CardTitle>
            <CardDescription>
              Accounts printed on PDFs and available during payment allocation
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {bankAccounts.length === 0 ? (
              <EmptyState
                icon={<Bank className="h-6 w-6" weight="duotone" aria-hidden="true" />}
                title="No bank accounts configured"
                description="Add a business Current or Savings bank account on the right to print remittance details on invoices."
              />
            ) : (
              bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    acc.is_default === 1
                      ? 'border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-sm text-[var(--text-primary)]">
                        {acc.bank_name}
                      </strong>
                      <Badge variant="neutral">{acc.account_type}</Badge>
                      {acc.is_default === 1 && (
                        <Badge variant="info">
                          <Star className="h-3 w-3" weight="fill" aria-hidden="true" />
                          <span>Default</span>
                        </Badge>
                      )}
                      <Badge variant={acc.is_active === 1 ? 'success' : 'neutral'}>
                        {acc.is_active === 1 ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant={editingAccount?.id === acc.id ? 'primary' : 'outline'}
                        onClick={() => startEditAccount(acc)}
                      >
                        <PencilSimple className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>
                      {acc.is_default !== 1 && acc.is_active === 1 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDefaultAccount(acc.id)}
                        >
                          Set Default
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => toggleActive(acc)}>
                        {acc.is_active === 1 ? 'Disable' : 'Enable'}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => setDeletingAccount(acc)}
                        title={`Delete ${acc.bank_name}`}
                      >
                        <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  <div className="text-xs text-[var(--text-secondary)] space-y-1.5">
                    <div>
                      Holder:{' '}
                      <strong className="text-[var(--text-primary)]">{acc.account_holder}</strong>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span>
                        Account #:{' '}
                        <strong className="font-mono text-[var(--text-primary)]">
                          {revealed[acc.id] || acc.masked_account_number}
                        </strong>
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleReveal(acc.id)}
                        title="Audited reveal"
                      >
                        {revealed[acc.id] ? (
                          <EyeSlash className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{revealed[acc.id] ? 'Hide' : 'Reveal'}</span>
                      </Button>
                    </div>
                    <div className="font-mono text-xs">
                      IFSC: <strong className="text-[var(--text-primary)]">{acc.ifsc}</strong>
                      {acc.branch ? ` • Branch: ${acc.branch}` : ''}
                      {acc.swift_bic ? ` • SWIFT: ${acc.swift_bic}` : ''}
                    </div>
                    {acc.upi_id && (
                      <div>
                        UPI ID:{' '}
                        <strong className="font-mono text-[var(--text-primary)]">
                          {acc.upi_id}
                        </strong>
                      </div>
                    )}
                    {acc.payment_instructions && (
                      <div className="pt-1 italic text-[var(--text-muted)]">
                        Instructions: {acc.payment_instructions}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              {editingAccount
                ? `Edit Bank Account: ${editingAccount.bank_name} (${editingAccount.masked_account_number})`
                : 'Add Encrypted Bank Account'}
            </CardTitle>
            <CardDescription>
              Protected with AES-256-GCM encryption bound to your local key
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveAccount} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <Label htmlFor="bank-holder">Account Holder Name</Label>
                  <Input
                    id="bank-holder"
                    value={accountHolder}
                    onChange={(e) => setAccountHolder(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="bank-name">Bank Name</Label>
                  <Input
                    id="bank-name"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <Label htmlFor="bank-acc-num">
                    {editingAccount
                      ? `New Account Number (Optional — keeps ${editingAccount.masked_account_number} if blank)`
                      : 'Account Number (Stored Encrypted)'}
                  </Label>
                  <Input
                    id="bank-acc-num"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder={
                      editingAccount
                        ? `Leave blank to keep ${editingAccount.masked_account_number}`
                        : 'Enter account number'
                    }
                    required={!editingAccount}
                  />
                </div>
                <div>
                  <Label htmlFor="bank-ifsc">IFSC Code</Label>
                  <Input
                    id="bank-ifsc"
                    value={ifsc}
                    onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                    placeholder="HDFC0000240"
                    className="font-mono"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <Label htmlFor="bank-branch">Branch</Label>
                  <Input
                    id="bank-branch"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="bank-type">Account Type</Label>
                  <Select
                    id="bank-type"
                    value={accountType}
                    onChange={(e) => setAccountType(e.target.value as BankAccountType)}
                  >
                    <option value="CURRENT">Current</option>
                    <option value="SAVINGS">Savings</option>
                    <option value="OD">Overdraft</option>
                    <option value="CC">Cash Credit</option>
                    <option value="OTHER">Other</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="bank-currency">Currency</Label>
                  <Input
                    id="bank-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <Label htmlFor="bank-upi">UPI ID (Optional)</Label>
                  <Input
                    id="bank-upi"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="name@bank"
                  />
                </div>
                <div>
                  <Label htmlFor="bank-swift">SWIFT / BIC (Optional)</Label>
                  <Input
                    id="bank-swift"
                    value={swiftBic}
                    onChange={(e) => setSwiftBic(e.target.value.toUpperCase())}
                    className="font-mono"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="bank-inst">Payment Instructions for Invoice PDF</Label>
                <Textarea
                  id="bank-inst"
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Quote invoice number in transfer remarks."
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 px-3 py-2.5">
                <label
                  htmlFor="bank-default"
                  className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Set as default bank account for this business
                </label>
                <Switch id="bank-default" checked={isDefault} onCheckedChange={setIsDefault} />
              </div>

              {editingAccount && (
                <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40 px-3 py-2.5">
                  <label
                    htmlFor="bank-active"
                    className="text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    Account is active for invoices and payments
                  </label>
                  <Switch id="bank-active" checked={isActive} onCheckedChange={setIsActive} />
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button variant="primary" type="submit" className="w-full sm:w-auto">
                  {editingAccount ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{editingAccount ? 'Save Changes' : 'Save Bank Account'}</span>
                </Button>
                {editingAccount && (
                  <Button type="button" variant="outline" onClick={resetForm}>
                    Cancel Edit
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Delete Bank Account Confirmation Dialog */}
      <Dialog
        open={Boolean(deletingAccount)}
        onOpenChange={(open) => {
          if (!open) setDeletingAccount(null);
        }}
        labelledBy="delete-bank-title"
        maxWidthClassName="max-w-md"
      >
        <DialogHeader
          titleId="delete-bank-title"
          title="Delete Bank Account"
          subtitle={
            deletingAccount
              ? `${deletingAccount.bank_name} (${deletingAccount.masked_account_number})`
              : undefined
          }
          onClose={() => setDeletingAccount(null)}
        />
        {deletingAccount && (
          <>
            <DialogBody className="text-xs space-y-3">
              <Alert variant="warning" title="Confirm Bank Account Removal">
                Deleting <strong>{deletingAccount.bank_name}</strong> removes this saved account
                permanently. Accounts referenced by existing invoices or payments cannot be deleted
                — disable them instead.
              </Alert>
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeletingAccount(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => void confirmDeleteAccount()}>
                <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete Bank Account</span>
              </Button>
            </DialogFooter>
          </>
        )}
      </Dialog>
    </div>
  );
};
