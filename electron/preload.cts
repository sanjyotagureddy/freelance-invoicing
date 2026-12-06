import { contextBridge, ipcRenderer } from 'electron';
import type { NativeUpdaterStateDTO } from '../shared/types.js';

const isAllowedAppOrigin =
  window.location.protocol === 'http:' && window.location.hostname === '127.0.0.1';

const apiSecret: string | null = isAllowedAppOrigin
  ? (ipcRenderer.sendSync('desktop:getApiSecret') as string | null)
  : null;

if (isAllowedAppOrigin && apiSecret) {
  const canSelfUpdate = Boolean(ipcRenderer.sendSync('desktop:canSelfUpdate'));
  contextBridge.exposeInMainWorld('desktopApp', {
    isElectron: true,
    platform: process.platform,
    apiSecret,
    canSelfUpdate,
    chooseDirectory: (title?: string): Promise<string | null> =>
      ipcRenderer.invoke('desktop:chooseDirectory', title),
    chooseBackupFile: (): Promise<string | null> => ipcRenderer.invoke('desktop:chooseBackupFile'),
    saveDatabaseDialog: (defaultName?: string): Promise<string | null> =>
      ipcRenderer.invoke('desktop:saveDatabaseDialog', defaultName),
    exportDatabaseToPath: (destPath: string, actorUsername: string): Promise<string> =>
      ipcRenderer.invoke('desktop:exportDatabaseToPath', destPath, actorUsername),
    openPath: (targetPath: string): Promise<string> =>
      ipcRenderer.invoke('desktop:openPath', targetPath),
    getUpdateState: (): Promise<NativeUpdaterStateDTO> =>
      ipcRenderer.invoke('desktop:getUpdateState'),
    checkForUpdates: (): Promise<NativeUpdaterStateDTO> =>
      ipcRenderer.invoke('desktop:checkForUpdates'),
    downloadUpdate: (): Promise<NativeUpdaterStateDTO> =>
      ipcRenderer.invoke('desktop:downloadUpdate'),
    installUpdate: (): Promise<void> => ipcRenderer.invoke('desktop:installUpdate'),
    onUpdateStateChange: (callback: (state: NativeUpdaterStateDTO) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, nextState: NativeUpdaterStateDTO) => {
        callback(nextState);
      };
      ipcRenderer.on('desktop:updateState', listener);
      return () => {
        ipcRenderer.removeListener('desktop:updateState', listener);
      };
    },
  });
}
