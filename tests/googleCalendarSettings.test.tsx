import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProductivityConnectionsSettings } from '../src/components/ProductivityConnectionsSettings';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { useGoogleCalendarStore } from '../src/store/googleCalendarStore';
import { emptyGoogleCalendarCache } from '../src/lib/integrations/googleCalendar/model';

describe('Productivity connections settings', () => {
  beforeEach(() => {
    useNuqtaStore.getState().initializeStore();
    useNuqtaStore.getState().setLanguage('en');
    useGoogleCalendarStore.setState({
      cache: emptyGoogleCalendarCache(),
      status: 'disconnected',
      error: null,
      errorCode: null
    });
  });

  it('renders one real Google card and keeps the other providers as previews', () => {
    render(<ProductivityConnectionsSettings isAr={false} />);
    expect(screen.getAllByText('Google Calendar').length).toBeGreaterThan(0);
    expect(screen.queryByText('Events, time blocks & schedules')).toBeNull();
    expect(screen.getByText(/Google Calendar is live and read-only/i)).toBeTruthy();
    expect(screen.getAllByText('Todoist').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Notion').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Microsoft Outlook').length).toBeGreaterThan(0);
  });

  it('localizes the connection surface and its read-only promise', () => {
    useNuqtaStore.getState().setLanguage('ar');
    render(<ProductivityConnectionsSettings isAr />);
    expect(screen.getByText('اتصالات تطبيقات الإنتاجية')).toBeTruthy();
    expect(screen.getByText(/Google Calendar حقيقي للقراءة فقط/)).toBeTruthy();
  });
});
