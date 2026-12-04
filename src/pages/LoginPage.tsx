import React, { useState } from 'react';
import { HardDrive, Lock, ShieldCheck } from 'lucide-react';
import type { UserDTO } from '../../shared/types';
import { apiRequest, setAuthToken } from '../api';

export function LoginPage({ onLogin }: { onLogin: (user: UserDTO) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ user: UserDTO; token: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAuthToken(res.token);
      onLogin(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        <div className="text-white space-y-5 p-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-500/20 border border-blue-400/30 px-3 py-1 text-xs font-medium text-blue-200">
            <HardDrive className="h-3.5 w-3.5" /> 100% Offline Local Windows Desktop
          </div>

          <div className="flex items-center gap-3.5">
            <img
              src="/logo.png"
              alt="BharatLedger"
              className="h-14 w-14 rounded-xl shadow-lg"
            />
            <div>
              <h1 className="text-3xl font-bold tracking-tight">BharatLedger</h1>
              <p className="text-slate-300 text-sm">
                Indian GST, TDS &amp; Banking Invoicing Suite
              </p>
            </div>
          </div>

          <p className="text-slate-300 text-sm leading-relaxed">
            Multi-business Indian tax invoicing with exact paise arithmetic, configurable GST
            rates &amp; place-of-supply rules, TDS Section presets &amp; Form 16A reconciliation,
            encrypted bank storage, PDFs, and automated local backups.
          </p>

          <div className="space-y-2.5 text-xs text-slate-300 pt-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-400 shrink-0" />
              <span>Local SQLite database &amp; AES-256-GCM bank encryption on your PC</span>
            </div>
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-blue-400 shrink-0" />
              <span>Role-based local user accounts &amp; immutable audit trail</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-2xl border border-slate-700/30 p-6">
          <h2 className="text-xl font-bold text-slate-900">Sign in to BharatLedger</h2>
          <p className="text-xs text-slate-500 mt-1 mb-5">
            Authenticate using your local operator or administrator account.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                {errorMsg}
              </div>
            )}

            <div className="field">
              <label htmlFor="login-user">Username</label>
              <input
                id="login-user"
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin or accountant"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="login-pass">Password</label>
              <input
                id="login-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary w-full py-2.5 text-sm"
              disabled={busy}
            >
              {busy ? 'Signing In...' : 'Sign In Locally'}
            </button>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1.5">
              <div className="font-semibold text-slate-700">
                Default Local Accounts (change password in Settings):
              </div>
              <div className="flex justify-between items-center">
                <span>
                  Admin: <code className="font-mono">admin</code> /{' '}
                  <code className="font-mono">admin123</code>
                </span>
                <button
                  type="button"
                  className="text-blue-700 hover:underline font-semibold"
                  onClick={() => {
                    setUsername('admin');
                    setPassword('admin123');
                  }}
                >
                  Fill
                </button>
              </div>
              <div className="flex justify-between items-center">
                <span>
                  Accountant: <code className="font-mono">accountant</code> /{' '}
                  <code className="font-mono">accountant123</code>
                </span>
                <button
                  type="button"
                  className="text-blue-700 hover:underline font-semibold"
                  onClick={() => {
                    setUsername('accountant');
                    setPassword('accountant123');
                  }}
                >
                  Fill
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
