import { useCallback, useEffect, useState } from 'react';
import type { NativeUpdaterStateDTO, UpdateCheckResultDTO } from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from './toast';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.1';

const UPDATE_STORAGE_KEY = 'lekhyra_update_available';

export function formatTransferBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function toBannerDto(state: NativeUpdaterStateDTO): UpdateCheckResultDTO | null {
  if (
    state.phase !== 'available' &&
    state.phase !== 'downloading' &&
    state.phase !== 'downloaded'
  ) {
    return null;
  }
  return {
    currentVersion: state.currentVersion,
    latestVersion: state.latestVersion,
    status: 'update_available',
    message: state.message,
    releaseUrl: state.releaseUrl,
    downloadUrl: null,
    releaseName: state.releaseName,
    releaseNotes: state.releaseNotes,
    publishedAt: null,
    checkedAt: state.checkedAt || new Date().toISOString(),
  };
}

function syncBannerStorage(dto: UpdateCheckResultDTO | null): void {
  try {
    if (dto && dto.status === 'update_available') {
      window.localStorage.setItem(UPDATE_STORAGE_KEY, JSON.stringify(dto));
    } else {
      window.localStorage.removeItem(UPDATE_STORAGE_KEY);
    }
    window.dispatchEvent(
      new CustomEvent('lekhyra-update-result', {
        detail: dto && dto.status === 'update_available' ? dto : null,
      })
    );
  } catch {
    // Ignore storage unavailability
  }
}

export function useAppUpdater() {
  const { notify } = useToast();
  const canSelfUpdate = Boolean(window.desktopApp?.canSelfUpdate);
  const [checking, setChecking] = useState(false);
  const [nativeState, setNativeState] = useState<NativeUpdaterStateDTO | null>(null);
  const [webResult, setWebResult] = useState<UpdateCheckResultDTO | null>(null);

  useEffect(() => {
    const bridge = window.desktopApp;
    if (!bridge?.getUpdateState || !bridge.onUpdateStateChange) {
      return;
    }

    let active = true;
    void bridge
      .getUpdateState()
      .then((initial) => {
        if (!active) return;
        setNativeState(initial);
        const banner = toBannerDto(initial);
        if (banner) {
          syncBannerStorage(banner);
        }
      })
      .catch(() => {
        // Ignore if bridge unavailable in non-Electron context
      });

    const unsubscribe = bridge.onUpdateStateChange((nextState) => {
      if (!active) return;
      setNativeState(nextState);
      if (nextState.phase !== 'checking') {
        setChecking(false);
      }
      if (
        nextState.phase === 'available' ||
        nextState.phase === 'downloading' ||
        nextState.phase === 'downloaded'
      ) {
        syncBannerStorage(toBannerDto(nextState));
      } else if (nextState.phase === 'up_to_date') {
        syncBannerStorage(null);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const checkForUpdates = useCallback(async () => {
    setChecking(true);
    try {
      if (canSelfUpdate && window.desktopApp?.checkForUpdates) {
        const nextState = await window.desktopApp.checkForUpdates();
        setNativeState(nextState);
        if (nextState.phase === 'available' || nextState.phase === 'downloaded') {
          syncBannerStorage(toBannerDto(nextState));
        } else if (nextState.phase === 'up_to_date') {
          syncBannerStorage(null);
        }
        return;
      }

      const res = await apiRequest<{ update: UpdateCheckResultDTO }>('/updates/check');
      setWebResult(res.update);
      syncBannerStorage(res.update.status === 'update_available' ? res.update : null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to check releases.';
      notify({
        type: 'error',
        title: 'Update Check Failed',
        description: message,
      });
    } finally {
      setChecking(false);
    }
  }, [canSelfUpdate, notify]);

  const downloadUpdate = useCallback(async () => {
    if (!canSelfUpdate || !window.desktopApp?.downloadUpdate) return;
    try {
      const nextState = await window.desktopApp.downloadUpdate();
      setNativeState(nextState);
      if (nextState.phase === 'error') {
        notify({
          type: 'error',
          title: 'Update Download Failed',
          description: nextState.message,
        });
      }
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Update Download Failed',
        description: err instanceof Error ? err.message : 'Could not download update.',
      });
    }
  }, [canSelfUpdate, notify]);

  const installUpdate = useCallback(async () => {
    if (!canSelfUpdate || !window.desktopApp?.installUpdate) return;
    try {
      await window.desktopApp.installUpdate();
    } catch (err: unknown) {
      notify({
        type: 'error',
        title: 'Restart & Install Failed',
        description: err instanceof Error ? err.message : 'Could not launch updater.',
      });
    }
  }, [canSelfUpdate, notify]);

  const currentVersion = nativeState?.currentVersion || webResult?.currentVersion || APP_VERSION;

  return {
    canSelfUpdate,
    checking: checking || nativeState?.phase === 'checking',
    nativeState,
    webResult,
    currentVersion,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  };
}
