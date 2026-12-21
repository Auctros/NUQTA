import { describe, expect, it } from 'vitest';
import {
  buildGoogleCalendarSyncWindow,
  emptyGoogleCalendarCache,
  eventOccursOnDate,
  isGoogleCalendarCache,
  mergeGoogleCalendarEvents,
  normalizeGoogleCalendars,
  normalizeGoogleEvent,
  primaryCalendarEmail,
  type GoogleCalendarEvent,
  type GoogleRawEvent
} from '../src/lib/integrations/googleCalendar/model';

const calendar = { id: 'primary', summary: 'Personal', backgroundColor: '#4285f4' };

const timed = (overrides: Partial<GoogleRawEvent> = {}): GoogleRawEvent => ({
  id: 'event-1',
  summary: 'Design review',
  start: { dateTime: '2026-12-21T10:00:00+02:00', timeZone: 'Africa/Cairo' },
  end: { dateTime: '2026-12-21T11:00:00+02:00', timeZone: 'Africa/Cairo' },
  ...overrides
});

describe('Google Calendar model', () => {
  it('normalizes a timed event into the local day and keeps the original time zone', () => {
    const event = normalizeGoogleEvent(timed(), calendar)!;
    expect(event.id).toBe('gcal:primary:event-1');
    expect(event.provider).toBe('google_calendar');
    expect(event.allDay).toBe(false);
    expect(event.startDate).toBe('2026-12-21');
    expect(event.startTime).toBe('10:00');
    expect(event.endTime).toBe('11:00');
    expect(event.timeZone).toBe('Africa/Cairo');
    expect(event.calendarColor).toBe('#4285f4');
  });

  it('places a late event on the user’s local day, not the UTC day', () => {
    const event = normalizeGoogleEvent(
      timed({
        start: { dateTime: '2026-12-21T23:30:00-05:00', timeZone: 'America/New_York' },
        end: { dateTime: '2026-12-22T00:30:00-05:00', timeZone: 'America/New_York' }
      }),
      calendar
    )!;
    expect(event.startDate).toBe('2026-12-22');
    expect(event.startTime).toBe('06:30');
  });

  it('keeps all-day dates as date strings and treats the end as exclusive', () => {
    const event = normalizeGoogleEvent(
      {
        id: 'all-day',
        summary: 'Holiday',
        start: { date: '2026-12-21' },
        end: { date: '2026-12-22' }
      },
      calendar
    )!;
    expect(event.allDay).toBe(true);
    expect(event.startDate).toBe('2026-12-21');
    expect(event.endDate).toBe('2026-12-22');
    expect(eventOccursOnDate(event, '2026-12-21')).toBe(true);
    expect(eventOccursOnDate(event, '2026-12-22')).toBe(false);
  });

  it('supports multi-day all-day events', () => {
    const event = normalizeGoogleEvent(
      { id: 'trip', summary: 'Trip', start: { date: '2026-12-21' }, end: { date: '2026-12-24' } },
      calendar
    )!;
    expect(eventOccursOnDate(event, '2026-12-21')).toBe(true);
    expect(eventOccursOnDate(event, '2026-12-23')).toBe(true);
    expect(eventOccursOnDate(event, '2026-12-24')).toBe(false);
  });

  it('keeps recurring instances and safe conference links', () => {
    const event = normalizeGoogleEvent(
      timed({
        recurringEventId: 'series-1',
        hangoutLink: 'https://meet.google.com/abc-defg-hij',
        htmlLink: 'https://www.google.com/calendar/event?eid=abc',
        description: '<b>Agenda</b>',
        location: 'Studio'
      }),
      calendar
    )!;
    expect(event.recurringEventId).toBe('series-1');
    expect(event.conferenceUrl).toBe('https://meet.google.com/abc-defg-hij');
    expect(event.htmlLink).toBe('https://www.google.com/calendar/event?eid=abc');
    expect(event.description).toBe('<b>Agenda</b>');
    expect(event.location).toBe('Studio');
  });

  it('rejects malformed or non-https links rather than rendering them', () => {
    const event = normalizeGoogleEvent(
      timed({ hangoutLink: 'javascript:alert(1)', htmlLink: 'http://example.com/event' }),
      calendar
    )!;
    expect(event.conferenceUrl).toBeUndefined();
    expect(event.htmlLink).toBeUndefined();
  });

  it('rejects a restored snapshot with unsafe links or colours', () => {
    const event = normalizeGoogleEvent(timed(), calendar)!;
    const base = emptyGoogleCalendarCache();
    expect(
      isGoogleCalendarCache({ ...base, events: [{ ...event, htmlLink: 'javascript:alert(1)' }] })
    ).toBe(false);
    expect(
      isGoogleCalendarCache({ ...base, events: [{ ...event, calendarColor: 'url(https://evil.test/x)' }] })
    ).toBe(false);
    expect(
      isGoogleCalendarCache({
        ...base,
        events: [{ ...event, htmlLink: 'https://calendar.google.com/event?eid=1' }]
      })
    ).toBe(true);
  });

  it('skips malformed events and keeps cancelled status for reconciliation', () => {
    expect(normalizeGoogleEvent({ id: 'no-start' }, calendar)).toBeNull();
    expect(normalizeGoogleEvent({ summary: 'no id', start: { date: '2026-12-21' } }, calendar)).toBeNull();
    expect(normalizeGoogleEvent(timed({ start: { date: 'not-a-date' } }), calendar)).toBeNull();
    const cancelled = normalizeGoogleEvent(timed({ status: 'cancelled' }), calendar)!;
    expect(cancelled.status).toBe('cancelled');
  });

  it('merges by identity, updates in place, and removes deleted events for one calendar only', () => {
    const first = normalizeGoogleEvent(timed({ id: 'keep', summary: 'Old title' }), calendar)!;
    const removed = normalizeGoogleEvent(timed({ id: 'removed' }), calendar)!;
    const otherCalendar = normalizeGoogleEvent(timed({ id: 'other' }), {
      id: 'work',
      summary: 'Work'
    })!;
    const updated = normalizeGoogleEvent(timed({ id: 'keep', summary: 'New title' }), calendar)!;
    const duplicate = normalizeGoogleEvent(timed({ id: 'keep', summary: 'Duplicate' }), calendar)!;

    const merged = mergeGoogleCalendarEvents(
      [first, removed, otherCalendar],
      [duplicate, updated],
      'primary'
    );
    const primary = merged.filter((event) => event.calendarId === 'primary');
    expect(primary).toHaveLength(1);
    expect(primary[0].title).toBe('New title');
    expect(merged.some((event) => event.calendarId === 'work')).toBe(true);
  });

  it('preserves untouched events in merge mode and replaces them in full mode', () => {
    const kept = normalizeGoogleEvent(timed({ id: 'kept' }), calendar)!;
    const changed = normalizeGoogleEvent(timed({ id: 'changed' }), calendar)!;
    const updated = normalizeGoogleEvent(timed({ id: 'changed', summary: 'New title' }), calendar)!;
    const added = normalizeGoogleEvent(timed({ id: 'added', summary: 'Event added' }), calendar)!;

    const merged = mergeGoogleCalendarEvents([kept, changed], [updated, added], 'primary', 'merge');
    expect(merged.map((event) => event.title).sort()).toEqual([
      'Design review',
      'Event added',
      'New title'
    ]);

    const replaced = mergeGoogleCalendarEvents([kept, changed], [updated, added], 'primary', 'replace');
    expect(replaced.map((event) => event.title).sort()).toEqual(['Event added', 'New title']);
  });

  it('drops a cancelled event during a full refresh', () => {
    const existing = normalizeGoogleEvent(timed({ id: 'gone' }), calendar)!;
    const cancelled = normalizeGoogleEvent(timed({ id: 'gone', status: 'cancelled' }), calendar)!;
    expect(mergeGoogleCalendarEvents([existing], [cancelled], 'primary')).toEqual([]);
  });

  it('treats a timed event that crosses midnight as occurring on both days', () => {
    const event = normalizeGoogleEvent(
      timed({
        start: { dateTime: '2026-12-21T23:00:00+02:00', timeZone: 'Africa/Cairo' },
        end: { dateTime: '2026-12-22T01:00:00+02:00', timeZone: 'Africa/Cairo' }
      }),
      calendar
    )!;
    expect(eventOccursOnDate(event, '2026-12-21')).toBe(true);
    expect(eventOccursOnDate(event, '2026-12-22')).toBe(true);
    expect(eventOccursOnDate(event, '2026-12-23')).toBe(false);
  });

  it('sorts calendars with the primary first and drops deleted records', () => {
    const calendars = normalizeGoogleCalendars([
      { id: 'work', summary: 'Work', accessRole: 'reader' },
      { id: 'me@example.com', summary: 'Personal', primary: true, accessRole: 'owner' },
      { id: 'gone', summary: 'Gone', deleted: true }
    ]);
    expect(calendars.map((item) => item.id)).toEqual(['me@example.com', 'work']);
    expect(primaryCalendarEmail(calendars)).toBe('me@example.com');
  });

  it('builds a bounded sync window with a buffer', () => {
    const window = buildGoogleCalendarSyncWindow(new Date(2026, 11, 21));
    expect(window.windowStart).toBe('2026-05-30');
    expect(window.windowEnd).toBe('2028-01-03');
    expect(Date.parse(window.timeMin)).toBeLessThan(Date.parse(window.timeMax));
  });

  it('validates the cache shape and rejects an empty or unknown version', () => {
    const cache = emptyGoogleCalendarCache();
    expect(isGoogleCalendarCache(cache)).toBe(true);
    expect(isGoogleCalendarCache({ ...cache, version: 99 })).toBe(false);
    expect(isGoogleCalendarCache({ ...cache, events: [{ id: 'bad' }] })).toBe(false);
    expect(isGoogleCalendarCache(null)).toBe(false);
  });
});
