import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_RELEASES_URL, APP_REPO_SLUG, type UpdateCheckResultDTO } from '../../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getCurrentAppVersion(): string {
  const envVersion =
    process.env.LEKHYRA_APP_VERSION?.trim() || process.env.npm_package_version?.trim();
  if (envVersion) {
    return envVersion;
  }
  try {
    const pkgPath = path.resolve(__dirname, '../../package.json');
    if (fs.existsSync(pkgPath)) {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (typeof parsed?.version === 'string' && parsed.version.trim()) {
        return parsed.version.trim();
      }
    }
  } catch {
    // ignore read failure and return fallback version
  }
  return '1.0.0';
}

export function normalizeSemver(raw: string): [number, number, number] {
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((p) => {
    const n = Number(p);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function compareSemver(a: string, b: string): number {
  const pa = normalizeSemver(a);
  const pb = normalizeSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export async function checkLatestRelease(
  fetchImpl: typeof fetch = fetch,
  currentVersionOverride?: string
): Promise<UpdateCheckResultDTO> {
  const currentVersion = currentVersionOverride || getCurrentAppVersion();
  const checkedAt = new Date().toISOString();
  const allowDevFeedOverride =
    process.env.LEKHYRA_PACKAGED !== '1' && process.env.NODE_ENV !== 'production';
  const apiUrl =
    (allowDevFeedOverride ? process.env.LEKHYRA_UPDATE_FEED_URL?.trim() : undefined) ||
    `https://api.github.com/repos/${APP_REPO_SLUG}/releases/latest`;

  try {
    const res = await fetchImpl(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Lekhyra/${currentVersion}`,
      },
      signal: AbortSignal.timeout(8000),
    });

    if (res.status === 404) {
      return {
        currentVersion,
        latestVersion: null,
        status: 'no_releases_yet',
        message:
          'No published releases exist on GitHub yet. You are running the current local build.',
        releaseUrl: APP_RELEASES_URL,
        downloadUrl: null,
        releaseName: null,
        releaseNotes: null,
        publishedAt: null,
        checkedAt,
      };
    }

    if (!res.ok) {
      return {
        currentVersion,
        latestVersion: null,
        status: 'error',
        message: `Update feed returned HTTP ${res.status}. Try again later or visit Releases.`,
        releaseUrl: APP_RELEASES_URL,
        downloadUrl: null,
        releaseName: null,
        releaseNotes: null,
        publishedAt: null,
        checkedAt,
      };
    }

    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };

    const rawTag = String(data.tag_name || data.name || '').trim();
    const latestVersion = rawTag.replace(/^v/i, '') || currentVersion;
    const releaseUrl = data.html_url || APP_RELEASES_URL;
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const exeAsset =
      assets.find((a) => /setup.*\.exe$/i.test(a.name || '')) ||
      assets.find((a) => /\.exe$/i.test(a.name || ''));
    const downloadUrl = exeAsset?.browser_download_url || releaseUrl;
    const notes = data.body ? String(data.body).trim().slice(0, 600) : null;

    if (compareSemver(latestVersion, currentVersion) > 0) {
      return {
        currentVersion,
        latestVersion,
        status: 'update_available',
        message: `Version v${latestVersion} is available (currently running v${currentVersion}).`,
        releaseUrl,
        downloadUrl,
        releaseName: data.name || `v${latestVersion}`,
        releaseNotes: notes,
        publishedAt: data.published_at ?? null,
        checkedAt,
      };
    }

    return {
      currentVersion,
      latestVersion,
      status: 'up_to_date',
      message: `Lekhyra v${currentVersion} is up to date.`,
      releaseUrl,
      downloadUrl: null,
      releaseName: data.name || `v${latestVersion}`,
      releaseNotes: notes,
      publishedAt: data.published_at ?? null,
      checkedAt,
    };
  } catch {
    return {
      currentVersion,
      latestVersion: null,
      status: 'offline',
      message: 'Offline or unable to reach GitHub Releases right now.',
      releaseUrl: APP_RELEASES_URL,
      downloadUrl: null,
      releaseName: null,
      releaseNotes: null,
      publishedAt: null,
      checkedAt,
    };
  }
}
