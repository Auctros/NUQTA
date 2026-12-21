import { describe, expect, it } from 'vitest';
import { NuqtaStorageEngine } from '../src/lib/storage';
import { NuqtaIndexedDB, STORES } from '../src/lib/indexedDB';
import {
  emptyGoogleCalendarCache,
  normalizeGoogleCalendars,
  normalizeGoogleEvent,
  type GoogleCalendarCache
} from '../src/lib/integrations/googleCalendar/model';

const KEY = 'nuqta_google_calendar_v1';

function sampleCache(): GoogleCalendarCache {
  const calendars = normalizeGoogleCalendars([
    { id: 'primary', summary: 'Personal', primary: true, accessRole: 'owner' }
  ]);
  return {
    ...emptyGoogleCalendarCache(),
    account: { email: 'me@example.com' },
    calendars,
    selectedCalendarIds: ['primary'],
    events: [
      normalizeGoogleEvent(
        {
          id: 'e1',
          summary: 'Planning',
          start: { date: '2026-12-21' },
          end: { date: '2026-12-22' }
        },
        calendars[0]
      )!
    ],
    lastSyncedAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z'
  };
}

describe('Google Calendar local storage', () => {
  it('persists a validated snapshot without any token or secret field', () => {
    const cache = sampleCache();
    expect(NuqtaStorageEngine.saveGoogleCalendarCache(cache)).toBe(true);
    const raw = localStorage.getItem(KEY) ?? '';
    expect(raw).toContain('me@example.com');
    expect(raw).not.toContain('access_token');
    expect(raw).not.toContain('Bearer');
    expect(NuqtaStorageEngine.getGoogleCalendarCache()).toMatchObject({
      account: { email: 'me@example.com' },
      selectedCalendarIds: ['primary']
    });
  });

  it('rejects an invalid snapshot instead of writing it', () => {
    expect(NuqtaStorageEngine.saveGoogleCalendarCache({ version: 99 } as unknown as GoogleCalendarCache)).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('returns an empty cache for an unreadable value and does not crash', () => {
    localStorage.setItem(KEY, '{not json');
    expect(NuqtaStorageEngine.getGoogleCalendarCache().events).toEqual([]);
  });

  it('recovers a missing localStorage value from the IndexedDB mirror', async () => {
    expect(NuqtaStorageEngine.saveGoogleCalendarCache(sampleCache())).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    localStorage.removeItem(KEY);
    await expect(NuqtaStorageEngine.recoverGoogleCalendarFromMirrorIfNeeded()).resolves.toBe(true);
    expect(NuqtaStorageEngine.getGoogleCalendarCache().events[0].title).toBe('Planning');
  });

  it('clears both localStorage and the mirror on disconnect', async () => {
    expect(NuqtaStorageEngine.saveGoogleCalendarCache(sampleCache())).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await expect(NuqtaStorageEngine.clearGoogleCalendarCache()).resolves.toBe(true);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(await NuqtaIndexedDB.getAll(STORES.GOOGLE_CALENDAR)).toEqual([]);
  });
});
