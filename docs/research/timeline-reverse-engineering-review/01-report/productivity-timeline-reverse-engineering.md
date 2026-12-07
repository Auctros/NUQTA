# Productivity Timeline Reverse Engineering Report

**Project:** NUQTA — Offline-first React + Vite PWA
**Location:** `docs/research/productivity-timeline-reverse-engineering.md`
**Status:** Research only — no implementation performed
**Prepared by:** Cline with REA (Reverse Engineering Agent) MCP tooling connected to the Cline CLI session
**Investigation method:** Static source-code analysis of two open-source targets (GitHub main branches cloned locally), augmented with REA JavaScript application analysis. No runtime execution, no native decompilation, and no UI-only claims presented as source-verified.

## Evidence type key

| Tag | Meaning |
|-----|---------|
| `[SOURCE]` | Verified by reading the actual implementation source (locally cloned repository). |
| `[REA]` | Verified via REA `analyze_javascript_application` / retained Evidence views on the local source tree; Evidence IDs cited. |
| `[INFERENCE]` | Inferred from source structure or UI observation; not executed or source-verified. |

## 1. Executive Summary

This report presents findings from reverse-engineering productivity Timeline/calendar/scheduling implementations, to inform NUQTA's Timeline view (NUQTA week: Saturday–Thursday work week, Friday day off, per `src/lib/week.ts`).

### Key findings

- **[SOURCE] react-timeline-scheduler** data model: interval items `{id, employeeId, title, date (ISO "YYYY-MM-DD"), startTime?, endTime? ("HH:mm"), allDay?, ...}` grouped by `employeeId`. Horizontal position = `(startMinutes / totalMinutes) * 100`, width = `(duration / totalMinutes) * 100` over 1440 day minutes (`src/lib/scheduleHelpers.ts`, `calculateItemPosition`). All-day items: `left: 0`, `width: 100`.
- **[SOURCE] Collision avoidance:** greedy vertical level assignment per day (`calculateVerticalPosition`); overlap test `!(itemEnd <= existingStart || itemStart >= existingEnd)`; levels rendered 56 px tall, item `top = level * 56 + 8`.
- **[SOURCE] Drag and drop:** HTML5 native DnD (`dataTransfer` = item.id); drop target resolves to `{groupId, date, time?}` with 15-minute snapping in day/week views; `onItemUpdate(id, updates)` callback — the component performs no store writes itself. Drop preserves duration; no 24-hour wrap on end time (a late-day drop can produce an invalid `endTime` such as "25:30").
- **[SOURCE] Current-time indicator EXISTS** (`src/components/CurrentTimeIndicator.tsx` — red vertical line at a percentage position over the visible range; reads `new Date()` at render; **no periodic auto-update timer found in source**). This corrects the prior report, which stated the indicator was not visible.
- **[SOURCE] react-timeline-scheduler week starts Monday** (`startOfWeek(currentDate, { weekStartsOn: 1 })`, hardcoded in two places) — must be re-configured to Saturday for NUQTA.
- **[REA] Plane** (makeplane/plane): day-granularity Gantt/timeline (`TGanttViews = week | month | quarter`; dayWidth 60 / 20 / 5 px per day). Positioning: `marginLeft = daysDiff(chartStartDate, start_date) * dayWidth`, `width = (abs(daysDiff) + 1) * dayWidth` (`apps/web/components/gantt-chart/views/helpers.ts`). Drag/resize snaps to whole days; changes commit through `issues.updateIssueDates(...)` to the backend (no client-only store).
- **[REA] Plane week start is user-configurable** (`profile.store.ts` `start_of_the_week`, default `EStartOfTheWeek.SUNDAY`, consumed by `ChartViewRoot`) — previously "unknown".
- **REA tooling confirmed live in this session:** `rea__inspect_analysis_settings` returned server configuration; `analyze_javascript_application` examined 70/70 files of react-timeline-scheduler and 223/223 files of Plane's gantt-chart tree; a structure-only feature trace returned `no-match` (bounded negative — see §8).

## 2. Applications Investigated

| Application | Type | Source access | Tech stack | Timeline character |
|---|---|---|---|---|
| react-timeline-scheduler (@jonaskenke/react-timeline-scheduler) | Open-source React timeline/schedule component | Full source (GitHub main; cloned locally, `d:\tmp\rea\rts`; package.json 1.2.3; npm registry latest 1.2.1) | React, TS, date-fns, lucide-react, Tailwind/shadcn UI | Time-of-day (HH:mm) scheduler, day/week/month/year, calendar + timeline display |
| Plane (makeplane/plane) | Open-source project management (AGPL-3.0) | Full source (GitHub commit 3ad2c27f; cloned locally, `d:\tmp\rea\plane`) | Django, React/Next.js, MobX, Vite, pnpm monorepo | Day-granularity Gantt/timeline (week/month/quarter), no time-of-day |
| Taiga Front (taigaio/taiga-front) | Open-source project management | Repository metadata only | AngularJS/CoffeeScript, Gulp | Older stack; less relevant |
| Linear (linear.app) | Proprietary product dev tool | UI observation only | Proprietary | Quarterly timeline, cycles (inferred) |
| Notion Calendar | Proprietary calendar/scheduling | UI observation only | Proprietary | (inferred) |
| TickTick | Proprietary task + calendar | UI observation only | Proprietary | Task drag onto calendar (inferred) |

## 3. Sources and Evidence

### Direct source-code evidence

1. **react-timeline-scheduler** — `src/types.ts`, `src/ScheduleComponent.tsx`, `src/lib/scheduleHelpers.ts`, `src/lib/utils.ts`, `src/components/TimelineRow.tsx`, `src/components/ItemCard.tsx`, `src/components/TimelineHeader.tsx`, `src/components/CurrentTimeIndicator.tsx`
   - Cloned from `https://github.com/JonasKenke/react-timeline-scheduler` (main) to `d:\tmp\rea\rts`.
   - **[REA]** `analyze_javascript_application` on `d:\tmp\rea\rts\src` → Evidence parent `ev_ee532525a3358435052a2fb29c6701883fb3194498d6e449e9c64015f1d30392`; coverage complete-within-view (70/70 files examined); structure-only (no semantic IR).
   - **[REA]** Module inventory page → `ev_cb93022a9cb0d34df96526bd2bcfd9676de31137cf08b85e8dd146a1d42608a7`.
   - All items below tagged `[SOURCE]` were read directly from these files.

2. **Plane** — `apps/web/components/gantt-chart/` (root, chart, views, blocks, helpers, sidebar), `apps/web/store/timeline/` (timeline, base-timeline, issues-timeline, modules-timeline stores), `packages/types/src/layout/gantt.ts`, `apps/web/components/issues/issue-layouts/gantt/` (base-gantt-root, blocks).
   - Cloned from `https://github.com/makeplane/plane` at `3ad2c27f1c52160af396d7dfca207bdbdef37d1b` to `d:\tmp\rea\plane`.
   - **[REA]** `analyze_javascript_application` on `d:\tmp\rea\plane\apps\web\components\gantt-chart` → Evidence parent `ev_d10a7017789a8c4895c5ee53e2020fba0223c1b7c912af54d22d8a2e89df3779`; coverage complete-within-view (223/223 files examined); structure-only.
   - This corrects the prior report, which stated Plane's frontend timeline source was not accessible.

### Observed UI behavior (proprietary apps)

3–6. **Linear, Notion Calendar, TickTick** — UI observation only; no source access. All claims about them remain inferences.

### Evidence-type distinction

| Type | Examples | Confidence |
|---|---|---|
| Direct source code | react-timeline-scheduler positioning, collision, DnD, data model; Plane gantt math, MobX store, drag→date commit | High ([SOURCE]/[REA]) |
| Repository metadata | Plane tech stack, license, commit; Taiga repo | Medium |
| UI observation | Linear, Notion Calendar, TickTick visible behavior | Low/Medium (inference) |

### Bounded negative (REA)
- **[REA]** `trace_application_feature` on react-timeline-scheduler retained Evidence, string seed `"calculateVerticalPosition"`, direction `both` → `no-match` (0 matched seeds; structure-only graph, no semantic IR). Limitation per REA: not evidence the feature is absent; semantic trace requires `trace_javascript_semantics` on a semantically analyzed graph. Direct source reads (§4–§5) remain the verified evidence for this function's callers (`ScheduleComponent.tsx`, `components/TimelineRow.tsx`).

## 4. UI Behavior Analysis (verified source)

### 4.1 Time scale and zoom levels

**[SOURCE] react-timeline-scheduler:** view modes `day` | `week` | `month` | `year`; display modes `calendar` (grid) and `timeline` (horizontal bars). Timeline grid uses one column per hour per day (`gridTemplateColumns: 200px repeat(dateRange.length * 24, 1fr)` in `TimelineRow.tsx`/`TimelineHeader.tsx`). Week view builds 7 days via `startOfWeek(currentDate, { weekStartsOn: 1 })` — Monday hardcoded. Timeline view is hidden on mobile (`block sm:hidden` with `timelineMobileMessage`).

**[SOURCE] Plane:** `TGanttViews = "week" | "month" | "quarter"`. Zoom expressed as pixels per day (`dayWidth`): week 60 px, month 20 px, quarter 5 px (`VIEWS_LIST`, `apps/web/components/gantt-chart/data/index.ts`). Infinite horizontal paging: scrolling near either edge generates more weeks/months on the left/right (`generateWeekChart`/`generateMonthChart`/`generateQuarterChart` with `side: "left" | "right"`; `scrollWidth = days * dayWidth`).

### 4.2 Task/block positioning and duration

**[SOURCE] react-timeline-scheduler (`scheduleHelpers.ts`, `TimelineRow.tsx`):** `timeToMinutes("HH:mm")` → `hours * 60 + minutes`; `calculateItemPosition(item, totalHours = 24)`: all-day → `{left: 0, width: 100}`; otherwise `left = (startMinutes / totalMinutes) * 100`, `width = (duration / totalMinutes) * 100` where `totalMinutes = totalHours * 60`; overnight items wrap (`duration = 1440 - startMinutes + endMinutes` when `endMinutes < startMinutes`). In `TimelineRow`, week-view timed items: `left = ((dayOffset + startMinutes / 60) / (dateRange.length * 24)) * 100`, `width = (duration / 60 / (dateRange.length * 24)) * 100` (hourly columns); all-day week items: `left = (allDayIndex / dateRange.length) * 100`, `width = 100 / dateRange.length`. Day view uses `position.left`/`position.width` directly.

**[SOURCE] Plane (`views/helpers.ts`):** `getPositionFromDate(chartData, date, offsetWidth)` = `round(daysBetween(chartStartDate, date)) * dayWidth + offsetWidth`; `getItemPositionWidth(chartData, block)` → `{marginLeft, width}`: `marginLeft` from `start_date` (if missing, from `target_date − DEFAULT_BLOCK_WIDTH(60) + dayWidth`); `width = (abs(round(daysDiff(start, target))) + 1) * dayWidth`. Date-only granularity — no hours/minutes.

### 4.3 Unscheduled / all-day items

**[SOURCE]** react-timeline-scheduler: items without `startTime`/`endTime` but with a `date` are all-day (full-width day bar). Plane: blocks require `start_date` or `target_date` to render; blocks with only one date render as a default-width (60 px) "half block".

### 4.4 Drag-and-drop scheduling

**[SOURCE] react-timeline-scheduler (`ScheduleComponent.tsx`, `TimelineRow.tsx`):** HTML5 native DnD (no `react-dnd`/`dnd-kit`). `onDragStart` sets `dataTransfer` = `item.id`, item opacity 0.5. `onDragOver` computes drop target `{groupId, date, time?}` via `mousePositionToTime` (pointer percentage → minutes of range → `{time, targetDate}`); in day/week timeline views time is snapped to 15 minutes (`snapToInterval`). `onDrop`: updates `employeeId` and `date`; if time given and not all-day, recomputes `startTime` preserving original duration (`endTime − startTime`) and snaps to 15 min; `endTime` = start + duration with **no 24-hour wrap** — dragging late in the day can yield an invalid `endTime` (e.g., "25:30"). `onItemUpdate(id, updates)` notifies the parent; the component writes no store itself. Drop placeholder renders `left`/`width` via `computeDropPos` (absolute minutes from range start → % of range width).

**[SOURCE] Plane (`use-gantt-resizable.ts`, `draggable.tsx`):** mouse drag (left button only) with `offsetX` capture on press; movement snaps to `Math.round(mouseX / dayWidth) * dayWidth` (whole-day granularity); minimum width 1 `dayWidth`. Directions: `move`, `left` (resize start), `right` (resize end). During drag: `updateBlockPosition(id, deltaLeft, deltaWidth)` updates `marginLeft`/`width` in the MobX store. On mouseup: `getUpdatedPositionAfterDrag(id, shouldUpdateHalfBlock)` converts back to dates — `start_date = getDateFromPositionOnGantt(marginLeft)`, `target_date = getDateFromPositionOnGantt(marginLeft + width, −1)` — and commits via `updateBlockDates` → `issues.updateIssueDates(workspaceSlug, updates, projectId)` (backend API, with error toast). Reordering of sidebar rows uses `@atlaskit/pragmatic-drag-and-drop` (`dragInstanceId: "GANTT_REORDER"`) with auto-scroll.

### 4.5 Resizing tasks

**[SOURCE]** react-timeline-scheduler: resize-handle implementation not visible in source; resizing is implied only by `onItemUpdate` with partial updates.
**[SOURCE] Plane:** `LeftResizable`/`RightResizable` handles (`cursor-col-resize`); drag updates dates as in §4.4; half-block logic when only one of `start_date`/`target_date` exists; hovering a handle shows the target date tooltip (`getDateFromPositionOnGantt(marginLeft, 0)` / `(marginLeft + width, −1)`).

### 4.6 Overlapping tasks and collision handling

**[SOURCE] react-timeline-scheduler (`calculateVerticalPosition`):** items sorted all-day-first then by start time; greedy assignment to the first level with no overlap (`!(itemEnd <= existingStart || itemStart >= existingEnd)`; overnight normalized by adding 1440 to end); levels per day; `top = level * 56 + 8 px`, row height `max(80, (maxLevel + 1) * 56)`. No conflict resolution beyond vertical stacking.

**[SOURCE] Plane:** one row per issue in the sidebar list; blocks are absolutely positioned on their row; no vertical collision stacking between blocks (each issue owns its row).

### 4.7 Current-time indicator

**[SOURCE] react-timeline-scheduler:** `CurrentTimeIndicator.tsx` — red `w-0.5` vertical line at `((todayIndex * 1440 + minutesSinceMidnight) / (dateRange.length * 1440)) * 100 %`; `null` when today is outside the visible range. Reads `new Date()` on every render; **no periodic auto-update timer found in the source** — NUQTA would need its own refresh (e.g., aligned with `useLocalToday()` per AGENTS.md).

### 4.8 Navigation between dates

**[SOURCE]** react-timeline-scheduler: `currentDate` state; ChevronLeft/Right shift by `addDays`/`addWeeks`/`addMonths`/`addYears` (date-fns); "Today" resets to `new Date()`.
**[SOURCE]** Plane: paged generation around `currentDate` with `side = null | "left" | "right"`; `handleToday` regenerates the current view; `handleScrollToCurrentSelectedDate` scrolls to `daysDifference * dayWidth` minus half the viewport plus sidebar offset.

### 4.9 Week start and day off

**[SOURCE]** react-timeline-scheduler: **Monday** (`weekStartsOn: 1`) hardcoded in `ScheduleComponent.tsx` (week range and `getDateRangeLabel`). No day-off concept.
**[SOURCE]** Plane: week start from user profile (`start_of_the_week: EStartOfTheWeek`, default `SUNDAY` in `profile.store.ts`); `EStartOfTheWeek` enum in `packages/types/src/users.ts`; consumed by `ChartViewRoot` and passed to week/month/quarter generators. No day-off concept.

### 4.10 Responsive behavior, empty states, visual hierarchy

Unchanged from prior report: react-timeline-scheduler degrades timeline on mobile ("Timeline view is available on larger screens"); Tailwind-based; empty states `noItemsForDay`/`noItems`; legend with item-type colors (default blue, meeting green, task orange, break gray, vacation purple, holiday red, sick yellow); group headers with avatar/role. Month-view weekday labels are hardcoded German (`['Mo','Di','Mi','Do','Fr','Sa','So']`) regardless of locale — a locale bug in the source.

## 5. Technical Implementation Findings (verified source)

### 5.1 Component architecture

**[SOURCE] react-timeline-scheduler:**
```
ScheduleComponent
+-- TimelineHeader (date navigation, view/display controls, legend)
+-- TimelineRow (per group: sidebar + timeline grid)
|   +-- CurrentTimeIndicator
|   +-- DropPlaceholder
|   +-- ItemCard (draggable bar, absolute left/width/top)
+-- UI primitives: Button, Card, Tabs (shadcn)
```
State lives in `ScheduleComponent` (`currentDate`, `viewMode`, `displayMode`, `draggedItem`, `dropTarget`, `scrollContainerRef`); derived `processedItems` and `dateRange` via `useMemo`. No external state library; callbacks (`onItemUpdate`, …) push changes to the parent.

**[SOURCE] Plane:** MobX stores (`BaseTimeLineStore`, `IssuesTimeLineStore`, `ModulesTimeLineStore`) with `autorun` re-computing `blocksMap` from issues/modules; React `observer` components (`GanttChartRoot`, `GanttChartMainContent`, `WeekChartView`/`MonthChartView`/`QuarterChartView`, `GanttChartBlock`, `GanttChartSidebar`); `IGanttBlock.position = { marginLeft, width }`.

### 5.2 Data models

**react-timeline-scheduler (`types.ts`):** `BaseScheduleItem { id, employeeId, title, date: ISO "YYYY-MM-DD", startTime?: "HH:mm", endTime?: "HH:mm", allDay?, type?, color?, notes? }`; `BaseGroup { id, name, role?, color?, avatar?, groupId? }`.
**Plane (`packages/types/src/layout/gantt.ts`):** `IGanttBlock { id, name, position?: { marginLeft, width }, sort_order, start_date?, target_date?, meta?, data }`; `EGanttBlockType { EPIC, PROJECT, ISSUE }`; `ChartDataTypeData { startDate, currentDate, endDate, approxFilterRange, dayWidth }`.

### 5.3 State management

- react-timeline-scheduler: React local state only; no Redux/Zustand.
- Plane: MobX (`observable`, `action`, `computedFn`, `autorun`); `issues.updateIssueDates` commits mutations to the Django backend via REST.

### 5.4 Drag-and-drop implementation

| | react-timeline-scheduler | Plane |
|---|---|---|
| Mechanism | HTML5 native DnD | Mouse delta (move/resize); `@atlaskit/pragmatic-drag-and-drop` (row reorder) |
| Snap | 15-minute (day/week timeline) | 1 `dayWidth` (whole days) |
| Drop→data | `onItemUpdate(id, {employeeId, date, startTime?, endTime?})` | `getUpdatedPositionAfterDrag` → `start_date`/`target_date` → `updateIssueDates` API |
| Commit scope | Parent application (callback) | Backend API call with error toast |

### 5.5 Virtualization / performance

react-timeline-scheduler: none implemented (small-scale component). Plane: `RenderIfVisible` intersection-observer HOC with horizontal/vertical offsets, `GanttChartBlock` hidden without dates, and lazy left/right page generation on scroll edges. No virtualized item recycling in either.

### 5.6 Time zones and date boundaries

Both treat dates/times as local: ISO `YYYY-MM-DD` day keys and `HH:mm` strings (react-timeline-scheduler); `Date`-based local day math (Plane). No explicit time-zone handling in either source — consistent with NUQTA's offline-first local-time model (`dateKey.ts`, `timeFormat.ts`, `useLocalToday()`).

### 5.7 Libraries and dependencies (react-timeline-scheduler)

`date-fns` (date math), `lucide-react` (icons), `clsx`/`tailwind-merge`/`class-variance-authority` (classes), `@radix-ui/react-slot`. Plane: mobx, mobx-react, mobx-utils, lodash-es, date-fns (`@plane/utils`), `@atlaskit/pragmatic-drag-and-drop`.

## 6. Comparative Analysis

| Feature | react-timeline-scheduler | Plane | NUQTA requirement |
|---|---|---|---|
| Granularity | time-of-day (`HH:mm`) + date | date only (`start_date`/`target_date`) | `HH:mm` + day key (`timeFormat.ts`, `dateKey.ts`) |
| Week start | Monday, hardcoded (`weekStartsOn: 1`) | configurable (`start_of_the_week`, default Sunday) | **Saturday** (`src/lib/week.ts`) |
| Day off | none | none | **Friday** |
| View modes | day, week, month, year | week, month, quarter | day, week, month (NUQTA week) |
| Display modes | calendar, timeline | gantt only | timeline |
| Positioning | % of day/week range | px per `dayWidth` (60/20/5) | percentage-based (adopt rts) |
| Collision | greedy vertical levels, 56 px/level | one row per issue, no stacking | greedy vertical levels |
| DnD | HTML5 native, 15-min snap | mouse, 1-day snap; reorder via pragmatic-dnd | HTML5 native |
| Drop→data | `onItemUpdate` callback (no store writes) | `updateIssueDates` backend API | store action (`rescheduleTask`) |
| Current-time indicator | Yes (red line, per-render `new Date()`, no auto-refresh) | Not observed in gantt source | Yes (needs periodic refresh) |
| Virtualization | none | intersection-observer + lazy paging | needed for long task lists |
| Timezone | local only | local only | local (offline-first) |
| State | React local | MobX stores + backend API | existing Zustand store (`nuqta.ui.*` for view state) |

## 7. Corrections to the Prior Report

1. **Current-time indicator**: the prior report stated it was "not explicitly visible in extracted source". **[SOURCE]** `src/components/CurrentTimeIndicator.tsx` exists and implements the red vertical line at the computed percentage position.
2. **Plane frontend accessibility**: the prior report stated Plane's frontend timeline source was not accessible via GitHub web UI. **[SOURCE]** Plane's gantt-chart implementation was cloned and verified in full (store, views, positioning helpers, drag/resize, issues-gantt wiring).
3. **react-timeline-scheduler version**: cloned GitHub main branch `package.json` declares `1.2.3`; npm registry latest at time of check was `1.2.1`.
4. **Plane week start**: now verified as user-configurable (`start_of_the_week`, default Sunday) via the profile store — previously "unknown".
5. **Plane views and DnD**: verified `week`/`month`/`quarter` with day-granularity dayWidths, mouse drag with whole-day snapping, and backend commit via `updateIssueDates` — previously "unknown".

## 8. REA Investigation Evidence (this session)

REA MCP tools were confirmed exposed and responsive in this Cline CLI session (`rea__inspect_analysis_settings` returned server configuration; no separate setup was required).

| # | REA tool | Target | Evidence ID | Coverage | Outcome |
|---|---|---|---|---|---|
| 1 | `inspect_analysis_settings` | REA server introspection | (live response) | n/a | Server healthy; tools registered |
| 2 | `analyze_javascript_application` | `d:\tmp\rea\rts\src` (react-timeline-scheduler) | `ev_ee532525a3358435052a2fb29c6701883fb3194498d6e449e9c64015f1d30392` | 70/70 files, complete-within-view | Source inventory retained; structure-only (no semantic IR) |
| 3 | `inspect_analysis_view` (modules page) | react-timeline-scheduler | `ev_cb93022a9cb0d34df96526bd2bcfd9676de31137cf08b85e8dd146a1d42608a7` | module inventory | Module node IDs mapped (ScheduleComponent.tsx, TimelineRow.tsx, …) |
| 4 | `trace_application_feature` | react-timeline-scheduler; seed `"calculateVerticalPosition"`, direction `both` | `ev_87f5c0813138117a022113fd8ce5ff7bfeac8f1696f83416844bf409e203717e` | structure-only graph | `no-match` — 0 matched seeds; **bounded negative**, not evidence of absence (semantic trace requires semantically analyzed graph) |
| 5 | `analyze_javascript_application` | `d:\tmp\rea\plane\apps\web\components\gantt-chart` (Plane) | `ev_d10a7017789a8c4895c5ee53e2020fba0223c1b7c912af54d22d8a2e89df3779` | 223/223 files, complete-within-view | Source inventory retained; structure-only |

### Limitations
- All REA results are **static source analysis**; bundle bootstrap was never executed, so runtime behavior (React rendering, MobX reactivity, browser DnD) is not claimed.
- Semantic analysis was not requested (`structure-only`); call graphs, data flow, etc. remain partial/unknown. Direct source reads (§4–§5) are the primary verified evidence; REA Evidence confirms artifact identity and file coverage.
- REA analyzed `src/` (main branch), not the published `dist` bundle.
- Plane's backend commit (`issues.updateIssueDates`) is observed as a store-action call site; the actual API endpoint/response was not traced.
- No UI screenshots or runtime captures were taken; Linear/Notion Calendar/TickTick claims remain UI inferences.

## 9. Patterns to Adopt for NUQTA

(grounded in the verified findings of §4–§5)
1. Percentage-based horizontal positioning (`left`/`width` % of day or range minutes) — responsive, no per-item pixel math.
2. Greedy vertical level assignment for collision avoidance, adapted to NUQTA's task model.
3. HTML5 native DnD (no extra dependency); snap to 15/30-minute intervals.
4. `date-fns` with `weekStartsOn: 6` (Saturday), or NUQTA's `src/lib/week.ts` helpers for Sat–Thu weeks.
5. ISO day keys + `HH:mm` times — matches `dateKey.ts` and `timeFormat.ts`.
6. Current-time indicator as a percentage-positioned vertical line, refreshed on the local-day boundary (align with `useLocalToday()` per AGENTS.md).
7. Week start as a configurable value is viable (Plane precedent); NUQTA fixes it to Saturday via `week.ts`.

## 10. Patterns to Avoid or Adapt

1. react-timeline-scheduler's Monday week start → change to Saturday (NUQTA week).
2. Employee/group-centric model → NUQTA groups map to projects/goal areas; tasks carry `linkedGoalId`.
3. No virtualization → add virtualization for days with many tasks.
4. Drop producing `endTime > 23:59` without wrap (react-timeline-scheduler) → clamp/validate on drop.
5. Month-view hardcoded German weekday labels → locale-driven labels (NUQTA RTL/Arabic support).
6. No periodic current-time refresh → add one, gated by `useLocalToday()`.
7. Plane's day-only granularity is insufficient for NUQTA's `HH:mm` scheduling; adopt react-timeline-scheduler's time-of-day model instead.

## 11. Implementation Roadmap (carried over from prior report; consistent with §4–§5)

Phase 1 — Foundation: add `scheduledDateKey`, `startTime`, `endTime`, `allDay` to Task; `rescheduleTask`/`resizeTask` store actions; `TimelinePositioning` utility (% left/width per §4.2); `calculateVerticalLevels` collision utility (§4.6); `date-fns` `weekStartsOn: 6` per NUQTA week.
Phase 2 — Basic Timeline View: `TimelineView` page with day/week/month modes; `TimelineColumn` with date headers; percentage item positioning; vertical levels; Today button + navigation; connect to task store (read).
Phase 3 — Drag and Drop: HTML5 DnD rescheduling; drop target = `{dateKey, time?}`; 15/30-min snapping; debounce store writes during drag, commit on drop; wire to `rescheduleTask`.
Phase 4 — Resizing and Editing: resize handles; inline editor (start/end time, all-day); unscheduled tasks section; drag unscheduled onto timeline.
Phase 5 — Polish: current-time indicator (vertical line, minute-aligned refresh via `useLocalToday()`); empty states; tooltips; virtualization (>50 items/day); RTL/Arabic verification via `scripts/e2e/views.py`.
Phase 6 — Integration: nav tab, habits/studios, notifications, full `npm run verify`.

## 12. Risks, Unknowns, and Items Requiring Further Investigation

### Risks (verified basis)
1. Week-start drift: `date-fns` `weekStartsOn` must be 6 (Saturday) everywhere; react-timeline-scheduler hardcodes Monday (§4.9) — NUQTA must use `src/lib/week.ts` exclusively (never `Date.getDay()` literals, per AGENTS.md).
2. HTML5 DnD on touch devices: poor touch support; mobile needs an alternative.
3. Vertical level explosion with many overlapping tasks; consider max-level clamping.
4. Drop end-time overflow (react-timeline-scheduler, §4.4) — validate `endTime <= 23:59` or wrap.

### Unknowns
1. react-timeline-scheduler resize-handle internals not present in source (§4.5).
2. Plane backend API contract for `updateIssueDates` not traced (store call site only).
3. Performance with NUQTA's task volume — virtualization threshold to be determined empirically.
4. Recurring-task occurrences (`src/lib/taskRecurrence.ts` materialized series) on the timeline — all occurrences vs upcoming only.
5. REA structure-only trace returned `no-match` for `calculateVerticalPosition` (§8); a semantically analyzed trace could confirm the caller graph (`ScheduleComponent.tsx` → `scheduleHelpers.ts` → `TimelineRow.tsx`) already established by direct source reads.

## Appendix: REA Session Artifacts

- Investigation worktree: `d:\tmp\rea\rts` (react-timeline-scheduler, GitHub main), `d:\tmp\rea\plane` (Plane @ `3ad2c27f1c52160af396d7dfca207bdbdef37d1b`).
- Evidence retained on the REA MCP connection: IDs in §8 table; projectable via `inspect_analysis_view` with `source: { kind: "retained-evidence", evidence_id: "<id>" }` or exportable via `export_evidence_bundle`.
- No application source code was modified; only this report was updated.

---
*Evidence tags: [SOURCE] = direct source-code verification; [REA] = REA MCP tool verification with retained Evidence IDs; [INFERENCE] = not source-verified.*
