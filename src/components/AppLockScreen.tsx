import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint, Key, LockKey, SignOut } from '@phosphor-icons/react';
import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
} from '@simplewebauthn/browser';
import { APP_NAME, type UserDTO } from '../../shared/types';
import { apiRequest } from '../api';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader } from './ui/card';
import { Input, Label } from './ui/input';

interface AppLockScreenProps {
  user: UserDTO;
  onUnlocked: (updatedUser: UserDTO) => void;
  onLogout: () => void;
}

export const AppLockScreen: React.FC<AppLockScreenProps> = ({ user, onUnlocked, onLogout }) => {
  const [mode, setMode] = useState<'pin' | 'password'>(user.hasPin ? 'pin' : 'password');
  const [secret, setSecret] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const autoPromptedRef = useRef(false);
  const lastAutoCheckedRef = useRef<string>('');
  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!browserSupportsWebAuthn() || !(await platformAuthenticatorIsAvailable())) return;
        const res = await apiRequest<{ credentials: unknown[] }>('/auth/webauthn/credentials');
        if (active && res.credentials.length > 0) setBiometricAvailable(true);
      } catch {
        // Biometric option stays hidden when unsupported or not enrolled
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!biometricAvailable || autoPromptedRef.current) return;
    autoPromptedRef.current = true;
    void handleBiometricUnlock();
  }, [biometricAvailable]);

  useEffect(() => {
    if (mode !== 'pin') return;
    const trimmed = secret.trim();
    if (trimmed.length < 4) {
      lastAutoCheckedRef.current = '';
      return;
    }
    if (trimmed.length > 8 || submitting || lastAutoCheckedRef.current === trimmed) return;

    const timer = window.setTimeout(() => {
      lastAutoCheckedRef.current = trimmed;
      void apiRequest<{ user: UserDTO }>('/auth/unlock', {
        method: 'POST',
        body: JSON.stringify({ pin: trimmed }),
      })
        .then((res) => {
          setSecret('');
          onUnlockedRef.current(res.user);
        })
        .catch(() => {
          // Silent on auto-check; explicit Enter / Unlock button shows errors
        });
    }, 200);

    return () => window.clearTimeout(timer);
  }, [mode, secret, submitting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = secret.trim();
    if (!trimmed) {
      setError(mode === 'pin' ? 'Please enter your Quick PIN.' : 'Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ user: UserDTO }>('/auth/unlock', {
        method: 'POST',
        body: JSON.stringify(mode === 'pin' ? { pin: trimmed } : { password: secret }),
      });
      setSecret('');
      onUnlocked(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBiometricUnlock = async () => {
    setError(null);
    setBiometricBusy(true);
    try {
      const optRes = await apiRequest<{ challengeId: string; options: any }>(
        '/auth/webauthn/unlock/options',
        { method: 'POST', body: JSON.stringify({}) }
      );
      const authResponse = await startAuthentication({ optionsJSON: optRes.options });
      const res = await apiRequest<{ user: UserDTO }>('/auth/webauthn/unlock/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId: optRes.challengeId, response: authResponse }),
      });
      onUnlocked(res.user);
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        setError('Biometric verification was cancelled or timed out.');
      } else {
        setError(err instanceof Error ? err.message : 'Biometric unlock failed.');
      }
    } finally {
      setBiometricBusy(false);
    }
  };

  const switchMode = (nextMode: 'pin' | 'password') => {
    setMode(nextMode);
    setSecret('');
    setError(null);
  };

  return (
    <main
      aria-labelledby="app-lock-title"
      className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6"
    >
      <Card className="w-full max-w-md shadow-xl">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]">
            <LockKey className="h-6 w-6" weight="duotone" aria-hidden="true" />
          </div>
          <h1
            id="app-lock-title"
            className="text-xl font-semibold tracking-tight text-[var(--text-primary)]"
          >
            {APP_NAME} Locked
          </h1>
          <CardDescription>
            Signed in as <strong className="text-[var(--text-primary)]">{user.fullName}</strong> (@
            {user.username}). Enter your {mode === 'pin' ? 'Quick PIN' : 'account password'} to
            resume.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {error && (
            <Alert variant="danger" title="Unlock Failed">
              {error}
            </Alert>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <Label htmlFor="app-unlock-secret">
                {mode === 'pin' ? 'Quick PIN (4–8 digits)' : 'Account Password'}
              </Label>
              <Input
                id="app-unlock-secret"
                type="password"
                inputMode={mode === 'pin' ? 'numeric' : undefined}
                pattern={mode === 'pin' ? '[0-9]{4,8}' : undefined}
                maxLength={mode === 'pin' ? 8 : undefined}
                autoComplete="current-password"
                autoFocus
                value={secret}
                onChange={(e) => {
                  const val = e.target.value;
                  setSecret(mode === 'pin' ? val.replace(/\D/g, '').slice(0, 8) : val);
                }}
                placeholder={mode === 'pin' ? '••••' : 'Enter your password'}
              />
            </div>

            <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
              <Key className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Verifying...' : 'Unlock Workspace'}</span>
            </Button>
          </form>

          {biometricAvailable && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={biometricBusy || submitting}
              onClick={() => void handleBiometricUnlock()}
            >
              <Fingerprint className="h-4 w-4" aria-hidden="true" />
              <span>
                {biometricBusy ? 'Verifying Biometrics...' : 'Unlock with Fingerprint / Device'}
              </span>
            </Button>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
            {user.hasPin ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => switchMode(mode === 'pin' ? 'password' : 'pin')}
              >
                {mode === 'pin' ? 'Use Account Password' : 'Use Quick PIN'}
              </Button>
            ) : (
              <span className="text-xs text-[var(--text-muted)]">
                Set a Quick PIN under Settings &rsaquo; Security &amp; Biometrics
              </span>
            )}

            <Button type="button" size="sm" variant="outline" onClick={onLogout}>
              <SignOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
};
