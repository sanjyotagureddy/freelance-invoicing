import React, { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { Fingerprint, Trash } from '@phosphor-icons/react';
import type { UserDTO } from '../../../shared/types';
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
import { Input, Label } from '../../components/ui/input';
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
}

export const BiometricsSection: React.FC<BiometricsSectionProps> = ({
  currentUser,
  hwSupported,
  passkeys,
  onReload,
}) => {
  const { notify } = useToast();
  const [deviceLabel, setDeviceLabel] = useState('This Device Fingerprint');
  const [enrollingPasskey, setEnrollingPasskey] = useState(false);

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
    </div>
  );
};
