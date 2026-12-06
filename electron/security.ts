import {
  isPathWithinRoot,
  validateSafeOpenTarget,
  type OpenTargetValidation,
} from '../server/utils/openTargetSecurity.js';

export { isPathWithinRoot, validateSafeOpenTarget, type OpenTargetValidation };

export function isAllowedSenderOrigin(
  frameUrl: string | null | undefined,
  appBaseUrl: string | null | undefined
): boolean {
  if (!frameUrl || !appBaseUrl) return false;
  try {
    return new URL(frameUrl).origin === new URL(appBaseUrl).origin;
  } catch {
    return false;
  }
}

export function isAllowedExternalGitHubUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname.toLowerCase() !== 'github.com') return false;
    if (parsed.port || parsed.username || parsed.password) return false;
    const segments = parsed.pathname.split('/').filter(Boolean);
    return segments.length >= 1 && segments[0] === 'sanjyotagureddy';
  } catch {
    return false;
  }
}

export function isAllowedAppNavigationUrl(rawUrl: string, appBaseUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || !appBaseUrl) return false;
  try {
    const expectedOrigin = new URL(appBaseUrl).origin;
    if (rawUrl.startsWith('blob:')) {
      const inner = rawUrl.slice('blob:'.length);
      return new URL(inner).origin === expectedOrigin;
    }
    return new URL(rawUrl).origin === expectedOrigin;
  } catch {
    return false;
  }
}
