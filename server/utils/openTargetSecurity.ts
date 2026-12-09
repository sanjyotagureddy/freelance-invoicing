import fs from 'node:fs';
import path from 'node:path';

const BLOCKED_EXECUTABLE_EXTENSIONS = new Set([
  '.exe',
  '.msi',
  '.msix',
  '.bat',
  '.cmd',
  '.com',
  '.ps1',
  '.psm1',
  '.psd1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.mjs',
  '.cjs',
  '.wsf',
  '.wsh',
  '.scr',
  '.hta',
  '.lnk',
  '.url',
  '.reg',
  '.pif',
  '.cpl',
  '.dll',
  '.jar',
  '.py',
]);

function resolveRealOrNormalized(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (fs.existsSync(resolved)) {
    try {
      return fs.realpathSync(resolved);
    } catch {
      return resolved;
    }
  }
  return resolved;
}

function normalizeForCompare(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

export function isPathWithinRoot(candidatePath: string, rootPath: string): boolean {
  const cand = normalizeForCompare(resolveRealOrNormalized(candidatePath));
  const root = normalizeForCompare(resolveRealOrNormalized(rootPath));
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return cand === root || cand.startsWith(rootWithSep);
}

export type OpenTargetValidation =
  | { ok: true; resolvedPath: string; isDirectory: boolean; useShowInFolder: boolean }
  | { ok: false; reason: string };

export function validateSafeOpenTarget(
  targetPath: string,
  allowedRoots: string[]
): OpenTargetValidation {
  if (typeof targetPath !== 'string' || !targetPath.trim()) {
    return { ok: false, reason: 'Target path is required.' };
  }
  if (targetPath.includes('\0')) {
    return { ok: false, reason: 'Invalid characters in target path.' };
  }

  const trimmed = targetPath.trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]{1,15}:/.test(trimmed) && !/^[a-zA-Z]:[\\/]/.test(trimmed)) {
    return { ok: false, reason: 'URI schemes cannot be opened via desktop openPath.' };
  }

  const resolved = path.resolve(trimmed);
  if (!fs.existsSync(resolved)) {
    return { ok: false, reason: 'Target path does not exist.' };
  }

  const realTarget = resolveRealOrNormalized(resolved);
  const validRoots = allowedRoots.map((r) => r.trim()).filter(Boolean);
  const withinAllowedRoot = validRoots.some((root) => isPathWithinRoot(realTarget, root));
  if (!withinAllowedRoot) {
    return {
      ok: false,
      reason: 'Access denied: path must be inside the application data or backup directory.',
    };
  }

  const ext = path.extname(realTarget).toLowerCase();
  if (ext && BLOCKED_EXECUTABLE_EXTENSIONS.has(ext)) {
    return { ok: false, reason: `Refusing to open executable/script file type (${ext}).` };
  }

  const stat = fs.statSync(realTarget);
  if (stat.isDirectory()) {
    return { ok: true, resolvedPath: realTarget, isDirectory: true, useShowInFolder: false };
  }
  if (stat.isFile()) {
    return { ok: true, resolvedPath: realTarget, isDirectory: false, useShowInFolder: true };
  }
  return { ok: false, reason: 'Unsupported filesystem entry type.' };
}

/**
 * Ensures allowed backup directories exist on disk right before opening them in the OS explorer,
 * so clicking "Open" immediately after choosing a new backup folder works even before the first snapshot.
 */
export function ensureAllowedBackupDirExists(
  targetPath: string,
  creatableBackupDirs: string[]
): void {
  if (typeof targetPath !== 'string' || !targetPath.trim() || targetPath.includes('\0')) return;
  const resolvedTarget = path.resolve(targetPath.trim());
  const normalizedTarget = normalizeForCompare(resolvedTarget);
  const matchesBackupDir = creatableBackupDirs
    .map((dir) => dir.trim())
    .filter(Boolean)
    .some((dir) => normalizeForCompare(path.resolve(dir)) === normalizedTarget);
  if (matchesBackupDir && !fs.existsSync(resolvedTarget)) {
    fs.mkdirSync(resolvedTarget, { recursive: true });
  }
}
