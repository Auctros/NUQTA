import React from 'react';
import { DashboardView } from '../DashboardView';
import { TasksView } from '../TasksView';
import { HabitsView } from '../HabitsView';
import { GoalsView } from '../GoalsView';
import { ProjectsView } from '../ProjectsView';
import { FocusView } from '../FocusView';
import { CalendarView } from '../CalendarView';
import { HealthView } from '../HealthView';
import { FinanceView } from '../FinanceView';
import { JournalView } from '../JournalView';
import { InsightsView } from '../InsightsView';
import { ProfileView } from '../ProfileView';
import { WhatIfSimulator } from '../WhatIfSimulator';
import { CoursesView } from '../CoursesView';
import { ArchiveHistoryView } from '../ArchiveHistoryView';
import { TimelineWorkspace } from '../timeline/TimelineWorkspace';
import { CanvasView } from '../CanvasView';
import { GamificationView } from '../GamificationView';
import { StudioHost } from '../studios/StudioHost';
import { getNativeStudioRendererForStudioId } from '../studios/nativeStudioRenderers';
import { NATIVE_STUDIO_IDS } from '../../lib/studioRegistry';
import type { NavTab } from '../../lib/navigation';
import type { StudioRegistry } from '../../lib/studioRegistry';
import type { DockItem } from '../dock/AppDock';

export interface WorkspacePageViewProps {
  tab: NavTab;
  view: string | null;
  isAr: boolean;
  studioRegistry: StudioRegistry;
  dockItems?: DockItem[];
}

/**
 * One rendered page. Kept as a component (rather than the old inline switch) so
 * a tab can remain mounted while another is visible; see `App` for the bounded
 * keep-alive policy.
 */
export const WorkspacePageView: React.FC<WorkspacePageViewProps> = ({
  tab,
  view,
  isAr,
  studioRegistry,
  dockItems = []
}) => {
  const studioId = tab === 'studio' ? view ?? '' : NATIVE_STUDIO_IDS.includes(tab) ? tab : '';
  const contribution = studioId ? studioRegistry.get(studioId) : undefined;
  const LegacyDrawingRenderer =
    tab === 'drawing' && !contribution ? getNativeStudioRendererForStudioId('drawing') : null;

  return (
    <>
      {tab === 'today' && <DashboardView />}
      {tab === 'tasks' && <TasksView />}
      {tab === 'habits' && <HabitsView />}
      {contribution && <StudioHost key={contribution.id} contribution={contribution} isAr={isAr} />}
      {LegacyDrawingRenderer && <LegacyDrawingRenderer isAr={isAr} />}
      {tab === 'studio' && !contribution && <StudioHost contribution={undefined} isAr={isAr} />}
      {tab === 'courses' && <CoursesView isAr={isAr} />}
      {tab === 'goals' && <GoalsView />}
      {tab === 'projects' && <ProjectsView />}
      {tab === 'canvas' && <CanvasView isAr={isAr} />}
      {tab === 'focus' && <FocusView />}
      {tab === 'calendar' && <CalendarView />}
      {tab === 'finance' && <FinanceView />}
      {tab === 'health' && <HealthView />}
      {tab === 'journal' && <JournalView />}
      {tab === 'insights' && <InsightsView />}
      {tab === 'rewards' && <GamificationView />}
      {tab === 'timeline' && <TimelineWorkspace />}
      {tab === 'archive' && <ArchiveHistoryView />}
      {tab === 'profile' && <ProfileView dockItems={dockItems} />}
      {tab === 'simulator' && <WhatIfSimulator />}
    </>
  );
};

export default WorkspacePageView;
