import React, { useMemo, useState } from 'react';
import { useNuqtaStore } from '../../store/nuqtaStore';
import { Goal } from '../../types';
import { localDateKey } from '../../lib/dateKey';
import {
  buildActivityAllocation,
  buildConsistencyBreakdown,
  buildDomainAnalytics,
  buildGoalsOverview,
  buildLifeConnections,
  buildMilestoneTimeline,
  buildPerformanceTrend,
  buildSecondaryAnalytics,
  computeDashboardKPIs,
  TrendMetricId,
  TrendRangeId
} from '../../lib/dashboardAnalytics';
import { GoalDetailModal } from '../GoalDetailModal';
import { KpiTerminalStrip } from './KpiTerminalStrip';
import { LifePerformanceChart } from './LifePerformanceChart';
import { ActivityAllocationPanel } from './ActivityAllocationPanel';
import { SecondaryAnalyticsSection } from './SecondaryAnalyticsSection';
import { LifeDomainsGrid } from './LifeDomainsGrid';
import { GoalsMilestonesSection } from './GoalsMilestonesSection';
import { LifeConnectionsSection } from './LifeConnectionsSection';

interface DashboardAnalyticsSectionProps {
  isAr: boolean;
  /** The analytics now live on the Insights page, so "open insights" jumps to Patterns there. */
  onOpenPatterns: () => void;
}

/**
 * The analytical half of the former Dashboard, rendered inside Insights.
 *
 * Computations are unchanged: every figure still comes from `lib/dashboardAnalytics`
 * over the same stores, so moving the surface moved no numbers.
 */
export const DashboardAnalyticsSection: React.FC<DashboardAnalyticsSectionProps> = ({
  isAr,
  onOpenPatterns
}) => {
  const {
    tasks,
    habits,
    goals,
    focusSessions,
    healthMetrics,
    expenses,
    savingsGoals,
    journalEntries,
    energyScore,
    courses,
    projects,
    setActiveNavTab
  } = useNuqtaStore();

  const [trendMetric, setTrendMetric] = useState<TrendMetricId>('activeMinutes');
  const [trendRange, setTrendRange] = useState<TrendRangeId>('30d');
  const [inspectingGoal, setInspectingGoal] = useState<Goal | null>(null);

  const todayStr = localDateKey();

  const analyticsInput = useMemo(
    () => ({
      tasks,
      habits,
      goals,
      focusSessions,
      healthMetrics,
      expenses,
      savingsGoals,
      journalEntries,
      energyScore,
      courses,
      projects
    }),
    [tasks, habits, goals, focusSessions, healthMetrics, expenses, savingsGoals, journalEntries, energyScore, courses, projects]
  );

  const kpis = useMemo(() => computeDashboardKPIs(analyticsInput, todayStr), [analyticsInput, todayStr]);
  const trendData = useMemo(
    () => buildPerformanceTrend(analyticsInput, trendMetric, trendRange, isAr, todayStr),
    [analyticsInput, trendMetric, trendRange, isAr, todayStr]
  );
  const allocationData = useMemo(
    () => buildActivityAllocation(analyticsInput, todayStr),
    [analyticsInput, todayStr]
  );
  const secondaryData = useMemo(
    () => buildSecondaryAnalytics(analyticsInput, todayStr),
    [analyticsInput, todayStr]
  );
  const consistencyBreakdown = useMemo(
    () => buildConsistencyBreakdown(analyticsInput, todayStr),
    [analyticsInput, todayStr]
  );
  const domainAnalytics = useMemo(
    () => buildDomainAnalytics(analyticsInput, isAr, todayStr),
    [analyticsInput, isAr, todayStr]
  );
  const goalsOverview = useMemo(() => buildGoalsOverview(analyticsInput), [analyticsInput]);
  const milestoneTimeline = useMemo(
    () => buildMilestoneTimeline(analyticsInput, todayStr),
    [analyticsInput, todayStr]
  );
  const lifeConnections = useMemo(() => buildLifeConnections(analyticsInput), [analyticsInput]);

  const handleOpenMetricWorkspace = (metric: TrendMetricId) => {
    switch (metric) {
      case 'tasksCompleted':
        setActiveNavTab('tasks');
        break;
      case 'habitConsistency':
        setActiveNavTab('habits');
        break;
      case 'readingPages':
        setActiveNavTab('reading');
        break;
      case 'workoutReps':
        setActiveNavTab('workout');
        break;
      case 'quranAyahs':
        setActiveNavTab('quran');
        break;
      case 'focusMinutes':
      case 'activeMinutes':
      default:
        setActiveNavTab('focus');
        break;
    }
  };

  return (
    <div className="space-y-4">
      <KpiTerminalStrip kpis={kpis} isAr={isAr} />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-8 min-w-0">
          <LifePerformanceChart
            trend={trendData}
            metric={trendMetric}
            range={trendRange}
            onMetricChange={setTrendMetric}
            onRangeChange={setTrendRange}
            isAr={isAr}
            onOpenRelevantView={handleOpenMetricWorkspace}
          />
        </div>
        <div className="xl:col-span-4 min-w-0">
          <ActivityAllocationPanel
            data={allocationData}
            isAr={isAr}
            onOpenFocus={() => setActiveNavTab('focus')}
            onOpenHealth={() => setActiveNavTab('health')}
          />
        </div>
      </div>

      <SecondaryAnalyticsSection
        data={secondaryData}
        breakdown={consistencyBreakdown}
        mapSources={{ tasks, habits, focusSessions, journalEntries, healthMetrics }}
        isAr={isAr}
        onOpenInsights={onOpenPatterns}
      />

      <LifeDomainsGrid
        analytics={domainAnalytics}
        isAr={isAr}
        onNavigate={(tab) => setActiveNavTab(tab)}
      />

      <GoalsMilestonesSection
        items={goalsOverview}
        milestones={milestoneTimeline}
        isAr={isAr}
        onInspectGoal={(g) => setInspectingGoal(g)}
        onOpenGoalsPage={() => setActiveNavTab('goals')}
      />

      <LifeConnectionsSection
        connections={lifeConnections}
        isAr={isAr}
        onInspectGoal={(g) => setInspectingGoal(g)}
        onOpenGoals={() => setActiveNavTab('goals')}
      />

      {inspectingGoal && (
        <GoalDetailModal
          goal={inspectingGoal}
          onClose={() => setInspectingGoal(null)}
          onEditGoal={() => {
            setInspectingGoal(null);
            setActiveNavTab('goals');
          }}
        />
      )}
    </div>
  );
};
