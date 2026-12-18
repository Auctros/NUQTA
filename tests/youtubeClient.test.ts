import { describe, expect, it, vi } from 'vitest';
import { YoutubeClient } from '../src/lib/youtubeClient';

describe('YoutubeClient.status', () => {
  it('preserves an explicit unavailable state from static hosts', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ configured: false, available: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    const client = new YoutubeClient({ fetchImpl });

    await expect(client.status()).resolves.toEqual({
      configured: false,
      available: false
    });
  });

  it('treats older proxy responses without availability as available', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ configured: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    const client = new YoutubeClient({ fetchImpl });

    await expect(client.status()).resolves.toEqual({
      configured: false,
      available: true
    });
  });
});
