import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNuqtaStore } from '../../store/nuqtaStore';
import { NuqtaIcon, IconName } from '../NuqtaIcon';
import { Badge, Button, EmptyState, IconButton, Input, NuqtaDatePicker } from '../ui';
import { feedback } from '../ui/dialogController';
import { localDateKey, parseDateKey } from '../../lib/dateKey';
import { domainMeta } from '../../lib/historyPresentation';
import { buildTimelineDataset, laneLabel } from '../../lib/timeline/adapter';
import { layoutLane } from '../../lib/timeline/layout';
import {
  buildRuler,
  dateAtOffset,
  floorToDay,
  PX_PER_DAY,
  snapToDay,
  snapToQuarterHour,
  windowForZoom,
  ZOOM_LEVELS,
  zoomLabel,
  type ZoomLevel
} from '../../lib/timeline/scale';
import {
  ALL_TIMELINE_DOMAINS,
  TIMELINE_PRESETS,
  hiddenDomainsForPreset,
  presetById,
  readTimelinePrefs,
  writeTimelinePrefs,
  type TimelinePresetId
} from '../../lib/timeline/presets';
import { applyTimelineEdit, editCapability, type EditableAxis } from '../../lib/timeline/edit';
import { taskDependencyEdges } from '../../lib/timeline/dependencies';
import type { TimelineDomain, TimelineItem, TimelineLane } from '../../lib/timeline/types';
import { useNavigation } from '../../lib/useNavigation';
import { TimelineCreatePanel, type TimelineCreated } from './TimelineCreatePanel';
import { TimelineInspector } from './TimelineInspector';

const LANE_H = 78;
const ROW_H = 28;
const DRAG_THRESHOLD_PX = 4;

type DragMode = EditableAxis;

interface DragState {
  item: TimelineItem;
  mode: DragMode;
  startX: number;
  deltaPx: number;
  active: boolean;
}

const iconForDomain = (domain: TimelineDomain): IconName => domainMeta(domain).icon as IconName;

const NAV_FOR_DOMAIN: Record<
  TimelineDomain,
  'tasks' | 'habits' | 'goals' | 'projects' | 'focus' | 'quran' | 'reading' | 'workout' | 'walking' | 'drawing' | 'journal' | 'health'
> = {
  tasks: 'tasks',
  habits: 'habits',
  goals: 'goals',
  projects: 'projects',
  focus: 'focus',
  quran: 'quran',
  reading: 'reading',
  workout: 'workout',
  walking: 'walking',
  drawing: 'drawing',
  journal: 'journal',
  health: 'health'
};

const domainAccent = (domain: TimelineDomain): string => `var(--tl-domain-${domain}, var(--tone-accent))`;

export const TimelineWorkspace: React.FC = () => {
  const tasks = useNuqtaStore((s) => s.tasks);
  const habits = useNuqtaStore((s) => s.habits);
  const goals = useNuqtaStore((s) => s.goals);
  const projects = useNuqtaStore((s) => s.projects);
  const focusSessions = useNuqtaStore((s) => s.focusSessions);
  const journalEntries = useNuqtaStore((s) => s.journalEntries);
  const healthMetrics = useNuqtaStore((s) => s.healthMetrics);
  const profile = useNuqtaStore((s) => s.profile);
  const updateTask = useNuqtaStore((s) => s.updateTask);
  const updateGoal = useNuqtaStore((s) => s.updateGoal);
  const updateProject = useNuqtaStore((s) => s.updateProject);
  const updateProjectPhase = useNuqtaStore((s) => s.updateProjectPhase);
  const addOrUpdateArtProject = useNuqtaStore((s) => s.addOrUpdateArtProject);
  const requestFocus = useNuqtaStore((s) => s.requestFocus);
  const { navigate } = useNavigation();

  const isAr = profile.language === 'ar';

  const [prefs, setPrefs] = useState(() => readTimelinePrefs());
  const [zoom, setZoom] = useState<ZoomLevel>(() => presetById(readTimelinePrefs().preset).zoom);
  const [anchor, setAnchor] = useState<Date>(() => floorToDay(new Date()));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [lanesOpen, setLanesOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDate, setCreateDate] = useState(() => localDateKey(new Date()));
  const [focusMode, setFocusMode] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [now, setNow] = useState(() => new Date());

  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const preset = presetById(prefs.preset);

  useEffect(() => {
    writeTimelinePrefs(prefs);
  }, [prefs]);

  const viewWindow = useMemo(() => windowForZoom(anchor, zoom), [anchor, zoom]);

  const dataset = useMemo(
    () =>
      buildTimelineDataset(
        { tasks, habits, goals, projects, focusSessions, journalEntries, healthMetrics },
        {
          isAr,
          recurrenceFrom: localDateKey(viewWindow.from),
          recurrenceTo: localDateKey(viewWindow.to),
          includeExpectedHabits: zoom === 'hour' || zoom === 'day' || zoom === 'week'
        }
      ),
    [tasks, habits, goals, projects, focusSessions, journalEntries, healthMetrics, isAr, viewWindow, zoom]
  );

  const isDomainVisible = useCallback(
    (domain: TimelineDomain) => !prefs.hiddenDomains.includes(domain),
    [prefs.hiddenDomains]
  );

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dataset.items.filter((item) => {
      if (!isDomainVisible(item.domain)) return false;
      if (preset.reality !== 'both' && item.reality !== preset.reality) return false;
      if (q && !`${item.title} ${item.subtitle ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [dataset.items, isDomainVisible, preset.reality, search]);

  const lanes = useMemo<TimelineLane[]>(() => {
    const byDomain = new Map<TimelineDomain, TimelineItem[]>();
    for (const item of items) {
      const bucket = byDomain.get(item.domain);
      if (bucket) bucket.push(item);
      else byDomain.set(item.domain, [item]);
    }
    const domains = prefs.showEmptyLanes
      ? ALL_TIMELINE_DOMAINS
      : dataset.lanes.map((lane) => lane.domain);
    return domains
      .filter((domain) => isDomainVisible(domain))
      .map((domain) => ({
        id: `lane-${domain}`,
        domain,
        label: laneLabel(domain, isAr),
        items: byDomain.get(domain) ?? []
      }));
  }, [dataset.lanes, items, isDomainVisible, prefs.showEmptyLanes, isAr]);

  const pxPerDay = PX_PER_DAY[zoom];
  const windowDays = Math.max(1, (viewWindow.to.getTime() - viewWindow.from.getTime()) / 86_400_000);
  const canvasWidth = windowDays * pxPerDay;
  const ruler = useMemo(() => buildRuler(viewWindow.from, viewWindow.to, zoom, isAr), [viewWindow, zoom, isAr]);
  const selected = useMemo(() => items.find((i) => i.id === selectedId) ?? null, [items, selectedId]);

  const shiftWindow = useCallback(
    (dir: -1 | 1) => {
      setAnchor((prev) => {
        const days = Math.max(1, Math.round(windowDays * 0.6));
        const next = new Date(prev);
        next.setDate(next.getDate() + dir * days);
        return next;
      });
    },
    [windowDays]
  );

  const goToday = useCallback(() => setAnchor(floorToDay(new Date())), []);

  const jumpToDate = useCallback((value: string) => {
    const parsed = parseDateKey(value);
    if (parsed) setAnchor(floorToDay(parsed));
  }, []);

  const applyPreset = useCallback((id: TimelinePresetId) => {
    const next = presetById(id);
    setPrefs((p) => ({ ...p, preset: id, hiddenDomains: hiddenDomainsForPreset(next) }));
    setZoom(next.zoom);
  }, []);

  const fitToContent = useCallback(() => {
    if (!items.length) {
      goToday();
      return;
    }
    let start = items[0].start.getTime();
    let end = items[0].end?.getTime() ?? items[0].start.getTime();
    for (const item of items) {
      const s = item.start.getTime();
      const e = item.end?.getTime() ?? s;
      if (s < start) start = s;
      if (e > end) end = e;
    }
    const mid = new Date((start + end) / 2);
    const spanDays = Math.max(1, (end - start) / 86_400_000);
    const fit = ZOOM_LEVELS.find((level) => {
      const { from, to } = windowForZoom(mid, level);
      return (to.getTime() - from.getTime()) / 86_400_000 >= spanDays;
    });
    setZoom(fit ?? 'multi-year');
    setAnchor(floorToDay(mid));
  }, [items, goToday]);

  const toggleDomain = useCallback((domain: TimelineDomain) => {
    setPrefs((p) => ({
      ...p,
      hiddenDomains: p.hiddenDomains.includes(domain)
        ? p.hiddenDomains.filter((d) => d !== domain)
        : [...p.hiddenDomains, domain]
    }));
  }, []);

  const toggleCollapsed = useCallback((domain: TimelineDomain) => {
    setPrefs((p) => ({
      ...p,
      collapsedDomains: p.collapsedDomains.includes(domain)
        ? p.collapsedDomains.filter((d) => d !== domain)
        : [...p.collapsedDomains, domain]
    }));
  }, []);

  const openSource = useCallback(
    (item: TimelineItem) => {
      navigate(NAV_FOR_DOMAIN[item.domain]);
      requestFocus(item.domain, item.entityId);
    },
    [navigate, requestFocus]
  );

  const openCreate = useCallback(
    (date?: string) => {
      setCreateDate(date ?? localDateKey(anchor));
      setCreateOpen(true);
      setDisplayOpen(false);
      setLanesOpen(false);
    },
    [anchor]
  );

  const selectItem = useCallback((id: string) => {
    setSelectedId(id);
    setInspectorOpen(true);
    // On a phone the inspector sits under the canvas, so bring it into view
    // instead of leaving the reader to guess that their tap did something.
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1100px)').matches) {
      window.setTimeout(() => {
        document.getElementById('tl-inspector')?.scrollIntoView({ block: 'nearest' });
      }, 40);
    }
  }, []);

  const handleCreated = useCallback((created: TimelineCreated) => {
    setCreateOpen(false);
    if (created.date) {
      const parsed = parseDateKey(created.date);
      if (parsed) setAnchor(floorToDay(parsed));
    }
    if (created.itemId) {
      setSelectedId(created.itemId);
      setInspectorOpen(true);
    }
  }, []);

  const onTrackDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest('.tl-item')) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      openCreate(localDateKey(floorToDay(dateAtOffset(x, viewWindow.from, pxPerDay))));
    },
    [openCreate, viewWindow.from, pxPerDay]
  );

  const beginDrag = (e: React.PointerEvent, item: TimelineItem, mode: DragMode) => {
    const cap = editCapability(item);
    const allowed = mode === 'move' ? cap.move : mode === 'resize-start' ? cap.resizeStart : cap.resizeEnd;
    if (!allowed) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedId(item.id);
    setInspectorOpen(true);
    const next: DragState = { item, mode, startX: e.clientX, deltaPx: 0, active: false };
    dragRef.current = next;
    setDrag(next);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const deltaPx = e.clientX - current.startX;
      const next: DragState = {
        ...current,
        deltaPx,
        active: current.active || Math.abs(deltaPx) >= DRAG_THRESHOLD_PX
      };
      dragRef.current = next;
      setDrag(next);
    };

    const onUp = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      dragRef.current = null;
      setDrag(null);

      const deltaPx = e.clientX - current.startX;
      const { item, mode } = current;
      if (Math.abs(deltaPx) < DRAG_THRESHOLD_PX) return;

      const deltaMs = (deltaPx / pxPerDay) * 86_400_000;
      const snap = (d: Date) => (item.allDay ? snapToDay(d) : snapToQuarterHour(d));
      const ctx = {
        tasks,
        goals,
        habits,
        projects,
        updateTask,
        updateGoal,
        updateProject,
        updateProjectPhase,
        updateArtProject: addOrUpdateArtProject
      };

      let nextStart: Date | null = null;
      let ok = false;
      if (mode === 'move') {
        nextStart = snap(new Date(item.start.getTime() + deltaMs));
        ok = applyTimelineEdit(item, 'move', nextStart, undefined, ctx);
      } else if (mode === 'resize-end' && item.end) {
        const nextEnd = snap(new Date(item.end.getTime() + deltaMs));
        ok = applyTimelineEdit(item, 'resize-end', item.start, nextEnd, ctx);
        nextStart = nextEnd;
      } else if (mode === 'resize-start') {
        nextStart = snap(new Date(item.start.getTime() + deltaMs));
        ok = applyTimelineEdit(item, 'resize-start', nextStart, undefined, ctx);
      }

      if (!ok) {
        feedback.warning(
          isAr
            ? 'هذا التعديل غير ممكن في الوحدة المالكة، لذلك بقي العنصر مكانه.'
            : 'That edit is not supported by the owning module, so the item stayed put.'
        );
        return;
      }
      if (mode === 'move' && nextStart && (nextStart < viewWindow.from || nextStart > viewWindow.to)) {
        setAnchor(floorToDay(nextStart));
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [
    pxPerDay,
    tasks,
    goals,
    habits,
    projects,
    updateTask,
    updateGoal,
    updateProject,
    updateProjectPhase,
    addOrUpdateArtProject,
    viewWindow,
    isAr
  ]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        el.scrollLeft += e.deltaX || e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const onItemKeyDown = useCallback(
    (e: React.KeyboardEvent, item: TimelineItem) => {
      const cap = editCapability(item);
      if (!cap.move) return;
      const step = e.shiftKey ? 7 : 1;
      let days = 0;
      if (e.key === 'ArrowLeft') days = -step;
      else if (e.key === 'ArrowRight') days = step;
      if (!days) return;
      e.preventDefault();
      const next = new Date(item.start);
      next.setDate(next.getDate() + days);
      const ok = applyTimelineEdit(item, 'move', next, undefined, {
        tasks,
        goals,
        habits,
        projects,
        updateTask,
        updateGoal,
        updateProject,
        updateProjectPhase,
        updateArtProject: addOrUpdateArtProject
      });
      if (!ok) {
        feedback.warning(isAr ? 'تعذّر نقل هذا العنصر.' : 'This item could not be moved.');
        return;
      }
      setSelectedId(item.id);
      setInspectorOpen(true);
    },
    [
      tasks,
      goals,
      habits,
      projects,
      updateTask,
      updateGoal,
      updateProject,
      updateProjectPhase,
      addOrUpdateArtProject,
      isAr
    ]
  );

  useEffect(() => {
    if (!selectedId && !focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (focusMode) setFocusMode(false);
      else setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, focusMode]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nowPx = ((now.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay;
    const anchorPx = ((anchor.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay;
    const target = nowPx >= 0 && nowPx <= canvasWidth ? nowPx : anchorPx;
    el.scrollLeft = Math.max(0, target - el.clientWidth / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewWindow, pxPerDay, canvasWidth, items.length]);

  const nowOffset = ((now.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay;
  const nowVisible = nowOffset >= 0 && nowOffset <= canvasWidth;
  const rangeLabel = useMemo(() => {
    const fmt = (d: Date) =>
      d.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${fmt(viewWindow.from)} — ${fmt(new Date(viewWindow.to.getTime() - 86_400_000))}`;
  }, [viewWindow, isAr]);

  const hiddenCount = prefs.hiddenDomains.length;
  const nothingToShow = !items.length && !prefs.showEmptyLanes && !dataset.unscheduled.length;
  const visibleCount = items.length;

  return (
    <div className={`tl-root${focusMode ? ' is-focus-mode' : ''}`} dir={isAr ? 'rtl' : 'ltr'}>
      <header
        className="tl-toolbar"
        role="toolbar"
        aria-label={isAr ? 'شريط أدوات الجدول الزمني' : 'Timeline toolbar'}
      >
        <div className="tl-toolbar-top">
        <div className="tl-toolbar-lead">
          <span className="tl-eyebrow">
            <span className="line" aria-hidden="true" />
            {isAr ? 'مساحة زمنية' : 'Temporal workspace'}
          </span>
          <div className="tl-title-row">
            <h1 className="tl-title">{isAr ? 'الجدول الزمني' : 'Timeline'}</h1>
            <span className="tl-range">{rangeLabel}</span>
          </div>
          <span className="tl-summary">
            {isAr ? `${visibleCount} عنصر · ${lanes.length} مسار` : `${visibleCount} items · ${lanes.length} lanes`}
          </span>
        </div>
        <div className="tl-toolbar-primary">
          <IconButton
            icon={focusMode ? 'minimize' : 'maximize'}
            label={focusMode ? (isAr ? 'إنهاء وضع التركيز' : 'Exit focus mode') : isAr ? 'وضع التركيز' : 'Focus mode'}
            onClick={() => setFocusMode((v) => !v)}
          />
          <Button variant="primary" size="sm" icon="plus" onClick={() => openCreate()} aria-expanded={createOpen}>
            {isAr ? 'عنصر جديد' : 'New item'}
          </Button>
        </div>
        </div>

        <div className="tl-toolbar-controls">
        <div className="tl-toolbar-group">
          <IconButton
            icon={isAr ? 'chevronLeft' : 'chevronRight'}
            label={isAr ? 'السابق' : 'Previous'}
            onClick={() => shiftWindow(-1)}
          />
          <IconButton
            icon={isAr ? 'chevronRight' : 'chevronLeft'}
            label={isAr ? 'التالي' : 'Next'}
            onClick={() => shiftWindow(1)}
          />
          <Button variant="secondary" size="sm" onClick={goToday}>
            {isAr ? 'اليوم' : 'Today'}
          </Button>
        </div>

        <div className="tl-toolbar-group tl-zoom">
          <IconButton
            icon="minus"
            label={isAr ? 'تصغير' : 'Zoom out'}
            onClick={() => {
              const idx = ZOOM_LEVELS.indexOf(zoom);
              setZoom(ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, idx + 1)]);
            }}
          />
          <span className="tl-zoom-label" aria-live="polite">
            {zoomLabel(zoom, isAr)}
          </span>
          <IconButton
            icon="plus"
            label={isAr ? 'تكبير' : 'Zoom in'}
            onClick={() => {
              const idx = ZOOM_LEVELS.indexOf(zoom);
              setZoom(ZOOM_LEVELS[Math.max(0, idx - 1)]);
            }}
          />
          <IconButton icon="fit" label={isAr ? 'ملاءمة المحتوى' : 'Fit to content'} onClick={fitToContent} />
        </div>

        <div className="tl-jump">
          <NuqtaDatePicker
            value={localDateKey(anchor)}
            onChange={(e) => jumpToDate(e.target.value)}
            isAr={isAr}
            size="sm"
            ariaLabel={isAr ? 'الانتقال إلى تاريخ' : 'Jump to a date'}
          />
        </div>

        <label className="tl-search">
          <NuqtaIcon name="search" className="w-3.5 h-3.5" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isAr ? 'ابحث في العناصر' : 'Search items'}
            aria-label={isAr ? 'ابحث في الجدول الزمني' : 'Search the timeline'}
          />
        </label>

        <div className="tl-toolbar-group tl-toolbar-actions">
          <Button
            variant="ghost"
            size="sm"
            icon="layers"
            onClick={() => setLanesOpen((v) => !v)}
            aria-expanded={lanesOpen}
          >
            {isAr ? 'المسارات' : 'Lanes'}
            {hiddenCount > 0 && <span className="tl-count">{hiddenCount}</span>}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon="settings"
            onClick={() => setDisplayOpen((v) => !v)}
            aria-expanded={displayOpen}
          >
            {isAr ? 'العرض' : 'Display'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon="eye"
            onClick={() => setInspectorOpen((v) => !v)}
            aria-expanded={inspectorOpen}
          >
            {isAr ? 'المفتّش' : 'Inspector'}
          </Button>
        </div>
        </div>
      </header>

      <nav className="tl-presets" aria-label={isAr ? 'العروض' : 'Presets'}>
        {TIMELINE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`tl-preset${prefs.preset === p.id ? ' is-active' : ''}`}
            onClick={() => applyPreset(p.id)}
            aria-pressed={prefs.preset === p.id}
            title={isAr ? p.hintAr : p.hintEn}
          >
            {isAr ? p.labelAr : p.labelEn}
          </button>
        ))}
        <span className="tl-preset-hint">{isAr ? preset.hintAr : preset.hintEn}</span>
      </nav>

      {createOpen && (
        <TimelineCreatePanel
          isAr={isAr}
          defaultDate={createDate}
          onClose={() => setCreateOpen(false)}
          onCreated={handleCreated}
        />
      )}

      {lanesOpen && (
        <div className="tl-lanes-panel" role="group" aria-label={isAr ? 'إظهار المسارات' : 'Visible lanes'}>
          {ALL_TIMELINE_DOMAINS.map((domain) => {
            const active = isDomainVisible(domain);
            return (
              <button
                key={domain}
                type="button"
                className={`tl-lane-chip${active ? ' is-on' : ''}`}
                onClick={() => toggleDomain(domain)}
                aria-pressed={active}
              >
                <NuqtaIcon name={iconForDomain(domain)} className="w-3.5 h-3.5" />
                {laneLabel(domain, isAr)}
              </button>
            );
          })}
        </div>
      )}

      {displayOpen && (
        <div className="tl-display-panel" role="group" aria-label={isAr ? 'خيارات العرض' : 'Display options'}>
          <label className="tl-switch">
            <input
              type="checkbox"
              checked={prefs.showUnscheduled}
              onChange={(e) => setPrefs((p) => ({ ...p, showUnscheduled: e.target.checked }))}
            />
            <span>{isAr ? 'إظهار ما بلا تاريخ' : 'Show unscheduled'}</span>
          </label>
          <label className="tl-switch">
            <input
              type="checkbox"
              checked={prefs.showEmptyLanes}
              onChange={(e) => setPrefs((p) => ({ ...p, showEmptyLanes: e.target.checked }))}
            />
            <span>{isAr ? 'إظهار المسارات الفارغة' : 'Show empty lanes'}</span>
          </label>
          <label className="tl-switch">
            <input
              type="checkbox"
              checked={prefs.showDependencies}
              onChange={(e) => setPrefs((p) => ({ ...p, showDependencies: e.target.checked }))}
            />
            <span>{isAr ? 'خطوط الاعتماديات' : 'Dependency lines'}</span>
          </label>
          <div className="tl-legend" aria-label={isAr ? 'مفتاح الرموز' : 'Legend'}>
            <span className="tl-legend-item">
              <i className="tl-legend-swatch tl-legend-swatch--actual" aria-hidden="true" />
              {isAr ? 'فعلي' : 'Actual'}
            </span>
            <span className="tl-legend-item">
              <i className="tl-legend-swatch tl-legend-swatch--planned" aria-hidden="true" />
              {isAr ? 'مخطّط' : 'Planned'}
            </span>
            <span className="tl-legend-item">
              <i className="tl-legend-swatch tl-legend-swatch--milestone" aria-hidden="true" />
              {isAr ? 'محطة' : 'Milestone'}
            </span>
          </div>
        </div>
      )}

      <div className={`tl-body${inspectorOpen ? ' has-inspector' : ''}`}>
        <div className="tl-canvas-wrap">
          {nothingToShow ? (
            <EmptyState
              icon="calendar"
              title={isAr ? 'لا شيء على المحور بعد' : 'Nothing on the axis yet'}
              description={
                isAr
                  ? 'ستظهر المهام والعادات والأهداف هنا بمجرد أن تحمل تاريخًا.'
                  : 'Tasks, habits and goals appear here as soon as they carry a date.'
              }
              action={
                <Button variant="primary" size="sm" icon="plus" onClick={() => openCreate()}>
                  {isAr ? 'أضف مهمة' : 'Add a task'}
                </Button>
              }
            />
          ) : (
            <div className="tl-canvas" ref={scrollRef}>
              <div className="tl-canvas-inner" style={{ width: `calc(var(--tl-rail-w) + ${canvasWidth}px)` }}>
                <div className="tl-ruler-row">
                  <div className="tl-ruler-rail" style={{ width: 'var(--tl-rail-w)' }} aria-hidden="true">
                    <span>{isAr ? 'المسار' : 'Lane'}</span>
                  </div>
                  <div className="tl-ruler" style={{ width: canvasWidth }}>
                    {ruler.map((tick) => (
                      <div
                        key={`tick-${tick.start.getTime()}`}
                        className={`tl-tick${tick.major ? ' is-major' : ''}`}
                        style={{
                          left: ((tick.start.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay,
                          width: ((tick.end.getTime() - tick.start.getTime()) / 86_400_000) * pxPerDay
                        }}
                      >
                        {tick.label && <span className="tl-tick-label">{tick.label}</span>}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="tl-lanes">
                  {lanes.map((lane) => {
                    const layout = layoutLane(lane.items, viewWindow.from, pxPerDay);
                    const height = Math.max(LANE_H, 20 + layout.rows * ROW_H);
                    const collapsed = prefs.collapsedDomains.includes(lane.domain);
                    const dependencyEdges =
                      prefs.showDependencies && lane.domain === 'tasks' ? taskDependencyEdges(tasks) : [];
                    const placedByTask = new Map(
                      layout.placed
                        .filter((placed) => placed.item.reality === 'planned')
                        .map((placed) => [placed.item.entityId, placed])
                    );
                    return (
                      <div
                        className={`tl-lane${collapsed ? ' is-collapsed' : ''}`}
                        key={lane.id}
                        data-domain={lane.domain}
                        style={{ minHeight: collapsed ? 46 : height }}
                      >
                        <button
                          type="button"
                          className="tl-lane-rail"
                          style={{ width: 'var(--tl-rail-w)' }}
                          onClick={() => toggleCollapsed(lane.domain)}
                          aria-expanded={!collapsed}
                          aria-label={`${collapsed ? (isAr ? 'توسيع' : 'Expand') : isAr ? 'طي' : 'Collapse'} ${lane.label}`}
                        >
                          <span className="tl-lane-icon" style={{ color: domainAccent(lane.domain) }}>
                            <NuqtaIcon name={iconForDomain(lane.domain)} className="w-4 h-4" />
                          </span>
                          <span className="tl-lane-label">{lane.label}</span>
                          <span className="tl-lane-count">{lane.items.length}</span>
                          <NuqtaIcon
                            name={collapsed ? 'chevronLeft' : 'chevronDown'}
                            className="tl-lane-chevron w-3.5 h-3.5"
                          />
                        </button>
                        {!collapsed && (
                          <div
                            className="tl-lane-track"
                            style={{ width: canvasWidth }}
                            onClick={(event) => {
                              if ((event.target as HTMLElement).closest('.tl-item')) return;
                              setSelectedId(null);
                            }}
                            onDoubleClick={onTrackDoubleClick}
                          >
                            {ruler.map((tick) => (
                              <div
                                key={`grid-${lane.id}-${tick.start.getTime()}`}
                                className={`tl-gridline${tick.major ? ' is-major' : ''}`}
                                style={{
                                  left: ((tick.start.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay
                                }}
                              />
                            ))}
                            {dependencyEdges.length > 0 && (
                              <svg
                                className="tl-deps"
                                width={canvasWidth}
                                height={height}
                                viewBox={`0 0 ${canvasWidth} ${height}`}
                                aria-hidden="true"
                              >
                                <defs>
                                  <marker
                                    id="tl-dep-arrow"
                                    markerWidth="6"
                                    markerHeight="6"
                                    refX="5"
                                    refY="3"
                                    orient="auto"
                                  >
                                    <path d="M0,0 L6,3 L0,6 z" className="tl-dep-arrow" />
                                  </marker>
                                </defs>
                                {dependencyEdges.map((edge) => {
                                  const blocker = placedByTask.get(edge.blocker.id);
                                  const dependent = placedByTask.get(edge.dependent.id);
                                  if (!blocker || !dependent) return null;
                                  const x1 = blocker.left + blocker.width;
                                  const y1 = blocker.row * ROW_H + 13;
                                  const x2 = dependent.left;
                                  const y2 = dependent.row * ROW_H + 13;
                                  const mid = x1 + Math.max(24, (x2 - x1) / 2);
                                  return (
                                    <path
                                      key={`${edge.blocker.id}-${edge.dependent.id}`}
                                      className="tl-dep-line"
                                      d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
                                      markerEnd="url(#tl-dep-arrow)"
                                    />
                                  );
                                })}
                              </svg>
                            )}
                            {layout.placed.map(({ item, left, width, row }) => {
                              const cap = editCapability(item);
                              const isSelected = item.id === selectedId;
                              const isDragging = drag?.item.id === item.id && drag.active;
                              const shift = isDragging ? drag!.deltaPx : 0;
                              const previewLeft = isDragging && drag!.mode !== 'resize-end' ? left + shift : left;
                              const previewWidth =
                                isDragging && drag!.mode === 'resize-end'
                                  ? Math.max(18, width + shift)
                                  : isDragging && drag!.mode === 'resize-start'
                                    ? Math.max(18, width - shift)
                                    : width;
                              const blocked = item.blockedBy?.some((id) => {
                                const blocker = tasks.find((task) => task.id === id);
                                return blocker && blocker.status !== 'completed';
                              });
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  className={[
                                    'tl-item',
                                    `tl-item--${item.reality}`,
                                    `tl-item--${item.kind}`,
                                    isSelected ? 'is-selected' : '',
                                    cap.move ? 'is-draggable' : '',
                                    isDragging ? 'is-dragging' : '',
                                    blocked ? 'is-blocked' : ''
                                  ].join(' ')}
                                  style={{
                                    left: previewLeft,
                                    width: Math.max(18, previewWidth),
                                    top: row * ROW_H,
                                    '--tl-accent': domainAccent(item.domain)
                                  } as React.CSSProperties}
                                  data-domain={item.domain}
                                  data-reality={item.reality}
                                  data-kind={item.kind}
                                  data-blocked={blocked ? 'true' : undefined}
                                  title={`${item.title}${item.status ? ` · ${item.status}` : ''}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    selectItem(item.id);
                                  }}
                                  onDoubleClick={(event) => event.stopPropagation()}
                                  onPointerDown={(e) => beginDrag(e, item, 'move')}
                                  onKeyDown={(e) => onItemKeyDown(e, item)}
                                  aria-label={`${item.title} — ${
                                    item.reality === 'actual'
                                      ? isAr
                                        ? 'فعلي'
                                        : 'actual'
                                      : isAr
                                        ? 'مخطّط'
                                        : 'planned'
                                  }`}
                                >
                                  {cap.resizeStart && (
                                    <span
                                      className="tl-item-handle tl-item-handle--start"
                                      onPointerDown={(e) => beginDrag(e, item, 'resize-start')}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span className="tl-item-mark" aria-hidden="true" />
                                  {width > 44 && item.kind !== 'milestone' && (
                                    <span className="tl-item-title">{item.title}</span>
                                  )}
                                  {cap.resizeEnd && (
                                    <span
                                      className="tl-item-handle tl-item-handle--end"
                                      onPointerDown={(e) => beginDrag(e, item, 'resize-end')}
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {nowVisible && (
                  <div className="tl-now" style={{ left: `calc(var(--tl-rail-w) + ${nowOffset}px)` }} aria-hidden="true">
                    <span className="tl-now-dot" />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {inspectorOpen && (
          <TimelineInspector
            item={selected}
            isAr={isAr}
            onClose={() => setSelectedId(null)}
            onOpenSource={openSource}
          />
        )}
      </div>

      {prefs.showUnscheduled && dataset.unscheduled.length > 0 && (
        <section className="tl-backlog-strip" aria-label={isAr ? 'عناصر بلا تاريخ' : 'Unscheduled items'}>
          <h3>
            <NuqtaIcon name="hourglass" className="w-3.5 h-3.5" />
            {isAr ? 'بلا تاريخ' : 'Unscheduled'}
            <span>{dataset.unscheduled.length}</span>
          </h3>
          <div className="tl-backlog-items">
            {dataset.unscheduled.slice(0, 16).map((item) => (
              <button key={item.id} type="button" onClick={() => navigate(NAV_FOR_DOMAIN[item.domain])}>
                <NuqtaIcon name={iconForDomain(item.domain)} className="w-3.5 h-3.5" />
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {focusMode && (
        <div className="tl-focus-hint">
          <Badge tone="brand">{isAr ? 'وضع التركيز' : 'Focus mode'}</Badge>
          <span>{isAr ? 'اضغط Esc للخروج' : 'Press Esc to exit'}</span>
        </div>
      )}
    </div>
  );
};

export default TimelineWorkspace;
