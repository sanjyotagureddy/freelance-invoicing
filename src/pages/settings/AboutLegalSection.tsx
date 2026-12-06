import React, { useState } from 'react';
import { ArrowsClockwise, DownloadSimple, RocketLaunch, SealCheck } from '@phosphor-icons/react';
import { SealVerifierDialog } from '../../components/SealVerifierDialog';
import type { LegalDocId } from '../../../shared/legal';
import {
  APP_AUTHOR,
  APP_AUTHOR_GITHUB_HANDLE,
  APP_AUTHOR_GITHUB_URL,
  APP_NAME,
  APP_TAGLINE,
} from '../../../shared/types';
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
import { formatTransferBytes, useAppUpdater } from '../../lib/useAppUpdater';

export const AboutLegalSection: React.FC<{
  onOpenLegalDoc: (doc: LegalDocId) => void;
}> = ({ onOpenLegalDoc }) => {
  const {
    canSelfUpdate,
    checking,
    nativeState,
    webResult,
    currentVersion,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  } = useAppUpdater();
  const [verifySealOpen, setVerifySealOpen] = useState(false);

  return (
    <div className="space-y-4 max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>About {APP_NAME}</CardTitle>
          <CardDescription>{APP_TAGLINE}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img src="/logo.png" alt={APP_NAME} className="h-12 w-12 rounded-xl shadow-sm" />
              <div>
                <div className="text-base font-bold text-[var(--text-primary)]">
                  {APP_NAME}{' '}
                  <span className="text-xs font-normal text-[var(--text-secondary)]">
                    v{currentVersion}
                  </span>
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Offline SQLite · AES-256-GCM Bank Encryption
                </div>
              </div>
            </div>
            <div className="text-xs text-[var(--text-secondary)] sm:text-right space-y-0.5">
              <div>
                Created by <strong className="text-[var(--text-primary)]">{APP_AUTHOR}</strong>
              </div>
              <div>
                <a
                  href={APP_AUTHOR_GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent-primary)] hover:underline underline-offset-2 font-medium"
                >
                  github.com/{APP_AUTHOR_GITHUB_HANDLE}
                </a>
              </div>
            </div>
          </div>

          <Alert variant="warning" title="Non-Accredited Tax & Invoicing Software">
            <strong>{APP_NAME} is NOT an accredited or government-certified tax application</strong>{' '}
            (not approved by GSTN, CBIC, CBDT, TRACES, or ICAI). Invoice calculations, GST splits,
            and TDS figures are for internal bookkeeping only — always consult a practicing{' '}
            <strong>Chartered Accountant (CA)</strong> or qualified legal/tax authority before
            statutory reliance or return filing.
          </Alert>

          <div className="space-y-2 pt-2 border-t border-[var(--border-default)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  App Updates (GitHub Releases)
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Checks only when you click — Lekhyra makes zero automatic background calls
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canSelfUpdate && nativeState?.phase === 'available' && (
                  <Button size="sm" onClick={() => void downloadUpdate()}>
                    <DownloadSimple className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download &amp; Install Update</span>
                  </Button>
                )}
                {canSelfUpdate && nativeState?.phase === 'downloaded' && (
                  <Button size="sm" onClick={() => void installUpdate()}>
                    <RocketLaunch className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Restart &amp; Install v{nativeState.latestVersion || 'Update'}</span>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={checking || nativeState?.phase === 'downloading'}
                  onClick={() => void checkForUpdates()}
                >
                  <ArrowsClockwise
                    className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{checking ? 'Checking...' : 'Check for Updates'}</span>
                </Button>
              </div>
            </div>

            {nativeState?.isPortable && (
              <p className="text-xs text-[var(--text-secondary)]">
                Running portable build — automatic in-place updates are only supported by the
                installed Setup version.
              </p>
            )}

            {canSelfUpdate && nativeState && nativeState.phase !== 'idle' && (
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge
                    variant={
                      nativeState.phase === 'available' || nativeState.phase === 'downloading'
                        ? 'amber'
                        : nativeState.phase === 'downloaded' || nativeState.phase === 'up_to_date'
                          ? 'success'
                          : nativeState.phase === 'checking'
                            ? 'info'
                            : 'neutral'
                    }
                  >
                    {nativeState.phase === 'available'
                      ? `Update Available: v${nativeState.latestVersion}`
                      : nativeState.phase === 'downloading'
                        ? `Downloading: ${nativeState.progressPercent ?? 0}%`
                        : nativeState.phase === 'downloaded'
                          ? `Ready to Install: v${nativeState.latestVersion}`
                          : nativeState.phase === 'up_to_date'
                            ? `Up to Date (v${nativeState.currentVersion})`
                            : nativeState.phase === 'checking'
                              ? 'Checking Releases...'
                              : 'Update Notice'}
                  </Badge>
                  <a
                    href={nativeState.releaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                  >
                    Releases Page
                  </a>
                </div>

                {nativeState.phase === 'downloading' && (
                  <div className="space-y-1">
                    <div
                      role="progressbar"
                      aria-label="Update download progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={nativeState.progressPercent ?? 0}
                      className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-default)]"
                    >
                      <div
                        className="h-full bg-[var(--accent-primary)] transition-[width] duration-200"
                        style={{ width: `${nativeState.progressPercent ?? 0}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-[var(--text-secondary)] tabular-nums">
                      <span>
                        {formatTransferBytes(nativeState.transferredBytes)} /{' '}
                        {formatTransferBytes(nativeState.totalBytes)}
                      </span>
                      <span>
                        {nativeState.bytesPerSecond
                          ? `${formatTransferBytes(nativeState.bytesPerSecond)}/s`
                          : ''}
                      </span>
                    </div>
                  </div>
                )}

                <p className="text-[var(--text-secondary)]">{nativeState.message}</p>
                {nativeState.releaseNotes && (
                  <p className="text-xs text-[var(--text-muted)] whitespace-pre-wrap border-t border-[var(--border-default)] pt-1.5">
                    {nativeState.releaseNotes}
                  </p>
                )}
              </div>
            )}

            {!canSelfUpdate && webResult && (
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge
                    variant={
                      webResult.status === 'update_available'
                        ? 'amber'
                        : webResult.status === 'up_to_date'
                          ? 'success'
                          : webResult.status === 'no_releases_yet'
                            ? 'info'
                            : 'neutral'
                    }
                  >
                    {webResult.status === 'update_available'
                      ? `Update Available: v${webResult.latestVersion}`
                      : webResult.status === 'up_to_date'
                        ? `Up to Date (v${webResult.currentVersion})`
                        : webResult.status === 'no_releases_yet'
                          ? `v${webResult.currentVersion} · No Releases Yet`
                          : webResult.status === 'offline'
                            ? 'Offline / Feed Unreachable'
                            : 'Check Failed'}
                  </Badge>
                  <div className="flex items-center gap-2">
                    {webResult.downloadUrl && (
                      <a
                        href={webResult.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[var(--accent-primary)] hover:underline underline-offset-2"
                      >
                        Download Release &rarr;
                      </a>
                    )}
                    <a
                      href={webResult.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                    >
                      Releases Page
                    </a>
                  </div>
                </div>
                <p className="text-[var(--text-secondary)]">{webResult.message}</p>
                {webResult.releaseNotes && (
                  <p className="text-xs text-[var(--text-muted)] whitespace-pre-wrap border-t border-[var(--border-default)] pt-1.5">
                    {webResult.releaseNotes}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Legal, Compliance &amp; License Documents
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => onOpenLegalDoc('disclaimer')}>
                Non-Accreditation &amp; CA Notice
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenLegalDoc('terms')}>
                Terms &amp; Conditions
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenLegalDoc('privacy')}>
                Privacy &amp; Local Data
              </Button>
              <Button size="sm" variant="outline" onClick={() => onOpenLegalDoc('licenses')}>
                AGPL-3.0, Commercial &amp; Third-Party Licenses
              </Button>
              <Button size="sm" variant="outline" onClick={() => setVerifySealOpen(true)}>
                <SealCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Verify Invoice Seal (.pdf / .json)</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      <SealVerifierDialog open={verifySealOpen} onOpenChange={setVerifySealOpen} />
    </div>
  );
};
