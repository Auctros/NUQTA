import React from 'react';
import { Modal } from '../ui';
import { NuqtaIcon } from '../NuqtaIcon';
import { ProviderLogo } from '../ProviderLogo';
import { useTimeFormat } from '../../lib/timeFormat';
import type { GoogleCalendarEvent } from '../../lib/integrations/googleCalendar/model';
import { formatGoogleEventRange, googleEventDisplayTitle } from '../../lib/integrations/googleCalendar/presentation';

interface Props {
  event: GoogleCalendarEvent | null;
  isAr: boolean;
  onClose: () => void;
}

export const GoogleCalendarEventDetail: React.FC<Props> = ({ event, isAr, onClose }) => {
  const timeFormat = useTimeFormat();
  if (!event) return null;

  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const showZone = Boolean(event.timeZone && event.timeZone !== localZone);
  const title = googleEventDisplayTitle(event, isAr);

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={isAr ? 'من Google Calendar · للقراءة فقط' : 'From Google Calendar · Read only'}
      closeLabel={isAr ? 'إغلاق' : 'Close'}
      size="md"
      footer={
        <div className="gcal-detail-actions">
          <button type="button" className="btn subtle" onClick={onClose}>
            {isAr ? 'إغلاق' : 'Close'}
          </button>
          {event.htmlLink && (
            <a className="btn primary" href={event.htmlLink} target="_blank" rel="noopener noreferrer">
              {isAr ? 'فتح في Google Calendar' : 'Open in Google Calendar'}
              <NuqtaIcon name="arrow" className="w-4 h-4" />
            </a>
          )}
        </div>
      }
    >
      <div className="gcal-detail">
        <div className="gcal-detail-source">
          <ProviderLogo provider="google-calendar" className="gcal-detail-logo" />
          <div>
            <strong>{event.calendarSummary}</strong>
            <small>{isAr ? 'Google Calendar' : 'Google Calendar'}</small>
          </div>
          {event.status === 'tentative' && (
            <span className="gcal-detail-status">
              {isAr ? 'مبدئي' : 'Tentative'}
            </span>
          )}
        </div>

        <div className="gcal-detail-row">
          <NuqtaIcon name="clock" className="w-4 h-4" />
          <div>
            <strong>{formatGoogleEventRange(event, timeFormat, isAr)}</strong>
            {showZone && <small>{event.timeZone}</small>}
          </div>
        </div>

        {event.location && (
          <div className="gcal-detail-row">
            <NuqtaIcon name="compass" className="w-4 h-4" />
            <div>
              <strong>{event.location}</strong>
            </div>
          </div>
        )}

        {event.description && (
          <div className="gcal-detail-description">
            {event.description}
          </div>
        )}

        {event.conferenceUrl && (
          <a className="gcal-detail-join" href={event.conferenceUrl} target="_blank" rel="noopener noreferrer">
            <NuqtaIcon name="play" className="w-4 h-4" />
            {isAr ? 'الانضمام إلى الاجتماع' : 'Join meeting'}
          </a>
        )}

        {event.recurringEventId && (
          <div className="gcal-detail-note">
            <NuqtaIcon name="repeat" className="w-4 h-4" />
            {isAr ? 'حدث متكرر' : 'Recurring event'}
          </div>
        )}

        <div className="gcal-detail-note">
          <NuqtaIcon name="lock" className="w-4 h-4" />
          {isAr
            ? 'يُستورد من Google Calendar للقراءة فقط. أي تعديل يبقى في Google Calendar.'
            : 'Imported read-only from Google Calendar. Changes stay in Google Calendar.'}
        </div>
      </div>
    </Modal>
  );
};
