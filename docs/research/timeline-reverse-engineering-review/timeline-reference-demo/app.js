/* Timeline Reference Demo — Vanilla JS, no dependencies
 *
 * Implements two timeline models extracted from reverse-engineering research:
 *  1) react-timeline-scheduler (time-of-day, HH:mm, percentage positioning,
 *     greedy vertical collision levels, HTML5 DnD, 15-min snap) — PRIMARY.
 *  2) Plane Gantt Chart (day-granularity, px-per-day positioning, one row per
 *     block, whole-day snap, left/right resize) — SEPARATE experiment.
 *
 * Sources: docs/research/timeline-reverse-engineering-review/01-report/
 *          03-analyzed-source/rts/  and  03-analyzed-source/plane/
 */

(() => {
  /* ========================================================================
   * Shared utilities
   * ======================================================================== */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // Format a Date as ISO day key "YYYY-MM-DD" (local time).
  function dayKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseDayKey(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(d, n) {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }

  function startOfWeek(d, weekStartDow) {
    // weekStartDow: 0=Sun ... 6=Sat. Returns the Sunday/Monday/...-based start.
    const r = new Date(d);
    r.setHours(0, 0, 0, 0);
    const diff = (r.getDay() + 7 - weekStartDow) % 7;
    r.setDate(r.getDate() - diff);
    return r;
  }

  function formatDay(d) {
    return d.toLocaleDateString('ar-SA', { weekday: 'short', day: 'numeric' });
  }

  function formatDayLong(d) {
    return d.toLocaleDateString('ar-SA', { weekday: 'long', day: 'numeric', month: 'short' });
  }

  /* ========================================================================
   * Model 1 — react-timeline-scheduler (time-of-day scheduler)
   * ======================================================================== */

  // Data model (independent demo data, not NUQTA).
  const rtsGroups = [
    { id: 'g1', name: 'المشروع أ — التطوير', color: '#3b82f6', role: 'تطوير' },
    { id: 'g2', name: 'المشروع ب — التصميم', color: '#8b5cf6', role: 'تصميم' },
    { id: 'g3', name: 'المشروع ج — الاختبار', color: '#ef4444', role: 'ضمان جودة' },
  ];

  const rtsItemTypes = {
    default: { label: 'حدث', color: '#3b82f6' },
    meeting: { label: 'اجتماع', color: '#10b981' },
    task: { label: 'مهمة', color: '#f59e0b' },
    break: { label: 'استراحة', color: '#64748b' },
    vacation: { label: 'إجازة', color: '#a855f7' },
  };

  // Demo items: date = ISO "YYYY-MM-DD", startTime/endTime = "HH:mm".
  let rtsItems = [
    { id: 'i1', groupId: 'g1', title: 'تخطيط sprint', type: 'meeting', date: dayKey(new Date()), startTime: '09:00', endTime: '10:30', allDay: false },
    { id: 'i2', groupId: 'g1', title: 'مراجعة الكود', type: 'task', date: dayKey(new Date()), startTime: '11:00', endTime: '12:00', allDay: false },
    { id: 'i3', groupId: 'g2', title: 'تصميم واجهة المستخدم', type: 'task', date: dayKey(new Date()), startTime: '10:00', endTime: '11:30', allDay: false },
    { id: 'i4', groupId: 'g2', title: 'جلسة عصف ذهني', type: 'meeting', date: dayKey(new Date()), startTime: '14:00', endTime: '15:00', allDay: false },
    { id: 'i5', groupId: 'g3', title: 'اختبار التكامل', type: 'task', date: dayKey(new Date()), startTime: '13:00', endTime: '14:30', allDay: false },
    { id: 'i6', groupId: 'g1', title: 'إجازة مرضية', type: 'vacation', date: dayKey(addDays(new Date(), 1)), allDay: true },
    { id: 'i7', groupId: 'g3', title: 'تخطيط الاختبارات', type: 'meeting', date: dayKey(addDays(new Date(), 1)), startTime: '09:30', endTime: '10:30', allDay: false },
    { id: 'i8', groupId: 'g1', title: 'نشر الإصدار', type: 'task', date: dayKey(addDays(new Date(), 2)), startTime: '08:00', endTime: '09:30', allDay: false },
    { id: 'i9', groupId: 'g2', title: 'مراجعة التصميم النهائي', type: 'meeting', date: dayKey(addDays(new Date(), 2)), startTime: '15:00', endTime: '16:30', allDay: false },
  ];

  // State
  let rtsState = {
    viewMode: 'week', // 'day' | 'week' | 'month'
    weekStartDow: 6,  // 6 = Saturday (NUQTA)
    currentDate: new Date(),
    draggedItemId: null,
    dropTarget: null, // { groupId, date, time? }
    offsetX: 0,       // horizontal scroll offset in days (for month paging)
  };

  /* ---- RTS: date range computation ---- */
  function rtsDateRange() {
    const { viewMode, weekStartDow, currentDate, offsetX } = rtsState;
    const now = new Date();
    let start, end, count;

    if (viewMode === 'day') {
      start = new Date(currentDate);
      start.setHours(0, 0, 0, 0);
      end = new Date(start);
      end.setDate(end.getDate() + 1);
      count = 1;
    } else if (viewMode === 'week') {
      start = startOfWeek(currentDate, weekStartDow);
      end = new Date(start);
      end.setDate(start.getDate() + 7);
      count = 7;
    } else {
      // month: show the whole month, starting at weekStartDow boundary of the 1st.
      const first = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
      start = startOfWeek(first, weekStartDow);
      const last = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);
      end = startOfWeek(addDays(last, 1), weekStartDow);
      count = Math.round((end - start) / (1000 * 60 * 60 * 24));
    }
    // Apply horizontal paging offset (days).
    if (offsetX) {
      start = addDays(start, offsetX);
      end = addDays(end, offsetX);
    }

    const dates = [];
    for (let i = 0; i < count; i++) dates.push(addDays(start, i));
    return { start, end, dates, count };
  }

  /* ---- RTS: positioning (from scheduleHelpers.ts) ---- */
  function timeToMinutes(t) {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  }

  function calculateItemPosition(item, totalHours = 24) {
    if (item.allDay) {
      return { left: 0, width: 100, startMinutes: 0, endMinutes: 24 * 60, duration: 24 * 60 };
    }
    const startMinutes = timeToMinutes(item.startTime || '00:00');
    const endMinutes = timeToMinutes(item.endTime || '00:00');
    let duration = endMinutes - startMinutes;
    if (duration < 0) duration = 24 * 60 - startMinutes + endMinutes; // overnight wrap
    const totalMinutes = totalHours * 60;
    return {
      left: (startMinutes / totalMinutes) * 100,
      width: (duration / totalMinutes) * 100,
      startMinutes, endMinutes, duration,
    };
  }

  function calculateVerticalLevels(items) {
    // Greedy vertical level assignment per day (from calculateVerticalPosition).
    const sorted = [...items].sort((a, b) => {
      if (a.allDay && !b.allDay) return -1;
      if (!a.allDay && b.allDay) return 1;
      return timeToMinutes(a.startTime || '00:00') - timeToMinutes(b.startTime || '00:00');
    });
    const levels = []; // levels[i] = array of items
    sorted.forEach((item) => {
      const itemStart = item.allDay ? 0 : timeToMinutes(item.startTime);
      let itemEnd = item.allDay ? 24 * 60 : timeToMinutes(item.endTime);
      if (!item.allDay && itemEnd <= itemStart) itemEnd += 24 * 60;
      let assigned = -1;
      for (let i = 0; i < levels.length; i++) {
        const overlap = levels[i].some((existing) => {
          const es = existing.allDay ? 0 : timeToMinutes(existing.startTime);
          let ee = existing.allDay ? 24 * 60 : timeToMinutes(existing.endTime);
          if (!existing.allDay && ee <= es) ee += 24 * 60;
          return !(itemEnd <= es || itemStart >= ee);
        });
        if (!overlap) { assigned = i; break; }
      }
      if (assigned === -1) { assigned = levels.length; levels.push([]); }
      levels[assigned].push(item);
    });
    // Map back to original item order -> level index.
    return items.map((item) => levels.findIndex((lv) => lv.includes(item)));
  }

  /* ---- RTS: render ---- */
  function renderRTS() {
    const { viewMode, weekStartDow, currentDate, draggedItemId, dropTarget } = rtsState;
    const { dates, count } = rtsDateRange();
    const header = $('#rts-header');
    const rows = $('#rts-rows');
    const scroll = $('#rts-scroll');

    // Recompute grid column count (24 hour-columns per day).
    document.documentElement.style.setProperty('--rts-cols', count * 24);

    // ---- Header ----
    let html = `<div class="rts-sidebar">المجموعة</div>`;
    dates.forEach((d, di) => {
      const isToday = dayKey(d) === dayKey(new Date());
      html += `<div class="rts-header-cell${isToday ? ' today' : ''}" style="grid-column: ${di * 24 + 2} / span 24">
        ${formatDayLong(d)}
      </div>`;
    });
    header.innerHTML = html;

    // ---- Rows ----
    rows.innerHTML = '';
    rtsGroups.forEach((group, gi) => {
      const groupItems = rtsItems.filter((it) => it.groupId === group.id);
      const levels = calculateVerticalLevels(groupItems);
      const maxLevel = levels.length ? Math.max(...levels) : 0;
      const rowHeight = Math.max(80, (maxLevel + 1) * 56);

      const row = document.createElement('div');
      row.className = 'rts-row';
      row.style.minHeight = `${rowHeight}px`;

      // Sidebar
      const sidebar = document.createElement('div');
      sidebar.className = 'rts-sidebar';
      sidebar.innerHTML = `<div class="avatar">${group.name.charAt(0)}</div>${group.name}`;
      row.appendChild(sidebar);

      // Timeline area
      const timeline = document.createElement('div');
      timeline.className = 'rts-timeline';

      // Grid lines
      const grid = document.createElement('div');
      grid.className = 'rts-grid';
      for (let i = 0; i < count * 24; i++) {
        const cell = document.createElement('div');
        grid.appendChild(cell);
      }
      timeline.appendChild(grid);

      // Current time indicator
      const now = new Date();
      const todayIdx = dates.findIndex((d) => dayKey(d) === dayKey(now));
      if (todayIdx !== -1) {
        const mins = now.getHours() * 60 + now.getMinutes();
        const pos = ((todayIdx * 24 * 60 + mins) / (count * 24 * 60)) * 100;
        const cti = document.createElement('div');
        cti.className = 'rts-current-time';
        cti.style.left = `${pos}%`;
        cti.title = `الوقت الحالي: ${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
        timeline.appendChild(cti);
      }

      // Drop placeholder
      if (dropTarget && dropTarget.groupId === group.id) {
        const ph = document.createElement('div');
        ph.className = 'rts-drop-placeholder';
        const pos = computeDropPos(dropTarget.date, dropTarget.time, rtsItems.find((it) => it.id === draggedItemId));
        ph.style.left = `${pos.left}%`;
        ph.style.width = `${Math.max(pos.width, 2)}%`;
        ph.innerHTML = `<div class="label">${dropTarget.time ? dropTarget.time : 'يوم كامل'}</div>`;
        timeline.appendChild(ph);
      }

      // Items
      groupItems.forEach((item, ii) => {
        const pos = calculateItemPosition(item);
        const level = levels[ii];
        const top = `${level * 56 + 8}px`;
        const isAllDay = !!item.allDay;
        const itemDate = new Date(item.date + 'T00:00:00');
        const dayOffset = viewMode === 'week' ? dates.findIndex((d) => dayKey(d) === dayKey(itemDate)) * 24 : 0;

        let left, width;
        if (isAllDay && viewMode === 'week') {
          const allDayIdx = dates.findIndex((d) => dayKey(d) === dayKey(itemDate));
          left = `${(allDayIdx / count) * 100}%`;
          width = `${100 / count}%`;
        } else if (viewMode === 'day') {
          left = `${pos.left}%`;
          width = `${pos.width}%`;
        } else {
          left = `${((dayOffset + pos.startMinutes / 60) / (count * 24)) * 100}%`;
          width = `${(pos.duration / 60 / (count * 24)) * 100}%`;
        }

        const card = document.createElement('div');
        card.className = `rts-item${isAllDay ? ' all-day' : ''}${item.id === draggedItemId ? ' dragging' : ''}`;
        card.style.left = left;
        card.style.width = width;
        card.style.top = top;
        card.style.backgroundColor = rtsItemTypes[item.type || 'default'].color;
        card.draggable = true;
        card.dataset.itemId = item.id;
        card.title = isAllDay ? `${item.title} (يوم كامل)` : `${item.title} (${item.startTime}-${item.endTime})`;

        const titleDiv = document.createElement('div');
        titleDiv.className = 'title';
        titleDiv.textContent = item.title;
        card.appendChild(titleDiv);

        const showTimeLabel = !isAllDay && (viewMode === 'day' ? pos.duration >= 30 : pos.duration >= 180);
        if (showTimeLabel) {
          const timeDiv = document.createElement('div');
          timeDiv.className = 'time';
          timeDiv.textContent = `${item.startTime}-${item.endTime}`;
          card.appendChild(timeDiv);
        }

        // Click to edit (demo: just highlight)
        card.addEventListener('click', (e) => {
          e.stopPropagation();
          alert(`العنصر: ${item.title}\nالمجموعة: ${group.name}\nالتاريخ: ${item.date}\nالوقت: ${isAllDay ? 'يوم كامل' : item.startTime + ' - ' + item.endTime}`);
        });

        // Drag start
        card.addEventListener('dragstart', (e) => {
          rtsState.draggedItemId = item.id;
          card.classList.add('dragging');
          e.dataTransfer.setData('text/plain', item.id);
          e.dataTransfer.effectAllowed = 'move';
          setTimeout(() => card.classList.add('dragging'), 0);
        });
        card.addEventListener('dragend', (e) => {
          card.classList.remove('dragging');
          rtsState.draggedItemId = null;
          rtsState.dropTarget = null;
        });

        timeline.appendChild(card);
      });

      // Drop zone handlers on the timeline area
      timeline.addEventListener('dragover', (e) => {
        e.preventDefault();
        const { time, targetDate } = mousePositionToTime(e, dates, currentDate);
        rtsState.dropTarget = { groupId: group.id, date: targetDate, time };
        renderRTS(); // re-render to move placeholder
      });
      timeline.addEventListener('dragleave', () => {
        if (rtsState.dropTarget && rtsState.dropTarget.groupId === group.id) {
          rtsState.dropTarget = null;
        }
      });
      timeline.addEventListener('drop', (e) => {
        e.preventDefault();
        const itemId = e.dataTransfer.getData('text/plain');
        const item = rtsItems.find((it) => it.id === itemId);
        if (!item) return;
        const { time, targetDate } = mousePositionToTime(e, dates, currentDate);
        const snapped = snapToInterval(timeToMinutes(time || '00:00'), 15);
        const newTime = `${Math.floor(snapped / 60).toString().padStart(2,'0')}:${(snapped % 60).toString().padStart(2,'0')}`;
        const dayOffset = dates.findIndex((d) => dayKey(d) === dayKey(targetDate));
        const newDate = dayKey(addDays(dates[0], dayOffset));

        // Preserve duration; recompute endTime (no 24h wrap clamp — documented limitation).
        const originalStart = timeToMinutes(item.startTime || '00:00');
        const originalEnd = timeToMinutes(item.endTime || '00:00');
        let duration = originalEnd - originalStart;
        if (duration < 0) duration = 24 * 60 - originalStart + originalEnd;
        const newStartMinutes = snapped;
        let newEndMinutes = newStartMinutes + duration;
        if (newEndMinutes >= 24 * 60) newEndMinutes = 24 * 60 - 1; // clamp to valid time
        const newEndTime = `${Math.floor(newEndMinutes / 60).toString().padStart(2,'0')}:${(newEndMinutes % 60).toString().padStart(2,'0')}`;

        const updates = {
          groupId: group.id,
          date: newDate,
          startTime: newTime,
          endTime: newEndTime,
          allDay: false,
        };
        applyRTSItemUpdate(itemId, updates);
        rtsState.dropTarget = null;
        renderRTS();
      });

      row.appendChild(timeline);
      rows.appendChild(row);
    });

    // Sync scroll position
    scroll.scrollLeft = rtsState.offsetX * (scroll.scrollWidth || 0) / count; // approximate
  }

  /* ---- RTS: drop target computation (from TimelineRow.mousePositionToTime) ---- */
  function mousePositionToTime(e, dateRange, currentDate) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const totalWidth = rect.width;
    const percentage = x / totalWidth;
    const totalMinutes = dateRange.length * 24 * 60;
    const minutes = Math.floor(percentage * totalMinutes);
    const hours = Math.floor((minutes % (24 * 60)) / 60);
    const mins = (minutes % (24 * 60)) % 60;
    const time = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    const dayIndex = Math.floor(minutes / (24 * 60));
    const targetDate = dateRange[dayIndex] || currentDate;
    return { time, targetDate };
  }

  function computeDropPos(targetDate, timeStr, item) {
    // Absolute minutes from range start -> % of range width.
    const { dates } = rtsDateRange();
    const dayIndex = dates.findIndex((d) => dayKey(d) === dayKey(targetDate || dates[0]));
    const base = dayIndex * 24 * 60;
    let startMinutes = timeStr ? timeToMinutes(timeStr) : 0;
    if (item && !item.allDay) {
      startMinutes = snapToInterval(startMinutes, 15);
    }
    const totalMinutes = dates.length * 24 * 60;
    const left = ((base + startMinutes) / totalMinutes) * 100;
    const width = item && item.allDay ? (100 / dates.length) : 5; // default 5% width placeholder
    return { left, width };
  }

  function snapToInterval(minutes, interval = 15) {
    return Math.round(minutes / interval) * interval;
  }

  function applyRTSItemUpdate(itemId, updates) {
    const idx = rtsItems.findIndex((it) => it.id === itemId);
    if (idx === -1) return;
    rtsItems[idx] = { ...rtsItems[idx], ...updates };
  }

  /* ---- RTS: navigation ---- */
  function rtsNavigate(deltaDays) {
    rtsState.currentDate = addDays(rtsState.currentDate, deltaDays);
    rtsState.offsetX = 0;
    renderRTS();
  }

  function rtsToday() {
    rtsState.currentDate = new Date();
    rtsState.offsetX = 0;
    renderRTS();
  }

  /* ========================================================================
   * Model 2 — Plane Gantt Chart (day-granularity)
   * ======================================================================== */

  const planeDayWidth = 60; // px per day (week view)
  const planeSidebarWidth = 200;

  let planeBlocks = [
    { id: 'b1', name: 'تصميم النظام', start: dayKey(addDays(new Date(), -2)), end: dayKey(addDays(new Date(), 2)) },
    { id: 'b2', name: 'تطوير الواجهة الأمامية', start: dayKey(addDays(new Date(), 0)), end: dayKey(addDays(new Date(), 5)) },
    { id: 'b3', name: 'تطوير الواجهة الخلفية', start: dayKey(addDays(new Date(), 1)), end: dayKey(addDays(new Date(), 4)) },
    { id: 'b4', name: 'اختبار التكامل', start: dayKey(addDays(new Date(), 4)), end: dayKey(addDays(new Date(), 7)) },
    { id: 'b5', name: 'النشر', start: dayKey(addDays(new Date(), 7)), end: dayKey(addDays(new Date(), 8)) },
  ];

  let planeState = {
    view: 'week', // 'week' | 'month' | 'quarter'
    currentDate: new Date(),
    chartStartDate: null,
    chartEndDate: null,
    renderDays: [], // array of {date}
    draggingBlockId: null,
    dragDirection: null, // 'move' | 'left' | 'right'
    dragOffsetX: 0,
    initialMarginLeft: 0,
    initialWidth: 0,
  };

  const planeViewConfig = {
    week: { dayWidth: 60, rangeDays: 28 },   // 4 weeks
    month: { dayWidth: 20, rangeDays: 60 },  // ~2 months
    quarter: { dayWidth: 5, rangeDays: 180 }, // ~6 months
  };

  function planeDateRange() {
    const { view, currentDate } = planeState;
    const cfg = planeViewConfig[view];
    const half = Math.floor(cfg.rangeDays / 2);
    const start = addDays(currentDate, -half);
    const end = addDays(currentDate, half);
    const days = [];
    for (let d = new Date(start); d <= end; d = addDays(d, 1)) days.push({ date: new Date(d) });
    planeState.chartStartDate = start;
    planeState.chartEndDate = end;
    planeState.renderDays = days;
    return days;
  }

  function getPositionFromDate(date) {
    const start = planeState.chartStartDate;
    const diffDays = Math.round((date - start) / (1000 * 60 * 60 * 24));
    return diffDays * planeDayWidth;
  }

  function getDateFromPosition(position) {
    const start = planeState.chartStartDate;
    const days = Math.round(position / planeDayWidth);
    return addDays(start, days);
  }

  function getBlockPosition(block) {
    const start = block.start ? new Date(block.start + 'T00:00:00') : null;
    const end = block.end ? new Date(block.end + 'T00:00:00') : null;
    let marginLeft, width;
    if (start) {
      marginLeft = getPositionFromDate(start);
    } else if (end) {
      marginLeft = getPositionFromDate(end) - planeDayWidth + planeDayWidth; // default width fallback
      marginLeft = getPositionFromDate(end) - planeDayWidth;
    } else {
      marginLeft = 0;
    }
    if (start && end) {
      const diffDays = Math.abs(Math.round((end - start) / (1000 * 60 * 60 * 24)));
      width = (diffDays + 1) * planeDayWidth;
    } else {
      width = planeDayWidth; // default 1 day
    }
    return { marginLeft, width };
  }

  function renderPlane() {
    const days = planeDateRange();
    const { view, draggingBlockId, dragDirection } = planeState;
    const header = $('#plane-header');
    const rows = $('#plane-rows');
    document.documentElement.style.setProperty('--plane-cols', days.length);

    // Header: group by week
    let html = `<div class="plane-sidebar">المهمة</div>`;
    // Week header row
    let weekStartIdx = null;
    days.forEach((d, i) => {
      const isToday = dayKey(d.date) === dayKey(new Date());
      if (i === 0 || d.date.getDay() === 6) { // Saturday start (NUQTA)
        weekStartIdx = i;
        const weekEnd = addDays(d.date, 6);
        html += `<div class="plane-header-cell" style="grid-column: ${i + 2} / span 7">${formatDayLong(d.date)} — ${formatDayLong(weekEnd)}</div>`;
        i += 6; // skip to next week start (approx)
      }
    });
    // Simpler: day header row
    html = `<div class="plane-sidebar">المهمة</div>`;
    days.forEach((d, i) => {
      const isToday = dayKey(d.date) === dayKey(new Date());
      html += `<div class="plane-header-cell${isToday ? ' today' : ''}" style="grid-column: ${i + 2}">
        ${formatDay(d.date)}
      </div>`;
    });
    header.innerHTML = html;

    rows.innerHTML = '';
    planeBlocks.forEach((block, bi) => {
      const row = document.createElement('div');
      row.className = 'plane-row';

      const sidebar = document.createElement('div');
      sidebar.className = 'plane-sidebar';
      sidebar.textContent = block.name;
      row.appendChild(sidebar);

      const timeline = document.createElement('div');
      timeline.className = 'plane-timeline';

      // Grid
      const grid = document.createElement('div');
      grid.className = 'plane-grid';
      for (let i = 0; i < days.length; i++) grid.appendChild(document.createElement('div'));
      timeline.appendChild(grid);

      // Current time indicator (day level)
      const todayIdx = days.findIndex((d) => dayKey(d.date) === dayKey(new Date()));
      if (todayIdx !== -1) {
        const pos = (todayIdx / days.length) * 100;
        const cti = document.createElement('div');
        cti.className = 'plane-current-time';
        cti.style.left = `${pos}%`;
        timeline.appendChild(cti);
      }

      // Block
      const pos = getBlockPosition(block);
      const blockEl = document.createElement('div');
      blockEl.className = `plane-block${block.id === draggingBlockId ? ' dragging' : ''}`;
      blockEl.style.marginLeft = `${pos.marginLeft}px`;
      blockEl.style.width = `${pos.width}px`;
      blockEl.dataset.blockId = block.id;
      blockEl.draggable = false; // we use mouse drag for Plane model

      const title = document.createElement('div');
      title.className = 'title';
      title.textContent = block.name;
      blockEl.appendChild(title);

      const datesDiv = document.createElement('div');
      datesDiv.className = 'dates';
      datesDiv.textContent = `${block.start} — ${block.end}`;
      blockEl.appendChild(datesDiv);

      // Resize handles
      const leftHandle = document.createElement('div');
      leftHandle.className = 'plane-resize-handle left';
      leftHandle.dataset.blockId = block.id;
      leftHandle.dataset.dir = 'left';
      blockEl.appendChild(leftHandle);

      const rightHandle = document.createElement('div');
      rightHandle.className = 'plane-resize-handle right';
      rightHandle.dataset.blockId = block.id;
      rightHandle.dataset.dir = 'right';
      blockEl.appendChild(rightHandle);

      timeline.appendChild(blockEl);
      row.appendChild(timeline);
      rows.appendChild(row);
    });
  }

  /* ---- Plane: mouse drag (from use-gantt-resizable.ts) ---- */
  function initPlaneDrag() {
    const container = $('#plane-scroll');
    const rowsEl = $('#plane-rows');

    function getMouseX(e) {
      const rect = container.getBoundingClientRect();
      return e.clientX - rect.left - planeSidebarWidth + container.scrollLeft;
    }

    function startDrag(e, blockId, direction) {
      e.preventDefault();
      const block = planeBlocks.find((b) => b.id === blockId);
      if (!block) return;
      planeState.draggingBlockId = blockId;
      planeState.dragDirection = direction;
      const mouseX = getMouseX(e);
      const pos = getBlockPosition(block);
      planeState.initialMarginLeft = pos.marginLeft;
      planeState.initialWidth = pos.width;
      planeState.dragOffsetX = mouseX - pos.marginLeft;
      renderPlane();
    }

    function onMove(e) {
      if (!planeState.draggingBlockId) return;
      const block = planeBlocks.find((b) => b.id === planeState.draggingBlockId);
      if (!block) return;
      const mouseX = getMouseX(e);
      const dayWidth = planeDayWidth;
      let marginLeft = planeState.initialMarginLeft;
      let width = planeState.initialWidth;

      if (planeState.dragDirection === 'move') {
        marginLeft = Math.round((mouseX - planeState.dragOffsetX) / dayWidth) * dayWidth;
      } else if (planeState.dragDirection === 'left') {
        marginLeft = Math.round(mouseX / dayWidth) * dayWidth;
        const prevMargin = parseFloat(blockElStyle(block).marginLeft || '0');
        const prevWidth = parseFloat(blockElStyle(block).width || '0');
        width = block.end ? prevWidth + (prevMargin - marginLeft) : dayWidth;
      } else if (planeState.dragDirection === 'right') {
        width = Math.round(mouseX / dayWidth) * dayWidth - marginLeft;
        if (!block.start) {
          const marginRight = Math.round(mouseX / dayWidth) * dayWidth;
          marginLeft = marginRight - dayWidth;
          width = dayWidth;
        }
      }
      if (width < dayWidth) return;

      // Apply inline styles live during drag
      const el = $(`.plane-block[data-block-id="${block.id}"]`);
      if (el) {
        el.style.marginLeft = `${marginLeft}px`;
        el.style.width = `${width}px`;
      }
    }

    function endDrag() {
      if (!planeState.draggingBlockId) return;
      const block = planeBlocks.find((b) => b.id === planeState.draggingBlockId);
      const el = $(`.plane-block[data-block-id="${block.id}"]`);
      const marginLeft = parseFloat(el.style.marginLeft || '0');
      const width = parseFloat(el.style.width || '0');

      // Convert back to dates (from getUpdatedPositionAfterDrag)
      const startDate = getDateFromPosition(marginLeft);
      const endDate = getDateFromPosition(marginLeft + width, -1);

      block.start = dayKey(startDate);
      block.end = dayKey(endDate);

      planeState.draggingBlockId = null;
      planeState.dragDirection = null;
      renderPlane();
    }

    rowsEl.addEventListener('mousedown', (e) => {
      const handle = e.target.closest('.plane-resize-handle');
      const blockEl = e.target.closest('.plane-block');
      if (handle) {
        startDrag(e, handle.dataset.blockId, handle.dataset.dir);
        return;
      }
      if (blockEl && e.target.tagName === 'DIV' && !e.target.classList.contains('plane-resize-handle')) {
        startDrag(e, blockEl.dataset.blockId, 'move');
      }
    });

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', endDrag);
  }

  function blockElStyle(block) {
    const el = $(`.plane-block[data-block-id="${block.id}"]`);
    return el ? el.style : { marginLeft: '0', width: '0' };
  }

  /* ---- Plane: navigation ---- */
  function planeNavigate(deltaDays) {
    planeState.currentDate = addDays(planeState.currentDate, deltaDays);
    renderPlane();
  }
  function planeToday() {
    planeState.currentDate = new Date();
    renderPlane();
  }

  /* ========================================================================
   * Wiring
   * ======================================================================== */

  function switchModel(model) {
    $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.model === model));
    $$('.model-view').forEach((v) => v.classList.toggle('active', v.id === `view-${model}`));
    if (model === 'rts') renderRTS();
    else renderPlane();
  }

  $$('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchModel(btn.dataset.model));
  });

  // RTS controls
  $('#rts-view-mode').addEventListener('change', (e) => {
    rtsState.viewMode = e.target.value;
    renderRTS();
  });
  $('#rts-week-start').addEventListener('change', (e) => {
    rtsState.weekStartDow = parseInt(e.target.value, 10);
    renderRTS();
  });
  $('#rts-prev').addEventListener('click', () => {
    const delta = rtsState.viewMode === 'day' ? -1 : rtsState.viewMode === 'week' ? -7 : -30;
    rtsNavigate(delta);
  });
  $('#rts-next').addEventListener('click', () => {
    const delta = rtsState.viewMode === 'day' ? 1 : rtsState.viewMode === 'week' ? 7 : 30;
    rtsNavigate(delta);
  });
  $('#rts-today').addEventListener('click', rtsToday);

  // Plane controls
  $('#plane-view-mode').addEventListener('change', (e) => {
    planeState.view = e.target.value;
    renderPlane();
  });
  $('#plane-prev').addEventListener('click', () => {
    const delta = planeState.view === 'week' ? -14 : planeState.view === 'month' ? -30 : -90;
    planeNavigate(delta);
  });
  $('#plane-next').addEventListener('click', () => {
    const delta = planeState.view === 'week' ? 14 : planeState.view === 'month' ? 30 : 90;
    planeNavigate(delta);
  });
  $('#plane-today').addEventListener('click', planeToday);

  // Double-click on RTS timeline to create item (demo)
  $('#rts-scroll').addEventListener('dblclick', (e) => {
    const target = e.target.closest('.rts-timeline');
    if (!target) return;
    const groupEl = target.closest('.rts-row');
    const groupId = groupEl ? rtsGroups[$$('.rts-row').indexOf(groupEl)].id : rtsGroups[0].id;
    const { time, targetDate } = mousePositionToTime(e, rtsDateRange().dates, rtsState.currentDate);
    const dayOffset = rtsDateRange().dates.findIndex((d) => dayKey(d) === dayKey(targetDate));
    const newDate = dayKey(addDays(rtsDateRange().dates[0], dayOffset));
    const newItem = {
      id: 'new-' + Date.now(),
      groupId,
      title: 'عنصر جديد',
      type: 'task',
      date: newDate,
      startTime: time,
      endTime: String(Math.floor((timeToMinutes(time) + 60) / 60).toString().padStart(2,'0')) + ':' + ((timeToMinutes(time) + 60) % 60).toString().padStart(2,'0'),
      allDay: false,
    };
    rtsItems.push(newItem);
    renderRTS();
  });

  // Update range labels
  function updateRangeLabels() {
    const rtsRange = rtsDateRange();
    const rtsLabel = $('#rts-range-label');
    if (rtsLabel) {
      rtsLabel.textContent = `${formatDayLong(rtsRange.dates[0])} — ${formatDayLong(rtsRange.dates[rtsRange.dates.length - 1])}`;
    }
    const planeRange = $('#plane-range-label');
    if (planeRange) {
      planeRange.textContent = `${formatDayLong(planeState.chartStartDate)} — ${formatDayLong(planeState.chartEndDate)}`;
    }
  }

  // Initial render
  renderRTS();
  renderPlane();
  initPlaneDrag();
  updateRangeLabels();

  // Refresh current-time indicator every minute
  setInterval(() => {
    if ($('#view-rts').classList.contains('active')) renderRTS();
    if ($('#view-plane').classList.contains('active')) renderPlane();
  }, 60000);

})();