import {
  isStudioCatalog,
  isStudioPackage,
  type StudioCatalog,
  type StudioCatalogEntry,
  type StudioPackage
} from '../../studio-marketplace/shared/schema';

export type StudioStoreResult<T> = { ok: true; value: T; source: 'remote' | 'cache' } | { ok: false; reason: 'not_configured' | 'offline' | 'invalid_response' | 'http_error' };
const MAX_PACKAGE_BYTES = 2_000_000;
const CATALOG_CACHE_KEY = 'nuqta.ui.studioCatalogCache.v1';

function readCatalogCache(): StudioCatalog | null {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as unknown;
    return isStudioCatalog(value) ? value : null;
  } catch {
    return null;
  }
}

function writeCatalogCache(value: StudioCatalog): void {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(value));
  } catch {
    // The marketplace remains usable even if the UI cache cannot be persisted.
  }
}

function storeUrl(): URL | null {
  const configured = import.meta.env.VITE_STUDIO_MARKETPLACE_URL;
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return null;
    return new URL(url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`, url.origin);
  } catch {
    return null;
  }
}

export async function fetchStudioCatalog(): Promise<StudioStoreResult<StudioCatalog>> {
  const base = storeUrl();
  if (!base) {
    const cached = readCatalogCache();
    return cached ? { ok: true, value: cached, source: 'cache' } : { ok: false, reason: 'not_configured' };
  }
  try {
    const response = await fetch(new URL('v1/catalog', base), { method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error' });
    if (!response.ok) return { ok: false, reason: 'http_error' };
    const raw = await response.json() as unknown;
    if (!isStudioCatalog(raw)) return { ok: false, reason: 'invalid_response' };
    writeCatalogCache(raw);
    return { ok: true, value: raw, source: 'remote' };
  } catch {
    const cached = readCatalogCache();
    return cached ? { ok: true, value: cached, source: 'cache' } : { ok: false, reason: 'offline' };
  }
}

export async function downloadStudioPackage(entry: StudioCatalogEntry): Promise<StudioStoreResult<StudioPackage>> {
  const base = storeUrl();
  if (!base) return { ok: false, reason: 'not_configured' };
  try {
    const packageUrl = new URL(entry.packageUrl);
    const expectedPath = `/v1/studios/${entry.id}/${entry.version}`;
    if (packageUrl.origin !== base.origin || packageUrl.pathname !== expectedPath) return { ok: false, reason: 'invalid_response' };
    const response = await fetch(packageUrl, { method: 'GET', credentials: 'omit', cache: 'force-cache', redirect: 'error' });
    if (!response.ok) return { ok: false, reason: 'http_error' };
    const raw = await response.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_PACKAGE_BYTES) return { ok: false, reason: 'invalid_response' };
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (sha256 !== entry.sha256) return { ok: false, reason: 'invalid_response' };
    const value = JSON.parse(raw) as unknown;
    return isStudioPackage(value) && value.id === entry.id && value.version === entry.version
      ? { ok: true, value, source: 'remote' }
      : { ok: false, reason: 'invalid_response' };
  } catch {
    return { ok: false, reason: 'offline' };
  }
}
