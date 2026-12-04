import React, { useState } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import type { BankAccountPublic, BankAccountType } from '../../shared/types';
import { apiRequest } from '../api';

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
    <div>
      <div className="alert alert-info" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <ShieldCheck size={17} />
        <span>
          Account numbers are AES-256-GCM encrypted at rest locally, masked in the UI, and strictly
          isolated to the active business entity.
        </span>
      </div>

      {msg && (
        <div className={`alert ${msg.type === 'success' ? 'alert-success' : 'alert-error'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Business Bank Accounts ({bankAccounts.length})</h2>
          </div>
          {bankAccounts.length === 0 ? (
            <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>
              No bank accounts added for this business yet.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: 14,
                    background: acc.is_default === 1 ? '#f8fafc' : '#fff',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 6,
                    }}
                  >
                    <div>
                      <strong>{acc.bank_name}</strong>{' '}
                      <span className="badge badge-gray">{acc.account_type}</span>{' '}
                      {acc.is_default === 1 && <span className="badge badge-blue">Default</span>}{' '}
                      <span className={`badge ${acc.is_active === 1 ? 'badge-green' : 'badge-gray'}`}>
                        {acc.is_active === 1 ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {acc.is_default !== 1 && acc.is_active === 1 && (
                        <button
                          className="btn btn-sm"
                          type="button"
                          onClick={() => setDefaultAccount(acc.id)}
                        >
                          Set Default
                        </button>
                      )}
                      <button
                        className="btn btn-sm"
                        type="button"
                        onClick={() => toggleActive(acc)}
                      >
                        {acc.is_active === 1 ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                    <div>Holder: {acc.account_holder}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                      <span>
                        Account #:{' '}
                        <strong style={{ color: 'var(--text)' }}>
                          {revealed[acc.id] || acc.masked_account_number}
                        </strong>
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => toggleReveal(acc.id)}
                        title="Audited reveal"
                      >
                        {revealed[acc.id] ? <EyeOff size={13} /> : <Eye size={13} />}
                        {revealed[acc.id] ? 'Hide' : 'Reveal'}
                      </button>
                    </div>
                    <div>
                      IFSC: <strong>{acc.ifsc}</strong>
                      {acc.branch ? ` • Branch: ${acc.branch}` : ''}
                      {acc.swift_bic ? ` • SWIFT: ${acc.swift_bic}` : ''}
                    </div>
                    {acc.upi_id && (
                      <div>
                        UPI ID: <strong>{acc.upi_id}</strong>
                      </div>
                    )}
                    {acc.payment_instructions && (
                      <div style={{ marginTop: 4, fontStyle: 'italic' }}>
                        Instructions: {acc.payment_instructions}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Add Bank Account</h2>
          </div>
          <form onSubmit={addAccount}>
            <div className="grid-2">
              <div className="field">
                <label>Account Holder Name</label>
                <input
                  value={accountHolder}
                  onChange={(e) => setAccountHolder(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Bank Name</label>
                <input value={bankName} onChange={(e) => setBankName(e.target.value)} required />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Account Number (Stored Encrypted)</label>
                <input
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>IFSC Code</label>
                <input
                  value={ifsc}
                  onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                  placeholder="HDFC0000240"
                  required
                />
              </div>
            </div>
            <div className="grid-3">
              <div className="field">
                <label>Branch</label>
                <input value={branch} onChange={(e) => setBranch(e.target.value)} />
              </div>
              <div className="field">
                <label>Account Type</label>
                <select
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as BankAccountType)}
                >
                  <option value="CURRENT">Current</option>
                  <option value="SAVINGS">Savings</option>
                  <option value="OD">Overdraft</option>
                  <option value="CC">Cash Credit</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className="field">
                <label>Currency</label>
                <input value={currency} onChange={(e) => setCurrency(e.target.value)} />
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>UPI ID (Optional)</label>
                <input
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="name@bank"
                />
              </div>
              <div className="field">
                <label>SWIFT / BIC (Optional)</label>
                <input
                  value={swiftBic}
                  onChange={(e) => setSwiftBic(e.target.value.toUpperCase())}
                />
              </div>
            </div>
            <div className="field">
              <label>Payment Instructions for Invoice PDF</label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Quote invoice number in transfer remarks."
              />
            </div>
            <div className="field">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                />
                Set as default bank account for this business
              </label>
            </div>
            <button className="btn btn-primary" type="submit">
              Save Bank Account
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
