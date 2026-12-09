import React, { useEffect, useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { Fingerprint, Key, LockKey, Trash } from '@phosphor-icons/react';
import type { AppSettingsDTO, UserDTO } from '../../../shared/types';
import { apiRequest } from '../../api';
import { Alert } from '../../components/ui/alert';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Input, Label, Select } from '../../components/ui/input';
import { useToast } from '../../lib/toast';

export interface PasskeyItem {
  id: string;
  deviceName: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface BiometricsSectionProps {
  currentUser: UserDTO;
  hwSupported: boolean;
  passkeys: PasskeyItem[];
  onReload: () => Promise<void>;
  settings?: AppSettingsDTO;
  onUserUpdated?: (next: UserDTO) => void;
  onSettingsUpdated?: (next: AppSettingsDTO) => void;
}

export const BiometricsSection: React.FC<BiometricsSectionProps> = ({
  currentUser,
  hwSupported,
  passkeys,
  onReload,
  settings,
  onUserUpdated,
  onSettingsUpdated,
}) => {
  const { notify } = useToast();
  const [deviceLabel, setDeviceLabel] = useState('This Device Fingerprint');
  const [enrollingPasskey, setEnrollingPasskey] = useState(false);
  const [pinCurrentPassword, setPinCurrentPassword] = useState('');
  const [quickPin, setQuickPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(settings?.autoLockMinutes ?? 0);
  const [savingAutoLock, setSavingAutoLock] = useState(false);

  useEffect(() => {
    setAutoLockMinutes(settings?.autoLockMinutes ?? 0);
  }, [settings?.autoLockMinutes]);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinCurrentPassword) {
      notify({
        type: 'error',
        title: 'Password Required',
        description: 'Enter your current account password to set or change your Quick PIN.',
      });
      return;
    }
    if (!/^\d{4,8}$/.test(quickPin)) {
      notify({
        type: 'error',
        title: 'Invalid Quick PIN',
        description: 'Quick PIN must be 4 to 8 digits.',
      });
      return;
    }
    setSavingPin(true);
    try {
      const res = await apiRequest<{ user: UserDTO }>('/auth/pin', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: pinCurrentPassword, pin: quickPin }),
      });
      onUserUpdated?.(res.user);
      setPinCurrentPassword('');
      setQuickPin('');
      notify({
        type: 'success',
        title: 'Quick PIN Saved',
        description: 'You can now unlock the lock screen using your 4–8 digit Quick PIN.',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Unable to Save Quick PIN',
        description: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setSavingPin(false);
    }
  };

  const handleClearPin = async () => {
    if (!pinCurrentPassword) {
      notify({
        type: 'error',
        title: 'Password Required',
        description: 'Enter your current account password to remove your Quick PIN.',
      });
      return;
    }
    setSavingPin(true);
    try {
      const res = await apiRequest<{ user: UserDTO }>('/auth/pin', {
        method: 'DELETE',
        body: JSON.stringify({ currentPassword: pinCurrentPassword }),
      });
      onUserUpdated?.(res.user);
      setPinCurrentPassword('');
      setQuickPin('');
      notify({
        type: 'success',
        title: 'Quick PIN Removed',
        description: 'Lock screen will require your account password.',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Unable to Remove Quick PIN',
        description: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setSavingPin(false);
    }
  };

  const handleSaveAutoLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAutoLock(true);
    try {
      const res = await apiRequest<{ settings: AppSettingsDTO }>('/settings', {
        method: 'PUT',
        body: JSON.stringify({ autoLockMinutes }),
      });
      onSettingsUpdated?.(res.settings);
      notify({
        type: 'success',
        title: 'Auto-Lock Updated',
        description:
          autoLockMinutes > 0
            ? `Workspace will lock automatically after ${autoLockMinutes} minutes of inactivity.`
            : 'Automatic idle lock is turned off.',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Unable to Save Auto-Lock Setting',
        description: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setSavingAutoLock(false);
    }
  };

  const handleEnrollPasskey = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnrollingPasskey(true);
    try {
      const optRes = await apiRequest<{ challengeId: string; options: any }>(
        '/auth/webauthn/register/options',
        { method: 'POST', body: JSON.stringify({}) }
      );
      const regResp = await startRegistration({ optionsJSON: optRes.options });
      await apiRequest('/auth/webauthn/register/verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: optRes.challengeId,
          response: regResp,
          deviceName: deviceLabel.trim() || 'Biometric Device',
        }),
      });
      notify({
        type: 'success',
        title: 'Biometric Device Registered',
        description: `Fingerprint / biometric sign-in enabled for @${currentUser.username}.`,
      });
      await onReload();
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        notify({
          type: 'info',
          title: 'Biometric Prompt Cancelled',
          description: 'No credential was saved.',
        });
      } else {
        notify({
          type: 'error',
          title: 'Biometric Enrollment Failed',
          description: err?.message || 'Unable to register biometric device.',
        });
      }
    } finally {
      setEnrollingPasskey(false);
    }
  };

  const handleRemovePasskey = async (id: string) => {
    try {
      await apiRequest(`/auth/webauthn/credentials/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      notify({ type: 'info', title: 'Biometric Credential Removed' });
      await onReload();
    } catch (err: any) {
      notify({ type: 'error', title: 'Remove Failed', description: err.message });
    }
  };

  return (
    <div className="space-y-4 max-w-2xl">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Fingerprint
                  className="h-5 w-5 text-[var(--accent-primary)]"
                  weight="duotone"
                  aria-hidden="true"
                />
                <span>Fingerprint &amp; Biometric Sign-In (WebAuthn Passkeys)</span>
              </CardTitle>
              <CardDescription>
                Unlock Lekhyra using Windows Hello Fingerprint/PIN, macOS Touch ID, or device
                biometrics for @{currentUser.username}
              </CardDescription>
            </div>
            <Badge variant={hwSupported ? 'success' : 'neutral'}>
              {hwSupported ? 'Supported on This Device' : 'Not Available in This Window'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!hwSupported ? (
            <Alert variant="info" title="Biometric Hardware / Browser Support">
              Platform biometrics (Windows Hello Fingerprint / Touch ID) are not exposed in this
              runtime window. Open Lekhyra on <code className="font-mono">localhost</code> in
              Chrome, Edge, or Safari on a device with Windows Hello or Touch ID configured to
              enroll and sign in with your fingerprint.
            </Alert>
          ) : (
            <form onSubmit={handleEnrollPasskey} className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px]">
                <Label htmlFor="passkey-device-name">Device Name</Label>
                <Input
                  id="passkey-device-name"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  placeholder="e.g. ThinkPad Fingerprint / Mac Touch ID"
                  required
                />
              </div>
              <Button type="submit" variant="primary" disabled={enrollingPasskey}>
                <Fingerprint className="h-4 w-4" aria-hidden="true" />
                <span>
                  {enrollingPasskey ? 'Waiting for Biometric...' : 'Enroll Fingerprint / Biometric'}
                </span>
              </Button>
            </form>
          )}

          <div className="space-y-2 pt-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Enrolled Devices ({passkeys.length})
            </div>
            {passkeys.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No biometric devices registered for this user yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {passkeys.map((pk) => (
                  <div
                    key={pk.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {pk.deviceName}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        Registered {pk.createdAt.slice(0, 10)}
                        {pk.lastUsedAt
                          ? ` • Last used ${pk.lastUsedAt.slice(0, 19).replace('T', ' ')}`
                          : ' • Never used yet'}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => void handleRemovePasskey(pk.id)}
                    >
                      <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <LockKey className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>Quick PIN &amp; Idle Auto-Lock</span>
            </CardTitle>
            <CardDescription>
              Lock your workspace when stepping away and unlock rapidly with a 4–8 digit Quick PIN.
            </CardDescription>
          </div>
          <Badge variant={currentUser.hasPin ? 'success' : 'neutral'}>
            {currentUser.hasPin ? 'Quick PIN Active' : 'No PIN Set'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-6">
          <form
            onSubmit={(e) => void handleSavePin(e)}
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end"
          >
            <div>
              <Label htmlFor="pin-current-password">Current Account Password *</Label>
              <Input
                id="pin-current-password"
                type="password"
                autoComplete="current-password"
                value={pinCurrentPassword}
                onChange={(e) => setPinCurrentPassword(e.target.value)}
                placeholder="Confirm your password"
              />
            </div>
            <div>
              <Label htmlFor="quick-pin-input">New Quick PIN (4–8 digits) *</Label>
              <Input
                id="quick-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={quickPin}
                onChange={(e) => setQuickPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder="e.g. 4829"
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-2">
              <Button type="submit" variant="primary" disabled={savingPin}>
                <Key className="h-4 w-4" aria-hidden="true" />
                <span>
                  {savingPin
                    ? 'Saving...'
                    : currentUser.hasPin
                      ? 'Update Quick PIN'
                      : 'Set Quick PIN'}
                </span>
              </Button>
              {currentUser.hasPin && (
                <Button
                  type="button"
                  variant="danger"
                  disabled={savingPin}
                  onClick={() => void handleClearPin()}
                >
                  <Trash className="h-4 w-4" aria-hidden="true" />
                  <span>Remove Quick PIN</span>
                </Button>
              )}
            </div>
          </form>

          {settings && (
            <form
              onSubmit={(e) => void handleSaveAutoLock(e)}
              className="pt-4 border-t border-[var(--border-default)] flex flex-wrap items-end gap-3"
            >
              <div className="min-w-[240px]">
                <Label htmlFor="auto-lock-minutes">Idle Auto-Lock Timeout</Label>
                <Select
                  id="auto-lock-minutes"
                  value={String(autoLockMinutes)}
                  disabled={currentUser.role !== 'admin'}
                  onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                >
                  <option value="0">Off (Manual lock only)</option>
                  <option value="5">After 5 minutes of inactivity</option>
                  <option value="15">After 15 minutes of inactivity</option>
                  <option value="30">After 30 minutes of inactivity</option>
                  <option value="60">After 60 minutes of inactivity</option>
                </Select>
              </div>
              <Button
                type="submit"
                variant="outline"
                disabled={currentUser.role !== 'admin' || savingAutoLock}
              >
                {savingAutoLock ? 'Saving...' : 'Save Auto-Lock'}
              </Button>
              {currentUser.role !== 'admin' && (
                <p className="text-xs text-[var(--text-muted)] w-full">
                  Only administrators can change the workspace idle auto-lock timeout.
                </p>
              )}
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
