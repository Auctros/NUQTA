import React, { useEffect, useState } from 'react';
import { Modal } from '../ui';
import { NuqtaIcon } from '../NuqtaIcon';
import { ProviderLogo } from '../ProviderLogo';
import { useTimeFormat } from '../../lib/timeFormat';
import { useGoogleCalendarStore } from '../../store/googleCalendarStore';
import {
  googleCalendarConfigProblem,
  isGoogleCalendarConfigured
} from '../../lib/integrations/googleCalendar/config';
import { preloadGoogleIdentity } from '../../lib/integrations/googleCalendar/identity';
import {
  formatGoogleLastSynced,
  googleCalendarErrorCopy,
  googleCalendarStatusCopy,
  googleCalendarStatusTone
} from '../../lib/integrations/googleCalendar/presentation';

interface Props {
  isAr: boolean;
}

export const GoogleCalendarCard: React.FC<Props> = ({ isAr }) => {
  const cache = useGoogleCalendarStore((state) => state.cache);
  const status = useGoogleCalendarStore((state) => state.status);
  const error = useGoogleCalendarStore((state) => state.error);
  const errorCode = useGoogleCalendarStore((state) => state.errorCode);
  const connect = useGoogleCalendarStore((state) => state.connect);
  const syncNow = useGoogleCalendarStore((state) => state.syncNow);
  const toggleCalendar = useGoogleCalendarStore((state) => state.toggleCalendar);
  const refreshCalendars = useGoogleCalendarStore((state) => state.refreshCalendars);
  const disconnect = useGoogleCalendarStore((state) => state.disconnect);
  const clearError = useGoogleCalendarStore((state) => state.clearError);

  const [consentOpen, setConsentOpen] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [keepCache, setKeepCache] = useState(false);
  const timeFormat = useTimeFormat();
  const configured = isGoogleCalendarConfigured();
  const problem = googleCalendarConfigProblem();
  const busy = status === 'connecting' || status === 'syncing' || status === 'disconnecting';
  const connected = status === 'connected' || status === 'syncing';
  const needsReconnect = status === 'reconnect_required' || status === 'expired';
  const selected = new Set(cache.selectedCalendarIds);
  const hasCachedEvents = cache.events.length > 0;
  const statusTone = googleCalendarStatusTone(status);
  const errorCopy = googleCalendarErrorCopy(errorCode, isAr, error);

  useEffect(() => {
    if (configured) preloadGoogleIdentity();
  }, [configured]);

  const startConnect = () => {
    setConsentOpen(false);
    void connect();
  };

  const finishDisconnect = () => {
    setDisconnectOpen(false);
    void disconnect({ keepCache });
  };

  return (
    <article className={`pc-card pc-card--google gcal-card ${connected ? 'connected' : ''}`}>
      <div className="pc-card-top">
        <ProviderLogo provider="google-calendar" className="pc-provider-logo google" />
        <div className="pc-provider-copy">
          <strong>Google Calendar</strong>
          <small>{isAr ? 'أحداثك ومواعيدك · قراءة فقط' : 'Your events & schedule · Read only'}</small>
        </div>
        <span className={`gcal-status gcal-status--${statusTone}`}>
          <i />
          {googleCalendarStatusCopy(status, isAr)}
        </span>
      </div>

      <div className="pc-card-flow gcal-card-flow">
        <span>Google</span>
        <b aria-hidden="true">{isAr ? '←' : '→'}</b>
        <span>NUQTA</span>
      </div>

      {!configured && (
        <div className="gcal-setup">
          <div className="gcal-setup-icon"><NuqtaIcon name="alert" className="w-4 h-4" /></div>
          <div>
            <strong>{isAr ? 'التكامل جاهز، ويحتاج معرّف عميل' : 'The integration is ready for a client ID'}</strong>
            <p>{googleCalendarErrorCopy(problem, isAr)}</p>
            <small>
              {isAr
                ? 'أضف VITE_GOOGLE_CLIENT_ID في بيئة البناء، ثم أعد بناء التطبيق.'
                : 'Add VITE_GOOGLE_CLIENT_ID to the build environment, then rebuild the app.'}
            </small>
          </div>
        </div>
      )}

      {configured && !connected && !needsReconnect && (
        <div className="gcal-intro">
          <p>
            {isAr
              ? 'اجلب أحداث Google إلى تقويم نقطة. وصول للقراءة فقط، ولا نكتب شيئًا في حسابك.'
              : 'Bring Google events into the NUQTA calendar. Read-only access; nothing is written to your account.'}
          </p>
          <button type="button" className="gcal-primary-btn" onClick={() => setConsentOpen(true)} disabled={busy}>
            <NuqtaIcon name="calendar" className="w-4 h-4" />
            {isAr ? 'ربط Google Calendar' : 'Connect Google Calendar'}
            <NuqtaIcon name="arrow" className="w-4 h-4" />
          </button>
          <small className="gcal-privacy">
            <NuqtaIcon name="lock" className="w-3.5 h-3.5" />
            {isAr ? 'الرمز يبقى في ذاكرة التبويب فقط' : 'The access token stays in this tab’s memory only'}
          </small>
        </div>
      )}

      {configured && needsReconnect && (
        <div className="gcal-reconnect">
          <p>
            {cache.account?.email
              ? isAr
                ? `آخر حساب: ${cache.account.email}`
                : `Last account: ${cache.account.email}`
              : isAr
                ? 'أعد الربط لتحديث أحداث Google.'
                : 'Reconnect to refresh Google events.'}
          </p>
          <div className="gcal-meta-row">
            <span>{isAr ? 'آخر تحديث' : 'Last sync'}: {formatGoogleLastSynced(cache.lastSyncedAt, isAr, timeFormat)}</span>
            {hasCachedEvents && <span>{cache.events.length} {isAr ? 'حدث محفوظ' : 'cached events'}</span>}
          </div>
          <button type="button" className="gcal-primary-btn" onClick={startConnect} disabled={busy}>
            <NuqtaIcon name="repeat" className="w-4 h-4" />
            {isAr ? 'إعادة الربط' : 'Reconnect'}
          </button>
        </div>
      )}

      {configured && connected && (
        <div className="gcal-connected">
          <div className="gcal-account">
            <div>
              <strong>{cache.account?.email || (isAr ? 'حساب Google' : 'Google account')}</strong>
              <small>
                {isAr ? 'آخر تحديث' : 'Last sync'}: {formatGoogleLastSynced(cache.lastSyncedAt, isAr, timeFormat)}
              </small>
            </div>
            <button
              type="button"
              className="gcal-icon-btn"
              onClick={() => void refreshCalendars()}
              disabled={busy}
              aria-label={isAr ? 'تحديث قائمة التقاويم' : 'Refresh calendar list'}
              title={isAr ? 'تحديث قائمة التقاويم' : 'Refresh calendar list'}
            >
              <NuqtaIcon name="repeat" className="w-4 h-4" />
            </button>
          </div>

          <div className="gcal-calendars" aria-label={isAr ? 'التقاويم المستوردة' : 'Imported calendars'}>
            {cache.calendars.length === 0 && (
              <p className="gcal-empty">{isAr ? 'لا توجد تقاويم متاحة لهذا الحساب.' : 'No calendars are available for this account.'}</p>
            )}
            {cache.calendars.map((calendar) => (
              <label className="gcal-calendar-row" key={calendar.id}>
                <input
                  type="checkbox"
                  checked={selected.has(calendar.id)}
                  onChange={() => toggleCalendar(calendar.id)}
                  disabled={busy}
                />
                <span
                  className="gcal-calendar-dot"
                  style={{ background: calendar.backgroundColor ?? 'var(--tone-info)' }}
                  aria-hidden="true"
                />
                <span className="gcal-calendar-name">
                  {calendar.summary}
                  {calendar.primary && <em>{isAr ? 'أساسي' : 'Primary'}</em>}
                </span>
                <small>{calendar.accessRole}</small>
              </label>
            ))}
          </div>

          <div className="gcal-actions">
            <button type="button" className="gcal-primary-btn" onClick={() => void syncNow()} disabled={busy || selected.size === 0}>
              <NuqtaIcon name="repeat" className="w-4 h-4" />
              {busy ? (isAr ? 'جارٍ التحديث…' : 'Syncing…') : isAr ? 'تحديث الآن' : 'Sync now'}
            </button>
            <button type="button" className="gcal-link-btn" onClick={() => setDisconnectOpen(true)} disabled={busy}>
              {isAr ? 'فصل الاتصال' : 'Disconnect'}
            </button>
          </div>
        </div>
      )}

      {error && status !== 'not_configured' && (
        <div className="gcal-error" role="status">
          <NuqtaIcon name="alert" className="w-4 h-4" />
          <span>{errorCopy}</span>
          <button type="button" onClick={clearError} aria-label={isAr ? 'إغلاق' : 'Dismiss'}>×</button>
        </div>
      )}

      {consentOpen && (
        <Modal
          open
          onClose={() => setConsentOpen(false)}
          title={isAr ? 'ربط Google Calendar' : 'Connect Google Calendar'}
          description={isAr ? 'وصول محدود للقراءة فقط' : 'Scoped, read-only access'}
          closeLabel={isAr ? 'إغلاق' : 'Close'}
          size="sm"
          footer={
            <div className="gcal-detail-actions">
              <button type="button" className="btn subtle" onClick={() => setConsentOpen(false)}>
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="button" className="btn primary" onClick={startConnect} disabled={busy}>
                {isAr ? 'المتابعة مع Google' : 'Continue with Google'}
                <NuqtaIcon name="arrow" className="w-4 h-4" />
              </button>
            </div>
          }
        >
          <div className="gcal-consent">
            <p>
              {isAr
                ? 'ستظهر شاشة موافقة Google الرسمية بعد هذه الخطوة. تطلب نقطة قراءة الأحداث من التقاويم التي تختارها فقط.'
                : 'Google’s official consent screen appears next. NUQTA asks to read events from the calendars you choose.'}
            </p>
            <ul>
              <li><NuqtaIcon name="check" className="w-4 h-4" />{isAr ? 'عرض الأحداث والمواعيد' : 'View events and schedules'}</li>
              <li><NuqtaIcon name="check" className="w-4 h-4" />{isAr ? 'عرض أسماء التقاويم وألوانها' : 'View calendar names and colours'}</li>
              <li><NuqtaIcon name="lock" className="w-4 h-4" />{isAr ? 'لا إنشاء أو تعديل أو حذف في Google' : 'No creating, editing, or deleting in Google'}</li>
            </ul>
            <div className="gcal-consent-note">
              <NuqtaIcon name="lock" className="w-4 h-4" />
              {isAr
                ? 'يبقى رمز الوصول في ذاكرة هذا التبويب فقط، ولا يُحفظ في التخزين المحلي.'
                : 'The access token stays in this tab’s memory only and is never written to local storage.'}
            </div>
          </div>
        </Modal>
      )}

      {disconnectOpen && (
        <Modal
          open
          onClose={() => setDisconnectOpen(false)}
          title={isAr ? 'فصل Google Calendar؟' : 'Disconnect Google Calendar?'}
          description={isAr ? 'سيتوقف استيراد الأحداث من Google.' : 'NUQTA will stop importing events from Google.'}
          closeLabel={isAr ? 'إغلاق' : 'Close'}
          size="sm"
          footer={
            <div className="gcal-detail-actions">
              <button type="button" className="btn subtle" onClick={() => setDisconnectOpen(false)}>
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="button" className="btn danger" onClick={finishDisconnect} disabled={busy}>
                {isAr ? 'فصل الاتصال' : 'Disconnect'}
              </button>
            </div>
          }
        >
          <div className="gcal-consent">
            <p>
              {isAr
                ? 'سنلغي رمز الوصول الحالي. يمكنك الاحتفاظ بآخر نسخة محلية من الأحداث لعرضها دون اتصال.'
                : 'The current access token will be revoked. You can keep the last local snapshot for offline viewing.'}
            </p>
            <label className="gcal-keep-cache">
              <input type="checkbox" checked={keepCache} onChange={(event) => setKeepCache(event.target.checked)} />
              <span>
                <strong>{isAr ? 'الاحتفاظ بالأحداث المحفوظة على هذا الجهاز' : 'Keep cached events on this device'}</strong>
                <small>
                  {isAr
                    ? 'ستظهر كأحداث Google للقراءة فقط حتى تعيد الربط.'
                    : 'They stay visible as read-only Google events until you reconnect.'}
                </small>
              </span>
            </label>
            {!keepCache && (
              <div className="gcal-consent-warning">
                <NuqtaIcon name="alert" className="w-4 h-4" />
                {isAr ? 'سيتم حذف نسخة الأحداث المحلية أيضًا.' : 'The local event snapshot will also be removed.'}
              </div>
            )}
          </div>
        </Modal>
      )}
    </article>
  );
};
