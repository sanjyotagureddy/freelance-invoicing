import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FsBrowseResponseDTO, FsEntryDTO, FsQuickLocationDTO } from '../../shared/types.js';
import { badRequest, conflict, forbidden } from '../utils/errors.js';
import {
  ensureAllowedBackupDirExists,
  validateSafeOpenTarget,
} from '../utils/openTargetSecurity.js';
import {
  registerApprovedBackupDirectory,
  registerApprovedBackupFile,
  type DbContext,
} from './backupService.js';
import { getAppSettings } from './settingsService.js';

export const DRIVES_ROOT_TOKEN = '__DRIVES__';
const ALLOWED_BACKUP_FILE_EXTENSIONS = new Set(['.db', '.sqlite']);
const INVALID_FOLDER_CHARS_RE = /[<>:"/\\|?*\0]/;

function findExistingAncestor(candidatePath: string): string | null {
  let curr = path.resolve(candidatePath);
  for (let i = 0; i < 32; i++) {
    try {
      if (fs.existsSync(curr) && fs.statSync(curr).isDirectory()) {
        return curr;
      }
    } catch {
      // ignore inaccessible intermediate paths
    }
    const parent = path.dirname(curr);
    if (parent === curr) break;
    curr = parent;
  }
  return null;
}

function listWindowsDriveRoots(): FsQuickLocationDTO[] {
  if (process.platform !== 'win32') return [];
  const drives: FsQuickLocationDTO[] = [];
  for (let code = 67; code <= 90; code++) {
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    try {
      if (fs.existsSync(root) && fs.statSync(root).isDirectory()) {
        drives.push({ label: `${letter}: Drive`, path: root, kind: 'drive' });
      }
    } catch {
      // skip unavailable/unmounted drives
    }
  }
  return drives;
}

export function getQuickLocations(ctx: DbContext): FsQuickLocationDTO[] {
  const locations: FsQuickLocationDTO[] = [];
  const seen = new Set<string>();
  const addLocation = (
    label: string,
    rawPath: string | undefined,
    kind: FsQuickLocationDTO['kind']
  ) => {
    if (!rawPath || !rawPath.trim()) return;
    const resolved = path.resolve(rawPath.trim());
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) return;
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        seen.add(key);
        locations.push({ label, path: resolved, kind });
      }
    } catch {
      // ignore inaccessible quick locations
    }
  };

  try {
    const settings = getAppSettings(ctx.db, ctx.paths);
    addLocation('Configured Backup Folder', settings.backupDirectory, 'backups');
  } catch {
    // ignore if settings unavailable
  }
  addLocation('Local Backups', ctx.paths.backupsDir, 'backups');

  const home = os.homedir();
  addLocation('OneDrive', process.env.OneDrive, 'onedrive');
  addLocation('OneDrive (Work)', process.env.OneDriveCommercial, 'onedrive');
  addLocation('OneDrive', path.join(home, 'OneDrive'), 'onedrive');
  addLocation('Documents', path.join(home, 'Documents'), 'documents');
  addLocation('Desktop', path.join(home, 'Desktop'), 'desktop');
  addLocation('Downloads', path.join(home, 'Downloads'), 'downloads');
  addLocation('Home', home, 'home');

  for (const drive of listWindowsDriveRoots()) {
    addLocation(drive.label, drive.path, 'drive');
  }
  return locations;
}

export function browseFilesystem(
  ctx: DbContext,
  rawTargetPath: string | undefined,
  mode: 'directory' | 'file'
): FsBrowseResponseDTO {
  const quickLocations = getQuickLocations(ctx);
  const trimmed = typeof rawTargetPath === 'string' ? rawTargetPath.trim() : '';

  if (process.platform === 'win32' && trimmed === DRIVES_ROOT_TOKEN) {
    const driveEntries: FsEntryDTO[] = listWindowsDriveRoots().map((d) => ({
      name: d.label,
      path: d.path,
      kind: 'directory',
    }));
    return {
      currentPath: DRIVES_ROOT_TOKEN,
      parentPath: null,
      isDrivesRoot: true,
      quickLocations,
      entries: driveEntries,
    };
  }

  let startDir: string | null = null;
  if (trimmed) {
    if (trimmed.includes('\0')) {
      throw badRequest('Invalid folder path.');
    }
    const resolved = path.resolve(trimmed);
    if (!fs.existsSync(resolved)) {
      throw badRequest(`Folder does not exist: ${resolved}`);
    }
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      throw badRequest(`Path is not a directory: ${resolved}`);
    }
    startDir = resolved;
  } else {
    const candidates: string[] = [];
    try {
      const settings = getAppSettings(ctx.db, ctx.paths);
      if (settings.backupDirectory) candidates.push(settings.backupDirectory);
    } catch {
      // ignore
    }
    candidates.push(ctx.paths.backupsDir);
    if (process.env.OneDrive) candidates.push(process.env.OneDrive);
    candidates.push(os.homedir());
    for (const candidate of candidates) {
      const existing = findExistingAncestor(candidate);
      if (existing) {
        startDir = existing;
        break;
      }
    }
    if (!startDir) {
      startDir = path.parse(process.cwd()).root;
    }
  }

  let dirEntries: fs.Dirent[];
  try {
    dirEntries = fs.readdirSync(startDir, { withFileTypes: true });
  } catch (err: any) {
    throw forbidden(err?.message || `Permission denied opening directory: ${startDir}`);
  }

  const folders: FsEntryDTO[] = [];
  const files: FsEntryDTO[] = [];

  for (const entry of dirEntries) {
    // Skip Windows reserved/system pseudo entries that throw on stat
    if (entry.name.startsWith('$') || entry.name === 'System Volume Information') continue;
    const fullPath = path.join(startDir, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        const st = fs.statSync(fullPath);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue;
      }
    }
    if (isDir) {
      folders.push({
        name: entry.name,
        path: fullPath,
        kind: 'directory',
      });
    } else if (mode === 'file' && isFile) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_BACKUP_FILE_EXTENSIONS.has(ext)) continue;
      try {
        const st = fs.statSync(fullPath);
        files.push({
          name: entry.name,
          path: fullPath,
          kind: 'file',
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
        });
      } catch {
        // skip unreadable file
      }
    }
  }

  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const parsedRoot = path.parse(startDir).root;
  let parentPath: string | null;
  if (process.platform === 'win32' && parsedRoot.toLowerCase() === startDir.toLowerCase()) {
    parentPath = DRIVES_ROOT_TOKEN;
  } else {
    const p = path.dirname(startDir);
    parentPath = p === startDir ? null : p;
  }

  return {
    currentPath: startDir,
    parentPath,
    isDrivesRoot: false,
    quickLocations,
    entries: [...folders, ...files],
  };
}

export function createSubdirectory(parentPath: string, folderName: string): string {
  if (typeof parentPath !== 'string' || !parentPath.trim() || parentPath.includes('\0')) {
    throw badRequest('Valid parent folder path is required.');
  }
  const trimmedName = typeof folderName === 'string' ? folderName.trim() : '';
  if (
    !trimmedName ||
    trimmedName.length > 120 ||
    trimmedName === '.' ||
    trimmedName === '..' ||
    INVALID_FOLDER_CHARS_RE.test(trimmedName)
  ) {
    throw badRequest('Folder name must be 1-120 characters and cannot contain \\ / : * ? " < > |');
  }

  const resolvedParent = path.resolve(parentPath.trim());
  if (!fs.existsSync(resolvedParent) || !fs.statSync(resolvedParent).isDirectory()) {
    throw badRequest('Parent folder does not exist.');
  }

  const target = path.join(resolvedParent, trimmedName);
  if (fs.existsSync(target)) {
    throw conflict(`A folder or file named "${trimmedName}" already exists here.`);
  }

  fs.mkdirSync(target, { recursive: false });
  return target;
}

export function approveSelectedFsTarget(kind: 'directory' | 'file', targetPath: string): string {
  if (typeof targetPath !== 'string' || !targetPath.trim() || targetPath.includes('\0')) {
    throw badRequest('Invalid path selected.');
  }
  const resolved = path.resolve(targetPath.trim());
  if (!fs.existsSync(resolved)) {
    throw badRequest('Selected path does not exist.');
  }
  const realPath = fs.realpathSync(resolved);
  const stat = fs.statSync(realPath);

  if (kind === 'directory') {
    if (!stat.isDirectory()) {
      throw badRequest('Selected path is not a directory.');
    }
    registerApprovedBackupDirectory(realPath);
    return realPath;
  }

  if (!stat.isFile()) {
    throw badRequest('Selected path is not a file.');
  }
  const ext = path.extname(realPath).toLowerCase();
  if (!ALLOWED_BACKUP_FILE_EXTENSIONS.has(ext)) {
    throw badRequest('Only .db and .sqlite backup files can be selected.');
  }
  registerApprovedBackupFile(realPath);
  return realPath;
}

function isLoopbackRemoteAddress(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  const addr = remoteAddress.trim().toLowerCase();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function openPathInLocalExplorer(
  ctx: DbContext,
  targetPath: string,
  remoteAddress: string | undefined
): string {
  if (!isLoopbackRemoteAddress(remoteAddress)) {
    throw forbidden('Opening local folders is only permitted from the local machine.');
  }

  const settings = getAppSettings(ctx.db, ctx.paths);
  ensureAllowedBackupDirExists(targetPath, [ctx.paths.backupsDir, settings.backupDirectory]);

  const allowedRoots = [ctx.paths.dataDir, ctx.paths.backupsDir, settings.backupDirectory];
  const check = validateSafeOpenTarget(targetPath, allowedRoots);
  if (!check.ok) {
    throw forbidden(check.reason);
  }

  if (process.env.LEKHYRA_NO_OS_SPAWN === '1') {
    return check.resolvedPath;
  }

  let command: string;
  let args: string[];
  if (process.platform === 'win32') {
    command = 'explorer.exe';
    args = check.useShowInFolder ? [`/select,${check.resolvedPath}`] : [check.resolvedPath];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = check.useShowInFolder ? ['-R', check.resolvedPath] : [check.resolvedPath];
  } else {
    command = 'xdg-open';
    args = [check.useShowInFolder ? path.dirname(check.resolvedPath) : check.resolvedPath];
  }

  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
  });
  child.on('error', (err) => {
    console.warn(`[Lekhyra] Failed to launch local explorer (${command}):`, err.message);
  });
  child.unref();
  return check.resolvedPath;
}
