import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from 'electron';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDataPaths, openDatabase } from '../server/db/database.js';
import { seedDemoDataIfEmpty } from '../server/db/seedDemo.js';
import { createApp } from '../server/index.js';
import {
  ensureAutoBackupIfDue,
  exportDatabaseSnapshot,
  type DbContext,
} from '../server/services/backupService.js';
import { registerMasterKeyProtector } from '../server/utils/crypto.js';
import { registerDesktopUpdater } from './updater.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let server: http.Server | null = null;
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
  try {
    return new URL(senderFrame.url).origin === appBaseUrl;
  } catch {
    return false;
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
  appBaseUrl = `http://127.0.0.1:${addr.port}`;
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

  ipcMain.handle('desktop:chooseDirectory', async (_event, title?: string) => {
    const opts: Electron.OpenDialogOptions = {
      title: title || 'Choose Backup Folder (e.g. OneDrive, External Drive, or Local Folder)',
      properties: ['openDirectory', 'createDirectory'],
    };
    const res = mainWindow
      ? await dialog.showOpenDialog(mainWindow, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('desktop:chooseBackupFile', async () => {
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Lekhyra SQLite Backup File',
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite'] }],
      properties: ['openFile'],
    };
    const res = mainWindow
      ? await dialog.showOpenDialog(mainWindow, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('desktop:saveDatabaseDialog', async (_event, defaultName?: string) => {
    const opts: Electron.SaveDialogOptions = {
      title: 'Export SQLite Database Snapshot',
      defaultPath: defaultName || `lekhyra-backup-${new Date().toISOString().slice(0, 10)}.db`,
      filters: [{ name: 'SQLite Database', extensions: ['db'] }],
    };
    const res = mainWindow
      ? await dialog.showSaveDialog(mainWindow, opts)
      : await dialog.showSaveDialog(opts);
    if (res.canceled || !res.filePath) return null;
    return res.filePath;
  });

  ipcMain.handle(
    'desktop:exportDatabaseToPath',
    async (_event, destPath: string, actorUsername: string) => {
      if (!dbCtx) throw new Error('Database is not initialized.');
      return exportDatabaseSnapshot(dbCtx, destPath, actorUsername || 'admin');
    }
  );

  ipcMain.handle('desktop:openPath', async (_event, targetPath: string) => {
    return shell.openPath(targetPath);
  });

  registerDesktopUpdater({
    app,
    ipcMain,
    getMainWindow: () => mainWindow,
    isAllowedSender: isAllowedAppSender,
  });
}

function createMainWindow(port: number): void {
  const baseUrl = `http://127.0.0.1:${port}`;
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

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:') || url.startsWith(baseUrl)) {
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
    if (url.startsWith('https://github.com/sanjyotagureddy')) {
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
  if (dbCtx) {
    try {
      dbCtx.db.close();
    } catch {
      // ignore if already closed
    }
    dbCtx = null;
  }
});
