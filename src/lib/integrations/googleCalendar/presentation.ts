import { addDaysToKey, parseDateKey } from '../../dateKey';
import { formatTimeLabel, type TimeFormat } from '../../timeFormat';
import type { GoogleCalendarEvent } from './model';
import type { GoogleCalendarUiErrorCode, GoogleCalendarStatus } from '../../../store/googleCalendarStore';

const locale = (isAr: boolean): string => (isAr ? 'ar' : 'en');

export function formatGoogleDateKey(key: string, isAr: boolean): string {
  const date = parseDateKey(key);
  if (!date) return key;
  return new Intl.DateTimeFormat(locale(isAr), { month: 'short', day: 'numeric' }).format(date);
}

export function formatGoogleDateKeyLong(key: string, isAr: boolean): string {
  const date = parseDateKey(key);
  if (!date) return key;
  return new Intl.DateTimeFormat(locale(isAr), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(date);
}

export function formatGoogleEventTime(
  event: GoogleCalendarEvent,
  timeFormat: TimeFormat,
  isAr: boolean
): string {
  if (event.allDay) {
    const singleDay = addDaysToKey(event.startDate, 1) === event.endDate;
    return singleDay
      ? isAr ? 'طوال اليوم' : 'All day'
      : `${formatGoogleDateKey(event.startDate, isAr)} – ${formatGoogleDateKey(addDaysToKey(event.endDate, -1), isAr)}`;
  }
  const start = event.startTime ? formatTimeLabel(event.startTime, timeFormat, isAr) : '';
  const end = event.endTime ? formatTimeLabel(event.endTime, timeFormat, isAr) : '';
  if (!start) return '';
  if (!end || start === end) return start;
  return `${start} – ${end}`;
}

export function googleEventDisplayTitle(event: GoogleCalendarEvent, isAr: boolean): string {
  return event.title || (isAr ? 'حدث Google' : 'Google event');
}

export function formatGoogleEventRange(
  event: GoogleCalendarEvent,
  timeFormat: TimeFormat,
  isAr: boolean
): string {
  if (event.allDay) {
    const allDayLabel = isAr ? 'طوال اليوم' : 'All day';
    const endInclusive = addDaysToKey(event.endDate, -1);
    const dayLabel =
      event.startDate === endInclusive
        ? formatGoogleDateKeyLong(event.startDate, isAr)
        : `${formatGoogleDateKeyLong(event.startDate, isAr)} – ${formatGoogleDateKeyLong(endInclusive, isAr)}`;
    return `${dayLabel} · ${allDayLabel}`;
  }
  const start = new Date(event.start);
  const end = new Date(event.end);
  const dateLabel = new Intl.DateTimeFormat(locale(isAr), {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  }).format(start);
  const time = formatGoogleEventTime(event, timeFormat, isAr);
  if (event.startDate !== event.endDate) {
    const endDate = new Intl.DateTimeFormat(locale(isAr), {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    }).format(end);
    return `${dateLabel} · ${time} → ${endDate}`;
  }
  return `${dateLabel} · ${time}`;
}

export function formatGoogleLastSynced(iso: string | null, isAr: boolean, timeFormat: TimeFormat): string {
  if (!iso) return isAr ? 'لم تتم المزامنة بعد' : 'Not synced yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return isAr ? 'غير معروف' : 'Unknown';
  const day = new Intl.DateTimeFormat(locale(isAr), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12h'
  }).format(date);
  return day;
}

const errors: Record<GoogleCalendarUiErrorCode, { en: string; ar: string }> = {
  missing_client_id: {
    en: 'Google Calendar is not configured. Add VITE_GOOGLE_CLIENT_ID to the build environment.',
    ar: 'تقويم Google غير مفعّل. أضف VITE_GOOGLE_CLIENT_ID إلى بيئة البناء.'
  },
  invalid_client_id: {
    en: 'The Google client ID is invalid. It must end with .apps.googleusercontent.com.',
    ar: 'معرّف عميل Google غير صالح. يجب أن ينتهي بـ .apps.googleusercontent.com.'
  },
  denied: {
    en: 'Google Calendar access was not granted.',
    ar: 'لم يتم منح الوصول إلى تقويم Google.'
  },
  unavailable: {
    en: 'Google sign-in could not be loaded. Check your connection and Content Security Policy.',
    ar: 'تعذّر تحميل تسجيل دخول Google. تحقق من الاتصال وسياسة أمان المحتوى.'
  },
  timeout: {
    en: 'Google sign-in timed out. Try again.',
    ar: 'انتهت مهلة تسجيل دخول Google. حاول مرة أخرى.'
  },
  invalid_config: {
    en: 'Google OAuth client configuration is invalid.',
    ar: 'إعداد عميل Google OAuth غير صالح.'
  },
  unauthorized: {
    en: 'Google authorization expired. Reconnect to continue.',
    ar: 'انتهت صلاحية تفويض Google. أعد الربط للمتابعة.'
  },
  forbidden: {
    en: 'Google denied access to this calendar. Reconnect and approve read-only access.',
    ar: 'رفض Google الوصول إلى هذا التقويم. أعد الربط ووافق على الوصول للقراءة فقط.'
  },
  api_disabled: {
    en: 'Google Calendar API is not enabled for this Google Cloud project.',
    ar: 'واجهة تقويم Google غير مفعّلة في مشروع Google Cloud هذا.'
  },
  rate_limited: {
    en: 'Google is rate-limiting requests. Try again in a moment.',
    ar: 'Google يحدّ من الطلبات الآن. حاول بعد قليل.'
  },
  network: {
    en: 'Could not reach Google Calendar. Check your connection and try again.',
    ar: 'تعذّر الوصول إلى تقويم Google. تحقق من الاتصال وحاول مرة أخرى.'
  },
  not_found: {
    en: 'The Google calendar could not be found.',
    ar: 'تعذّر العثور على تقويم Google.'
  },
  gone: {
    en: 'Google asked for a fresh sync. Reconnect to refresh the calendar.',
    ar: 'طلب Google مزامنة جديدة. أعد الربط لتحديث التقويم.'
  },
  invalid_response: {
    en: 'Google Calendar returned an unreadable response.',
    ar: 'أعاد تقويم Google استجابة غير صالحة.'
  },
  pagination: {
    en: 'Google returned too many pages. Try a narrower range.',
    ar: 'أعاد Google صفحات كثيرة. جرّب نطاقًا أضيق.'
  },
  server: {
    en: 'Google Calendar is temporarily unavailable.',
    ar: 'تقويم Google غير متاح مؤقتًا.'
  },
  unknown: {
    en: 'Google Calendar request failed. Try again.',
    ar: 'فشل طلب تقويم Google. حاول مرة أخرى.'
  },
  not_configured: {
    en: 'Google Calendar is not configured yet.',
    ar: 'تقويم Google غير مفعّل بعد.'
  },
  storage: {
    en: 'Google Calendar was disconnected, but the local cache could not be fully cleared.',
    ar: 'تم فصل تقويم Google، لكن تعذّر مسح النسخة المحلية بالكامل.'
  }
};

export function googleCalendarErrorCopy(
  code: GoogleCalendarUiErrorCode | null,
  isAr: boolean,
  fallback?: string | null
): string {
  if (code && errors[code]) return errors[code][isAr ? 'ar' : 'en'];
  return fallback || (isAr ? errors.unknown.ar : errors.unknown.en);
}

export function googleCalendarStatusCopy(status: GoogleCalendarStatus, isAr: boolean): string {
  const copy: Record<GoogleCalendarStatus, { en: string; ar: string }> = {
    not_configured: { en: 'Needs setup', ar: 'يحتاج إعدادًا' },
    disconnected: { en: 'Not connected', ar: 'غير متصل' },
    connecting: { en: 'Connecting…', ar: 'جارٍ الربط…' },
    connected: { en: 'Connected', ar: 'متصل' },
    syncing: { en: 'Syncing…', ar: 'جارٍ التحديث…' },
    reconnect_required: { en: 'Reconnect to refresh', ar: 'أعد الربط للتحديث' },
    expired: { en: 'Authorization expired', ar: 'انتهى التفويض' },
    error: { en: 'Needs attention', ar: 'يحتاج انتباهًا' },
    disconnecting: { en: 'Disconnecting…', ar: 'جارٍ الفصل…' }
  };
  return copy[status][isAr ? 'ar' : 'en'];
}

export function googleCalendarStatusTone(status: GoogleCalendarStatus): 'live' | 'idle' | 'warn' | 'error' {
  if (status === 'connected' || status === 'syncing') return 'live';
  if (status === 'error' || status === 'expired') return 'error';
  if (status === 'reconnect_required' || status === 'not_configured') return 'warn';
  return 'idle';
}
