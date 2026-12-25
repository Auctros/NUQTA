import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNuqtaStore } from '../../store/nuqtaStore';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import { Badge, Button, IconButton, Input, NuqtaDatePicker } from '../ui';
import { feedback } from '../ui/dialogController';
import { localDateKey, parseDateKey } from '../../lib/dateKey';
import { domainMeta } from '../../lib/historyPresentation';
import { buildTimelineDataset, laneLabel } from '../../lib/timeline/adapter';
import { aggregateTimelineItems } from '../../lib/timeline/aggregate';
import { layoutLane, TIMELINE_ROW_H } from '../../lib/timeline/layout';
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
import {
  createKindForLane,
  dateAtTrackPosition,
  defaultRangeEnd,
  laneCreateCopy,
  timeAtTrackPosition,
  supportsDirectCreation,
  type TimelineCreateKind
} from '../../lib/timeline/creation';
import { familyOf, isAggregate, itemMeta, laneDescription } from '../../lib/timeline/presentation';
import type { TimelineDomain, TimelineItem, TimelineLane } from '../../lib/timeline/types';
import { useNavigation } from '../../lib/useNavigation';
import { useEscapeKey } from '../../lib/useEscapeKey';
import { TimelineCreatePanel, type TimelineCreated } from './TimelineCreatePanel';
import { TimelineInspector } from './TimelineInspector';
import { TimelineContextMenu, type TimelineMenuAction } from './TimelineContextMenu';
import { TimelineInlineDraft } from './TimelineInlineDraft';

const LANE_H = 96;
const ROW_H = TIMELINE_ROW_H;
const DRAG_THRESHOLD_PX = 4;
const DRAFT_W = 258;
const PRIMARY_EMPTY_LANES: TimelineDomain[] = ['goals', 'projects', 'tasks', 'habits'];

type DragMode = EditableAxis;

interface DragState {
  item: TimelineItem;
  mode: DragMode;
  startX: number;
  deltaPx: number;
  active: boolean;
}

interface DraftState {
  domain: TimelineDomain;
  date: Date;
  kind: TimelineCreateKind;
  left: number;
  parentGoalId?: string;
}

type MenuTarget =
  | { type: 'lane'; domain: TimelineDomain; date: Date; left: number }
  | { type: 'item'; item: TimelineItem };

interface MenuState {
  x: number;
  y: number;
  target: MenuTarget;
}

const iconForDomain = (domain: TimelineDomain): IconName => domainMeta(domain).icon as IconName;

const NAV_FOR_DOMAIN: Record<TimelineDomain, 'tasks' | 'habits' | 'goals' | 'projects' | 'focus' | 'quran' | 'reading' | 'workout' | 'walking' | 'drawing' | 'journal' | 'health'> = {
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

const formatDraftDate = (date: Date, isAr: boolean): string => {
  const day = date.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { day: 'numeric', month: 'short' });
  if (date.getHours() === 0 && date.getMinutes() === 0) return day;
  const time = date.toLocaleTimeString(isAr ? 'ar-EG' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
};

const creationIcon = (kind: TimelineCreateKind): IconName =>
  kind === 'task' ? 'check' : kind === 'goal' ? 'target' : kind === 'habit' ? 'repeat' : kind === 'project' ? 'layers' : 'flag';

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
  const createTask = useNuqtaStore((s) => s.createTask);
  const createGoal = useNuqtaStore((s) => s.createGoal);
  const createHabit = useNuqtaStore((s) => s.createHabit);
  const createProject = useNuqtaStore((s) => s.createProject);
  const addGoalMilestone = useNuqtaStore((s) => s.addGoalMilestone);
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
  const [createKind, setCreateKind] = useState<TimelineCreateKind>('task');
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [now, setNow] = useState(() => new Date());

  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const centerAfterZoom = useRef<Date | null>(null);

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

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dataset.items.filter((item) => {
      if (!isDomainVisible(item.domain)) return false;
      if (preset.reality !== 'both' && item.reality !== preset.reality) return false;
      if (q && !`${item.title} ${item.subtitle ?? ''}`.toLowerCase().includes(q)) return false;
      const itemStart = item.start.getTime();
      const itemEnd = item.end?.getTime() ?? itemStart;
      if (itemEnd < viewWindow.from.getTime() || itemStart >= viewWindow.to.getTime()) return false;
      return true;
    });
  }, [dataset.items, isDomainVisible, preset.reality, search, viewWindow]);

  const items = useMemo(() => aggregateTimelineItems(filteredItems, zoom, isAr), [filteredItems, zoom, isAr]);

  const lanes = useMemo<TimelineLane[]>(() => {
    const byDomain = new Map<TimelineDomain, TimelineItem[]>();
    for (const item of items) {
      const bucket = byDomain.get(item.domain);
      if (bucket) bucket.push(item);
      else byDomain.set(item.domain, [item]);
    }
    const present = dataset.lanes.map((lane) => lane.domain);
    const domains =
      items.length === 0 ? PRIMARY_EMPTY_LANES : prefs.showEmptyLanes ? ALL_TIMELINE_DOMAINS : present;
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

  const changeZoom = useCallback(
    (next: ZoomLevel) => {
      if (next === zoom) return;
      const el = scrollRef.current;
      if (el) centerAfterZoom.current = dateAtOffset(el.scrollLeft + el.clientWidth / 2, viewWindow.from, pxPerDay);
      setZoom(next);
    },
    [pxPerDay, viewWindow.from, zoom]
  );

  const applyPreset = useCallback((id: TimelinePresetId) => {
    const next = presetById(id);
    setPrefs((p) => ({ ...p, preset: id, hiddenDomains: hiddenDomainsForPreset(next) }));
    setZoom(next.zoom);
    centerAfterZoom.current = null;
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
    centerAfterZoom.current = null;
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
      if (item.entityId) requestFocus(item.domain, item.entityId);
    },
    [navigate, requestFocus]
  );

  const selectItem = useCallback((id: string) => {
    setSelectedId(id);
    setInspectorOpen(true);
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

  const startDraft = useCallback(
    (domain: TimelineDomain, date: Date, left: number, kind?: TimelineCreateKind, parentGoalId?: string) => {
      const nextKind = kind ?? createKindForLane(domain);
      if (!nextKind) return;
      const safeLeft = Math.max(12, Math.min(Math.max(12, canvasWidth - DRAFT_W - 12), left));
      setDraft({ domain, date, kind: nextKind, left: safeLeft, parentGoalId });
      setSelectedId(null);
      setMenu(null);
    },
    [canvasWidth]
  );

  const openAdvancedCreate = useCallback((date: Date, kind: TimelineCreateKind) => {
    setCreateDate(localDateKey(date));
    setCreateKind(kind);
    setCreateOpen(true);
    setDisplayOpen(false);
    setLanesOpen(false);
    setMenu(null);
  }, []);

  const commitDraft = useCallback(
    (title: string) => {
      const current = draft;
      if (!current) return;
      const clean = title.trim();
      if (!clean) {
        setDraft(null);
        return;
      }
      const dateKey = localDateKey(current.date);
      const time = timeAtTrackPosition(current.date, zoom);
      const t = (ar: string, en: string) => (isAr ? ar : en);
      let selectedItem: string | undefined;

      if (current.kind === 'task') {
        const before = new Set(useNuqtaStore.getState().tasks.map((task) => task.id));
        createTask({
          title: clean,
          scheduledDate: dateKey,
          scheduledTime: time,
          estimatedMinutes: 30,
          priority: 3,
          tags: []
        });
        const created = useNuqtaStore.getState().tasks.find((task) => !before.has(task.id));
        if (!created) {
          feedback.error(t('لم تُنشأ المهمة. حاول مرة أخرى.', 'The task was not created. Try again.'));
          return;
        }
        selectedItem = `tasks:${created.id}:planned`;
      } else if (current.kind === 'goal') {
        const before = new Set(useNuqtaStore.getState().goals.map((goal) => goal.id));
        createGoal({
          title: clean,
          startDate: dateKey,
          deadline: defaultRangeEnd(current.date, 30),
          timeframe: 'quarterly',
          category: 'personal',
          priority: 'medium',
          keyResults: [],
          status: 'active'
        });
        const created = useNuqtaStore.getState().goals.find((goal) => !before.has(goal.id));
        if (!created) {
          feedback.error(t('لم يُنشأ الهدف. حاول مرة أخرى.', 'The goal was not created. Try again.'));
          return;
        }
        selectedItem = `goals:${created.id}:range`;
      } else if (current.kind === 'habit') {
        const before = new Set(useNuqtaStore.getState().habits.map((habit) => habit.id));
        createHabit({
          name: clean,
          anchor: t('بعد إشارة واضحة -> أبدأ العادة', 'After a clear cue -> start the habit'),
          category: 'productivity',
          timeOfDay: 'anytime',
          frequency: 'daily',
          targetPerDay: 1
        });
        const created = useNuqtaStore.getState().habits.find((habit) => !before.has(habit.id));
        if (!created) {
          feedback.error(t('لم تُنشأ العادة. حاول مرة أخرى.', 'The habit was not created. Try again.'));
          return;
        }
      } else if (current.kind === 'project') {
        const created = createProject({
          title: clean,
          category: 'personal',
          status: 'active',
          startDate: dateKey,
          targetDate: defaultRangeEnd(current.date, 30)
        });
        selectedItem = `projects:${created.id}:range`;
      } else {
        const parentId =
          current.parentGoalId ??
          (selected?.domain === 'goals' && selected.kind === 'range' ? selected.entityId : undefined) ??
          goals.find((goal) => goal.status === 'active')?.id;
        const parent = goals.find((goal) => goal.id === parentId);
        if (!parent) {
          feedback.warning(t('اختر هدفاً أباً أولاً.', 'Choose a parent goal first.'));
          return;
        }
        const before = new Set((parent.milestones ?? []).map((milestone) => milestone.id));
        addGoalMilestone(parent.id, { title: clean, targetDate: dateKey, isCompleted: false });
        const updated = useNuqtaStore.getState().goals.find((goal) => goal.id === parent.id);
        const created = (updated?.milestones ?? []).find((milestone) => !before.has(milestone.id));
        if (!created) {
          feedback.error(t('لم تُنشأ المحطة. حاول مرة أخرى.', 'The milestone was not created. Try again.'));
          return;
        }
        selectedItem = `goals:${parent.id}:milestone:${created.id}`;
      }

      setDraft(null);
      if (selectedItem) {
        setSelectedId(selectedItem);
        setInspectorOpen(true);
      }
      feedback.success(t('أُضيف العنصر إلى الجدول.', 'Item added to the timeline.'));
    },
    [addGoalMilestone, createGoal, createHabit, createProject, createTask, draft, goals, isAr, selected, zoom]
  );

  const draftAtPointer = useCallback(
    (event: React.MouseEvent<HTMLDivElement>, lane: TimelineLane, openMenu = false) => {
      if ((event.target as HTMLElement).closest('.tl-item, .tl-draft')) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const left = event.clientX - rect.left;
      const date = dateAtTrackPosition(left, viewWindow.from, pxPerDay, zoom);
      const kind = createKindForLane(lane.domain);
      if (!kind || openMenu) {
        setMenu({
          x: event.clientX,
          y: event.clientY,
          target: { type: 'lane', domain: lane.domain, date, left }
        });
        return;
      }
      startDraft(lane.domain, date, left, kind);
    },
    [pxPerDay, startDraft, viewWindow.from, zoom]
  );

  const onLaneClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>, lane: TimelineLane) => {
      if (event.detail > 1) return;
      draftAtPointer(event, lane);
    },
    [draftAtPointer]
  );

  const onLaneDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>, lane: TimelineLane) => {
      if ((event.target as HTMLElement).closest('.tl-item, .tl-draft')) return;
      if (draft && draft.domain === lane.domain) return;
      draftAtPointer(event, lane);
    },
    [draft, draftAtPointer]
  );

  const onLaneContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>, lane: TimelineLane) => {
      if ((event.target as HTMLElement).closest('.tl-item, .tl-draft')) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      const left = event.clientX - rect.left;
      const date = dateAtTrackPosition(left, viewWindow.from, pxPerDay, zoom);
      setMenu({ x: event.clientX, y: event.clientY, target: { type: 'lane', domain: lane.domain, date, left } });
    },
    [pxPerDay, viewWindow.from, zoom]
  );

  const onItemContextMenu = useCallback((event: React.MouseEvent, item: TimelineItem) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(item.id);
    setInspectorOpen(true);
    setMenu({ x: event.clientX, y: event.clientY, target: { type: 'item', item } });
  }, []);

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
      const next: DragState = { ...current, deltaPx, active: current.active || Math.abs(deltaPx) >= DRAG_THRESHOLD_PX };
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
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectItem(item.id);
        return;
      }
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
      isAr,
      selectItem
    ]
  );

  useEscapeKey(Boolean(selectedId) || focusMode, () => {
    if (focusMode) setFocusMode(false);
    else setSelectedId(null);
  });

  const centeredWindow = useRef('');
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const windowKey = `${viewWindow.from.getTime()}:${pxPerDay}`;
    if (centeredWindow.current === windowKey) return;
    centeredWindow.current = windowKey;
    const requested = centerAfterZoom.current;
    const nowPx = ((now.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay;
    const anchorPx = ((anchor.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay;
    let target = nowPx >= 0 && nowPx <= canvasWidth ? nowPx : anchorPx;
    if (requested) {
      target = ((requested.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay;
      centerAfterZoom.current = null;
    }
    el.scrollLeft = Math.max(0, target - el.clientWidth / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewWindow, pxPerDay, canvasWidth]);

  const nudgeItem = useCallback(
    (item: TimelineItem, mode: 'move' | 'resize-start' | 'resize-end', days: number) => {
      const delta = days * 86_400_000;
      let ok = false;
      if (mode === 'move') {
        ok = applyTimelineEdit(item, 'move', new Date(item.start.getTime() + delta), undefined, {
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
      } else if (mode === 'resize-end' && item.end) {
        ok = applyTimelineEdit(item, 'resize-end', item.start, new Date(item.end.getTime() + delta), {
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
      } else if (mode === 'resize-start') {
        ok = applyTimelineEdit(item, 'resize-start', new Date(item.start.getTime() + delta), undefined, {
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
      }
      if (!ok) {
        feedback.warning(
          isAr ? 'هذا التعديل غير مدعوم في الوحدة المالكة.' : 'The owning module does not support that edit.'
        );
        return;
      }
      setSelectedId(item.id);
      setInspectorOpen(true);
    },
    [
      addOrUpdateArtProject,
      goals,
      habits,
      isAr,
      projects,
      tasks,
      updateGoal,
      updateProject,
      updateProjectPhase,
      updateTask
    ]
  );

  const menuActions = useMemo<TimelineMenuAction[]>(() => {
    if (!menu) return [];
    const t = (ar: string, en: string) => (isAr ? ar : en);
    if (menu.target.type === 'item') {
      const item = menu.target.item;
      const cap = editCapability(item);
      const actions: TimelineMenuAction[] = [
        {
          id: 'details',
          label: t('اعرض التفاصيل', 'View details'),
          icon: 'eye',
          onSelect: () => selectItem(item.id)
        },
        {
          id: 'source',
          label: t('افتح في وحدته', 'Open in its module'),
          icon: 'arrow',
          onSelect: () => openSource(item)
        }
      ];
      if (cap.move) {
        actions.push(
          {
            id: 'move-earlier',
            label: t('قدّم يوماً', 'Move one day earlier'),
            icon: 'calendar',
            onSelect: () => nudgeItem(item, 'move', -1)
          },
          {
            id: 'move-later',
            label: t('أخّر يوماً', 'Move one day later'),
            icon: 'calendar',
            onSelect: () => nudgeItem(item, 'move', 1)
          }
        );
      }
      if (item.end && cap.resizeEnd) {
        actions.push(
          {
            id: 'extend-day',
            label: t('مدّد يوماً', 'Extend by one day'),
            icon: 'plus',
            onSelect: () => nudgeItem(item, 'resize-end', 1)
          },
          {
            id: 'shorten-day',
            label: t('قلّص يوماً', 'Shorten by one day'),
            icon: 'edit',
            onSelect: () => nudgeItem(item, 'resize-end', -1)
          }
        );
      }
      if (!cap.move) {
        actions.push({
          id: 'readonly',
          label: t('سجل فعلي — للقراءة فقط', 'Recorded history — read only'),
          icon: 'lock',
          disabled: true,
          onSelect: () => undefined
        });
      }
      return actions;
    }

    const { domain, date, left } = menu.target;
    const kind = createKindForLane(domain);
    const actions: TimelineMenuAction[] = [];
    if (kind) {
      if (domain === 'goals') {
        const parentGoal =
          (selected?.domain === 'goals' && selected.kind === 'range'
            ? goals.find((goal) => goal.id === selected.entityId)
            : undefined) ?? goals.find((goal) => goal.status === 'active');
        actions.push({
          id: 'add-milestone',
          label: laneCreateCopy('milestone', isAr),
          icon: 'flag',
          disabled: !parentGoal,
          hint: parentGoal?.title,
          onSelect: () => {
            if (parentGoal) startDraft(domain, date, left, 'milestone', parentGoal.id);
          }
        });
      }
      actions.unshift({
        id: 'add-lane',
        label: laneCreateCopy(kind, isAr),
        icon: creationIcon(kind),
        onSelect: () => startDraft(domain, date, left, kind)
      });
      actions.push({
        id: 'more',
        label: t('حقول أكثر…', 'More fields…'),
        icon: 'settings',
        onSelect: () => openAdvancedCreate(date, kind)
      });
    } else {
      actions.push({
        id: 'open-lane',
        label: t('افتح في وحدته', 'Open in its module'),
        icon: iconForDomain(domain),
        onSelect: () => navigate(NAV_FOR_DOMAIN[domain])
      });
    }
    return actions;
  }, [goals, isAr, menu, navigate, nudgeItem, openAdvancedCreate, openSource, selectItem, selected, startDraft]);

  const nowOffset = ((now.getTime() - viewWindow.from.getTime()) / 86_400_000) * pxPerDay;
  const nowVisible = nowOffset >= 0 && nowOffset <= canvasWidth;
  const rangeLabel = useMemo(() => {
    const fmt = (d: Date) =>
      d.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${fmt(viewWindow.from)} — ${fmt(new Date(viewWindow.to.getTime() - 86_400_000))}`;
  }, [viewWindow, isAr]);

  const hiddenCount = prefs.hiddenDomains.length;
  const visibleCount = items.length;
  const closeMenu = useCallback(() => setMenu(null), []);

  return (
    <div className={`tl-root${focusMode ? ' is-focus-mode' : ''}`} dir={isAr ? 'rtl' : 'ltr'}>
      <header className="tl-toolbar" role="toolbar" aria-label={isAr ? 'شريط أدوات الجدول الزمني' : 'Timeline toolbar'}>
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
              {isAr
                ? `${visibleCount} عنصر · ${lanes.length} مسار · انقر مساراً لإضافة عنصر`
                : `${visibleCount} marks · ${lanes.length} lanes · click a lane to add`}
            </span>
          </div>
          <div className="tl-toolbar-primary">
            <IconButton
              icon={focusMode ? 'minimize' : 'maximize'}
              label={focusMode ? (isAr ? 'إنهاء وضع التركيز' : 'Exit focus mode') : isAr ? 'وضع التركيز' : 'Focus mode'}
              onClick={() => setFocusMode((v) => !v)}
            />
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
              onClick={() => changeZoom(ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, ZOOM_LEVELS.indexOf(zoom) + 1)])}
            />
            <span className="tl-zoom-label" aria-live="polite">
              {zoomLabel(zoom, isAr)}
            </span>
            <IconButton
              icon="plus"
              label={isAr ? 'تكبير' : 'Zoom in'}
              onClick={() => changeZoom(ZOOM_LEVELS[Math.max(0, ZOOM_LEVELS.indexOf(zoom) - 1)])}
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
            <IconButton
              icon="plus"
              label={isAr ? 'عنصر جديد' : 'New item'}
              onClick={() => {
                setCreateDate(localDateKey(anchor));
                setCreateKind('task');
                setCreateOpen(true);
              }}
            />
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
          initialKind={createKind}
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
              <i className="tl-legend-swatch tl-legend-swatch--goal" aria-hidden="true" />
              {isAr ? 'هدف' : 'Goal'}
            </span>
            <span className="tl-legend-item">
              <i className="tl-legend-swatch tl-legend-swatch--task" aria-hidden="true" />
              {isAr ? 'مهمة' : 'Task'}
            </span>
            <span className="tl-legend-item">
              <i className="tl-legend-swatch tl-legend-swatch--milestone" aria-hidden="true" />
              {isAr ? 'محطة' : 'Milestone'}
            </span>
            <span className="tl-legend-item">
              <i className="tl-legend-swatch tl-legend-swatch--actual" aria-hidden="true" />
              {isAr ? 'فعلي' : 'Actual'}
            </span>
          </div>
        </div>
      )}

      <div className={`tl-body${inspectorOpen ? ' has-inspector' : ''}`}>
        <div className="tl-canvas-wrap">
          {items.length === 0 && (
            <div className="tl-empty-hint">
              <span className="tl-empty-mark" aria-hidden="true">
                <NuqtaIcon name="cursor" className="w-4 h-4" />
              </span>
              <div>
                <strong>{isAr ? 'لا شيء على المحور بعد' : 'Nothing on the axis yet'}</strong>
                <span>
                  {isAr
                    ? 'انقر على مسار فارغ لإضافة عنصر في ذلك التاريخ. انقر بالزر الأيمن لخيارات أكثر.'
                    : 'Click an empty lane to add an item at that date. Right-click for more options.'}
                </span>
              </div>
            </div>
          )}

          <div className="tl-canvas" ref={scrollRef} dir="ltr">
            <div className="tl-canvas-inner" style={{ width: `calc(var(--tl-rail-w) + ${canvasWidth}px)` }}>
              <div className="tl-ruler-row">
                <div className="tl-ruler-rail" style={{ width: 'var(--tl-rail-w)' }} aria-hidden="true">
                  <span>{isAr ? 'المسار' : 'Lane'}</span>
                  <span className="tl-ruler-rail-sub">{isAr ? 'وقت' : 'Time'}</span>
                </div>
                <div className="tl-ruler" style={{ width: canvasWidth }} data-level={zoom}>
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
                  {nowVisible && (
                    <span className="tl-today-flag" style={{ left: nowOffset }}>
                      {isAr ? 'اليوم' : 'Today'}
                    </span>
                  )}
                </div>
              </div>

              <div className="tl-lanes">
                {lanes.map((lane) => {
                  const layout = layoutLane(lane.items, viewWindow.from, pxPerDay, {
                    windowWidth: canvasWidth,
                    maxRows: lane.domain === 'goals' || lane.domain === 'projects' ? 4 : 5
                  });
                  const height = Math.max(LANE_H, 26 + layout.rows * ROW_H + (draft?.domain === lane.domain ? 54 : 0));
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
                      style={{ minHeight: collapsed ? 54 : height }}
                    >
                      <button
                        type="button"
                        className="tl-lane-rail"
                        style={{ width: 'var(--tl-rail-w)', '--tl-accent': domainAccent(lane.domain) } as React.CSSProperties}
                        onClick={() => toggleCollapsed(lane.domain)}
                        aria-expanded={!collapsed}
                        aria-label={`${collapsed ? (isAr ? 'توسيع' : 'Expand') : isAr ? 'طي' : 'Collapse'} ${lane.label}`}
                      >
                        <span className="tl-lane-icon" aria-hidden="true">
                          <NuqtaIcon name={iconForDomain(lane.domain)} className="w-4 h-4" />
                        </span>
                        <span className="tl-lane-copy">
                          <span className="tl-lane-label">{lane.label}</span>
                          <span className="tl-lane-kind">
                            {lane.items.length === 0
                              ? isAr
                                ? supportsDirectCreation(lane.domain)
                                  ? 'انقر على المسار لإضافة عنصر'
                                  : 'انقر على المسار للخيارات'
                                : supportsDirectCreation(lane.domain)
                                  ? 'Click the lane to add one'
                                  : 'Click the lane for options'
                              : laneDescription(lane.domain, isAr)}
                          </span>
                        </span>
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
                          data-domain={lane.domain}
                          onClick={(event) => onLaneClick(event, lane)}
                          onDoubleClick={(event) => onLaneDoubleClick(event, lane)}
                          onContextMenu={(event) => onLaneContextMenu(event, lane)}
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
                                <marker id="tl-dep-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                                  <path d="M0,0 L6,3 L0,6 z" className="tl-dep-arrow" />
                                </marker>
                              </defs>
                              {dependencyEdges.map((edge) => {
                                const blocker = placedByTask.get(edge.blocker.id);
                                const dependent = placedByTask.get(edge.dependent.id);
                                if (!blocker || !dependent) return null;
                                const x1 = blocker.left + blocker.barLeft + blocker.barWidth;
                                const y1 = blocker.row * ROW_H + 32;
                                const x2 = dependent.left + dependent.barLeft;
                                const y2 = dependent.row * ROW_H + 32;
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
                          {layout.placed.map((placed) => {
                            const item = placed.item;
                            const cap = editCapability(item);
                            const isSelected = item.id === selectedId;
                            const isDragging = drag?.item.id === item.id && drag.active;
                            const shift = isDragging ? drag!.deltaPx : 0;
                            const previewLeft = placed.left + (isDragging && drag!.mode !== 'resize-end' ? shift : 0);
                            const previewWidth =
                              placed.shape === 'bar'
                                ? Math.max(24, placed.width + (isDragging && drag!.mode === 'resize-end' ? shift : 0))
                                : Math.max(60, placed.width + (isDragging && drag!.mode === 'resize-end' ? shift : 0));
                            const barWidth =
                              placed.shape === 'bar'
                                ? Math.max(10, placed.barWidth + (isDragging && drag!.mode === 'resize-end' ? shift : 0))
                                : placed.barWidth;
                            const family = familyOf(item);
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
                                  `tl-item--${placed.shape}`,
                                  `tl-item--${item.reality}`,
                                  `tl-item--family-${family}`,
                                  isSelected ? 'is-selected' : '',
                                  cap.move ? 'is-draggable' : '',
                                  isDragging ? 'is-dragging' : '',
                                  isAggregate(item) ? 'is-aggregate' : '',
                                  blocked ? 'is-blocked' : ''
                                ].join(' ')}
                                style={{
                                  left: previewLeft,
                                  width: previewWidth,
                                  top: placed.row * ROW_H + 12,
                                  '--tl-accent': domainAccent(item.domain)
                                } as React.CSSProperties}
                                data-domain={item.domain}
                                data-family={family}
                                data-reality={item.reality}
                                data-kind={item.kind}
                                data-shape={placed.shape}
                                data-item-id={item.id}
                                title={`${item.typeLabel ?? ''} · ${item.title}${item.status ? ` · ${item.status}` : ''}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  selectItem(item.id);
                                }}
                                onDoubleClick={(event) => event.stopPropagation()}
                                onContextMenu={(event) => onItemContextMenu(event, item)}
                                onPointerDown={(e) => beginDrag(e, item, 'move')}
                                onKeyDown={(e) => onItemKeyDown(e, item)}
                                aria-label={`${item.title} — ${
                                  item.reality === 'actual' ? (isAr ? 'فعلي' : 'actual') : isAr ? 'مخطّط' : 'planned'
                                }`}
                              >
                                {placed.shape === 'bar' && (
                                  <span
                                    className={`tl-item-bar${placed.clippedStart ? ' is-clipped-start' : ''}${placed.clippedEnd ? ' is-clipped-end' : ''}`}
                                    style={{ left: placed.barLeft, width: barWidth }}
                                  >
                                    <span className="tl-bar-kicker">{item.typeLabel}</span>
                                    <span className="tl-bar-title">{item.title}</span>
                                    <span className="tl-bar-meta">{itemMeta(item, isAr)}</span>
                                  </span>
                                )}

                                {placed.shape !== 'bar' && (
                                  <>
                                    <span
                                      className={`tl-item-bar${placed.clippedStart ? ' is-clipped-start' : ''}${placed.clippedEnd ? ' is-clipped-end' : ''}`}
                                      style={{ left: placed.barLeft, width: barWidth }}
                                    />
                                    <span
                                      className={`tl-item-marker tl-item-marker--${family}`}
                                      style={{ left: placed.barLeft - 4 }}
                                    />
                                    <span
                                      className="tl-item-card"
                                      data-side={placed.cardSide}
                                      style={{ left: placed.cardLeft, width: placed.cardWidth }}
                                    >
                                      <span className="tl-card-kicker">
                                        <i aria-hidden="true" />
                                        {item.typeLabel}
                                      </span>
                                      <span className="tl-card-title">{item.title}</span>
                                      <span className="tl-card-meta">
                                        {item.aggregateLabel ?? itemMeta(item, isAr)}
                                      </span>
                                    </span>
                                  </>
                                )}

                                {cap.resizeStart && placed.shape !== 'node' && (
                                  <span
                                    className="tl-item-handle tl-item-handle--start"
                                    style={{ left: placed.barLeft }}
                                    onPointerDown={(e) => beginDrag(e, item, 'resize-start')}
                                    aria-hidden="true"
                                  />
                                )}
                                {cap.resizeEnd && placed.shape !== 'node' && (
                                  <span
                                    className="tl-item-handle tl-item-handle--end"
                                    style={{ left: placed.barLeft + barWidth - 8 }}
                                    onPointerDown={(e) => beginDrag(e, item, 'resize-end')}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}

                          {draft?.domain === lane.domain && (
                            <TimelineInlineDraft
                              kind={draft.kind}
                              domain={draft.domain}
                              dateLabel={formatDraftDate(draft.date, isAr)}
                              left={draft.left}
                              isAr={isAr}
                              onCommit={commitDraft}
                              onCancel={() => setDraft(null)}
                            />
                          )}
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

      {menu && (
        <TimelineContextMenu
          x={menu.x}
          y={menu.y}
          isAr={isAr}
          label={menu.target.type === 'item' ? (isAr ? 'إجراءات العنصر' : 'Item actions') : (isAr ? 'إنشاء في هذا الموضع' : 'Create here')}
          actions={menuActions}
          onClose={closeMenu}
        />
      )}
    </div>
  );
};

export default TimelineWorkspace;
