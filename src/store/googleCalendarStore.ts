import { create } from 'zustand';
import { NuqtaStorageEngine } from '../lib/storage';
import {
  emptyGoogleCalendarCache,
  normalizeGoogleCalendars,
  primaryCalendarEmail,
  type GoogleCalendarCache
} from '../lib/integrations/googleCalendar/model';
import {
  getGoogleCalendarClientId,
  googleCalendarConfigMessage,
  googleCalendarConfigProblem,
  isGoogleCalendarConfigured
} from '../lib/integrations/googleCalendar/config';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  isGoogleAuthError,
  requestGoogleAccessToken,
  type GoogleAuthErrorCode
} from '../lib/integrations/googleCalendar/identity';
import {
  isGoogleCalendarApiError,
  listGoogleCalendars,
  listGoogleEventsPage,
  revokeGoogleToken,
  type GoogleCalendarErrorCode
} from '../lib/integrations/googleCalendar/client';
import { syncSelectedGoogleCalendars } from '../lib/integrations/googleCalendar/sync';

export type GoogleCalendarStatus =
  | 'not_configured'
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'syncing'
  | 'reconnect_required'
  | 'expired'
  | 'error'
  | 'disconnecting';

export type GoogleCalendarUiErrorCode =
  | GoogleAuthErrorCode
  | GoogleCalendarErrorCode
  | 'not_configured'
  | 'missing_client_id'
  | 'invalid_client_id'
  | 'storage';

interface GoogleCalendarStore {
  cache: GoogleCalendarCache;
  status: GoogleCalendarStatus;
  error: string | null;
  errorCode: GoogleCalendarUiErrorCode | null;

  hydrate: () => void;
  connect: () => Promise<void>;
  syncNow: (options?: { focusDate?: Date }) => Promise<void>;
  toggleCalendar: (calendarId: string) => void;
  refreshCalendars: () => Promise<void>;
  disconnect: (options?: { keepCache?: boolean }) => Promise<void>;
  clearError: () => void;
}

function initialCache(): GoogleCalendarCache {
  if (typeof window === 'undefined') return emptyGoogleCalendarCache();
  return NuqtaStorageEngine.getGoogleCalendarCache();
}

function initialStatus(cache: GoogleCalendarCache): GoogleCalendarStatus {
  if (!isGoogleCalendarConfigured()) return 'not_configured';
  if (getGoogleAccessToken()) return 'connected';
  return cache.account || cache.calendars.length > 0 ? 'reconnect_required' : 'disconnected';
}

function hasCachedIdentity(cache: GoogleCalendarCache): boolean {
  return Boolean(cache.account?.email) || cache.calendars.length > 0;
}

function persist(cache: GoogleCalendarCache): boolean {
  return NuqtaStorageEngine.saveGoogleCalendarCache(cache);
}

function configError(isAr = false): { message: string; code: GoogleCalendarUiErrorCode } {
  const problem = googleCalendarConfigProblem();
  if (problem === null) return { message: '', code: 'not_configured' };
  return { message: googleCalendarConfigMessage(problem, isAr), code: problem };
}

const initial = initialCache();

export const useGoogleCalendarStore = create<GoogleCalendarStore>((set, get) => ({
  cache: initial,
  status: initialStatus(initial),
  error: null,
  errorCode: null,

  hydrate: () => {
    const cache = initialCache();
    set({ cache, status: initialStatus(cache), error: null, errorCode: null });
  },

  connect: async () => {
    if (!isGoogleCalendarConfigured()) {
      const info = configError();
      set({ status: 'not_configured', error: info.message, errorCode: info.code });
      return;
    }

    set({ status: 'connecting', error: null, errorCode: null });
    let token: string;
    try {
      const granted = await requestGoogleAccessToken({ clientId: getGoogleCalendarClientId() });
      token = granted.accessToken;
    } catch (error) {
      const code = isGoogleAuthError(error) ? error.code : 'unknown';
      set({
        status: code === 'denied' ? 'disconnected' : 'error',
        error: error instanceof Error ? error.message : 'Google sign-in did not complete.',
        errorCode: code
      });
      return;
    }

    let calendars;
    try {
      calendars = normalizeGoogleCalendars(await listGoogleCalendars(token));
    } catch (error) {
      const code = isGoogleCalendarApiError(error) ? error.code : 'unknown';
      if (code === 'unauthorized') clearGoogleAccessToken();
      set({
        status: code === 'unauthorized' ? 'expired' : 'error',
        error: error instanceof Error ? error.message : 'Could not load Google calendars.',
        errorCode: code
      });
      return;
    }

    const previous = get().cache;
    const email = primaryCalendarEmail(calendars);
    const accountChanged =
      Boolean(previous.account?.email) && Boolean(email) && previous.account?.email !== email;
    const base = accountChanged ? emptyGoogleCalendarCache() : previous;
    const available = new Set(calendars.map((calendar) => calendar.id));
    let selected = base.selectedCalendarIds.filter((id) => available.has(id));
    if (selected.length === 0) {
      selected = calendars.filter((calendar) => calendar.primary).map((calendar) => calendar.id);
    }
    if (selected.length === 0 && calendars.length > 0) selected = [calendars[0].id];

    const next: GoogleCalendarCache = {
      ...base,
      account: email ? { email } : null,
      calendars,
      selectedCalendarIds: selected,
      updatedAt: new Date().toISOString()
    };
    persist(next);
    set({ cache: next, status: 'connected', error: null, errorCode: null });
    await get().syncNow();
  },

  syncNow: async ({ focusDate } = {}) => {
    const token = getGoogleAccessToken();
    const { cache } = get();
    if (!token) {
      set({
        status: hasCachedIdentity(cache) ? 'reconnect_required' : 'disconnected',
        error: 'Reconnect Google Calendar to refresh events.',
        errorCode: 'unauthorized'
      });
      return;
    }
    if (cache.selectedCalendarIds.length === 0) {
      set({ status: 'connected', error: null, errorCode: null });
      return;
    }

    set({ status: 'syncing', error: null, errorCode: null });
    const result = await syncSelectedGoogleCalendars({
      accessToken: token,
      calendars: cache.calendars,
      selectedCalendarIds: cache.selectedCalendarIds,
      existingEvents: cache.events,
      existingSync: cache.sync,
      focusDate,
      api: {
        listEvents: (accessToken, calendarId, range, options) => listGoogleEventsPage(accessToken, calendarId, range, options)
      }
    });

    const failures = result.outcomes.filter((outcome) => !outcome.ok);
    const next: GoogleCalendarCache = {
      ...cache,
      events: result.events,
      sync: result.sync,
      lastSyncedAt: result.lastSyncedAt ?? cache.lastSyncedAt,
      updatedAt: new Date().toISOString()
    };
    persist(next);

    if (result.authExpired) {
      clearGoogleAccessToken();
      set({
        cache: next,
        status: 'expired',
        error: 'Google authorization expired. Reconnect to continue.',
        errorCode: 'unauthorized'
      });
      return;
    }

    set({
      cache: next,
      status: failures.length > 0 ? 'error' : 'connected',
      error: failures.length > 0 ? failures[0].error ?? 'Google Calendar refresh failed.' : null,
      errorCode: failures.length > 0 ? (failures[0].errorCode as GoogleCalendarUiErrorCode) ?? 'unknown' : null
    });
  },

  toggleCalendar: (calendarId) => {
    const { cache, status } = get();
    const selected = new Set(cache.selectedCalendarIds);
    if (selected.has(calendarId)) selected.delete(calendarId);
    else selected.add(calendarId);
    const next: GoogleCalendarCache = {
      ...cache,
      selectedCalendarIds: [...selected],
      updatedAt: new Date().toISOString()
    };
    persist(next);
    set({
      cache: next,
      status: status === 'not_configured' || status === 'disconnected' || status === 'reconnect_required'
        ? status
        : 'connected',
      error: null,
      errorCode: null
    });
    if (selected.has(calendarId) && getGoogleAccessToken()) {
      void get().syncNow();
    }
  },

  refreshCalendars: async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      set({
        status: hasCachedIdentity(get().cache) ? 'reconnect_required' : 'disconnected',
        error: 'Reconnect Google Calendar to refresh calendars.',
        errorCode: 'unauthorized'
      });
      return;
    }
    try {
      const calendars = normalizeGoogleCalendars(await listGoogleCalendars(token));
      const cache = get().cache;
      const email = primaryCalendarEmail(calendars);
      const accountChanged =
        Boolean(cache.account?.email) && Boolean(email) && cache.account?.email !== email;
      const available = new Set(calendars.map((calendar) => calendar.id));
      const selected = cache.selectedCalendarIds.filter((id) => available.has(id));
      const next: GoogleCalendarCache = {
        ...(accountChanged ? emptyGoogleCalendarCache() : cache),
        account: email ? { email } : null,
        calendars,
        selectedCalendarIds:
          selected.length > 0
            ? selected
            : calendars.filter((calendar) => calendar.primary).map((calendar) => calendar.id),
        updatedAt: new Date().toISOString()
      };
      persist(next);
      set({ cache: next, status: 'connected', error: null, errorCode: null });
    } catch (error) {
      const code = isGoogleCalendarApiError(error) ? error.code : 'unknown';
      if (code === 'unauthorized') clearGoogleAccessToken();
      set({
        status: code === 'unauthorized' ? 'expired' : 'error',
        error: error instanceof Error ? error.message : 'Could not refresh Google calendars.',
        errorCode: code
      });
    }
  },

  disconnect: async ({ keepCache = false } = {}) => {
    const token = getGoogleAccessToken();
    const current = get().cache;
    set({ status: 'disconnecting', error: null, errorCode: null });
    clearGoogleAccessToken();
    if (token) await revokeGoogleToken(token);

    if (keepCache) {
      const next: GoogleCalendarCache = {
        ...current,
        sync: {},
        updatedAt: new Date().toISOString()
      };
      persist(next);
      set({
        cache: next,
        status: hasCachedIdentity(next) ? 'reconnect_required' : 'disconnected',
        error: null,
        errorCode: null
      });
      return;
    }

    const cleared = await NuqtaStorageEngine.clearGoogleCalendarCache();
    if (!cleared) {
      set({
        cache: current,
        status: 'disconnected',
        error: 'Google was disconnected, but the local cache could not be fully cleared.',
        errorCode: 'storage'
      });
      return;
    }
    set({ cache: emptyGoogleCalendarCache(), status: 'disconnected', error: null, errorCode: null });
  },

  clearError: () => set({ error: null, errorCode: null })
}));
