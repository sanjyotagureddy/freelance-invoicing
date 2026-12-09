import React, { useRef, useState } from 'react';
import { Camera, FloppyDisk, Trash } from '@phosphor-icons/react';
import type { UserDTO } from '../../../shared/types';
import { apiRequest } from '../../api';
import { useToast } from '../../lib/toast';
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
import { UserAvatar } from '../../components/ui/user-avatar';

function resizeImageToDataUrl(file: File, maxDim = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const size = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - size) / 2);
        const sy = Math.floor((img.height - size) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = maxDim;
        canvas.height = maxDim;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, sx, sy, size, size, 0, 0, maxDim, maxDim);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const ProfileSection: React.FC<{
  currentUser: UserDTO;
  onUserUpdated: (user: UserDTO) => void;
}> = ({ currentUser, onUserUpdated }) => {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState(currentUser.fullName);
  const [avatarDraft, setAvatarDraft] = useState<string | null>(currentUser.avatarData ?? null);
  const [saving, setSaving] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify({ type: 'error', title: 'Invalid File', description: 'Please select an image file.' });
      return;
    }
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256);
      setAvatarDraft(dataUrl);
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Image Error',
        description: err instanceof Error ? err.message : 'Unable to process image',
      });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = fullName.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ user: UserDTO }>('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: trimmed,
          avatarData: avatarDraft,
        }),
      });
      onUserUpdated(res.user);
      notify({
        type: 'success',
        title: 'Profile Updated',
        description: 'Your display name and profile picture have been saved.',
      });
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Save Failed',
        description: err instanceof Error ? err.message : 'Unable to update profile',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>User Profile &amp; Picture</CardTitle>
        <CardDescription>
          Personalize your display name and profile picture. When no photo is set, an organic
          initials avatar is generated automatically.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-5 max-w-xl">
          <div className="flex flex-wrap items-center gap-4">
            <UserAvatar
              user={{
                fullName: fullName || currentUser.fullName,
                username: currentUser.username,
                avatarData: avatarDraft,
              }}
              size="lg"
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>{avatarDraft ? 'Change Photo' : 'Upload Photo'}</span>
                </Button>
                {avatarDraft && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setAvatarDraft(null)}
                  >
                    <Trash className="h-4 w-4" aria-hidden="true" />
                    <span>Use Initials</span>
                  </Button>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Square-cropped automatically (PNG, JPEG, or WebP).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="profile-fullname">Display Name</Label>
              <Input
                id="profile-fullname"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                maxLength={120}
              />
            </div>
            <div>
              <Label htmlFor="profile-username">Username &amp; Role</Label>
              <div className="flex h-[var(--density-control-height)] items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-muted)] px-3 text-sm">
                <span className="font-mono text-[var(--text-secondary)]">
                  @{currentUser.username}
                </span>
                <Badge variant="neutral" className="ml-auto">
                  {currentUser.role}
                </Badge>
              </div>
            </div>
          </div>

          <Button type="submit" variant="primary" disabled={saving || !fullName.trim()}>
            <FloppyDisk className="h-4 w-4" aria-hidden="true" />
            <span>{saving ? 'Saving...' : 'Save Profile'}</span>
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};
