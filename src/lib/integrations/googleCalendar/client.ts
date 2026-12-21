import {
  GOOGLE_CALENDAR_API_BASE,
  GOOGLE_CALENDAR_MAX_PAGES,
  GOOGLE_CALENDAR_MAX_RESULTS,
  GOOGLE_OAUTH_REVOKE_URL
} from './config';
import type { GoogleRawCalendar, GoogleRawEvent } from './model';

/**
 * The only browser module allowed to call Google. It sends the short-lived OAuth
 * access token in an Authorization header, never in a URL, a log line, or an error
 * message. The access token itself is held by identity.ts in memory.
 */
export type GoogleCalendarErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'api_disabled'
  | 'rate_limited'
  | 'not_found'
  | 'gone'
  | 'network'
  | 'timeout'
  | 'invalid_response'
  | 'pagination'
  | 'server'
  | 'unknown';

export class GoogleCalendarApiError extends Error {
  readonly code: GoogleCalendarErrorCode;
  readonly status: number | null;
  readonly detail?: string;

  constructor(code: GoogleCalendarErrorCode, message: string, status: number | null = null, detail?: string) {
    super(message);
    this.name = 'GoogleCalendarApiError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export function isGoogleCalendarApiError(error: unknown): error is GoogleCalendarApiError {
  return error instanceof GoogleCalendarApiError;
}

interface CalendarListResponse {
  items?: GoogleRawCalendar[];
  nextPageToken?: string;
}

interface EventsListResponse {
  items?: GoogleRawEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

export interface GoogleEventsPage {
  items: GoogleRawEvent[];
  nextSyncToken?: string;
}

export interface GoogleCalendarRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 20_000;

function errorFromStatus(status: number, body: unknown): GoogleCalendarApiError {
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const apiError =
    typeof record.error === 'object' && record.error !== null
      ? (record.error as Record<string, unknown>)
      : {};
  const errors = Array.isArray(apiError.errors) ? apiError.errors : [];
  const reason =
    errors.length > 0 && typeof errors[0] === 'object' && errors[0] !== null
      ? String((errors[0] as Record<string, unknown>).reason ?? '')
      : '';
  const detail =
    typeof apiError.message === 'string' ? apiError.message.slice(0, 240) : undefined;

  if (status === 401) {
    return new GoogleCalendarApiError('unauthorized', 'Google authorization expired.', status, detail);
  }
  if (status === 429 || reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') {
    return new GoogleCalendarApiError(
      'rate_limited',
      'Google is rate-limiting requests. Try again in a moment.',
      status,
      detail
    );
  }
  if (status === 404) {
    return new GoogleCalendarApiError('not_found', 'The Google calendar could not be found.', status, detail);
  }
  if (status === 410) {
    return new GoogleCalendarApiError(
      'gone',
      'The Google sync token expired. A full refresh is required.',
      status,
      detail
    );
  }
  if (status === 403) {
    if (reason === 'accessNotConfigured' || reason === 'serviceDisabled') {
      return new GoogleCalendarApiError(
        'api_disabled',
        'Google Calendar API is not enabled for this Google Cloud project.',
        status,
        detail
      );
    }
    return new GoogleCalendarApiError(
      'forbidden',
      'Google denied access to this calendar. Reconnect and approve read-only access.',
      status,
      detail
    );
  }
  if (status >= 500) {
    return new GoogleCalendarApiError('server', 'Google Calendar is temporarily unavailable.', status, detail);
  }
  return new GoogleCalendarApiError('unknown', `Google Calendar request failed (${status}).`, status, detail);
}

async function requestJson<T>(
  url: string,
  accessToken: string,
  options: GoogleCalendarRequestOptions = {}
): Promise<T> {
  if (!accessToken) {
    throw new GoogleCalendarApiError('unauthorized', 'Connect Google Calendar to continue.');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort();
  options.signal?.addEventListener('abort', abortFromCaller);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new GoogleCalendarApiError(
        'timeout',
        options.signal?.aborted ? 'Google Calendar request was cancelled.' : 'Google Calendar did not respond in time.'
      );
    }
    throw new GoogleCalendarApiError(
      'network',
      'Could not reach Google Calendar. Check your connection and try again.'
    );
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    if (response.ok) {
      throw new GoogleCalendarApiError('invalid_response', 'Google Calendar returned an unreadable response.', response.status);
    }
  }

  if (!response.ok) throw errorFromStatus(response.status, body);
  if (typeof body !== 'object' || body === null) {
    throw new GoogleCalendarApiError('invalid_response', 'Google Calendar returned an unexpected response.', response.status);
  }
  return body as T;
}

export async function listGoogleCalendars(
  accessToken: string,
  options: GoogleCalendarRequestOptions = {}
): Promise<GoogleRawCalendar[]> {
  const items: GoogleRawCalendar[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < GOOGLE_CALENDAR_MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ maxResults: '250', minAccessRole: 'reader' });
    if (pageToken) params.set('pageToken', pageToken);
    const result = await requestJson<CalendarListResponse>(
      `${GOOGLE_CALENDAR_API_BASE}/users/me/calendarList?${params.toString()}`,
      accessToken,
      options
    );
    if (Array.isArray(result.items)) items.push(...result.items);
    if (!result.nextPageToken) return items;
    pageToken = result.nextPageToken;
  }
  throw new GoogleCalendarApiError('pagination', 'Google returned too many calendar pages.');
}

export interface GoogleEventRange {
  timeMin: string;
  timeMax: string;
}

/**
 * Event retrieval with correct `nextPageToken` handling.
 *
 * A full-range read uses `singleEvents=true` (expand recurring instances) and
 * `orderBy=startTime` (chronological pages). An incremental read passes `syncToken`
 * instead and must omit `timeMin`/`timeMax`/`orderBy`, which Google rejects alongside a
 * sync token. `nextSyncToken` is only returned on the final page.
 */
export async function listGoogleEventsPage(
  accessToken: string,
  calendarId: string,
  range: GoogleEventRange,
  options: GoogleCalendarRequestOptions & { syncToken?: string } = {}
): Promise<GoogleEventsPage> {
  const items: GoogleRawEvent[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;
  for (let page = 0; page < GOOGLE_CALENDAR_MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      maxResults: String(GOOGLE_CALENDAR_MAX_RESULTS)
    });
    // A syncToken is incompatible with timeMin/timeMax/orderBy. Incremental syncs
    // therefore ask only for changes and keep the expansion of recurring instances.
    if (options.syncToken) {
      params.set('syncToken', options.syncToken);
      params.set('singleEvents', 'true');
    } else {
      params.set('singleEvents', 'true');
      params.set('orderBy', 'startTime');
      params.set('timeMin', range.timeMin);
      params.set('timeMax', range.timeMax);
    }
    if (pageToken) params.set('pageToken', pageToken);
    const result = await requestJson<EventsListResponse>(
      `${GOOGLE_CALENDAR_API_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      accessToken,
      options
    );
    if (Array.isArray(result.items)) items.push(...result.items);
    if (result.nextSyncToken) nextSyncToken = result.nextSyncToken;
    if (!result.nextPageToken) return { items, nextSyncToken };
    pageToken = result.nextPageToken;
  }
  throw new GoogleCalendarApiError('pagination', 'Google returned too many event pages.');
}

export async function listGoogleEvents(
  accessToken: string,
  calendarId: string,
  range: GoogleEventRange,
  options: GoogleCalendarRequestOptions & { syncToken?: string } = {}
): Promise<GoogleRawEvent[]> {
  return (await listGoogleEventsPage(accessToken, calendarId, range, options)).items;
}

/** Best-effort revocation. Local disconnection must not depend on this succeeding. */
export async function revokeGoogleToken(
  accessToken: string,
  options: GoogleCalendarRequestOptions = {}
): Promise<void> {
  if (!accessToken) return;
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    await fetchImpl(GOOGLE_OAUTH_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `token=${encodeURIComponent(accessToken)}`,
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal
    });
  } catch {
    // Revocation is a courtesy; the local token is already discarded.
  } finally {
    window.clearTimeout(timeout);
  }
}
