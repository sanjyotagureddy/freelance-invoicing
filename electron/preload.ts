import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktopApp', {
  isElectron: true,
  platform: process.platform,
  chooseDirectory: (title?: string): Promise<string | null> =>
    ipcRenderer.invoke('desktop:chooseDirectory', title),
  chooseBackupFile: (): Promise<string | null> =>
    ipcRenderer.invoke('desktop:chooseBackupFile'),
  saveDatabaseDialog: (defaultName?: string): Promise<string | null> =>
    ipcRenderer.invoke('desktop:saveDatabaseDialog', defaultName),
  exportDatabaseToPath: (destPath: string, actorUsername: string): Promise<string> =>
    ipcRenderer.invoke('desktop:exportDatabaseToPath', destPath, actorUsername),
  openPath: (targetPath: string): Promise<string> =>
    ipcRenderer.invoke('desktop:openPath', targetPath),
});
