import { APP_RELEASES_URL } from './types.js';

export function normalizeReleaseNotes(
  notes: string | Array<{ version?: string; note?: string | null }> | null | undefined
): string | null {
  if (!notes) return null;
  let raw = '';
  if (typeof notes === 'string') {
    raw = notes;
  } else if (Array.isArray(notes)) {
    raw = notes
      .map((entry) => entry?.note || '')
      .filter(Boolean)
      .join('\n\n');
  }
  let stripped = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ');
  while (/<[^>]+>/.test(stripped)) {
    stripped = stripped.replace(/<[^>]+>/g, '');
  }
  const ENTITY_MAP: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#39': "'",
  };
  const plain = stripped
    .replace(/[<>]/g, '')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_m, key: string) => ENTITY_MAP[key] ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return plain ? plain.slice(0, 800) : null;
}

export function formatUpdaterError(err: unknown): string {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : 'Unable to check or install update.';

  if (/ERR_UPDATER_INVALID_SIGNATURE|not signed by the application owner/i.test(msg)) {
    return 'Update rejected: downloaded installer signature did not match the publisher certificate.';
  }
  if (/404|Cannot find latest\.yml|No published versions/i.test(msg)) {
    return 'No auto-update metadata (latest.yml) was found in the latest GitHub Release. Download manually from Releases if needed.';
  }
  if (
    /ENOTFOUND|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ETIMEDOUT|ECONNREFUSED|net::/i.test(
      msg
    )
  ) {
    return 'Offline or unable to reach GitHub Releases right now.';
  }
  return msg;
}

export function getGitHubReleaseUrl(version?: string | null): string {
  const cleaned = version?.trim().replace(/^v/i, '');
  if (!cleaned) return APP_RELEASES_URL;
  return `${APP_RELEASES_URL}/tag/v${cleaned}`;
}
