const BASE = '/api';
const TOKEN_KEY = 'bharatledger_session_token';

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

export async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/auth/')) {
    setAuthToken(null);
    unauthorizedHandler?.();
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

async function fetchAuthenticatedBlob(apiPath: string): Promise<{ blob: Blob; filename: string | null }> {
  const token = getAuthToken();
  const fullPath = apiPath.startsWith('/api') ? apiPath : `${BASE}${apiPath}`;
  const res = await fetch(fullPath, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (res.status === 401) {
    setAuthToken(null);
    unauthorizedHandler?.();
    throw new Error('Session expired. Please sign in again.');
  }
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.error || `Download failed (${res.status})`);
  }
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^";]+)"?/i);
  return {
    blob: await res.blob(),
    filename: match ? match[1] : null,
  };
}

export async function openAuthenticatedPdf(apiPath: string): Promise<void> {
  const { blob } = await fetchAuthenticatedBlob(apiPath);
  const blobUrl = URL.createObjectURL(blob);
  const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
  if (!win) {
    // Fallback to direct download if popup blocked
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = 'document.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

export async function downloadAuthenticatedFile(
  apiPath: string,
  fallbackFilename: string
): Promise<void> {
  const { blob, filename } = await fetchAuthenticatedBlob(apiPath);
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename || fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
}
