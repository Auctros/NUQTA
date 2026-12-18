import {
  isMarketplaceNativeStudio,
  isStudioCatalog,
  isStudioPackage,
  type StudioCatalog,
  type StudioCatalogEntry
} from '../shared/schema';

interface R2ObjectLike {
  json<T>(): Promise<T>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}
interface R2BucketLike {
  get(key: string): Promise<R2ObjectLike | null>;
  head(key: string): Promise<unknown | null>;
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
}
interface Env {
  STUDIO_PACKAGES: R2BucketLike;
  PUBLISH_TOKEN: string;
}

const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' };
const emptyCatalog = (): StudioCatalog => ({ schemaVersion: 1, updatedAt: new Date(0).toISOString(), studios: [] });
const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...jsonHeaders, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', ...headers } });

async function readCatalog(bucket: R2BucketLike): Promise<StudioCatalog> {
  const object = await bucket.get('catalog.json');
  if (!object) return emptyCatalog();
  const value = await object.json<unknown>();
  if (!isStudioCatalog(value)) throw new Error('catalog_invalid');
  return value;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400' } });

    try {
      if (url.pathname === '/v1/catalog' && request.method === 'GET') {
        return reply(await readCatalog(env.STUDIO_PACKAGES), 200, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' });
      }

      const release = url.pathname.match(/^\/v1\/studios\/([a-z0-9][a-z0-9-]{1,47})\/(\d+\.\d+\.\d+)$/);
      if (release && request.method === 'GET') {
        const object = await env.STUDIO_PACKAGES.get(`packages/${release[1]}/${release[2]}.json`);
        if (!object) return reply({ error: 'not_found' }, 404);
        return new Response(await object.arrayBuffer(), { headers: { ...jsonHeaders, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=31536000, immutable' } });
      }

      if (url.pathname === '/v1/admin/publish' && request.method === 'POST') {
        if (!env.PUBLISH_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.PUBLISH_TOKEN}`) return reply({ error: 'unauthorized' }, 401);
        const contentLength = Number(request.headers.get('Content-Length') || 0);
        if (contentLength > 2_000_000) return reply({ error: 'package_too_large' }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 2_000_000) return reply({ error: 'package_too_large' }, 413);
        let value: unknown;
        try { value = JSON.parse(raw); } catch { return reply({ error: 'invalid_json' }, 400); }
        if (!isStudioPackage(value) ||
            (value.contributionType === 'native' && !isMarketplaceNativeStudio(value))) {
          return reply({ error: 'invalid_package' }, 422);
        }
        const key = `packages/${value.id}/${value.version}.json`;
        if (await env.STUDIO_PACKAGES.head(key)) return reply({ error: 'release_exists' }, 409);
        const catalog = await readCatalog(env.STUDIO_PACKAGES);
        const publishedAt = new Date().toISOString();
        const packageHash = await sha256(raw);
        const entry: StudioCatalogEntry = {
          schemaVersion: 1,
          id: value.id, version: value.version, name: value.name, description: value.description,
          category: value.category, icon: value.icon,
          ...(value.minimumNuqtaVersion ? { minimumNuqtaVersion: value.minimumNuqtaVersion } : {}),
          ...(value.runtime ? { runtime: value.runtime } : {}),
          ...(value.contributionType ? { contributionType: value.contributionType } : {}),
          ...(value.contributionType === 'native' ? { rendererKey: value.rendererKey } : {}),
          packageUrl: `${url.origin}/v1/studios/${value.id}/${value.version}`,
          sha256: packageHash, updatedAt: publishedAt
        };
        await env.STUDIO_PACKAGES.put(key, raw, { httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'public, max-age=31536000, immutable' } });
        const studios = [...catalog.studios.filter((item) => item.id !== entry.id), entry].sort((a, b) => a.name.en.localeCompare(b.name.en));
        const nextCatalog: StudioCatalog = { schemaVersion: 1, updatedAt: publishedAt, studios };
        await env.STUDIO_PACKAGES.put('catalog.json', JSON.stringify(nextCatalog), { httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'public, max-age=60' } });
        return reply({ published: entry }, 201);
      }

      return reply({ error: 'not_found' }, 404);
    } catch (error) {
      console.error('studio_marketplace_request_failed', error instanceof Error ? error.message : 'unknown');
      return reply({ error: 'service_unavailable' }, 503, { 'Cache-Control': 'no-store' });
    }
  }
};
