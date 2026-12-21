import { describe, expect, it, vi } from 'vitest';
import { syncSelectedGoogleCalendars } from '../src/lib/integrations/googleCalendar/sync';
import { GoogleCalendarApiError } from '../src/lib/integrations/googleCalendar/client';
import {
  emptyGoogleCalendarCache,
  normalizeGoogleCalendars,
  normalizeGoogleEvent,
  type GoogleCalendarCache,
  type GoogleRawEvent
} from '../src/lib/integrations/googleCalendar/model';

const calendars = normalizeGoogleCalendars([
  { id: 'primary', summary: 'Personal', primary: true, accessRole: 'owner' },
  { id: 'work', summary: 'Work', accessRole: 'reader' }
]);

const cache = (): GoogleCalendarCache => ({
  ...emptyGoogleCalendarCache(),
  account: { email: 'me@example.com' },
  calendars,
  selectedCalendarIds: ['primary'],
  events: [],
  sync: {}
});

const rawEvent = (id: string, overrides: Partial<GoogleRawEvent> = {}): GoogleRawEvent => ({
  id,
  summary: `Event ${id}`,
  start: { dateTime: '2026-12-21T10:00:00+02:00', timeZone: 'Africa/Cairo' },
  end: { dateTime: '2026-12-21T11:00:00+02:00', timeZone: 'Africa/Cairo' },
  ...overrides
});

describe('Google Calendar sync orchestration', () => {
  it('refreshes selected calendars, records the sync token, and keeps the selection', async () => {
    const api = {
      listEvents: vi.fn().mockResolvedValue({
        items: [rawEvent('a'), rawEvent('b')],
        nextSyncToken: 'sync-1'
      })
    };

    const result = await syncSelectedGoogleCalendars({
      accessToken: 'token',
      calendars,
      selectedCalendarIds: ['primary'],
      existingEvents: [],
      existingSync: {},
      focusDate: new Date(2026, 11, 21),
      now: '2026-12-21T09:00:00.000Z',
      api
    });

    expect(api.listEvents).toHaveBeenCalledTimes(1);
    expect(api.listEvents.mock.calls[0][1]).toBe('primary');
    expect(api.listEvents.mock.calls[0][3]).toEqual({ syncToken: undefined });
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0].ok).toBe(true);
    expect(result.events.map((item) => item.id)).toEqual([
      'gcal:primary:a',
      'gcal:primary:b'
    ]);
    expect(result.sync.primary.syncToken).toBe('sync-1');
    expect(result.lastSyncedAt).toBe('2026-12-21T09:00:00.000Z');
    expect(result.authExpired).toBe(false);
  });

  it('recovers from a 410 GONE with one full-range refresh', async () => {
    const initial = cache();
    initial.events = [normalizeGoogleEvent(rawEvent('stale'), calendars[0])!];
    initial.sync = {
      primary: { syncToken: 'expired', lastSyncedAt: '2026-12-01T00:00:00.000Z' }
    };
    const api = {
      listEvents: vi
        .fn()
        .mockRejectedValueOnce(new GoogleCalendarApiError('gone', 'expired', 410))
        .mockResolvedValueOnce({ items: [rawEvent('fresh')], nextSyncToken: 'sync-2' })
    };

    const result = await syncSelectedGoogleCalendars({
      accessToken: 'token',
      calendars,
      selectedCalendarIds: ['primary'],
      existingEvents: initial.events,
      existingSync: initial.sync,
      focusDate: new Date(2026, 11, 21),
      api
    });

    expect(api.listEvents).toHaveBeenCalledTimes(2);
    expect(api.listEvents.mock.calls[0][3]).toEqual({ syncToken: 'expired' });
    expect(api.listEvents.mock.calls[1][3]).toBeUndefined();
    expect(result.outcomes[0].ok).toBe(true);
    expect(result.events.map((item) => item.title)).toEqual(['Event fresh']);
    expect(result.sync.primary.syncToken).toBe('sync-2');
  });

  it('keeps untouched events when an incremental response contains only changes', async () => {
    const initial = cache();
    initial.events = [
      normalizeGoogleEvent(rawEvent('a'), calendars[0])!,
      normalizeGoogleEvent(rawEvent('b'), calendars[0])!
    ];
    initial.sync = { primary: { syncToken: 'sync-1' } };
    const api = {
      listEvents: vi.fn().mockResolvedValue({
        items: [rawEvent('b', { summary: 'Event b updated' })],
        nextSyncToken: 'sync-2'
      })
    };

    const result = await syncSelectedGoogleCalendars({
      accessToken: 'token',
      calendars,
      selectedCalendarIds: ['primary'],
      existingEvents: initial.events,
      existingSync: initial.sync,
      focusDate: new Date(2026, 11, 21),
      api
    });

    expect(result.events.map((item) => item.title)).toEqual(['Event a', 'Event b updated']);
    expect(result.sync.primary.syncToken).toBe('sync-2');
  });

  it('removes an event when an incremental response marks it cancelled', async () => {
    const initial = cache();
    initial.events = [normalizeGoogleEvent(rawEvent('gone'), calendars[0])!];
    initial.sync = { primary: { syncToken: 'sync-1' } };
    const api = {
      listEvents: vi.fn().mockResolvedValue({
        items: [rawEvent('gone', { status: 'cancelled' })],
        nextSyncToken: 'sync-2'
      })
    };

    const result = await syncSelectedGoogleCalendars({
      accessToken: 'token',
      calendars,
      selectedCalendarIds: ['primary'],
      existingEvents: initial.events,
      existingSync: initial.sync,
      focusDate: new Date(2026, 11, 21),
      api
    });
    expect(result.events).toEqual([]);
    expect(result.sync.primary.syncToken).toBe('sync-2');
  });

  it('keeps the previous snapshot when one calendar fails and refreshes the other', async () => {
    const initial = cache();
    initial.selectedCalendarIds = ['primary', 'work'];
    initial.events = [
      normalizeGoogleEvent(rawEvent('primary-old'), calendars[0])!,
      normalizeGoogleEvent(rawEvent('work-kept'), calendars[1])!
    ];
    const api = {
      listEvents: vi.fn(async (_token: string, calendarId: string) => {
        if (calendarId === 'work') {
          throw new GoogleCalendarApiError('api_disabled', 'Google Calendar API is not enabled.', 403);
        }
        return { items: [rawEvent('primary-new')], nextSyncToken: 'primary-sync' };
      })
    };

    const result = await syncSelectedGoogleCalendars({
      accessToken: 'token',
      calendars,
      selectedCalendarIds: ['primary', 'work'],
      existingEvents: initial.events,
      existingSync: {},
      focusDate: new Date(2026, 11, 21),
      api
    });

    expect(result.outcomes.map((outcome) => outcome.ok)).toEqual([true, false]);
    expect(result.events.map((item) => item.title).sort()).toEqual(['Event primary-new', 'Event work-kept']);
    expect(result.sync.work.lastError).toContain('API');
    expect(result.sync.primary.syncToken).toBe('primary-sync');
  });

  it('reports an expired authorization without erasing cached events', async () => {
    const initial = cache();
    initial.events = [normalizeGoogleEvent(rawEvent('kept'), calendars[0])!];
    const api = {
      listEvents: vi.fn().mockRejectedValue(new GoogleCalendarApiError('unauthorized', 'expired', 401))
    };
    const result = await syncSelectedGoogleCalendars({
      accessToken: 'token',
      calendars,
      selectedCalendarIds: ['primary'],
      existingEvents: initial.events,
      existingSync: {},
      focusDate: new Date(2026, 11, 21),
      api
    });
    expect(result.authExpired).toBe(true);
    expect(result.events.map((item) => item.title)).toEqual(['Event kept']);
  });

  it('is a no-op when no calendars are selected', async () => {
    const initial = cache();
    initial.selectedCalendarIds = [];
    const api = { listEvents: vi.fn() };
    const result = await syncSelectedGoogleCalendars({
      accessToken: 'token',
      calendars,
      selectedCalendarIds: [],
      existingEvents: initial.events,
      existingSync: initial.sync,
      focusDate: new Date(2026, 11, 21),
      api
    });
    expect(api.listEvents).not.toHaveBeenCalled();
    expect(result.events).toBe(initial.events);
    expect(result.outcomes).toEqual([]);
    expect(result.lastSyncedAt).toBeNull();
  });
});
