import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/integrations/googleCalendar/config', () => ({
  isGoogleCalendarConfigured: () => true,
  getGoogleCalendarClientId: () => 'client.apps.googleusercontent.com',
  googleCalendarConfigProblem: () => null,
  googleCalendarConfigMessage: () => ''
}));

vi.mock('../src/lib/integrations/googleCalendar/identity', () => ({
  requestGoogleAccessToken: vi.fn(),
  getGoogleAccessToken: vi.fn(),
  clearGoogleAccessToken: vi.fn(),
  isGoogleAuthError: () => false
}));

vi.mock('../src/lib/integrations/googleCalendar/client', () => ({
  listGoogleCalendars: vi.fn(),
  listGoogleEventsPage: vi.fn(),
  revokeGoogleToken: vi.fn(),
  isGoogleCalendarApiError: () => false
}));

import { useGoogleCalendarStore } from '../src/store/googleCalendarStore';
import { NuqtaStorageEngine } from '../src/lib/storage';
import {
  emptyGoogleCalendarCache,
  normalizeGoogleCalendars,
  normalizeGoogleEvent
} from '../src/lib/integrations/googleCalendar/model';
import * as identity from '../src/lib/integrations/googleCalendar/identity';
import * as client from '../src/lib/integrations/googleCalendar/client';

const calendars = normalizeGoogleCalendars([
  { id: 'primary', summary: 'Personal', primary: true, accessRole: 'owner' },
  { id: 'work', summary: 'Work', accessRole: 'reader' }
]);

const cached = () => ({
  ...emptyGoogleCalendarCache(),
  account: { email: 'old@example.com' },
  calendars,
  selectedCalendarIds: ['primary'],
  events: [normalizeGoogleEvent({ id: 'old', summary: 'Old', start: { date: '2026-12-21' }, end: { date: '2026-12-22' } }, calendars[0])!]
});

const eventPage = {
  items: [
    {
      id: 'fresh',
      summary: 'Fresh',
      start: { date: '2026-12-21' },
      end: { date: '2026-12-22' }
    }
  ],
  nextSyncToken: 'sync-1'
};

describe('Google Calendar store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(identity.requestGoogleAccessToken).mockResolvedValue({
      accessToken: 'token',
      expiresAt: Date.now() + 3_600_000,
      scope: 'calendar.readonly'
    });
    vi.mocked(identity.getGoogleAccessToken).mockReturnValue('token');
    vi.mocked(client.listGoogleCalendars).mockResolvedValue([
      { id: 'me@example.com', summary: 'Personal', primary: true, accessRole: 'owner' }
    ]);
    vi.mocked(client.listGoogleEventsPage).mockResolvedValue(eventPage);
    vi.mocked(client.revokeGoogleToken).mockResolvedValue(undefined);
    useGoogleCalendarStore.setState({
      cache: emptyGoogleCalendarCache(),
      status: 'disconnected',
      error: null,
      errorCode: null
    });
  });

  it('connects, selects the primary calendar, and persists the first snapshot', async () => {
    await useGoogleCalendarStore.getState().connect();
    const state = useGoogleCalendarStore.getState();
    expect(identity.requestGoogleAccessToken).toHaveBeenCalledTimes(1);
    expect(state.status).toBe('connected');
    expect(state.cache.account?.email).toBe('me@example.com');
    expect(state.cache.selectedCalendarIds).toEqual(['me@example.com']);
    expect(state.cache.events.map((event) => event.title)).toEqual(['Fresh']);
    expect(NuqtaStorageEngine.getGoogleCalendarCache().events[0].title).toBe('Fresh');
  });

  it('reports reconnect_required instead of inventing a session when no token exists', async () => {
    vi.mocked(identity.getGoogleAccessToken).mockReturnValue(null);
    await useGoogleCalendarStore.getState().syncNow();
    expect(useGoogleCalendarStore.getState().status).toBe('disconnected');
    expect(useGoogleCalendarStore.getState().errorCode).toBe('unauthorized');
  });

  it('keeps a cached snapshot on disconnect when requested, and revokes the token', async () => {
    useGoogleCalendarStore.setState({ cache: cached(), status: 'connected' });
    await useGoogleCalendarStore.getState().disconnect({ keepCache: true });
    const state = useGoogleCalendarStore.getState();
    expect(state.status).toBe('reconnect_required');
    expect(state.cache.events[0].title).toBe('Old');
    expect(identity.clearGoogleAccessToken).toHaveBeenCalled();
    expect(client.revokeGoogleToken).toHaveBeenCalledWith('token');
  });

  it('removes the snapshot on disconnect when not requested', async () => {
    useGoogleCalendarStore.setState({ cache: cached(), status: 'connected' });
    await useGoogleCalendarStore.getState().disconnect({ keepCache: false });
    const state = useGoogleCalendarStore.getState();
    expect(state.status).toBe('disconnected');
    expect(state.cache.events).toEqual([]);
    expect(state.cache.calendars).toEqual([]);
    expect(NuqtaStorageEngine.getGoogleCalendarCache().events).toEqual([]);
  });

  it('toggles a calendar selection and persists it', () => {
    useGoogleCalendarStore.setState({ cache: cached(), status: 'connected' });
    useGoogleCalendarStore.getState().toggleCalendar('work');
    expect(useGoogleCalendarStore.getState().cache.selectedCalendarIds).toEqual(['primary', 'work']);
    expect(NuqtaStorageEngine.getGoogleCalendarCache().selectedCalendarIds).toEqual(['primary', 'work']);
  });

  it('clears the previous account snapshot when Google returns a different account', async () => {
    useGoogleCalendarStore.setState({ cache: cached(), status: 'connected' });
    await useGoogleCalendarStore.getState().connect();
    expect(useGoogleCalendarStore.getState().cache.events.map((event) => event.title)).toEqual(['Fresh']);
  });
});
