import { describe, expect, it, vi } from 'vitest';
import {
  GoogleCalendarApiError,
  isGoogleCalendarApiError,
  listGoogleCalendars,
  listGoogleEvents,
  listGoogleEventsPage,
  revokeGoogleToken
} from '../src/lib/integrations/googleCalendar/client';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('Google Calendar API client', () => {
  it('paginates the calendar list and sends the token only in the Authorization header', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ items: [{ id: 'primary', summary: 'Personal', primary: true }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(json({ items: [{ id: 'work', summary: 'Work' }] }));

    const calendars = await listGoogleCalendars('secret-token', { fetchImpl: fetchImpl as typeof fetch });
    expect(calendars.map((calendar) => calendar.id)).toEqual(['primary', 'work']);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(String(url)).not.toContain('secret-token');
      expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer secret-token' });
    }
    expect(String(fetchImpl.mock.calls[1][0])).toContain('pageToken=p2');
  });

  it('retrieves every event page with the full-range query', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ items: [{ id: 'a' }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(json({ items: [{ id: 'b' }] }));

    const events = await listGoogleEvents(
      'secret-token',
      'primary',
      { timeMin: '2026-01-01T00:00:00.000Z', timeMax: '2026-12-31T23:59:59.000Z' },
      { fetchImpl: fetchImpl as typeof fetch }
    );
    expect(events.map((event) => event.id)).toEqual(['a', 'b']);
    const first = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(first.pathname).toContain('/calendars/primary/events');
    expect(first.searchParams.get('singleEvents')).toBe('true');
    expect(first.searchParams.get('orderBy')).toBe('startTime');
    expect(first.searchParams.get('timeMin')).toBe('2026-01-01T00:00:00.000Z');
    expect(first.searchParams.get('maxResults')).toBe('2500');
    expect(first.searchParams.get('syncToken')).toBeNull();
    expect(String(fetchImpl.mock.calls[1][0])).toContain('pageToken=p2');
  });

  it('uses a syncToken without the full-range filters and returns nextSyncToken', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      json({ items: [{ id: 'changed' }], nextSyncToken: 'sync-2' })
    );
    const page = await listGoogleEventsPage(
      'secret-token',
      'primary',
      { timeMin: '2026-01-01T00:00:00.000Z', timeMax: '2026-12-31T23:59:59.000Z' },
      { fetchImpl: fetchImpl as typeof fetch, syncToken: 'sync-1' }
    );
    expect(page.items.map((event) => event.id)).toEqual(['changed']);
    expect(page.nextSyncToken).toBe('sync-2');
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.searchParams.get('syncToken')).toBe('sync-1');
    expect(url.searchParams.get('singleEvents')).toBe('true');
    expect(url.searchParams.get('timeMin')).toBeNull();
    expect(url.searchParams.get('timeMax')).toBeNull();
    expect(url.searchParams.get('orderBy')).toBeNull();
  });

  it.each([
    [401, {}, 'unauthorized'],
    [403, { error: { errors: [{ reason: 'accessNotConfigured' }] } }, 'api_disabled'],
    [403, { error: { errors: [{ reason: 'insufficientPermissions' }] } }, 'forbidden'],
    [429, {}, 'rate_limited'],
    [500, {}, 'server'],
    [410, {}, 'gone']
  ])('maps HTTP %s to %s', async (status, body, code) => {
    const fetchImpl = vi.fn().mockResolvedValue(json(body, status as number));
    try {
      await listGoogleCalendars('token', { fetchImpl: fetchImpl as typeof fetch });
      throw new Error('expected the request to fail');
    } catch (error) {
      expect(isGoogleCalendarApiError(error)).toBe(true);
      expect((error as GoogleCalendarApiError).code).toBe(code);
    }
  });

  it('maps network and unreadable responses to useful errors', async () => {
    const network = vi.fn().mockRejectedValue(new TypeError('offline'));
    await expect(
      listGoogleCalendars('token', { fetchImpl: network as typeof fetch })
    ).rejects.toMatchObject({ code: 'network' });

    const unreadable = vi.fn().mockResolvedValue(new Response('not json', { status: 200 }));
    await expect(
      listGoogleCalendars('token', { fetchImpl: unreadable as typeof fetch })
    ).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('revokes a token in the request body, never the URL', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    await revokeGoogleToken('secret-token', { fetchImpl: fetchImpl as typeof fetch });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe('https://oauth2.googleapis.com/revoke');
    expect(String(url)).not.toContain('secret-token');
    expect(String((init as RequestInit).body)).toContain('secret-token');
    expect((init as RequestInit).method).toBe('POST');
  });
});
