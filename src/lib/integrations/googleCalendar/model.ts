import { addDaysToKey, isDateKey, localDateKey, localTimeKey, parseDateKey } from '../../dateKey';

/**
 * The local cache is deliberately provider-shaped, not a second calendar model.
 * Native NUQTA events remain tasks in `nuqta_tasks_v1`; this module only describes
 * the read-only Google Calendar snapshot that the calendar view renders alongside
 * them. No OAuth credential ever belongs in this shape.
 */
export const GOOGLE_CALENDAR_PROVIDER = 'google_calendar' as const;
export const GOOGLE_CALENDAR_CACHE_VERSION = 1 as const;
export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  description?: string;
  primary: boolean;
  accessRole: string;
  backgroundColor?: string;
  foregroundColor?: string;
  timeZone?: string;
  hidden?: boolean;
}

export type GoogleCalendarEventStatus = 'confirmed' | 'tentative' | 'cancelled';

export interface GoogleCalendarEvent {
  /** Stable local identity: `gcal:<calendarId>:<googleEventId>`. */
  id: string;
  provider: typeof GOOGLE_CALENDAR_PROVIDER;
  providerEventId: string;
  calendarId: string;
  calendarSummary: string;
  title: string;
  description?: string;
  location?: string;
  /** Original Google value: an ISO date-time for timed events, a date for all-day events. */
  start: string;
  end: string;
  /** Local display day for timed events; the original date for all-day events. */
  startDate: string;
  /** All-day end is exclusive, exactly as Google returns it. */
  endDate: string;
  startTime?: string;
  endTime?: string;
  allDay: boolean;
  status: GoogleCalendarEventStatus;
  timeZone?: string;
  conferenceUrl?: string;
  htmlLink?: string;
  recurringEventId?: string;
  updated?: string;
  organizer?: string;
  /** Calendar colour supplied by the user's Google account; never used as a theme colour. */
  calendarColor?: string;
}

export interface GoogleCalendarSyncMeta {
  lastSyncedAt?: string;
  lastError?: string;
  windowStart?: string;
  windowEnd?: string;
  /** Google incremental-sync token; absent after a full refresh or a 410 recovery. */
  syncToken?: string;
}

export interface GoogleCalendarCache {
  version: typeof GOOGLE_CALENDAR_CACHE_VERSION;
  account: { email?: string } | null;
  calendars: GoogleCalendarSummary[];
  selectedCalendarIds: string[];
  events: GoogleCalendarEvent[];
  sync: Record<string, GoogleCalendarSyncMeta>;
  /** Last successful refresh across all selected calendars. */
  lastSyncedAt: string | null;
  updatedAt: string | null;
}

export interface GoogleRawEventDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface GoogleRawEvent {
  id?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleRawEventDateTime;
  end?: GoogleRawEventDateTime;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string }> };
  recurringEventId?: string;
  updated?: string;
  organizer?: { email?: string; displayName?: string };
}

export interface GoogleRawCalendar {
  id?: string;
  summary?: string;
  description?: string;
  primary?: boolean;
  accessRole?: string;
  backgroundColor?: string;
  foregroundColor?: string;
  timeZone?: string;
  hidden?: boolean;
  deleted?: boolean;
}

export interface GoogleCalendarSyncWindow {
  timeMin: string;
  timeMax: string;
  windowStart: string;
  windowEnd: string;
}

export function emptyGoogleCalendarCache(): GoogleCalendarCache {
  return {
    version: GOOGLE_CALENDAR_CACHE_VERSION,
    account: null,
    calendars: [],
    selectedCalendarIds: [],
    events: [],
    sync: {},
    lastSyncedAt: null,
    updatedAt: null
  };
}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const safeHttpsUrl = (value: unknown): string | undefined => {
  const text = asString(value);
  return text && /^https:\/\//i.test(text) ? text : undefined;
};

const safeColor = (value: unknown): string | undefined => {
  const text = asString(value);
  return text && /^#[0-9a-f]{6}$/i.test(text) ? text : undefined;
};

const normalizeCalendar = (raw: GoogleRawCalendar): GoogleCalendarSummary | null => {
  const id = asString(raw.id);
  if (!id || raw.deleted) return null;
  return {
    id,
    summary: asString(raw.summary) ?? id,
    description: asString(raw.description),
    primary: raw.primary === true,
    accessRole: asString(raw.accessRole) ?? 'reader',
    backgroundColor: safeColor(raw.backgroundColor),
    foregroundColor: safeColor(raw.foregroundColor),
    timeZone: asString(raw.timeZone),
    hidden: raw.hidden === true
  };
};

export function normalizeGoogleCalendars(raw: GoogleRawCalendar[]): GoogleCalendarSummary[] {
  const byId = new Map<string, GoogleCalendarSummary>();
  for (const item of raw) {
    const calendar = normalizeCalendar(item);
    if (calendar) byId.set(calendar.id, calendar);
  }
  return [...byId.values()].sort((a, b) => {
    if (a.primary !== b.primary) return a.primary ? -1 : 1;
    return a.summary.localeCompare(b.summary);
  });
}

/**
 * Convert one Google event into the local read-only shape.
 *
 * All-day events keep their date strings untouched: constructing a Date from a bare
 * `YYYY-MM-DD` would parse it as UTC midnight and move it a day in many time zones.
 * Timed events keep the original date-time for the detail view and gain local day/time
 * keys for grouping, so a 23:00 event lands on the user's local day, not the UTC day.
 */
export function normalizeGoogleEvent(
  raw: GoogleRawEvent,
  calendar: Pick<GoogleCalendarSummary, 'id' | 'summary' | 'backgroundColor'>
): GoogleCalendarEvent | null {
  const providerEventId = asString(raw.id);
  if (!providerEventId) return null;

  const status: GoogleCalendarEventStatus =
    raw.status === 'cancelled' ? 'cancelled' : raw.status === 'tentative' ? 'tentative' : 'confirmed';
  const title = asString(raw.summary) ?? '';
  const description = asString(raw.description)?.slice(0, 8000);
  const location = asString(raw.location);
  const conferenceUrl =
    safeHttpsUrl(raw.hangoutLink) ??
    safeHttpsUrl(
      raw.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri
    );
  const htmlLink = safeHttpsUrl(raw.htmlLink);
  const organizer = asString(raw.organizer?.displayName) ?? asString(raw.organizer?.email);

  const base = {
    id: `gcal:${calendar.id}:${providerEventId}`,
    provider: GOOGLE_CALENDAR_PROVIDER,
    providerEventId,
    calendarId: calendar.id,
    calendarSummary: calendar.summary,
    title,
    description,
    location,
    status,
    conferenceUrl,
    htmlLink,
    recurringEventId: asString(raw.recurringEventId),
    updated: asString(raw.updated),
    organizer,
    calendarColor: safeColor(calendar.backgroundColor)
  } as const;

  const startDateValue = raw.start?.date;
  if (startDateValue) {
    if (!isDateKey(startDateValue)) return null;
    const rawEnd = raw.end?.date;
    const endDate =
      rawEnd && isDateKey(rawEnd) && rawEnd > startDateValue
        ? rawEnd
        : addDaysToKey(startDateValue, 1);
    return {
      ...base,
      start: startDateValue,
      end: endDate,
      startDate: startDateValue,
      endDate,
      allDay: true,
      timeZone: asString(raw.start?.timeZone)
    };
  }

  const startDateTime = asString(raw.start?.dateTime);
  if (!startDateTime) return null;
  const start = new Date(startDateTime);
  if (Number.isNaN(start.getTime())) return null;

  const endDateTime = asString(raw.end?.dateTime) ?? startDateTime;
  const parsedEnd = new Date(endDateTime);
  const end = Number.isNaN(parsedEnd.getTime()) || parsedEnd.getTime() < start.getTime() ? start : parsedEnd;

  return {
    ...base,
    start: startDateTime,
    end: endDateTime,
    startDate: localDateKey(start),
    endDate: localDateKey(end),
    startTime: localTimeKey(start),
    endTime: localTimeKey(end),
    allDay: false,
    timeZone: asString(raw.start?.timeZone) ?? asString(raw.end?.timeZone)
  };
}

export function normalizeGoogleEvents(
  raw: GoogleRawEvent[],
  calendar: Pick<GoogleCalendarSummary, 'id' | 'summary' | 'backgroundColor'>
): GoogleCalendarEvent[] {
  const byId = new Map<string, GoogleCalendarEvent>();
  for (const item of raw) {
    const event = normalizeGoogleEvent(item, calendar);
    if (event) byId.set(event.id, event);
  }
  return [...byId.values()];
}

/** True when an event is visible on a local day key. All-day end is exclusive. */
export function eventOccursOnDate(event: GoogleCalendarEvent, dateKey: string): boolean {
  if (!isDateKey(dateKey)) return false;
  if (event.allDay) {
    return dateKey >= event.startDate && dateKey < event.endDate;
  }

  const dayStart = parseDateKey(dateKey);
  if (!dayStart) return false;
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  if (start === end) return localDateKey(new Date(start)) === dateKey;
  return start < dayEnd.getTime() && end > dayStart.getTime();
}

/** All-day events sort before timed events; timed events sort by their real instant. */
export function eventSortValue(event: GoogleCalendarEvent): number {
  if (event.allDay) return -1;
  const value = Date.parse(event.start);
  return Number.isNaN(value) ? Number.MAX_SAFE_INTEGER : value;
}

export function compareGoogleEvents(a: GoogleCalendarEvent, b: GoogleCalendarEvent): number {
  const byTime = eventSortValue(a) - eventSortValue(b);
  if (byTime !== 0) return byTime;
  return a.title.localeCompare(b.title);
}

/**
 * Replace one calendar's cached events with a fresh range snapshot.
 *
 * A full-range refresh is intentional in phase one: it is the only way to guarantee
 * that an event deleted in Google (including an entire recurring series) disappears
 * locally. Other calendars and every native NUQTA task are untouched. Only
 * `source === google_calendar` records are ever removed.
 */
export type GoogleCalendarMergeMode = 'replace' | 'merge';

/**
 * Fold one calendar's page into the cache.
 *
 * A full-range refresh is authoritative for its window, so `replace` drops that
 * calendar's old rows. An incremental `syncToken` response contains only changed
 * events, so `merge` keeps the unchanged rows and overlays the changes; otherwise
 * one edited event would delete every untouched event in the calendar.
 */
export function mergeGoogleCalendarEvents(
  existing: GoogleCalendarEvent[],
  incoming: GoogleCalendarEvent[],
  calendarId: string,
  mode: GoogleCalendarMergeMode = 'replace'
): GoogleCalendarEvent[] {
  const byId = new Map<string, GoogleCalendarEvent>();
  for (const event of existing) {
    if (event.provider !== GOOGLE_CALENDAR_PROVIDER || event.calendarId !== calendarId) {
      byId.set(event.id, event);
    } else if (mode === 'merge') {
      byId.set(event.id, event);
    }
  }
  for (const event of incoming) {
    if (event.provider !== GOOGLE_CALENDAR_PROVIDER || event.calendarId !== calendarId) continue;
    if (event.status === 'cancelled') {
      byId.delete(event.id);
      continue;
    }
    byId.set(event.id, event);
  }
  return [...byId.values()].sort(compareGoogleEvents);
}

/**
 * Bounded refresh window: six months back, twelve months forward, plus a small buffer
 * so an all-day event at the edge is not lost. This is deliberately not an unlimited
 * historical pull.
 */
export function buildGoogleCalendarSyncWindow(focusDate: Date = new Date()): GoogleCalendarSyncWindow {
  const start = new Date(focusDate.getFullYear(), focusDate.getMonth() - 6, 1);
  start.setDate(start.getDate() - 2);
  const end = new Date(focusDate.getFullYear(), focusDate.getMonth() + 13, 1);
  end.setDate(end.getDate() + 2);
  return {
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    windowStart: localDateKey(start),
    windowEnd: localDateKey(end)
  };
}

export function primaryCalendarEmail(calendars: GoogleCalendarSummary[]): string | undefined {
  const primary = calendars.find((calendar) => calendar.primary);
  if (primary?.id.includes('@')) return primary.id;
  const withEmail = calendars.find((calendar) => calendar.id.includes('@'));
  return withEmail?.id;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isStringOrUndefined = (value: unknown): boolean => value === undefined || typeof value === 'string';
const isHttpsOrUndefined = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && /^https:\/\//i.test(value));
const isSafeColorOrUndefined = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value));

function isCalendarSummary(value: unknown): value is GoogleCalendarSummary {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.summary === 'string' &&
    typeof value.primary === 'boolean' &&
    typeof value.accessRole === 'string' &&
    isStringOrUndefined(value.description) &&
    isSafeColorOrUndefined(value.backgroundColor) &&
    isSafeColorOrUndefined(value.foregroundColor) &&
    isStringOrUndefined(value.timeZone) &&
    (value.hidden === undefined || typeof value.hidden === 'boolean')
  );
}

function isGoogleCalendarEvent(value: unknown): value is GoogleCalendarEvent {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.provider === GOOGLE_CALENDAR_PROVIDER &&
    typeof value.providerEventId === 'string' &&
    typeof value.calendarId === 'string' &&
    typeof value.calendarSummary === 'string' &&
    typeof value.title === 'string' &&
    typeof value.start === 'string' &&
    typeof value.end === 'string' &&
    typeof value.startDate === 'string' &&
    typeof value.endDate === 'string' &&
    typeof value.allDay === 'boolean' &&
    (value.status === 'confirmed' || value.status === 'tentative' || value.status === 'cancelled') &&
    isStringOrUndefined(value.description) &&
    isStringOrUndefined(value.location) &&
    isStringOrUndefined(value.startTime) &&
    isStringOrUndefined(value.endTime) &&
    isStringOrUndefined(value.timeZone) &&
    isHttpsOrUndefined(value.conferenceUrl) &&
    isHttpsOrUndefined(value.htmlLink) &&
    isStringOrUndefined(value.recurringEventId) &&
    isStringOrUndefined(value.updated) &&
    isStringOrUndefined(value.organizer) &&
    isSafeColorOrUndefined(value.calendarColor)
  );
}

export function isGoogleCalendarCache(value: unknown): value is GoogleCalendarCache {
  if (!isRecord(value) || value.version !== GOOGLE_CALENDAR_CACHE_VERSION) return false;
  if (value.account !== null && !isRecord(value.account)) return false;
  if (value.account !== null && value.account !== undefined) {
    if (!isStringOrUndefined((value.account as Record<string, unknown>).email)) return false;
  }
  if (!Array.isArray(value.calendars) || !value.calendars.every(isCalendarSummary)) return false;
  if (!Array.isArray(value.selectedCalendarIds) || !value.selectedCalendarIds.every((id) => typeof id === 'string')) {
    return false;
  }
  if (!Array.isArray(value.events) || !value.events.every(isGoogleCalendarEvent)) return false;
  if (!isRecord(value.sync)) return false;
  for (const meta of Object.values(value.sync)) {
    if (!isRecord(meta)) return false;
    if (
      !isStringOrUndefined(meta.lastSyncedAt) ||
      !isStringOrUndefined(meta.lastError) ||
      !isStringOrUndefined(meta.windowStart) ||
      !isStringOrUndefined(meta.windowEnd)
    ) {
      return false;
    }
  }
  return (
    (value.lastSyncedAt === null || typeof value.lastSyncedAt === 'string') &&
    (value.updatedAt === null || typeof value.updatedAt === 'string')
  );
}
