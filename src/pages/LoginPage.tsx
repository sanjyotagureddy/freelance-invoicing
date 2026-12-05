import React, { useEffect, useState } from 'react';
import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
} from '@simplewebauthn/browser';
import {
  CurrencyInr,
  Eye,
  EyeSlash,
  Fingerprint,
  HardDrive,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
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
import { useTheme } from '../lib/theme';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input, Label } from '../components/ui/input';

export function LoginPage({ onLogin }: { onLogin: (user: UserDTO) => void }) {
  const { theme, toggleTheme } = useTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);

  useEffect(() => {
    let active = true;
    const detectBiometrics = async () => {
      try {
        if (!browserSupportsWebAuthn()) return;
        const hwSupported = await platformAuthenticatorIsAvailable();
        if (!hwSupported || !active) return;
        const st = await apiRequest<{ enrolledCount: number }>('/auth/webauthn/status');
        if (active && st.enrolledCount > 0) {
          setBiometricAvailable(true);
        }
      } catch {
        // Hide biometric button silently if unsupported or uninitialized
      }
    };
    void detectBiometrics();
    return () => {
      active = false;
    };
  }, []);

  const handleBiometricLogin = async () => {
    setErrorMsg(null);
    setBiometricBusy(true);
    try {
      const optRes = await apiRequest<{ challengeId: string; options: any }>(
        '/auth/webauthn/login/options',
        {
          method: 'POST',
          body: JSON.stringify(username.trim() ? { username: username.trim() } : {}),
        }
      );
      const authResponse = await startAuthentication({ optionsJSON: optRes.options });
      const verifyRes = await apiRequest<{ user: UserDTO; token: string }>(
        '/auth/webauthn/login/verify',
        {
          method: 'POST',
          body: JSON.stringify({ challengeId: optRes.challengeId, response: authResponse }),
        }
      );
      setAuthToken(verifyRes.token);
      onLogin(verifyRes.user);
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        setErrorMsg('Biometric verification was cancelled or timed out.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Biometric sign-in failed.');
      }
    } finally {
      setBiometricBusy(false);
    }
  };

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
            <span>Offline-First Local Windows Desktop</span>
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
          <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
            Sign in to {APP_NAME}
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
                placeholder="Enter username"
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

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              disabled={busy || biometricBusy}
            >
              {busy ? 'Signing In...' : 'Sign In Locally'}
            </Button>

            {biometricAvailable && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                disabled={busy || biometricBusy}
                onClick={() => void handleBiometricLogin()}
              >
                <Fingerprint className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>
                  {biometricBusy ? 'Verifying Biometrics...' : 'Sign in with Fingerprint / Device'}
                </span>
              </Button>
            )}

            <p className="text-[11px] text-center text-[var(--text-muted)] pt-1">
              Local accounts are stored solely on this workstation. Not an accredited tax platform —
              always consult a CA or tax authority before filing.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => setLegalDoc('disclaimer')}
                className="hover:text-[var(--accent-primary)] underline underline-offset-2"
              >
                Tax Disclaimer
              </button>
              <button
                type="button"
                onClick={() => setLegalDoc('terms')}
                className="hover:text-[var(--accent-primary)] underline underline-offset-2"
              >
                Terms &amp; Conditions
              </button>
              <button
                type="button"
                onClick={() => setLegalDoc('privacy')}
                className="hover:text-[var(--accent-primary)] underline underline-offset-2"
              >
                Privacy
              </button>
              <button
                type="button"
                onClick={() => setLegalDoc('licenses')}
                className="hover:text-[var(--accent-primary)] underline underline-offset-2"
              >
                Licenses
              </button>
            </div>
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
