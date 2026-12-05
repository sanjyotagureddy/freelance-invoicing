import React, { useState } from 'react';
import {
  CurrencyInr,
  Eye,
  EyeSlash,
  HardDrive,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from '@phosphor-icons/react';
import type { UserDTO } from '../../shared/types';
import { apiRequest, setAuthToken } from '../api';
import { useTheme } from '../lib/theme';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input, Label } from '../components/ui/input';

export function LoginPage({ onLogin }: { onLogin: (user: UserDTO) => void }) {
  const { theme, toggleTheme } = useTheme();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    <div className="relative min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 flex items-center justify-center p-6">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute right-5 top-5 inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        {theme === 'dark' ? (
          <Sun className="h-4 w-4 text-amber-300" aria-hidden="true" />
        ) : (
          <Moon className="h-4 w-4 text-indigo-300" aria-hidden="true" />
        )}
        <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
      </button>

      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        <div className="text-white space-y-5 p-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/15 border border-indigo-400/30 px-3 py-1 text-xs font-medium text-indigo-200">
            <HardDrive className="h-3.5 w-3.5" weight="duotone" aria-hidden="true" />
            <span>100% Offline Local Windows Desktop</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="rounded-2xl bg-white/10 p-1.5 ring-1 ring-white/20 shadow-lg shrink-0">
              <img src="/logo.png" alt="BharatLedger" className="h-12 w-12 rounded-xl block" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white">BharatLedger</h1>
              <p className="text-slate-300 text-sm">Indian GST, TDS &amp; Banking Invoicing Suite</p>
            </div>
          </div>

          <p className="text-slate-300 text-sm leading-relaxed">
            Multi-business Indian tax invoicing with exact paise arithmetic, configurable GST
            rates &amp; place-of-supply rules, TDS Section presets &amp; Form 16A reconciliation,
            encrypted bank storage, PDFs, and automated local backups.
          </p>

          <div className="space-y-3 text-xs text-slate-300 pt-1">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" weight="duotone" aria-hidden="true" />
              <span>Local SQLite database &amp; AES-256-GCM bank encryption on your PC</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 text-indigo-300 shrink-0" weight="duotone" aria-hidden="true" />
              <span>Role-based local user accounts &amp; immutable audit trail</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CurrencyInr className="h-4 w-4 text-amber-300 shrink-0" weight="duotone" aria-hidden="true" />
              <span>Integer-paise GST, TDS 194J/194C &amp; Net Payable calculations</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-2xl">
          <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
            Sign in to BharatLedger
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 mb-5">
            Authenticate using your local operator or administrator account.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && <Alert variant="danger">{errorMsg}</Alert>}

            <div>
              <Label htmlFor="login-user">Username</Label>
              <Input
                id="login-user"
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin or accountant"
                required
              />
            </div>

            <div>
              <Label htmlFor="login-pass">Password</Label>
              <div className="relative">
                <Input
                  id="login-pass"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                >
                  {showPassword ? (
                    <EyeSlash className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
              {busy ? 'Signing In...' : 'Sign In Locally'}
            </Button>

            <div className="rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-default)] p-3.5 text-xs text-[var(--text-secondary)] space-y-2">
              <div className="font-semibold text-[var(--text-primary)]">
                Default Local Accounts (change password in Settings):
              </div>
              <div className="flex justify-between items-center gap-2">
                <span>
                  Admin: <code className="font-mono text-[var(--text-primary)]">admin</code> /{' '}
                  <code className="font-mono text-[var(--text-primary)]">admin123</code>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setUsername('admin');
                    setPassword('admin123');
                  }}
                >
                  Fill
                </Button>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span>
                  Accountant:{' '}
                  <code className="font-mono text-[var(--text-primary)]">accountant</code> /{' '}
                  <code className="font-mono text-[var(--text-primary)]">accountant123</code>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setUsername('accountant');
                    setPassword('accountant123');
                  }}
                >
                  Fill
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
