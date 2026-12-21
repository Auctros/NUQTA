import React, { useEffect } from 'react';
import { NuqtaIcon } from '../NuqtaIcon';
import { ProviderLogo } from '../ProviderLogo';
import { useTimeFormat } from '../../lib/timeFormat';
import { useGoogleCalendarStore } from '../../store/googleCalendarStore';
import { isGoogleCalendarConfigured } from '../../lib/integrations/googleCalendar/config';
import { preloadGoogleIdentity } from '../../lib/integrations/googleCalendar/identity';
import {
  formatGoogleLastSynced,
  googleCalendarErrorCopy
} from '../../lib/integrations/googleCalendar/presentation';

interface Props {
  isAr: boolean;
  focusDate: Date;
  onManage: () => void;
}

export const GoogleCalendarBanner: React.FC<Props> = ({ isAr, focusDate, onManage }) => {
  const cache = useGoogleCalendarStore((state) => state.cache);
  const status = useGoogleCalendarStore((state) => state.status);
  const error = useGoogleCalendarStore((state) => state.error);
  const errorCode = useGoogleCalendarStore((state) => state.errorCode);
  const connect = useGoogleCalendarStore((state) => state.connect);
  const syncNow = useGoogleCalendarStore((state) => state.syncNow);
  const timeFormat = useTimeFormat();
  const configured = isGoogleCalendarConfigured();

  useEffect(() => {
    if (configured) preloadGoogleIdentity();
  }, [configured]);

  if (!configured) return null;

  const busy = status === 'connecting' || status === 'syncing' || status === 'disconnecting';
  const connected = status === 'connected' || status === 'syncing';
  const needsReconnect = status === 'reconnect_required' || status === 'expired';
  const selectedCount = cache.selectedCalendarIds.length;
  const lastSync = formatGoogleLastSynced(cache.lastSyncedAt, isAr, timeFormat);

  return (
    <div className={`gcal-banner ${connected ? 'is-connected' : ''}`} role="status">
      <ProviderLogo provider="google-calendar" className="gcal-banner-logo" />
      <div className="gcal-banner-copy">
        <strong>
          Google Calendar
          <span className="gcal-banner-readonly">{isAr ? 'قراءة فقط' : 'Read only'}</span>
        </strong>
        <small>
          {connected
            ? `${selectedCount} ${isAr ? 'تقويم مختار' : selectedCount === 1 ? 'calendar selected' : 'calendars selected'} · ${isAr ? 'آخر تحديث' : 'Last sync'} ${lastSync}`
            : needsReconnect
              ? isAr
                ? 'الأحداث المحفوظة متاحة. أعد الربط للتحديث.'
                : 'Cached events are available. Reconnect to refresh.'
              : status === 'error'
                ? googleCalendarErrorCopy(errorCode, isAr, error)
                : isAr
                  ? 'اجلب أحداث Google إلى تقويم نقطة.'
                  : 'Bring your Google events into the NUQTA calendar.'}
        </small>
      </div>

      <div className="gcal-banner-actions">
        {connected && (
          <button type="button" className="gcal-banner-btn" onClick={() => void syncNow({ focusDate })} disabled={busy || selectedCount === 0}>
            <NuqtaIcon name="repeat" className="w-3.5 h-3.5" />
            {status === 'syncing' ? (isAr ? 'جارٍ التحديث…' : 'Syncing…') : isAr ? 'تحديث' : 'Sync'}
          </button>
        )}
        {needsReconnect && (
          <button type="button" className="gcal-banner-btn primary" onClick={() => void connect()} disabled={busy}>
            <NuqtaIcon name="repeat" className="w-3.5 h-3.5" />
            {isAr ? 'إعادة الربط' : 'Reconnect'}
          </button>
        )}
        {!connected && !needsReconnect && (
          <button type="button" className="gcal-banner-btn primary" onClick={() => void connect()} disabled={busy}>
            <NuqtaIcon name="calendar" className="w-3.5 h-3.5" />
            {status === 'connecting' ? (isAr ? 'جارٍ الربط…' : 'Connecting…') : isAr ? 'ربط Google' : 'Connect Google'}
          </button>
        )}
        <button
          type="button"
          className="gcal-banner-manage"
          onClick={onManage}
          aria-label={isAr ? 'إدارة Google Calendar' : 'Manage Google Calendar'}
        >
          {isAr ? 'إدارة' : 'Manage'}
        </button>
      </div>
    </div>
  );
};
