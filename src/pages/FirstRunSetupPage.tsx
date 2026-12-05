import React, { useState } from 'react';
import {
  Database,
  Eye,
  EyeSlash,
  HardDrive,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from '@phosphor-icons/react';
import type { LegalDocId } from '../../shared/legal';
import {
  APP_AUTHOR,
  APP_AUTHOR_GITHUB_HANDLE,
  APP_AUTHOR_GITHUB_URL,
  APP_NAME,
  APP_TAGLINE,
  type UserDTO,
} from '../../shared/types';
import { apiRequest, setAuthToken } from '../api';
import { LegalModal } from '../components/LegalModal';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input, Label } from '../components/ui/input';
import { useTheme } from '../lib/theme';

export function FirstRunSetupPage({
  hasExistingBusinesses,
  onComplete,
}: {
  hasExistingBusinesses: boolean;
  onComplete: (user: UserDTO) => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const [username, setUsername] = useState('admin');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadDemoData, setLoadDemoData] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password.length < 10) {
      setErrorMsg('Administrator password must be at least 10 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setErrorMsg(
        'Please acknowledge the non-accreditation notice and accept the Terms & Privacy Policy.'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ user: UserDTO; token: string }>('/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          fullName: fullName.trim() || 'Administrator',
          password,
          loadDemoData: !hasExistingBusinesses && loadDemoData,
        }),
      });
      setAuthToken(res.token);
      onComplete(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Initial setup failed.');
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
          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 text-xs font-medium text-emerald-200">
            <HardDrive className="h-3.5 w-3.5" weight="duotone" aria-hidden="true" />
            <span>First-Run Workstation Setup</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="rounded-2xl bg-white/10 p-1.5 ring-1 ring-white/20 shadow-lg shrink-0">
              <img src="/logo.png" alt={APP_NAME} className="h-12 w-12 rounded-xl block" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white">{APP_NAME}</h1>
              <p className="text-slate-300 text-sm">{APP_TAGLINE}</p>
            </div>
          </div>

          <p className="text-slate-300 text-sm leading-relaxed">
            No pre-configured passwords exist on this installation. Create a dedicated local
            administrator account to unlock your encrypted workspace, or start with sample Indian
            freelance businesses to explore GST &amp; TDS workflows.
          </p>

          <div className="space-y-3 text-xs text-slate-300 pt-1">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" weight="duotone" aria-hidden="true" />
              <span>Bank account master key sealed to your OS user credential store</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Database className="h-4 w-4 text-indigo-300 shrink-0" weight="duotone" aria-hidden="true" />
              <span>Start completely clean or load sample businesses on demand</span>
            </div>
          </div>

          <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
            <span className="text-slate-400">Created by</span>
            <a
              href={APP_AUTHOR_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-white hover:text-indigo-200 tracking-tight underline underline-offset-2"
            >
              {APP_AUTHOR} (@{APP_AUTHOR_GITHUB_HANDLE})
            </a>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-2xl">
          <div className="flex items-center gap-2 mb-1">
            <UserPlus className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
              Initialize Administrator
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mb-5">
            Minimum 10 characters required for the local administrator password.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && <Alert variant="danger">{errorMsg}</Alert>}

            <div>
              <Label htmlFor="setup-username">Admin Username</Label>
              <Input
                id="setup-username"
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                minLength={2}
                maxLength={50}
                required
              />
            </div>

            <div>
              <Label htmlFor="setup-fullname">Full Name</Label>
              <Input
                id="setup-fullname"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Proprietor / Finance Lead"
                required
              />
            </div>

            <div>
              <Label htmlFor="setup-password">Password (min 10 characters)</Label>
              <div className="relative">
                <Input
                  id="setup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={10}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? (
                    <EyeSlash className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <Label htmlFor="setup-confirm">Confirm Password</Label>
              <Input
                id="setup-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={10}
                required
              />
            </div>

            {!hasExistingBusinesses && (
              <label className="flex items-start gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-3 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={loadDemoData}
                  onChange={(e) => setLoadDemoData(e.target.checked)}
                  className="mt-0.5 rounded border-[var(--border-strong)]"
                />
                <span>
                  <strong className="text-[var(--text-primary)] block">
                    Load Sample Businesses &amp; Demo Data
                  </strong>
                  Populates example Indian business profiles, clients, GST rates, and TDS sections
                  for evaluation in {APP_NAME}. Leave unchecked to begin with a blank ledger.
                </span>
              </label>
            )}

            <label className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/45 p-3 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 rounded border-[var(--border-strong)]"
              />
              <span>
                I understand <strong className="text-[var(--text-primary)]">{APP_NAME}</strong> is{' '}
                <strong>not an accredited tax application</strong> (not approved by GSTN, CBIC,
                CBDT, or ICAI) and I will consult a <strong>Chartered Accountant (CA)</strong> or
                qualified legal/tax authority for statutory compliance. I accept the{' '}
                <button
                  type="button"
                  onClick={() => setLegalDoc('terms')}
                  className="text-[var(--accent-primary)] underline underline-offset-2 font-medium"
                >
                  Terms &amp; Conditions
                </button>
                ,{' '}
                <button
                  type="button"
                  onClick={() => setLegalDoc('privacy')}
                  className="text-[var(--accent-primary)] underline underline-offset-2 font-medium"
                >
                  Privacy Notice
                </button>
                , and{' '}
                <button
                  type="button"
                  onClick={() => setLegalDoc('disclaimer')}
                  className="text-[var(--accent-primary)] underline underline-offset-2 font-medium"
                >
                  Tax Disclaimer
                </button>
                .
              </span>
            </label>

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
              {busy ? 'Creating Administrator...' : 'Complete Setup & Sign In'}
            </Button>
          </form>
        </div>
      </div>
      <LegalModal
        open={Boolean(legalDoc)}
        initialDoc={legalDoc ?? 'disclaimer'}
        onOpenChange={(open) => {
          if (!open) setLegalDoc(null);
        }}
      />
    </div>
  );
}
