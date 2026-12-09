import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  CheckCircle,
  Copy,
  FilePlus,
  Database,
  Eye,
  EyeSlash,
  FolderOpen,
  HardDrive,
  Key,
  ShieldCheck,
  UploadSimple,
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
import { apiRequest, getFieldErrorMap, setAuthToken } from '../api';
import { DirectoryPickerDialog } from '../components/DirectoryPickerDialog';
import { LegalModal } from '../components/LegalModal';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Input, Label } from '../components/ui/input';

export function FirstRunSetupPage({
  hasExistingBusinesses,
  requiresSetupCode = false,
  onComplete,
  onRestored,
}: {
  hasExistingBusinesses: boolean;
  requiresSetupCode?: boolean;
  onComplete: (user: UserDTO) => void;
  onRestored?: (warning?: string | null) => void;
}) {
  const [step, setStep] = useState<'welcome' | 'account' | 'backup' | 'restore'>('welcome');
  const [createdUser, setCreatedUser] = useState<UserDTO | null>(null);
  const [setupDirPickerOpen, setSetupDirPickerOpen] = useState(false);
  const fileUploadRef = useRef<HTMLInputElement>(null);

  // Restore backup state
  const [restoreFilePath, setRestoreFilePath] = useState('');
  const [restoreFileBase64, setRestoreFileBase64] = useState<string | null>(null);
  const [restoreFileLabel, setRestoreFileLabel] = useState('');
  const [restoreRecoveryCode, setRestoreRecoveryCode] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const [username, setUsername] = useState('admin');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadDemoData, setLoadDemoData] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // Step 2: Backup folder & recovery key state
  const [backupDirectory, setBackupDirectory] = useState('');
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(true);
  const [savingBackup, setSavingBackup] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [recoveryKid, setRecoveryKid] = useState<string | null>(null);
  const [loadingRecoveryCode, setLoadingRecoveryCode] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('lekhyra_setup_draft');
      if (!raw) return;
      const draft = JSON.parse(raw) as {
        username?: string;
        fullName?: string;
        loadDemoData?: boolean;
        acceptedTerms?: boolean;
        backupDirectory?: string;
      };
      if (draft.username) setUsername(draft.username);
      if (draft.fullName) setFullName(draft.fullName);
      if (typeof draft.loadDemoData === 'boolean') setLoadDemoData(draft.loadDemoData);
      if (typeof draft.acceptedTerms === 'boolean') setAcceptedTerms(draft.acceptedTerms);
      if (draft.backupDirectory) setBackupDirectory(draft.backupDirectory);
    } catch {
      // ignore malformed or unavailable local draft state
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'lekhyra_setup_draft',
        JSON.stringify({
          username,
          fullName,
          loadDemoData,
          acceptedTerms,
          backupDirectory,
        })
      );
    } catch {
      // setup remains usable without localStorage
    }
  }, [username, fullName, loadDemoData, acceptedTerms, backupDirectory]);

  const handleRevealRecoveryCode = async () => {
    setLoadingRecoveryCode(true);
    try {
      const res = await apiRequest<{ recoveryCode: string; activeKid: string }>(
        '/backups/recovery-code'
      );
      setRecoveryCode(res.recoveryCode);
      setRecoveryKid(res.activeKid);
      setCopiedRecovery(false);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Unable to generate recovery code.');
    } finally {
      setLoadingRecoveryCode(false);
    }
  };

  const handleCopyRecoveryCode = async () => {
    if (!recoveryCode) return;
    try {
      await navigator.clipboard.writeText(recoveryCode);
      setCopiedRecovery(true);
    } catch {
      // ignore clipboard errors cleanly
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFieldErrors({});
    if (password.length < 10) {
      setErrorMsg('Administrator password must be at least 10 characters.');
      setFieldErrors({ password: 'Must be at least 10 characters.' });
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      setFieldErrors({ confirmPassword: 'Passwords do not match.' });
      return;
    }
    if (requiresSetupCode && !setupCode.trim()) {
      setErrorMsg('Please enter the one-time setup code printed in the server console.');
      setFieldErrors({ setupCode: 'One-time setup code is required.' });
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
          ...(requiresSetupCode ? { setupCode: setupCode.trim() } : {}),
        }),
      });
      setAuthToken(res.token);
      setCreatedUser(res.user);
      setStep('backup');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Initial setup failed.');
      setFieldErrors(getFieldErrorMap(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBrowseFolder = async () => {
    if (!window.desktopApp?.chooseDirectory) {
      setSetupDirPickerOpen(true);
      return;
    }
    const chosen = await window.desktopApp.chooseDirectory(
      'Choose Auto-Backup Folder (e.g. OneDrive or External Drive)'
    );
    if (chosen) {
      setBackupDirectory(chosen);
      setBackupError(null);
    }
  };

  const handleChooseRestoreFile = async () => {
    setRestoreError(null);
    if (window.desktopApp?.chooseBackupFile) {
      const chosen = await window.desktopApp.chooseBackupFile();
      if (chosen) {
        setRestoreFilePath(chosen);
        setRestoreFileBase64(null);
        setRestoreFileLabel(chosen);
      }
      return;
    }
    fileUploadRef.current?.click();
  };

  const handleBrowserBackupFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreError(null);
    if (file.size > 2.5 * 1024 * 1024) {
      setRestoreError(
        'In browser mode, uploaded backups are limited to 2.5 MB. Please restore using the Lekhyra desktop app.'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRestoreFileBase64(reader.result);
        setRestoreFilePath('');
        setRestoreFileLabel(file.name);
      }
    };
    reader.onerror = () => {
      setRestoreError('Failed to read selected backup file.');
    };
    reader.readAsDataURL(file);
  };

  const handleRestoreBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRestoreError(null);
    if (!restoreFilePath && !restoreFileBase64) {
      setRestoreError('Please choose a backup (.db or .sqlite) file first.');
      return;
    }
    if (requiresSetupCode && !setupCode.trim()) {
      setRestoreError('Please enter the one-time setup code printed in the server console.');
      return;
    }
    setRestoring(true);
    try {
      const res = await apiRequest<{
        restored: boolean;
        needsSetup: boolean;
        result?: { warning?: string | null };
      }>('/auth/setup-restore', {
        method: 'POST',
        body: JSON.stringify({
          ...(restoreFilePath ? { filePath: restoreFilePath } : { fileBase64: restoreFileBase64 }),
          ...(restoreRecoveryCode.trim() ? { recoveryCode: restoreRecoveryCode.trim() } : {}),
          ...(requiresSetupCode ? { setupCode: setupCode.trim() } : {}),
        }),
      });
      if (res.needsSetup) {
        setRestoreError(
          'Backup restored, but it contains no administrator accounts. Please create a new administrator account.'
        );
        setStep('account');
        return;
      }
      onRestored?.(res.result?.warning ?? null);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Could not restore backup.');
    } finally {
      setRestoring(false);
    }
  };

  const handleSaveBackupStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdUser) return;
    setBackupError(null);
    const dir = backupDirectory.trim();
    if (!dir) {
      setBackupError('Choose or enter a backup folder, or click Skip for now.');
      return;
    }
    setSavingBackup(true);
    try {
      await apiRequest('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          backupDirectory: dir,
          backupFolderConfigured: true,
          autoBackupEnabled,
          autoBackupFrequency: 'daily',
        }),
      });
      try {
        window.localStorage.removeItem('lekhyra_setup_draft');
      } catch {
        // setup completion does not depend on storage cleanup
      }
      onComplete(createdUser);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Could not save backup folder.');
    } finally {
      setSavingBackup(false);
    }
  };

  return (
    <div
      style={{ background: 'var(--hero-gradient)' }}
      className="relative min-h-screen flex items-center justify-center p-6"
    >
      <div className="absolute right-5 top-5">
        <ThemeSwitcher hero />
      </div>

      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        <div className="text-[var(--text-primary)] space-y-5 p-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-[var(--status-success-bg)] border border-[var(--status-success-border)] px-3 py-1 text-xs font-medium text-[var(--status-success)]">
            <HardDrive className="h-3.5 w-3.5" weight="duotone" aria-hidden="true" />
            <span>First-Run Workstation Setup · Works offline</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="rounded-2xl bg-white/80 p-1.5 ring-1 ring-[var(--border-default)] shadow-sm shrink-0">
              <img src="/logo.svg" alt={APP_NAME} className="h-12 w-12 rounded-xl block" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                {APP_NAME}
              </h1>
              <p className="text-[var(--text-secondary)] text-sm">{APP_TAGLINE}</p>
            </div>
          </div>

          <p className="text-[var(--text-secondary)] text-sm leading-relaxed">
            No pre-configured passwords exist on this installation. Create a dedicated local
            administrator account to unlock your encrypted workspace, then configure a safe local or
            cloud-synced backup folder.
          </p>

          <div className="space-y-3 text-xs text-[var(--text-secondary)] pt-1">
            <div className="flex items-center gap-2.5">
              <ShieldCheck
                className="h-4 w-4 text-[var(--status-success)] shrink-0"
                weight="duotone"
                aria-hidden="true"
              />
              <span>Bank account master key sealed to your OS user credential store</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Database
                className="h-4 w-4 text-[var(--focus-ring)] shrink-0"
                weight="duotone"
                aria-hidden="true"
              />
              <span>Start completely clean or load sample businesses on demand</span>
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--border-default)] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span className="text-[var(--text-muted)]">Created by</span>
            <a
              href={APP_AUTHOR_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--accent-primary)] hover:opacity-85 tracking-tight underline underline-offset-2"
            >
              {APP_AUTHOR} (@{APP_AUTHOR_GITHUB_HANDLE})
            </a>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-2xl">
          {step !== 'backup' && step !== 'welcome' && (
            <div className="mb-4 grid grid-cols-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setStep('account');
                  setRestoreError(null);
                }}
                aria-pressed={step === 'account'}
                className={`rounded-lg py-1.5 px-3 flex items-center justify-center gap-1.5 transition-colors ${
                  step === 'account'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Fresh Setup</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep('restore');
                  setErrorMsg(null);
                }}
                aria-pressed={step === 'restore'}
                className={`rounded-lg py-1.5 px-3 flex items-center justify-center gap-1.5 transition-colors ${
                  step === 'restore'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <ArrowCounterClockwise className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restore Backup</span>
              </button>
            </div>
          )}

          {step === 'welcome' ? (
            <div className="space-y-5">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Welcome to Lekhyra
                </span>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                  Set up a safe local workspace
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Start fresh or bring your existing business data, invoices, and recovery material
                  from another computer.
                </p>
              </div>

              <div className="grid gap-3">
                <button
                  type="button"
                  className="group flex items-start gap-3 rounded-2xl border border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)] p-4 text-left transition-colors hover:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  onClick={() => setStep('account')}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-pastel-sm">
                    <FilePlus className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-[var(--text-primary)]">
                      Start New Workspace
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-[var(--text-secondary)]">
                      Create an administrator, choose recovery safeguards, then make your business
                      and first invoice.
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  className="flex items-start gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent-primary-border)] hover:bg-[var(--bg-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  onClick={() => setStep('restore')}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--status-success-bg)] text-[var(--status-success)]">
                    <ArrowCounterClockwise className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-[var(--text-primary)]">
                      Restore Backup
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-[var(--text-secondary)]">
                      Verify a supported SQLite backup, restore existing users and businesses, and
                      import recovery material if needed.
                    </span>
                  </span>
                </button>
              </div>

              <Alert variant="warning" title="Recovery matters">
                A database backup and encryption recovery material serve different purposes. Keep
                both available if the workspace contains encrypted bank accounts.
              </Alert>
            </div>
          ) : step === 'restore' ? (
            <>
              <div className="flex items-center gap-2 mb-1">
                <ArrowCounterClockwise
                  className="h-5 w-5 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  Restore Existing Workspace
                </h2>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                Already have a Lekhyra backup from another PC or previous installation? Pick your{' '}
                <code className="font-mono">.db</code> snapshot to restore businesses, clients,
                invoices, and logins right away.
              </p>

              <form onSubmit={handleRestoreBackupSubmit} className="space-y-4">
                {restoreError && <Alert variant="danger">{restoreError}</Alert>}

                <div>
                  <Label htmlFor="restore-file-display">Backup File (.db / .sqlite)</Label>
                  <div className="flex gap-2">
                    <Input
                      id="restore-file-display"
                      readOnly
                      value={restoreFileLabel}
                      placeholder="Select backup .db file..."
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleChooseRestoreFile()}
                    >
                      <UploadSimple className="h-4 w-4" aria-hidden="true" />
                      <span>Browse</span>
                    </Button>
                  </div>
                  <input
                    ref={fileUploadRef}
                    type="file"
                    accept=".db,.sqlite"
                    className="hidden"
                    aria-label="Upload backup database file"
                    onChange={handleBrowserBackupFileChange}
                  />
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    If a matching <code className="font-mono">.key.bak</code> file sits beside the
                    backup, encrypted bank numbers are unlocked automatically.
                  </p>
                </div>

                <div>
                  <Label htmlFor="restore-recovery-code">
                    Recovery Code (Optional — if moving PCs without .key.bak)
                  </Label>
                  <Input
                    id="restore-recovery-code"
                    value={restoreRecoveryCode}
                    onChange={(e) => setRestoreRecoveryCode(e.target.value)}
                    placeholder="LEKHYRA-KEY-..."
                    className="font-mono text-xs"
                    autoComplete="off"
                  />
                </div>

                {requiresSetupCode && (
                  <div>
                    <Label htmlFor="restore-setup-code">One-Time Server Setup Code</Label>
                    <Input
                      id="restore-setup-code"
                      value={setupCode}
                      onChange={(e) => setSetupCode(e.target.value)}
                      placeholder="XXXX-XXXX-XXXX"
                      className="font-mono uppercase"
                      autoComplete="off"
                      required
                    />
                  </div>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={restoring}
                >
                  {restoring ? 'Restoring Workspace...' : 'Restore Backup & Continue to Sign In'}
                </Button>
              </form>
            </>
          ) : step === 'account' ? (
            <>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
                  <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
                    Initialize Administrator
                  </h2>
                </div>
                <span className="text-xs font-medium text-[var(--text-muted)]">Step 1 of 2</span>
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
                    aria-invalid={Boolean(fieldErrors.username)}
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (fieldErrors.username) setFieldErrors((p) => ({ ...p, username: '' }));
                    }}
                    minLength={2}
                    maxLength={50}
                    required
                  />
                  {fieldErrors.username && (
                    <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                      {fieldErrors.username}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="setup-fullname">Full Name</Label>
                  <Input
                    id="setup-fullname"
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: '' }));
                    }}
                    placeholder="e.g., Proprietor / Finance Lead"
                    required
                  />
                  {fieldErrors.fullName && (
                    <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                      {fieldErrors.fullName}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="setup-password">Password (min 10 characters)</Label>
                  <div className="relative">
                    <Input
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      aria-invalid={Boolean(fieldErrors.password)}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: '' }));
                      }}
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
                  {fieldErrors.password && (
                    <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                      {fieldErrors.password}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="setup-confirm">Confirm Password</Label>
                  <Input
                    id="setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (fieldErrors.confirmPassword) {
                        setFieldErrors((p) => ({ ...p, confirmPassword: '' }));
                      }
                    }}
                    minLength={10}
                    required
                  />
                  {fieldErrors.confirmPassword && (
                    <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                      {fieldErrors.confirmPassword}
                    </p>
                  )}
                </div>

                {requiresSetupCode && (
                  <div>
                    <Label htmlFor="setup-code">One-Time Server Setup Code</Label>
                    <Input
                      id="setup-code"
                      aria-invalid={Boolean(fieldErrors.setupCode)}
                      value={setupCode}
                      onChange={(e) => {
                        setSetupCode(e.target.value);
                        if (fieldErrors.setupCode) setFieldErrors((p) => ({ ...p, setupCode: '' }));
                      }}
                      placeholder="XXXX-XXXX-XXXX"
                      className="font-mono uppercase"
                      autoComplete="off"
                      required
                    />
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Printed in the Lekhyra server terminal on startup to authorize first-run
                      setup.
                    </p>
                    {fieldErrors.setupCode && (
                      <p className="text-xs text-[var(--status-danger)] mt-1" role="alert">
                        {fieldErrors.setupCode}
                      </p>
                    )}
                  </div>
                )}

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
                      Populates example Indian business profiles, clients, GST rates, and TDS
                      sections for evaluation in {APP_NAME}. Leave unchecked to begin with a blank
                      ledger.
                    </span>
                  </label>
                )}

                <div className="grid grid-cols-3 gap-2" aria-label="Onboarding progress">
                  {['Account', 'Recovery', 'First invoice'].map((label, index) => (
                    <div
                      key={label}
                      className={`rounded-lg border px-2 py-2 text-center text-[11px] ${
                        index < 1
                          ? 'border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                      }`}
                    >
                      {index + 1}. {label}
                    </div>
                  ))}
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 rounded border-[var(--border-strong)]"
                  />
                  <span>
                    I understand <strong className="text-[var(--text-primary)]">{APP_NAME}</strong>{' '}
                    is <strong>not an accredited tax application</strong> (not approved by GSTN,
                    CBIC, CBDT, or ICAI) and I will consult a{' '}
                    <strong>Chartered Accountant (CA)</strong> or qualified legal/tax authority for
                    statutory compliance. I accept the{' '}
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

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="w-full"
                  disabled={busy}
                >
                  {busy ? 'Creating Administrator...' : 'Continue to Backup Setup'}
                </Button>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <CheckCircle
                    className="h-5 w-5 text-[var(--status-success)]"
                    weight="duotone"
                    aria-hidden="true"
                  />
                  <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
                    Choose Backup Folder
                  </h2>
                </div>
                <span className="text-xs font-medium text-[var(--text-muted)]">Step 2 of 2</span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                Account <strong>@{createdUser?.username}</strong> is ready. Pick a folder (such as
                OneDrive or an external drive) so your invoices and ledgers stay backed up.
              </p>

              <div className="mb-4 grid grid-cols-3 gap-2" aria-label="Onboarding progress">
                {['Account', 'Recovery', 'First invoice'].map((label, index) => (
                  <div
                    key={label}
                    className={`rounded-lg border px-2 py-2 text-center text-[11px] ${
                      index < 2
                        ? 'border-[var(--accent-primary-border)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                    }`}
                  >
                    {index + 1}. {label}
                  </div>
                ))}
              </div>

              <form onSubmit={handleSaveBackupStep} className="space-y-4">
                {backupError && <Alert variant="danger">{backupError}</Alert>}

                <div>
                  <Label htmlFor="setup-backup-dir">Backup Folder Path</Label>
                  <div className="flex gap-2">
                    <Input
                      id="setup-backup-dir"
                      value={backupDirectory}
                      onChange={(e) => setBackupDirectory(e.target.value)}
                      placeholder="e.g. C:\Users\You\OneDrive\Lekhyra-Backups"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleBrowseFolder()}
                    >
                      <FolderOpen className="h-4 w-4" aria-hidden="true" />
                      <span>Browse</span>
                    </Button>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)] p-3 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoBackupEnabled}
                    onChange={(e) => setAutoBackupEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-[var(--border-strong)]"
                  />
                  <span>
                    <strong className="text-[var(--text-primary)] block">
                      Enable Automatic Daily Backups
                    </strong>
                    Creates hot SQLite snapshots automatically without interrupting your work.
                  </span>
                </label>

                <div className="rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/50 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <Key className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                      <span>Portable Recovery Key (Recommended)</span>
                    </div>
                    {recoveryKid && (
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        ID {recoveryKid}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Bank account details are locked to this Windows user account. Save your recovery
                    code or export a passphrase-wrapped{' '}
                    <code className="font-mono">.lekhyra-key</code> file in{' '}
                    <strong>Backup &amp; Data</strong> so you can recover on a new PC.
                  </p>
                  {recoveryCode ? (
                    <div className="space-y-2">
                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 font-mono text-xs break-all text-[var(--text-primary)] select-all">
                        {recoveryCode}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCopyRecoveryCode()}
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {copiedRecovery ? 'Copied Recovery Code' : 'Copy Recovery Code'}
                        </span>
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loadingRecoveryCode}
                      onClick={() => void handleRevealRecoveryCode()}
                    >
                      <Key className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {loadingRecoveryCode ? 'Generating...' : 'Reveal Printable Recovery Code'}
                      </span>
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    className="flex-1"
                    disabled={savingBackup}
                  >
                    {savingBackup ? 'Saving Folder...' : 'Save Backup & Enter Workspace'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={savingBackup}
                    onClick={() => {
                      if (!createdUser) return;
                      try {
                        window.localStorage.removeItem('lekhyra_setup_draft');
                      } catch {
                        // setup completion does not depend on storage cleanup
                      }
                      onComplete(createdUser);
                    }}
                  >
                    Skip for now
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
      <LegalModal
        open={Boolean(legalDoc)}
        initialDoc={legalDoc ?? 'disclaimer'}
        onOpenChange={(open) => {
          if (!open) setLegalDoc(null);
        }}
      />
      <DirectoryPickerDialog
        open={setupDirPickerOpen}
        mode="directory"
        title="Choose Auto-Backup Folder (e.g. OneDrive or External Drive)"
        initialPath={backupDirectory}
        onOpenChange={setSetupDirPickerOpen}
        onSelect={(chosen) => {
          setBackupDirectory(chosen);
          setBackupError(null);
        }}
      />
    </div>
  );
}
