import { apiRequest } from '../api';
import type { ToastInput } from './toast';

type NotifyFn = (toast: ToastInput) => void;

/**
 * Opens an allowed folder or reveals a file in the local OS explorer across both
 * Electron desktop mode and local browser mode.
 */
export async function openBackupLocation(targetPath: string, notify: NotifyFn): Promise<void> {
  if (window.desktopApp) {
    try {
      const errMsg = await window.desktopApp.openPath(targetPath);
      if (errMsg) {
        notify({ type: 'error', title: 'Unable to Open Folder', description: errMsg });
      }
    } catch (err: any) {
      notify({
        type: 'error',
        title: 'Unable to Open Folder',
        description: err?.message || `Could not open ${targetPath}`,
      });
    }
    return;
  }

  try {
    await apiRequest('/backups/open-path', {
      method: 'POST',
      body: JSON.stringify({ targetPath }),
    });
  } catch (err: any) {
    notify({
      type: 'error',
      title: 'Unable to Open Folder',
      description: err?.message || `Could not open ${targetPath}`,
    });
  }
}
