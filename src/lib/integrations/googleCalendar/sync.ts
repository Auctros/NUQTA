import { isGoogleCalendarApiError, type GoogleEventsPage } from './client';
import {
  buildGoogleCalendarSyncWindow,
  mergeGoogleCalendarEvents,
  normalizeGoogleEvents,
  type GoogleCalendarEvent,
  type GoogleCalendarSummary,
  type GoogleCalendarSyncMeta
} from './model';

export interface GoogleCalendarReader {
  listEvents: (
    accessToken: string,
    calendarId: string,
    range: { timeMin: string; timeMax: string },
    options?: { syncToken?: string }
  ) => Promise<GoogleEventsPage>;
}

export interface SyncSelectedGoogleCalendarsInput {
  accessToken: string;
  calendars: GoogleCalendarSummary[];
  selectedCalendarIds: string[];
  existingEvents: GoogleCalendarEvent[];
  existingSync: Record<string, GoogleCalendarSyncMeta>;
  focusDate?: Date;
  now?: string;
  api: GoogleCalendarReader;
}

export interface GoogleCalendarSyncOutcome {
  calendarId: string;
  events: GoogleCalendarEvent[];
  meta: GoogleCalendarSyncMeta;
  ok: boolean;
  error?: string;
  errorCode?: string;
}

export interface SyncSelectedGoogleCalendarsResult {
  outcomes: GoogleCalendarSyncOutcome[];
  events: GoogleCalendarEvent[];
  sync: Record<string, GoogleCalendarSyncMeta>;
  lastSyncedAt: string | null;
  authExpired: boolean;
}

/**
 * Refresh every selected calendar independently.
 *
 * A failure for one calendar leaves that calendar's previous events and last-successful
 * timestamp intact; a success replaces only that calendar's range snapshot. Native
 * NUQTA data is never in this array, so a Google failure cannot erase it.
 */
export async function syncSelectedGoogleCalendars({
  accessToken,
  calendars,
  selectedCalendarIds,
  existingEvents,
  existingSync,
  focusDate = new Date(),
  now = new Date().toISOString(),
  api
}: SyncSelectedGoogleCalendarsInput): Promise<SyncSelectedGoogleCalendarsResult> {
  const selected = new Set(selectedCalendarIds);
  const calendarById = new Map(calendars.map((calendar) => [calendar.id, calendar]));
  const window = buildGoogleCalendarSyncWindow(focusDate);
  const outcomes: GoogleCalendarSyncOutcome[] = [];
  let events = existingEvents;
  const sync: Record<string, GoogleCalendarSyncMeta> = { ...existingSync };
  let anySuccess = false;
  let authExpired = false;

  for (const calendarId of selectedCalendarIds) {
    const calendar = calendarById.get(calendarId);
    if (!calendar) {
      events = events.filter((event) => event.calendarId !== calendarId);
      outcomes.push({
        calendarId,
        events,
        meta: { ...(existingSync[calendarId] ?? {}), lastError: 'Calendar is no longer available.' },
        ok: false,
        error: 'Calendar is no longer available.',
        errorCode: 'not_found'
      });
      continue;
    }

    try {
      const previous = existingSync[calendarId];
      let page: GoogleEventsPage;
      let incremental = false;
      try {
        page = await api.listEvents(
          accessToken,
          calendarId,
          { timeMin: window.timeMin, timeMax: window.timeMax },
          { syncToken: previous?.syncToken }
        );
        incremental = Boolean(previous?.syncToken);
      } catch (error) {
        // A sync token expires when Google has retained changes for too long. Clear it
        // and take one full-range snapshot instead of leaving the calendar stale.
        if (!isGoogleCalendarApiError(error) || error.code !== 'gone') throw error;
        page = await api.listEvents(accessToken, calendarId, {
          timeMin: window.timeMin,
          timeMax: window.timeMax
        });
      }
      const normalized = normalizeGoogleEvents(page.items, calendar);
      const nextEvents = mergeGoogleCalendarEvents(
        events,
        normalized,
        calendarId,
        incremental ? 'merge' : 'replace'
      );
      events = nextEvents;
      const meta: GoogleCalendarSyncMeta = {
        lastSyncedAt: now,
        windowStart: window.windowStart,
        windowEnd: window.windowEnd,
        syncToken: page.nextSyncToken
      };
      sync[calendarId] = meta;
      outcomes.push({ calendarId, events: nextEvents, meta, ok: true });
      anySuccess = true;
    } catch (error) {
      const code = isGoogleCalendarApiError(error) ? error.code : 'unknown';
      if (code === 'unauthorized') authExpired = true;
      const message =
        error instanceof Error
          ? error.message
          : 'Google Calendar could not be refreshed.';
      sync[calendarId] = {
        ...(existingSync[calendarId] ?? {}),
        lastError: message
      };
      outcomes.push({
        calendarId,
        events,
        meta: sync[calendarId],
        ok: false,
        error: message,
        errorCode: code
      });
    }
  }

  return {
    outcomes,
    events,
    sync,
    lastSyncedAt: anySuccess ? now : null,
    authExpired
  };
}
