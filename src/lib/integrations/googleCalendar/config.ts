import { GOOGLE_CALENDAR_SCOPE } from './model';

export const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
export const GOOGLE_IDENTITY_SCRIPT = 'https://accounts.google.com/gsi/client';
export const GOOGLE_OAUTH_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_CALENDAR_SCOPES = [GOOGLE_CALENDAR_SCOPE] as const;
export const GOOGLE_CALENDAR_MAX_RESULTS = 2500;
export const GOOGLE_CALENDAR_MAX_PAGES = 25;

const PLACEHOLDER = /^(your|replace|example|changeme|todo)/i;
const CLIENT_ID_PATTERN = /^[0-9]+-[a-z0-9_-]+\.apps\.googleusercontent\.com$/i;

/** The OAuth client ID is public by design; a client secret must never be added here. */
export function getGoogleCalendarClientId(): string {
  const raw = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  return typeof raw === 'string' ? raw.trim() : '';
}

export type GoogleCalendarConfigProblem = 'missing_client_id' | 'invalid_client_id' | null;

export function googleCalendarConfigProblem(clientId = getGoogleCalendarClientId()): GoogleCalendarConfigProblem {
  if (!clientId || PLACEHOLDER.test(clientId)) return 'missing_client_id';
  if (!CLIENT_ID_PATTERN.test(clientId)) return 'invalid_client_id';
  return null;
}

export function isGoogleCalendarConfigured(clientId = getGoogleCalendarClientId()): boolean {
  return googleCalendarConfigProblem(clientId) === null;
}

export function googleCalendarConfigMessage(
  problem: Exclude<GoogleCalendarConfigProblem, null>,
  isAr: boolean
): string {
  if (problem === 'invalid_client_id') {
    return isAr
      ? 'معرّف عميل Google غير صالح. يجب أن ينتهي بـ .apps.googleusercontent.com.'
      : 'The Google client ID is invalid. It must end with .apps.googleusercontent.com.';
  }
  return isAr
    ? 'أضف VITE_GOOGLE_CLIENT_ID إلى بيئة البناء لتفعيل تقويم Google.'
    : 'Add VITE_GOOGLE_CLIENT_ID to the build environment to enable Google Calendar.';
}
