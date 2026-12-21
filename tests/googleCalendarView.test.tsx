import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { CalendarView } from '../src/components/CalendarView';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { useGoogleCalendarStore } from '../src/store/googleCalendarStore';
import { localDateKey } from '../src/lib/dateKey';
import {
  emptyGoogleCalendarCache,
  normalizeGoogleCalendars,
  normalizeGoogleEvent
} from '../src/lib/integrations/googleCalendar/model';

function seedCalendar() {
  const today = localDateKey();
  const tomorrow = (() => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    return localDateKey(date);
  })();
  const calendars = normalizeGoogleCalendars([
    { id: 'primary', summary: 'Personal', primary: true, accessRole: 'owner' },
    { id: 'hidden', summary: 'Hidden', accessRole: 'reader' }
  ]);
  const visible = normalizeGoogleEvent(
    {
      id: 'visible',
      summary: 'Planning',
      description: 'A read-only Google event.',
      location: 'Studio',
      start: { date: today },
      end: { date: tomorrow }
    },
    calendars[0]
  )!;
  const hidden = normalizeGoogleEvent(
    {
      id: 'hidden-event',
      summary: 'Hidden calendar event',
      start: { date: today },
      end: { date: tomorrow }
    },
    calendars[1]
  )!;
  return {
    ...emptyGoogleCalendarCache(),
    account: { email: 'me@example.com' },
    calendars,
    selectedCalendarIds: ['primary'],
    events: [visible, hidden],
    lastSyncedAt: '2026-12-21T09:00:00.000Z'
  };
}

describe('CalendarView with Google Calendar', () => {
  beforeEach(() => {
    useNuqtaStore.getState().initializeStore();
    useNuqtaStore.getState().setLanguage('en');
    useNuqtaStore.setState({
      tasks: [
        {
          ...useNuqtaStore.getState().tasks[0],
          id: 'native-task',
          title: 'Native task',
          status: 'todo',
          scheduledDate: localDateKey(),
          scheduledTime: '09:00'
        }
      ],
      habits: [],
      focusSessions: [],
      goals: []
    });
    useGoogleCalendarStore.setState({
      cache: seedCalendar(),
      status: 'connected',
      error: null,
      errorCode: null
    });
  });

  it('renders only events from selected Google calendars beside native tasks', () => {
    render(<CalendarView />);
    expect(screen.getAllByText('Planning').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Native task').length).toBeGreaterThan(0);
    expect(screen.queryByText('Hidden calendar event')).toBeNull();
    expect(screen.queryByText(/No tasks or Google events/i)).toBeNull();
  });

  it('opens a read-only detail surface for a Google event', async () => {
    render(<CalendarView />);
    fireEvent.click(screen.getByRole('button', { name: /Planning — Google Calendar/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Planning')).toBeTruthy();
    expect(within(dialog).getByText('A read-only Google event.')).toBeTruthy();
    expect(within(dialog).getAllByText(/read-only/i).length).toBeGreaterThan(0);
    expect(within(dialog).getByText('Personal')).toBeTruthy();
    expect(within(dialog).getByText(/All day/)).toBeTruthy();
  });

  it('routes the empty-agenda action through the URL-aware navigation', () => {
    useNuqtaStore.setState({ tasks: [], habits: [], goals: [], focusSessions: [] });
    useGoogleCalendarStore.setState({ cache: { ...seedCalendar(), events: [], selectedCalendarIds: [] } });
    window.location.hash = '#/calendar';
    render(<CalendarView />);
    fireEvent.click(screen.getAllByRole('button', { name: /Add Task/i })[0]);
    expect(useNuqtaStore.getState().activeNavTab).toBe('tasks');
    expect(window.location.hash).toBe('#/tasks');
  });

  it('localizes the agenda and detail in Arabic', async () => {
    useNuqtaStore.getState().setLanguage('ar');
    render(<CalendarView />);
    expect(screen.getByText('جدول اليوم')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Planning — Google Calendar/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByText(/قراءة فقط/).length).toBeGreaterThan(0);
    expect(within(dialog).getByText(/طوال اليوم/)).toBeTruthy();
  });
});
