/// <reference types="vite/client" />

export interface DesktopAppBridge {
  isElectron: boolean;
  platform: string;
  chooseDirectory: (title?: string) => Promise<string | null>;
  chooseBackupFile: () => Promise<string | null>;
  saveDatabaseDialog: (defaultName?: string) => Promise<string | null>;
  exportDatabaseToPath: (destPath: string, actorUsername: string) => Promise<string>;
  openPath: (targetPath: string) => Promise<string>;
}

declare global {
  interface Window {
    desktopApp?: DesktopAppBridge;
  }
}
