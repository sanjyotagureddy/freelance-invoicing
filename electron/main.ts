import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from 'electron';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDataPaths, openDatabase } from '../server/db/database.js';
import { seedDemoDataIfEmpty } from '../server/db/seedDemo.js';
import { createApp } from '../server/index.js';
import { getSessionUser } from '../server/services/authService.js';
import {
  ensureAutoBackupIfDue,
  exportDatabaseSnapshot,
  registerApprovedBackupDirectory,
  registerApprovedBackupFile,
  type DbContext,
} from '../server/services/backupService.js';
import { getAppSettings } from '../server/services/settingsService.js';
import { ensureAllowedBackupDirExists } from '../server/utils/openTargetSecurity.js';
import { registerMasterKeyProtector } from '../server/utils/crypto.js';
import {
  isAllowedAppNavigationUrl,
  isAllowedExternalGitHubUrl,
  isAllowedSenderOrigin,
  validateSafeOpenTarget,
} from './security.js';
import { registerDesktopUpdater } from './updater.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let server: http.Server | null = null;
let v6Server: http.Server | null = null;
let dbCtx: DbContext | null = null;
let appApiSecret: string | null = null;
let appBaseUrl: string | null = null;

function isAllowedAppSender(
  sender: Electron.WebContents,
  senderFrame: Electron.WebFrameMain | null
): boolean {
  if (!mainWindow || sender !== mainWindow.webContents || !appBaseUrl || !senderFrame) {
    return false;
  }
  return isAllowedSenderOrigin(senderFrame.url, appBaseUrl);
}

function assertAllowedInvoke(event: Electron.IpcMainInvokeEvent): void {
  if (!isAllowedAppSender(event.sender, event.senderFrame)) {
    throw new Error('Unauthorized IPC sender.');
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function startLocalServer(): Promise<number> {
  process.env.LEKHYRA_APP_VERSION = app.getVersion();
  process.env.LEKHYRA_PACKAGED = app.isPackaged ? '1' : '0';
  const userDataDir = path.join(app.getPath('userData'), 'data');
  process.env.DATA_DIR = userDataDir;

  registerMasterKeyProtector({
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptHex: (hexKey) => safeStorage.encryptString(hexKey),
    decryptBuffer: (buf) => safeStorage.decryptString(buf),
  });

  const paths = getDataPaths();
  const db = openDatabase(paths.databasePath);
  if (process.env.SEED_DEMO === '1') {
    seedDemoDataIfEmpty(db);
  }

  dbCtx = { db, paths };

  const distDir = path.resolve(__dirname, '../../dist');
  appApiSecret = crypto.randomBytes(32).toString('hex');
  const expressApp = createApp(dbCtx, {
    customDistDir: distDir,
    mode: 'electron',
    apiSecret: appApiSecret,
  });
  server = http.createServer(expressApp);

  await new Promise<void>((resolve) => {
    server!.listen(0, '127.0.0.1', resolve);
  });

  const addr = server.address() as { port: number };
  // Also listen on IPv6 ::1 on the same port so http://localhost:<port> connects cleanly on both stacks
  await new Promise<void>((resolve) => {
    try {
      const candidate = http.createServer(expressApp);
      candidate.once('error', () => {
        v6Server = null;
        resolve();
      });
      candidate.listen(addr.port, '::1', () => {
        v6Server = candidate;
        resolve();
      });
    } catch {
      v6Server = null;
      resolve();
    }
  });

  appBaseUrl = `http://localhost:${addr.port}`;
  return addr.port;
}

function registerIpcHandlers(): void {
  ipcMain.on('desktop:getApiSecret', (event) => {
    if (!appApiSecret || !isAllowedAppSender(event.sender, event.senderFrame)) {
      event.returnValue = null;
      return;
    }
    event.returnValue = appApiSecret;
  });

  ipcMain.handle('desktop:chooseDirectory', async (event, title?: string) => {
    assertAllowedInvoke(event);
    const opts: Electron.OpenDialogOptions = {
      title: title || 'Choose Backup Folder (e.g. OneDrive, External Drive, or Local Folder)',
      properties: ['openDirectory', 'createDirectory'],
    };
    const res = mainWindow
      ? await dialog.showOpenDialog(mainWindow, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    registerApprovedBackupDirectory(res.filePaths[0]);
    return res.filePaths[0];
  });

  ipcMain.handle('desktop:chooseBackupFile', async (event) => {
    assertAllowedInvoke(event);
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Lekhyra SQLite Backup File',
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }],
      properties: ['openFile'],
    };
    const res = mainWindow
      ? await dialog.showOpenDialog(mainWindow, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    registerApprovedBackupFile(res.filePaths[0]);
    return res.filePaths[0];
  });

  ipcMain.handle(
    'desktop:exportDatabase',
    async (event, authToken: string, defaultName?: string) => {
      assertAllowedInvoke(event);
      if (!dbCtx) throw new Error('Database is not initialized.');
      if (typeof authToken !== 'string' || !authToken.trim()) {
        throw new Error('Authentication required to export database.');
      }
      const sessionUser = getSessionUser(dbCtx.db, authToken.trim());
      if (!sessionUser) {
        throw new Error('Session expired or invalid.');
      }
      if (sessionUser.role !== 'admin') {
        throw new Error('Administrator role is required to export full database backups.');
      }

      const safeDefaultName = path.basename(
        (defaultName && defaultName.trim()) ||
          `lekhyra-backup-${new Date().toISOString().slice(0, 10)}.db`
      );
      const opts: Electron.SaveDialogOptions = {
        title: 'Export SQLite Database Snapshot',
        defaultPath: safeDefaultName.endsWith('.db') ? safeDefaultName : `${safeDefaultName}.db`,
        filters: [{ name: 'SQLite Database', extensions: ['db'] }],
      };
      const res = mainWindow
        ? await dialog.showSaveDialog(mainWindow, opts)
        : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return null;

      return exportDatabaseSnapshot(dbCtx, res.filePath, sessionUser.username);
    }
  );

  ipcMain.handle('desktop:openPath', async (event, targetPath: string) => {
    assertAllowedInvoke(event);
    if (!dbCtx) return 'Database workspace is not initialized.';
    const settings = getAppSettings(dbCtx.db, dbCtx.paths);
    try {
      ensureAllowedBackupDirExists(targetPath, [dbCtx.paths.backupsDir, settings.backupDirectory]);
    } catch (err: any) {
      return err?.message || 'Unable to create backup directory.';
    }
    const allowedRoots = [dbCtx.paths.dataDir, dbCtx.paths.backupsDir, settings.backupDirectory];
    const check = validateSafeOpenTarget(targetPath, allowedRoots);
    if (!check.ok) {
      return check.reason;
    }
    if (check.useShowInFolder) {
      shell.showItemInFolder(check.resolvedPath);
      return '';
    }
    return shell.openPath(check.resolvedPath);
  });

  registerDesktopUpdater({
    app,
    ipcMain,
    getMainWindow: () => mainWindow,
    isAllowedSender: isAllowedAppSender,
  });
}

function createMainWindow(port: number): void {
  const baseUrl = `http://localhost:${port}`;
  const iconPath = path.resolve(__dirname, '../../dist/logo.png');

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: 'Lekhyra',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  // Deny all browser/device permission requests and checks by default
  mainWindow.webContents.session.setPermissionRequestHandler(
    (_webContents, _permission, callback) => {
      callback(false);
    }
  );
  mainWindow.webContents.session.setPermissionCheckHandler(() => false);

  // Prevent navigation or redirects away from the local application origin
  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isAllowedAppNavigationUrl(navigationUrl, baseUrl)) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.on('will-redirect', (event, redirectUrl) => {
    if (!isAllowedAppNavigationUrl(redirectUrl, baseUrl)) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAppNavigationUrl(url, baseUrl)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 980,
          height: 780,
          title: 'Document Preview',
          icon: iconPath,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (isAllowedExternalGitHubUrl(url)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const defaultPath = path.join(app.getPath('downloads'), item.getFilename());
    item.setSaveDialogOptions({
      title: 'Save Exported File',
      defaultPath,
    });
  });

  mainWindow.loadURL(baseUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  try {
    registerIpcHandlers();
    const port = await startLocalServer();
    createMainWindow(port);
  } catch (err: any) {
    dialog.showErrorBox(
      'Startup Error',
      `Failed to initialize Lekhyra:\n${err?.stack || err?.message || String(err)}`
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  if (dbCtx) {
    try {
      ensureAutoBackupIfDue(dbCtx, 'system-auto', 'close');
    } catch {
      // ignore close-backup failure so app still quits cleanly
    }
  }
  if (server) {
    server.close();
    server = null;
  }
  if (v6Server) {
    v6Server.close();
    v6Server = null;
  }
  if (dbCtx) {
    try {
      dbCtx.db.close();
    } catch {
      // ignore if already closed
    }
    dbCtx = null;
  }
});
