import type { BrowserWindow, IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import updaterPkg, { type ProgressInfo, type UpdateInfo } from 'electron-updater';
import { APP_RELEASES_URL, type NativeUpdaterStateDTO } from '../shared/types.js';
import {
  formatUpdaterError,
  getGitHubReleaseUrl,
  normalizeReleaseNotes,
} from '../shared/updateUtils.js';

const { autoUpdater } = updaterPkg;

export interface DesktopUpdaterHost {
  app: Electron.App;
  ipcMain: IpcMain;
  getMainWindow: () => BrowserWindow | null;
  isAllowedSender: (
    sender: Electron.WebContents,
    senderFrame: Electron.WebFrameMain | null
  ) => boolean;
}

export function registerDesktopUpdater(host: DesktopUpdaterHost): {
  canSelfUpdate: () => boolean;
  getState: () => NativeUpdaterStateDTO;
} {
  const { app, ipcMain, getMainWindow, isAllowedSender } = host;
  const isPortable = Boolean(
    process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE
  );
  const canSelfUpdate = (): boolean => app.isPackaged && !isPortable;
  let installAfterDownload = false;

  let state: NativeUpdaterStateDTO = {
    supported: canSelfUpdate(),
    isPortable,
    phase: canSelfUpdate() ? 'idle' : 'unsupported',
    currentVersion: app.getVersion(),
    latestVersion: null,
    releaseName: null,
    releaseNotes: null,
    progressPercent: null,
    bytesPerSecond: null,
    transferredBytes: null,
    totalBytes: null,
    message: !app.isPackaged
      ? 'In-app self-update is available in the installed desktop app.'
      : isPortable
        ? 'Portable builds cannot update in-place. Download the Setup installer from Releases to enable automatic updates.'
        : 'Ready to check for updates.',
    releaseUrl: APP_RELEASES_URL,
    checkedAt: null,
  };

  const emitState = (patch: Partial<NativeUpdaterStateDTO>): NativeUpdaterStateDTO => {
    state = { ...state, ...patch };
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('desktop:updateState', state);
    }
    return state;
  };

  const assertAllowedInvoke = (event: IpcMainInvokeEvent): void => {
    if (!isAllowedSender(event.sender, event.senderFrame)) {
      throw new Error('Unauthorized IPC sender.');
    }
  };

  const assertAllowedSync = (event: IpcMainEvent): boolean => {
    return isAllowedSender(event.sender, event.senderFrame);
  };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => {
    emitState({
      phase: 'checking',
      progressPercent: null,
      bytesPerSecond: null,
      transferredBytes: null,
      totalBytes: null,
      message: 'Checking GitHub Releases for updates...',
      checkedAt: new Date().toISOString(),
    });
  });

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    const version = String(info.version || '').replace(/^v/i, '');
    emitState({
      phase: 'available',
      latestVersion: version || null,
      releaseName: info.releaseName || (version ? `v${version}` : null),
      releaseNotes: normalizeReleaseNotes(info.releaseNotes),
      progressPercent: null,
      bytesPerSecond: null,
      transferredBytes: null,
      totalBytes: null,
      message: `Version v${version} is available (currently running v${app.getVersion()}).`,
      releaseUrl: getGitHubReleaseUrl(version),
      checkedAt: new Date().toISOString(),
    });
  });

  autoUpdater.on('update-not-available', (info: UpdateInfo) => {
    const version = String(info.version || app.getVersion()).replace(/^v/i, '');
    emitState({
      phase: 'up_to_date',
      latestVersion: version || app.getVersion(),
      releaseName: info.releaseName || `v${version}`,
      releaseNotes: normalizeReleaseNotes(info.releaseNotes),
      progressPercent: null,
      bytesPerSecond: null,
      transferredBytes: null,
      totalBytes: null,
      message: `Lekhyra v${app.getVersion()} is up to date.`,
      releaseUrl: getGitHubReleaseUrl(version),
      checkedAt: new Date().toISOString(),
    });
  });

  autoUpdater.on('download-progress', (progress: ProgressInfo) => {
    const pct = Math.max(0, Math.min(100, Math.round(progress.percent || 0)));
    emitState({
      phase: 'downloading',
      progressPercent: pct,
      bytesPerSecond: Math.round(progress.bytesPerSecond || 0),
      transferredBytes: progress.transferred || 0,
      totalBytes: progress.total || 0,
      message: `Downloading v${state.latestVersion || 'update'} (${pct}%)...`,
    });
  });

  autoUpdater.on('update-downloaded', (event) => {
    const version = String(event.version || state.latestVersion || '').replace(/^v/i, '');
    const shouldAutoInstall = installAfterDownload;
    installAfterDownload = false;
    emitState({
      phase: 'downloaded',
      latestVersion: version || state.latestVersion,
      releaseName: event.releaseName || state.releaseName,
      releaseNotes: normalizeReleaseNotes(event.releaseNotes) ?? state.releaseNotes,
      progressPercent: 100,
      bytesPerSecond: null,
      message: shouldAutoInstall
        ? `Lekhyra v${version || 'update'} verified. Restarting to apply update...`
        : `Lekhyra v${version || 'update'} is downloaded and ready. Restart to install.`,
      releaseUrl: getGitHubReleaseUrl(version || state.latestVersion),
    });
    if (shouldAutoInstall && canSelfUpdate()) {
      setTimeout(() => {
        autoUpdater.quitAndInstall(true, true);
      }, 600);
    }
  });

  autoUpdater.on('error', (err) => {
    installAfterDownload = false;
    emitState({
      phase: 'error',
      progressPercent: null,
      bytesPerSecond: null,
      message: formatUpdaterError(err),
    });
  });

  ipcMain.on('desktop:canSelfUpdate', (event) => {
    if (!assertAllowedSync(event)) {
      event.returnValue = false;
      return;
    }
    event.returnValue = canSelfUpdate();
  });

  ipcMain.handle('desktop:getUpdateState', async (event) => {
    assertAllowedInvoke(event);
    return state;
  });

  ipcMain.handle('desktop:checkForUpdates', async (event) => {
    assertAllowedInvoke(event);
    if (!canSelfUpdate()) {
      return state;
    }
    if (state.phase === 'downloading' || state.phase === 'downloaded') {
      return state;
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      emitState({
        phase: 'error',
        progressPercent: null,
        bytesPerSecond: null,
        message: formatUpdaterError(err),
      });
    }
    return state;
  });

  ipcMain.handle('desktop:downloadUpdate', async (event) => {
    assertAllowedInvoke(event);
    if (!canSelfUpdate()) {
      return state;
    }
    if (state.phase === 'downloaded' || state.phase === 'downloading') {
      return state;
    }
    try {
      if (state.phase !== 'available') {
        await autoUpdater.checkForUpdates();
      }
      if (state.phase === 'available') {
        installAfterDownload = true;
        emitState({
          phase: 'downloading',
          progressPercent: 0,
          message: `Downloading update differential for v${state.latestVersion || 'update'}...`,
        });
        await autoUpdater.downloadUpdate();
      }
    } catch (err) {
      installAfterDownload = false;
      emitState({
        phase: 'error',
        progressPercent: null,
        bytesPerSecond: null,
        message: formatUpdaterError(err),
      });
    }
    return state;
  });

  ipcMain.handle('desktop:installUpdate', async (event) => {
    assertAllowedInvoke(event);
    if (!canSelfUpdate() || state.phase !== 'downloaded') {
      return;
    }
    // Silent NSIS install + auto-relaunch into the updated application
    setImmediate(() => {
      autoUpdater.quitAndInstall(true, true);
    });
  });

  return {
    canSelfUpdate,
    getState: () => state,
  };
}
