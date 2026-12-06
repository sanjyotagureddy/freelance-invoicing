/// <reference types="vite/client" />
import type { NativeUpdaterStateDTO } from '../shared/types';

export interface DesktopAppBridge {
  isElectron: boolean;
  platform: string;
  apiSecret?: string;
  canSelfUpdate?: boolean;
  chooseDirectory: (title?: string) => Promise<string | null>;
  chooseBackupFile: () => Promise<string | null>;
  exportDatabase: (authToken: string, defaultName?: string) => Promise<string | null>;
  openPath: (targetPath: string) => Promise<string>;
  getUpdateState?: () => Promise<NativeUpdaterStateDTO>;
  checkForUpdates?: () => Promise<NativeUpdaterStateDTO>;
  downloadUpdate?: () => Promise<NativeUpdaterStateDTO>;
  installUpdate?: () => Promise<void>;
  onUpdateStateChange?: (callback: (state: NativeUpdaterStateDTO) => void) => () => void;
}

declare global {
  const __APP_VERSION__: string | undefined;
  interface Window {
    desktopApp?: DesktopAppBridge;
  }
}
