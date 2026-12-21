import { addDaysToKey, localDateKey, parseDateKey } from '../lib/dateKey';
import { indexFromWeekStart, weekDayLabels } from '../lib/week';
import { isTaskDone, isTaskPending } from '../lib/taskStatus';
import React, { useState } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { useGoogleCalendarStore } from '../store/googleCalendarStore';
import { NuqtaIcon, IconName } from './NuqtaIcon';
import { SpringCheck } from './ui';
import { GoogleCalendarBanner } from './integrations/GoogleCalendarBanner';
import { GoogleCalendarEventDetail } from './integrations/GoogleCalendarEventDetail';
import {
  compareGoogleEvents,
  eventOccursOnDate,
  type GoogleCalendarEvent
} from '../lib/integrations/googleCalendar/model';
import { formatGoogleEventTime, googleEventDisplayTitle } from '../lib/integrations/googleCalendar/presentation';
import { formatTimeLabel, useTimeFormat } from '../lib/timeFormat';
import { useNavigation } from '../lib/useNavigation';

export const CalendarView: React.FC = () => {
  const { tasks, habits, focusSessions, goals, toggleTaskStatus, updateTask, profile } = useNuqtaStore();
  const { navigate } = useNavigation();
  const isAr = profile.language === 'ar';

  const [currentMonthDate, setCurrentMonthDate] = useState<Date>(() => new Date());
  const [selectedDate, setSelectedDate] = useState<string>(() => localDateKey());
  const [selectedGoogleEvent, setSelectedGoogleEvent] = useState<GoogleCalendarEvent | null>(null);
  const googleCache = useGoogleCalendarStore((state) => state.cache);
  const timeFormat = useTimeFormat();

  const todayStr = localDateKey();
  const selectedGoogleCalendarIds = new Set(googleCache.selectedCalendarIds);
  const visibleGoogleEvents = googleCache.events
    .filter((event) => selectedGoogleCalendarIds.has(event.calendarId))
    .sort(compareGoogleEvents);

  const shiftMonth = (delta: number) => {
    setCurrentMonthDate((prev) => {
      const next = new Date(prev.getFullYear(), prev.getMonth() + delta, 1);
      return next;
    });
  };

  const jumpToToday = () => {
    const today = new Date();
    setCurrentMonthDate(today);
    setSelectedDate(localDateKey(today));
  };

  // Build 42 grid days for current month view, weeks starting on Saturday.
  const year = currentMonthDate.getFullYear();
  const month = currentMonthDate.getMonth();
  const firstDayOfMonth = new Date(year, month, 1);
  const startDayIndex = indexFromWeekStart(firstDayOfMonth); // 0 = Saturday
  const startDate = new Date(year, month, 1 - startDayIndex);

  const cells = Array.from({ length: 42 }).map((_, idx) => {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + idx);
    const key = localDateKey(d);
    const isCurrentMonth = d.getMonth() === month;
    const isToday = key === todayStr;
    const isSelected = key === selectedDate;
    const dayTasks = tasks.filter((t) => isTaskPending(t) && t.scheduledDate === key);
    const dayGoogleEvents = visibleGoogleEvents.filter((event) => eventOccursOnDate(event, key));

    return {
      date: d,
      key,
      dayNum: d.getDate(),
      isCurrentMonth,
      isToday,
      isSelected,
      tasks: dayTasks,
      googleEvents: dayGoogleEvents
    };
  });

  const dayNames = weekDayLabels(isAr);

  const monthLabel = currentMonthDate.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    month: 'long',
    year: 'numeric'
  });

  // Selected date agenda tasks
  const agendaTasks = tasks
    .filter((t) => isTaskPending(t) && t.scheduledDate === selectedDate)
    .sort((a, b) => (a.scheduledTime || '99:99').localeCompare(b.scheduledTime || '99:99'));

  const dayGoogleEvents = visibleGoogleEvents.filter((event) => eventOccursOnDate(event, selectedDate));
  const agendaCount = agendaTasks.length + dayGoogleEvents.length;
  const agendaEntries = [
    ...agendaTasks.map((task) => ({
      kind: 'task' as const,
      sort: task.scheduledTime || '99:99',
      task
    })),
    ...dayGoogleEvents.map((event) => ({
      kind: 'google' as const,
      sort: event.allDay ? '00:00' : event.startTime || '00:00',
      event
    }))
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  // Selected date historical life events (sessions & achievements)
  const dayHistoricalEvents: Array<{ id: string; title: string; meta: string; icon: IconName; color: string }> = [];

  // A. Quran Sessions
  habits.forEach((h) => {
    (h.quranData?.sessions || []).forEach((qs) => {
      if (qs.date === selectedDate) {
        dayHistoricalEvents.push({
          id: `qs-${qs.id}`,
          title: `${qs.surahName} (${qs.ayahStart}-${qs.ayahEnd})`,
          meta: `${qs.durationMinutes} دقيقة • ${qs.type === 'new_memorization' ? 'حفظ' : 'مراجعة'}`,
          icon: 'book-open',
          color: 'text-[var(--tone-success)] bg-[var(--tone-success-wash)] border-[var(--tone-success-line)]'
        });
      }
    });

    // B. Reading Sessions
    (h.readingData?.sessions || []).forEach((rs) => {
      if (rs.date === selectedDate) {
        dayHistoricalEvents.push({
          id: `rs-${rs.id}`,
          title: rs.bookTitle,
          meta: `${rs.pagesRead} صفحة • ${rs.durationMinutes} دقيقة`,
          icon: 'book',
          color: 'text-[var(--tone-info)] bg-[var(--tone-info-wash)] border-[var(--tone-info-line)]'
        });
      }
    });

    // C. Workout Sessions
    (h.workoutData?.sessions || []).forEach((ws) => {
      if (ws.date === selectedDate) {
        dayHistoricalEvents.push({
          id: `ws-${ws.id}`,
          title: ws.title,
          meta: `${ws.durationMinutes} دقيقة • حجم ${ws.volumeKg} كغ`,
          icon: 'dumbbell',
          color: 'text-[var(--tone-warning)] bg-[var(--tone-warning-wash)] border-[var(--tone-warning-line)]'
        });
      }
    });

    // D. Art pieces
    (h.drawingData?.pieces || []).forEach((ap) => {
      if (ap.completedDate === selectedDate) {
        dayHistoricalEvents.push({
          id: `ap-${ap.id}`,
          title: ap.title,
          meta: `${ap.durationMinutes} دقيقة • وسيط ${ap.medium}`,
          icon: 'brush',
          color: 'text-[var(--tone-purple)] bg-[var(--tone-purple-wash)] border-[var(--tone-purple-line)]'
        });
      }
    });
  });

  // E. Focus Sessions
  focusSessions.forEach((fs) => {
    if (fs.completedAt?.startsWith(selectedDate)) {
      dayHistoricalEvents.push({
        id: `fs-${fs.id}`,
        title: fs.taskTitle ? `جلسة تركيز: ${fs.taskTitle}` : 'جلسة عمل عميق',
        meta: `${fs.durationMinutes} دقيقة • إنتاجية ${fs.productivityScore}/5`,
        icon: 'timer',
        color: 'text-[var(--tone-info)] bg-[var(--tone-info-wash)] border-[var(--tone-info-line)]'
      });
    }
  });

  // F. Milestones achieved
  goals.forEach((g) => {
    (g.milestones || []).forEach((m) => {
      if (m.isCompleted && m.completedDate === selectedDate) {
        dayHistoricalEvents.push({
          id: `ms-${m.id}`,
          title: `مرحلة منجزة: ${m.title}`,
          meta: `ضمن هدف: ${g.title}`,
          icon: 'flag',
          color: 'text-[var(--tone-warning)] bg-[var(--tone-warning-wash)] border-[var(--tone-warning-line)]'
        });
      }
    });
  });

  // Heuristic auto-scheduler: assigns unassigned tasks to open time slots
  const handleAutoSchedule = () => {
    const unassigned = tasks.filter((t) => isTaskPending(t) && !t.scheduledTime);
    let startHour = 9;
    unassigned.forEach((t) => {
      if (startHour <= 17) {
        updateTask(t.id, {
          scheduledDate: selectedDate,
          scheduledTime: `${String(startHour).padStart(2, '0')}:00`
        });
        startHour += (t.estimatedMinutes || 30) > 60 ? 2 : 1;
      }
    });
  };

  return (
    <div className="space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Page Heading */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="line"></span>
            <span>NUQTA / TIME</span>
          </div>
          <h1>{isAr ? 'التقويم وتوزيع الوقت' : 'Calendar & Time Blocks'}</h1>
          <p>
            {isAr
              ? 'رؤية شهرية شاملة، تخطيط للأيام، وحجب الوقت لتقليل الفوضى الذهنية.'
              : 'Full calendar distribution, day-to-day agenda, and zero-friction time blocking.'}
          </p>
        </div>
        <div className="heading-actions">
          <button className="btn subtle small" onClick={jumpToToday}>
            {isAr ? 'اليوم' : 'Today'}
          </button>
          <button className="btn primary" onClick={handleAutoSchedule}>
            <NuqtaIcon name="sparkle" className="w-4 h-4" />
            <span>{isAr ? 'جدولة ذكية للمهام' : 'Auto Schedule'}</span>
          </button>
          <button className="btn subtle" onClick={() => navigate('archive')}>
            <NuqtaIcon name="archive" className="w-4 h-4" />
            <span>{isAr ? 'الذاكرة والأرشيف' : 'Archive'}</span>
          </button>
          <button className="btn subtle" onClick={() => navigate('tasks')}>
            <span className="btn-icon">+</span>
            <span>{isAr ? 'إضافة مهمة' : 'Add Task'}</span>
          </button>
        </div>
      </div>

      <GoogleCalendarBanner
        isAr={isAr}
        focusDate={currentMonthDate}
        onManage={() => navigate('profile')}
      />

      <div className="calendar-layout">
        {/* Left Calendar Grid Panel */}
        <section className="panel calendar-panel">
          <div className="calendar-month-head">
            <button
              className="icon-btn"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
            >
              <NuqtaIcon name={isAr ? 'chevronRight' : 'chevronLeft'} className="w-4 h-4" />
            </button>
            <strong className="text-sm font-bold text-text">{monthLabel}</strong>
            <button
              className="icon-btn"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
            >
              <NuqtaIcon name={isAr ? 'chevronLeft' : 'chevronRight'} className="w-4 h-4" />
            </button>
          </div>

          <div className="calendar-days">
            {dayNames.map((name) => (
              <div key={name} className="calendar-day-label">
                {name}
              </div>
            ))}

            {cells.map((cell) => {
              const googleSlots = Math.max(0, 2 - cell.tasks.length);
              const shownGoogle = cell.googleEvents.slice(0, googleSlots);
              const totalItems = cell.tasks.length + cell.googleEvents.length;
              const extraItems = totalItems - cell.tasks.slice(0, 2).length - shownGoogle.length;
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDate(cell.key)}
                  className={`calendar-cell ${!cell.isCurrentMonth ? 'other-month' : ''} ${cell.isToday ? 'today' : ''} ${cell.isSelected ? 'selected' : ''}`}
                >
                  <span className="day-num">{cell.dayNum}</span>
                  <span className="cal-events">
                    {cell.tasks.slice(0, 2).map((t) => (
                      <span key={t.id} className="cal-event-chip">
                        {t.title}
                      </span>
                    ))}
                    {shownGoogle.map((event) => (
                      <span
                        key={event.id}
                        className="cal-event-chip is-google"
                        title={`${googleEventDisplayTitle(event, isAr)} · ${formatGoogleEventTime(event, timeFormat, isAr)}`}
                      >
                        <span className="gcal-dot" aria-hidden="true" />
                        {googleEventDisplayTitle(event, isAr)}
                      </span>
                    ))}
                  </span>
                  {extraItems > 0 && (
                    <span className="event-count">+{extraItems}</span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="fine-print">
            {isAr
              ? 'مبدأ حجب الوقت (Time-Blocking): تحديد موعد دقيق لكل مهمة يقضي على التشتت ويحمي طاقتك من الاستنزاف.'
              : 'Time-Blocking principle: Anchoring tasks into discrete time containers prevents open-loop cognitive drag.'}
          </p>
        </section>

        {/* Right Day Agenda Panel */}
        <aside className="panel day-agenda">
          <div className="panel-heading">
            <div>
              <h2>{isAr ? 'جدول اليوم' : "Selected Day's Agenda"}</h2>
              <p>{isAr ? 'المهام المرتبة زمنياً' : 'Chronological schedule'}</p>
            </div>
            <span className="tag">{agendaCount}</span>
          </div>

          <div className="agenda-date">
            {(parseDateKey(selectedDate) ?? new Date()).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric'
            })}
          </div>

          {agendaCount === 0 ? (
            <div className="empty-inline">
              {isAr ? 'لا توجد مهام أو أحداث Google لهذا اليوم' : 'No tasks or Google events scheduled for this day'}
              <br />
              <button
                className="btn small primary"
                style={{ marginTop: '10px' }}
                onClick={() => navigate('tasks')}
              >
                + {isAr ? 'إضافة مهمة' : 'Add Task'}
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              {agendaEntries.map((entry) =>
                entry.kind === 'task' ? (
                  <div key={entry.task.id} className="agenda-item">
                    <span className="agenda-time">{entry.task.scheduledTime || '—'}</span>
                    <span className="agenda-marker"></span>
                    <div className="agenda-main">
                      <strong>{entry.task.title}</strong>
                      <small>
                        {entry.task.estimatedMinutes ? `${entry.task.estimatedMinutes} ${isAr ? 'دقيقة' : 'mins'}` : (isAr ? 'بدون تقدير وقت' : 'untimed')}
                        {entry.task.isTopThree ? <span className="inline-flex items-center gap-1"> · <NuqtaIcon name="star" className="w-3 h-3" /> {isAr ? 'أهم 3' : 'Top 3'}</span> : ''}
                      </small>
                      <div style={{ marginTop: '7px', display: 'flex', gap: '6px' }}>
                        <SpringCheck
                          checked={isTaskDone(entry.task)}
                          onChange={() => toggleTaskStatus(entry.task.id)}
                          size="sm"
                          label={isAr ? 'تم' : 'Done'}
                          ariaLabel={isAr ? 'إتمام المهمة' : 'Complete task'}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    key={entry.event.id}
                    type="button"
                    className="agenda-item is-google"
                    onClick={() => setSelectedGoogleEvent(entry.event)}
                    aria-label={`${googleEventDisplayTitle(entry.event, isAr)} — Google Calendar`}
                  >
                    <span className="agenda-time">
                      {entry.event.allDay
                        ? (isAr ? 'طوال اليوم' : 'All day')
                        : entry.event.startTime
                          ? formatTimeLabel(entry.event.startTime, timeFormat, isAr)
                          : '—'}
                    </span>
                    <span className="agenda-marker gcal-marker"></span>
                    <div className="agenda-main">
                      <strong>{googleEventDisplayTitle(entry.event, isAr)}</strong>
                      <small className="gcal-agenda-meta">
                        <span
                          className="gcal-dot"
                          style={{ background: entry.event.calendarColor ?? 'var(--tone-info)' }}
                          aria-hidden="true"
                        />
                        {entry.event.calendarSummary}
                        {(!entry.event.allDay ||
                          entry.event.startDate !== addDaysToKey(entry.event.endDate, -1)) &&
                          ` · ${formatGoogleEventTime(entry.event, timeFormat, isAr)}`}
                        {entry.event.status === 'tentative' && (
                          <em>{isAr ? 'مبدئي' : 'Tentative'}</em>
                        )}
                      </small>
                    </div>
                    <NuqtaIcon name="arrow" className="w-3.5 h-3.5 gcal-agenda-arrow" />
                  </button>
                )
              )}
            </div>
          )}

          {/* Historical Life Events Logged on this day */}
          {dayHistoricalEvents.length > 0 && (
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
              <span className="text-[11px] font-mono font-bold text-accent uppercase tracking-wider block">
                {isAr ? `سجل الحياة والأنشطة لهذا اليوم (${dayHistoricalEvents.length})` : `Logged Life History (${dayHistoricalEvents.length})`}
              </span>
              <div className="space-y-1.5">
                {dayHistoricalEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className={`p-2 rounded-lg border text-xs flex items-center justify-between ${ev.color}`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <NuqtaIcon name={ev.icon} className="w-3.5 h-3.5" />
                      <span className="font-semibold truncate">{ev.title}</span>
                    </div>
                    <span className="font-mono text-[10px] shrink-0 opacity-80">{ev.meta}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>

      <GoogleCalendarEventDetail
        event={selectedGoogleEvent}
        isAr={isAr}
        onClose={() => setSelectedGoogleEvent(null)}
      />
    </div>
  );
};

