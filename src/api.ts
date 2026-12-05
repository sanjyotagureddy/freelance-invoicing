const BASE = '/api';
const TOKEN_KEY = 'lekhyra_session_token';
const LEGACY_TOKEN_KEY = 'bharatledger_session_token';

export type PdfPreviewHandler = (item: {
  apiPath: string;
  postBody?: unknown;
  url: string;
  filename: string;
}) => void;

let unauthorizedHandler: (() => void) | null = null;
let pdfPreviewHandler: PdfPreviewHandler | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

export function setPdfPreviewHandler(fn: PdfPreviewHandler | null): void {
  pdfPreviewHandler = fn;
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY) || localStorage.getItem(LEGACY_TOKEN_KEY);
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
      localStorage.removeItem(LEGACY_TOKEN_KEY);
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

async function fetchAuthenticatedBlob(
  apiPath: string,
  postBody?: unknown
): Promise<{ blob: Blob; filename: string | null }> {
  const token = getAuthToken();
  const fullPath = apiPath.startsWith('/api') ? apiPath : `${BASE}${apiPath}`;
  const isPost = postBody !== undefined;
  const res = await fetch(fullPath, {
    method: isPost ? 'POST' : 'GET',
    headers: {
      ...(isPost ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(isPost ? { body: JSON.stringify(postBody) } : {}),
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

export async function fetchAuthenticatedPdfObjectUrl(
  apiPath: string,
  postBody?: unknown
): Promise<{ url: string; filename: string }> {
  const { blob, filename } = await fetchAuthenticatedBlob(apiPath, postBody);
  const pdfBlob =
    blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  return {
    url: URL.createObjectURL(pdfBlob),
    filename: filename || 'invoice.pdf',
  };
}

export async function openAuthenticatedPdf(apiPath: string, postBody?: unknown): Promise<void> {
  const { url: blobUrl, filename: resolvedName } = await fetchAuthenticatedPdfObjectUrl(
    apiPath,
    postBody
  );

  if (pdfPreviewHandler) {
    pdfPreviewHandler({ apiPath, postBody, url: blobUrl, filename: resolvedName });
    return;
  }

  const win = window.open(blobUrl, '_blank');
  if (!win) {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = resolvedName;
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
