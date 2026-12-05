import React, { useState } from 'react';
import { Bank, Eye, EyeSlash, PlusCircle, ShieldCheck, Star } from '@phosphor-icons/react';
import type { BankAccountPublic, BankAccountType } from '../../shared/types';
import { apiRequest } from '../api';
import { Alert } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { EmptyState } from './ui/empty-state';
import { Input, Label, Select, Switch, Textarea } from './ui/input';

interface Props {
  businessId: number;
  bankAccounts: BankAccountPublic[];
  onRefresh: () => void;
}

export const BankingTab: React.FC<Props> = ({ businessId, bankAccounts, onRefresh }) => {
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

  const [revealed, setRevealed] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const addAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest(`/businesses/${businessId}/bank-accounts`, {
        method: 'POST',
        body: JSON.stringify({
          account_holder: accountHolder,
          bank_name: bankName,
          account_number: accountNumber,
          ifsc,
          branch: branch.trim() || null,
          account_type: accountType,
          upi_id: upiId.trim() || null,
          swift_bic: swiftBic.trim() || null,
          currency,
          payment_instructions: instructions.trim() || null,
          is_default: isDefault,
        }),
      });
      setAccountHolder('');
      setBankName('');
      setAccountNumber('');
      setIfsc('');
      setBranch('');
      setUpiId('');
      setSwiftBic('');
      setInstructions('');
      setIsDefault(false);
      setMsg({ type: 'success', text: 'Bank account encrypted locally and added.' });
      onRefresh();
    } catch (err: any) {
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
            <CardDescription>Accounts printed on PDFs and available during payment allocation</CardDescription>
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
                      ? 'border-indigo-300 dark:border-indigo-700/80 bg-[var(--accent-primary-soft)]/50'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface-muted)]/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-sm text-[var(--text-primary)]">{acc.bank_name}</strong>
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
                    <div className="flex items-center gap-1.5">
                      {acc.is_default !== 1 && acc.is_active === 1 && (
                        <Button size="sm" variant="outline" onClick={() => setDefaultAccount(acc.id)}>
                          Set Default
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => toggleActive(acc)}>
                        {acc.is_active === 1 ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  </div>

                  <div className="text-xs text-[var(--text-secondary)] space-y-1.5">
                    <div>
                      Holder: <strong className="text-[var(--text-primary)]">{acc.account_holder}</strong>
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
                    <div className="font-mono text-[11px]">
                      IFSC: <strong className="text-[var(--text-primary)]">{acc.ifsc}</strong>
                      {acc.branch ? ` • Branch: ${acc.branch}` : ''}
                      {acc.swift_bic ? ` • SWIFT: ${acc.swift_bic}` : ''}
                    </div>
                    {acc.upi_id && (
                      <div>
                        UPI ID: <strong className="font-mono text-[var(--text-primary)]">{acc.upi_id}</strong>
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
            <CardTitle>Add Encrypted Bank Account</CardTitle>
            <CardDescription>Protected with AES-256-GCM encryption bound to your local key</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={addAccount} className="space-y-4">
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
                  <Label htmlFor="bank-acc-num">Account Number (Stored Encrypted)</Label>
                  <Input
                    id="bank-acc-num"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    required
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
                  <Input id="bank-branch" value={branch} onChange={(e) => setBranch(e.target.value)} />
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
                  <Input id="bank-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} />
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
                <label htmlFor="bank-default" className="text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                  Set as default bank account for this business
                </label>
                <Switch id="bank-default" checked={isDefault} onCheckedChange={setIsDefault} />
              </div>

              <Button variant="primary" type="submit" className="w-full sm:w-auto">
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Save Bank Account</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
