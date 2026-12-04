import { app, BrowserWindow, dialog, Menu } from 'electron';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../server/db/database.js';
import { seedDemoDataIfEmpty } from '../server/db/seedDemo.js';
import { createApp } from '../server/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let server: http.Server | null = null;
let db: DatabaseSync | null = null;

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
  // Store SQLite database and local AES encryption key in user-writable app data folder
  const userDataDir = path.join(app.getPath('userData'), 'data');
  process.env.DATA_DIR = userDataDir;

  db = openDatabase();
  seedDemoDataIfEmpty(db);

  const distDir = path.resolve(__dirname, '../../dist');
  const expressApp = createApp(db, distDir);
  server = http.createServer(expressApp);

  await new Promise<void>((resolve) => {
    server!.listen(0, '127.0.0.1', resolve);
  });

  const addr = server.address() as { port: number };
  return addr.port;
}

function createMainWindow(port: number): void {
  const baseUrl = `http://127.0.0.1:${port}`;
  const iconPath = path.resolve(__dirname, '../../dist/logo.png');

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: 'BharatLedger Invoicing',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  // Handle PDF preview windows cleanly for local API URLs
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(baseUrl)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 960,
          height: 760,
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
    const port = await startLocalServer();
    createMainWindow(port);
  } catch (err: any) {
    dialog.showErrorBox(
      'Startup Error',
      `Failed to initialize BharatLedger Invoicing:\n${err?.stack || err?.message || String(err)}`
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
  if (server) {
    server.close();
    server = null;
  }
  if (db) {
    try {
      db.close();
    } catch {
      // ignore if already closed
    }
    db = null;
  }
});
