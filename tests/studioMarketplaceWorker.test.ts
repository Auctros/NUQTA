import { describe, expect, it } from 'vitest';
import worker from '../studio-marketplace/src/worker';
import drawing from '../studio-marketplace/packages/drawing-1.0.0.json';
import { isStudioPackage } from '../studio-marketplace/shared/schema';

if (!isStudioPackage(drawing)) throw new Error('Drawing test package failed schema validation.');

function createBucket() {
  const objects = new Map<string, string>();
  return {
    objects,
    async get(key: string) {
      const value = objects.get(key);
      if (value === undefined) return null;
      return {
        async json<T>() { return JSON.parse(value) as T; },
        async text() { return value; },
        async arrayBuffer() {
          const bytes = new TextEncoder().encode(value);
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        }
      };
    },
    async head(key: string) { return objects.has(key) ? {} : null; },
    async put(key: string, value: string) {
      objects.set(key, value);
    }
  };
}

async function publish(pkg: unknown, bucket = createBucket()) {
  const response = await worker.fetch(new Request('https://marketplace.example/v1/admin/publish', {
    method: 'POST',
    headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
    body: JSON.stringify(pkg)
  }), { STUDIO_PACKAGES: bucket, PUBLISH_TOKEN: 'test-token' });
  return { response, bucket };
}

describe('Studio Marketplace Worker publishing', () => {
  it('publishes the trusted native Drawing manifest and catalogs its renderer identity', async () => {
    const { response, bucket } = await publish(drawing);

    expect(response.status).toBe(201);
    expect(bucket.objects.has('packages/drawing/1.0.0.json')).toBe(true);
    const catalog = JSON.parse(bucket.objects.get('catalog.json') ?? '{}');
    expect(catalog.studios[0]).toMatchObject({
      id: 'drawing',
      contributionType: 'native',
      rendererKey: 'drawing-view'
    });
  });

  it('rejects native manifests that attempt to claim a built-in studio renderer', async () => {
    const { response, bucket } = await publish({
      ...drawing,
      id: 'quran',
      rendererKey: 'quran-view'
    });

    expect(response.status).toBe(422);
    expect(bucket.objects.size).toBe(0);
  });
});
