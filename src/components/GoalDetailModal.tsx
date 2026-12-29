import { localDateKey } from '../lib/dateKey';
import React, { useEffect, useState } from 'react';
import {
  Goal,
  GoalEntityType,
  GoalProgressMode,
  GoalRelationship,
  KeyResultDataSource,
  SpecializedHabitType
} from '../types';
import { useNuqtaStore } from '../store/nuqtaStore';
import { evaluateGoalProgress, pacingIconName, type GoalProgressItem } from '../lib/goalProgressEngine';
import { GOAL_ENTITY_META } from '../lib/goalRelationships';
import { Modal, NuqtaDatePicker, NuqtaSelect, ProgressBar, SpringCheck } from './ui';
import { feedback } from './ui/dialogController';
import { NuqtaIcon, IconName } from './NuqtaIcon';
import { RelationshipConfigPanel } from './GoalLinkControl';

interface GoalDetailModalProps {
  goal: Goal;
  onClose: () => void;
  onEditGoal: (goal: Goal) => void;
}

const ENTITY_ORDER: GoalEntityType[] = ['task', 'habit', 'course', 'project', 'projectPhase', 'book', 'artProject'];

const MODE_LABELS: Record<GoalProgressMode, { en: string; ar: string }> = {
  auto: { en: 'Automatic', ar: 'تلقائي' },
  manual: { en: 'Manual', ar: 'يدوي' },
  hybrid: { en: 'Hybrid', ar: 'مختلط' }
};

const itemStatusTone = (status: GoalProgressItem['status']): string => {
  switch (status) {
    case 'counted':
      return 'bg-[var(--tone-success-wash)] text-[var(--tone-success)] border-[var(--tone-success-line)]';
    case 'informational':
      return 'bg-[var(--tone-info-wash)] text-[var(--tone-info)] border-[var(--tone-info-line)]';
    case 'missing':
      return 'bg-[var(--tone-danger-wash)] text-[var(--tone-danger)] border-[var(--tone-danger-line)]';
    case 'overlapped':
    case 'excluded':
    case 'archived':
    case 'nodata':
    default:
      return 'bg-[var(--tone-warning-wash)] text-[var(--tone-warning)] border-[var(--tone-warning-line)]';
  }
};

export const GoalDetailModal: React.FC<GoalDetailModalProps> = ({ goal, onClose, onEditGoal }) => {
  const {
    tasks,
    habits,
    courses,
    projects,
    goals,
    profile,
    updateKeyResult,
    addKeyResult,
    deleteKeyResult,
    addGoalMilestone,
    toggleGoalMilestone,
    deleteGoalMilestone,
    addGoalRelationship,
    removeGoalRelationship,
    setGoalProgressMode,
    setGoalManualProgress,
    setGoalManualWeight,
    createTask,
    createHabit,
    archiveGoal,
    restoreGoal
  } = useNuqtaStore();

  // Read the live goal from the store so relationship, KR and milestone edits made
  // from this modal (or another tab) render from one authoritative record.
  const g = goals.find((item) => item.id === goal.id) ?? goal;

  const isAr = profile.language === 'ar';
  const [activeTab, setActiveTab] = useState<'links' | 'krs' | 'milestones' | 'timeline'>('links');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<string | null>(null);
  const [pendingLink, setPendingLink] = useState('');

  // Manual / hybrid progress drafts. Values are only written on explicit commit, so
  // a manual goal's stored number is never overwritten by an automatic estimate.
  const [manualDraft, setManualDraft] = useState(
    g.manualProgressPercent !== undefined ? String(g.manualProgressPercent) : ''
  );
  const [manualWeightDraft, setManualWeightDraft] = useState(
    String(Math.round((g.manualWeight ?? 0.5) * 100))
  );
  const [modeError, setModeError] = useState<string | null>(null);

  useEffect(() => {
    setManualDraft(g.manualProgressPercent !== undefined ? String(g.manualProgressPercent) : '');
  }, [g.manualProgressPercent]);
  useEffect(() => {
    setManualWeightDraft(String(Math.round((g.manualWeight ?? 0.5) * 100)));
  }, [g.manualWeight]);

  // Compute live intelligence from real records.
  const intel = evaluateGoalProgress(g, tasks, habits, { courses, projects });
  const historical = [...(g.progressHistory ?? [])].reverse();
  const overlaps = intel.overlapsSuppressed;

  /* ---------------- Quick Task / Habit Creation ---------------- */
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [quickTaskPriority, setQuickTaskPriority] = useState<1 | 2 | 3 | 4>(2);
  const [quickTaskDate, setQuickTaskDate] = useState(localDateKey());

  const [isCreatingHabit, setIsCreatingHabit] = useState(false);
  const [quickHabitName, setQuickHabitName] = useState('');
  const [quickHabitType, setQuickHabitType] = useState<SpecializedHabitType>('standard');
  const [quickHabitAnchor, setQuickHabitAnchor] = useState('');

  const handleCreateLinkedTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTaskTitle.trim()) return;
    createTask({
      title: quickTaskTitle.trim(),
      priority: quickTaskPriority,
      scheduledDate: quickTaskDate || undefined,
      tags: [g.category],
      linkedGoalId: g.id
    });
    setQuickTaskTitle('');
    setIsCreatingTask(false);
    setLinkFeedback(isAr ? 'أُنشئت المهمة ورُبطت بالهدف.' : 'Task created and linked to this goal.');
  };

  const handleCreateLinkedHabit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickHabitName.trim()) return;
    createHabit({
      name: quickHabitName.trim(),
      anchor:
        quickHabitAnchor.trim() ||
        (isAr ? 'بعد شرب القهوة -> أبدأ العادة' : 'After morning coffee -> start habit'),
      timeOfDay: 'morning',
      category: g.category === 'health' ? 'health' : 'learning',
      specializedType: quickHabitType,
      linkedGoalId: g.id,
      targetPerDay: 1
    });
    setQuickHabitName('');
    setQuickHabitAnchor('');
    setIsCreatingHabit(false);
    setLinkFeedback(isAr ? 'أُنشئت العادة ورُبطت بالهدف.' : 'Habit created and linked to this goal.');
  };

  /* ---------------- Key Result form state ---------------- */
  const [isAddingKr, setIsAddingKr] = useState(false);
  const [krTitle, setKrTitle] = useState('');
  const [krSource, setKrSource] = useState<KeyResultDataSource>('tasks_completed');
  const [krStart, setKrStart] = useState<number>(0);
  const [krTarget, setKrTarget] = useState<number>(10);
  const [krUnit, setKrUnit] = useState(isAr ? 'مهمة' : 'tasks');

  // Milestone form state
  const [isAddingMs, setIsAddingMs] = useState(false);
  const [msTitle, setMsTitle] = useState('');
  const [msTargetDate, setMsTargetDate] = useState('');

  // Manual KR inline updater
  const [manualKrUpdates, setManualKrUpdates] = useState<Record<string, number>>({});

  const handleSourceChange = (src: KeyResultDataSource) => {
    setKrSource(src);
    if (src === 'tasks_completed') {
      setKrUnit(isAr ? 'مهام' : 'tasks');
      setKrTarget(10);
    } else if (src === 'habit_consistency') {
      setKrUnit('%');
      setKrTarget(85);
    } else if (src === 'reading_books_completed') {
      setKrUnit(isAr ? 'كتب' : 'books');
      setKrTarget(5);
    } else if (src === 'reading_pages_read') {
      setKrUnit(isAr ? 'صفحة' : 'pages');
      setKrTarget(300);
    } else if (src === 'reading_hours') {
      setKrUnit(isAr ? 'ساعات' : 'hours');
      setKrTarget(20);
    } else if (src === 'workout_sessions_count') {
      setKrUnit(isAr ? 'حصص' : 'sessions');
      setKrTarget(16);
    } else if (src === 'workout_total_reps') {
      setKrUnit(isAr ? 'تكرار' : 'reps');
      setKrTarget(500);
    } else if (src === 'workout_total_minutes') {
      setKrUnit(isAr ? 'دقيقة' : 'mins');
      setKrTarget(300);
    } else if (src === 'drawing_projects_completed') {
      setKrUnit(isAr ? 'مشاريع' : 'projects');
      setKrTarget(3);
    } else if (src === 'drawing_flow_hours') {
      setKrUnit(isAr ? 'ساعات' : 'hours');
      setKrTarget(15);
    } else if (src === 'drawing_artworks_count') {
      setKrUnit(isAr ? 'أعمال' : 'artworks');
      setKrTarget(20);
    } else if (src === 'quran_ayahs_memorized') {
      setKrUnit(isAr ? 'آيات' : 'ayahs');
      setKrTarget(100);
    } else if (src === 'quran_surahs_completed') {
      setKrUnit(isAr ? 'سور' : 'surahs');
      setKrTarget(3);
    } else if (src === 'quran_revision_sessions') {
      setKrUnit(isAr ? 'جلسات' : 'sessions');
      setKrTarget(14);
    } else if (src === 'quran_total_minutes') {
      setKrUnit(isAr ? 'دقيقة' : 'mins');
      setKrTarget(300);
    } else {
      setKrUnit('%');
      setKrTarget(100);
    }
  };

  const handleCreateKr = (e: React.FormEvent) => {
    e.preventDefault();
    if (!krTitle.trim()) return;
    addKeyResult(g.id, {
      title: krTitle.trim(),
      startValue: Number(krStart) || 0,
      targetValue: Number(krTarget) || 10,
      currentValue: Number(krStart) || 0,
      unit: krUnit.trim() || '%',
      dataSource: krSource
    });
    setKrTitle('');
    setIsAddingKr(false);
  };

  const handleCreateMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!msTitle.trim()) return;
    addGoalMilestone(g.id, {
      title: msTitle.trim(),
      targetDate: msTargetDate || undefined,
      isCompleted: false
    });
    setMsTitle('');
    setMsTargetDate('');
    setIsAddingMs(false);
  };

  /* ---------------- Manual / hybrid controls ---------------- */
  const commitManual = () => {
    const raw = manualDraft.trim();
    if (raw === '') {
      setModeError(null);
      if (g.manualProgressPercent !== undefined) setGoalManualProgress(g.id, null);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setModeError(isAr ? 'أدخل نسبة بين 0 و100.' : 'Enter a percentage between 0 and 100.');
      return;
    }
    setModeError(null);
    setGoalManualProgress(g.id, parsed);
  };

  const commitManualWeight = () => {
    const parsed = Number(manualWeightDraft.trim());
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setModeError(isAr ? 'أدخل نسبة بين 0 و100.' : 'Enter a percentage between 0 and 100.');
      return;
    }
    setModeError(null);
    setGoalManualWeight(g.id, parsed / 100);
  };

  /* ---------------- Link candidates & handlers ---------------- */
  const linkedKeys = new Set(intel.items.map((i) => `${i.entityType}:${i.entityId}`));
  const linkCandidates: Array<{ entityType: GoalEntityType; entityId: string; label: string }> = [];
  for (const t of tasks) {
    if (linkedKeys.has(`task:${t.id}`)) continue;
    linkCandidates.push({ entityType: 'task', entityId: t.id, label: `${GOAL_ENTITY_META.task.singularEn} · ${t.title}` });
  }
  for (const h of habits) {
    if (!linkedKeys.has(`habit:${h.id}`)) {
      linkCandidates.push({ entityType: 'habit', entityId: h.id, label: `${GOAL_ENTITY_META.habit.singularEn} · ${h.name}` });
    }
    for (const b of h.readingData?.books ?? []) {
      if (!linkedKeys.has(`book:${b.id}`)) {
        linkCandidates.push({ entityType: 'book', entityId: b.id, label: `${GOAL_ENTITY_META.book.singularEn} · ${b.title}` });
      }
    }
    for (const ap of h.drawingData?.projects ?? []) {
      if (!linkedKeys.has(`artProject:${ap.id}`)) {
        linkCandidates.push({
          entityType: 'artProject',
          entityId: ap.id,
          label: `${GOAL_ENTITY_META.artProject.singularEn} · ${ap.title}`
        });
      }
    }
  }
  for (const c of courses) {
    if (!linkedKeys.has(`course:${c.id}`)) {
      linkCandidates.push({ entityType: 'course', entityId: c.id, label: `${GOAL_ENTITY_META.course.singularEn} · ${c.title}` });
    }
  }
  for (const p of projects) {
    if (!linkedKeys.has(`project:${p.id}`)) {
      linkCandidates.push({ entityType: 'project', entityId: p.id, label: `${GOAL_ENTITY_META.project.singularEn} · ${p.title}` });
    }
    for (const phase of p.phases ?? []) {
      if (!linkedKeys.has(`projectPhase:${phase.id}`)) {
        linkCandidates.push({
          entityType: 'projectPhase',
          entityId: phase.id,
          label: `${GOAL_ENTITY_META.projectPhase.singularEn} · ${phase.title} (${p.title})`
        });
      }
    }
  }

  const handleLinkExisting = () => {
    if (!pendingLink) return;
    const sep = pendingLink.indexOf(':');
    const entityType = pendingLink.slice(0, sep) as GoalEntityType;
    const entityId = pendingLink.slice(sep + 1);
    const res = addGoalRelationship(g.id, { entityType, entityId });
    if (!res.ok) {
      feedback.error(
        res.error === 'missing_source'
          ? isAr
            ? 'لم يعد هذا السجل موجوداً.'
            : 'That record no longer exists.'
          : isAr
            ? 'تعذّر ربط هذا العنصر.'
            : 'Could not link that item.'
      );
      return;
    }
    const candidate = linkCandidates.find((c) => c.entityType === entityType && c.entityId === entityId);
    setPendingLink('');
    setLinkFeedback(
      res.alreadyLinked
        ? isAr
          ? 'هذا العنصر مرتبط بالفعل.'
          : 'That item is already linked.'
        : isAr
          ? `تم الحفظ — رُبط "${candidate?.label ?? entityId}" بـ ${1}× (يشمل التقدم السابق).`
          : `Saved — linked "${candidate?.label ?? entityId}" at 1× (counts prior progress).`
    );
  };

  const handleUnlinkItem = (item: GoalProgressItem) => {
    const res = removeGoalRelationship(g.id, item.relationshipId);
    if (!res.ok) {
      feedback.error(isAr ? 'تعذّر إلغاء الربط.' : 'Could not unlink that item.');
      return;
    }
    if (expandedItemId === item.relationshipId) setExpandedItemId(null);
    setLinkFeedback(
      isAr
        ? `تم الحفظ — أُلغي ربط "${item.title}". السجل الأصلي لم يُحذف.`
        : `Saved — unlinked "${item.title}". The source record was not deleted.`
    );
  };

  const relationshipFor = (item: GoalProgressItem): GoalRelationship =>
    g.relationships?.find((r) => r.id === item.relationshipId) ?? {
      id: item.relationshipId,
      goalId: g.id,
      entityType: item.entityType,
      entityId: item.entityId,
      weight: item.weight,
      contributionMode: item.contributionMode,
      included: item.included,
      includePriorProgress: item.includePriorProgress,
      scope: item.scope,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt ?? g.createdAt
    };

  const priorityLabels: Record<string, { ar: string; en: string; badge: string }> = {
    urgent: { ar: 'عاجل جداً', en: 'Urgent', badge: 'bg-[var(--tone-danger-wash)] text-[var(--tone-danger)] border-[var(--tone-danger-line)]' },
    high: { ar: 'أولوية كبرى', en: 'High', badge: 'bg-[var(--tone-warning-wash)] text-[var(--tone-warning)] border-[var(--tone-warning-line)]' },
    medium: { ar: 'متوسط الأهمية', en: 'Medium', badge: 'bg-[var(--tone-info-wash)] text-[var(--tone-info)] border-[var(--tone-info-line)]' },
    low: { ar: 'أولوية عادية', en: 'Low', badge: 'bg-[var(--surface-chip)] text-[var(--text-secondary)] border-[var(--border-default)]' }
  };

  const categoryLabels: Record<string, { ar: string; en: string; icon: IconName }> = {
    career: { ar: 'مهني وعمل', en: 'Career', icon: 'briefcase' },
    health: { ar: 'صحة وجسد', en: 'Health', icon: 'activity' },
    finance: { ar: 'مالي واستثمار', en: 'Finance', icon: 'coin' },
    personal: { ar: 'شخصي وعائلة', en: 'Personal', icon: 'leaf' },
    intellect: { ar: 'فكري وثقافي', en: 'Intellect', icon: 'brain' }
  };

  const dataSourceLabels: Record<KeyResultDataSource, { ar: string; en: string; icon: IconName }> = {
    manual: { ar: 'تحديث يدوي', en: 'Manual Entry', icon: 'edit' },
    tasks_completed: { ar: 'مهام مكتملة', en: 'Completed Tasks', icon: 'check' },
    habit_consistency: { ar: 'التزام العادات', en: 'Habit Cadence', icon: 'repeat' },
    reading_books_completed: { ar: 'كتب منجزة', en: 'Finished Books', icon: 'book' },
    reading_pages_read: { ar: 'صفحات مقروءة', en: 'Pages Read', icon: 'book-open' },
    reading_hours: { ar: 'ساعات القراءة', en: 'Reading Hours', icon: 'hourglass' },
    workout_sessions_count: { ar: 'حصص التمارين', en: 'Workout Sessions', icon: 'dumbbell' },
    workout_total_reps: { ar: 'تكرارات التمارين', en: 'Total Reps', icon: 'flame' },
    workout_total_minutes: { ar: 'دقائق التدريب', en: 'Workout Minutes', icon: 'timer' },
    drawing_projects_completed: { ar: 'مشاريع فنية مكتملة', en: 'Art Projects Completed', icon: 'trophy' },
    drawing_flow_hours: { ar: 'ساعات التدفق الفني', en: 'Flow Hours', icon: 'palette' },
    drawing_artworks_count: { ar: 'أعمال وسكتشات المعرض', en: 'Artworks Count', icon: 'image' },
    quran_ayahs_memorized: { ar: 'آيات قرآنية مثبتة', en: 'Distinct Ayahs Memorized', icon: 'quote' },
    quran_surahs_completed: { ar: 'سور قرآنية مكتملة', en: 'Surahs Completed', icon: 'book-open' },
    quran_revision_sessions: { ar: 'جلسات المراجعة والتسميع', en: 'Revision Sessions', icon: 'infinity' },
    quran_total_minutes: { ar: 'دقائق الحفظ والمراجعة', en: 'Quran Minutes', icon: 'timer' }
  };

  const groupedItems = ENTITY_ORDER.map((type) => ({
    type,
    items: intel.items.filter((i) => i.entityType === type)
  })).filter((group) => group.items.length > 0);

  const mode = intel.progressMode;
  const showOverall = intel.hasProgressData;
  const channelSummary = isAr
    ? 'يُحسب التقدم التلقائي كمتوسط مرجّح P = Σ(wᵢ·pᵢ) / Σwᵢ لكل قناة، ثم تُتوسط القنوات المتاحة بالتساوي. الوزن الأساسي مشتق من طبيعة المصدر، والوزن المضبوط على الربط مضاعف عليه. عند تداخل المصادر (مثل مهمة داخل مشروع مرتبط، أو مرحلة داخل مشروع مرتبط) يُحتسب المصدر الأب فقط.'
    : 'Automatic progress is a weighted average P = Σ(wᵢ·pᵢ) / Σwᵢ within each channel, then available channels are averaged equally. Base weight comes from the source itself; the configured link weight multiplies it. Overlapping sources (e.g. a task inside a linked project, or a phase inside a linked project) are counted once through the parent.';

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={g.title}
      closeLabel={isAr ? 'إغلاق' : 'Close'}
    >
      <div className="space-y-5 text-sm" dir={isAr ? 'rtl' : 'ltr'}>
        {/* Badges, pacing and goal-level actions */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs px-2 py-0.5 rounded-md bg-[var(--surface-chip)] text-accent border border-[var(--border-default)] font-semibold flex items-center gap-1">
                <NuqtaIcon name={categoryLabels[g.category]?.icon ?? 'target'} className="w-3.5 h-3.5" />
                <span>{isAr ? categoryLabels[g.category]?.ar : categoryLabels[g.category]?.en}</span>
              </span>

              {g.priority && (
                <span className={`text-[11px] px-2 py-0.5 rounded border font-semibold ${priorityLabels[g.priority]?.badge}`}>
                  {isAr ? priorityLabels[g.priority]?.ar : priorityLabels[g.priority]?.en}
                </span>
              )}

              <span
                className={`text-[11px] px-2.5 py-0.5 rounded font-mono font-semibold border ${
                  intel.pacingStatus === 'ahead'
                    ? 'bg-[var(--tone-success-wash)] text-[var(--tone-success)] border-[var(--tone-success-line)]'
                    : intel.pacingStatus === 'dormant'
                      ? 'bg-[var(--tone-warning-wash)] text-[var(--tone-warning)] border-[var(--tone-warning-line)]'
                      : intel.pacingStatus === 'behind'
                        ? 'bg-[var(--tone-danger-wash)] text-[var(--tone-danger)] border-[var(--tone-danger-line)]'
                        : 'bg-[var(--tone-info-wash)] text-[var(--tone-info)] border-[var(--tone-info-line)]'
                }`}
              >
                <NuqtaIcon name={pacingIconName(intel.pacingStatus)} className="w-3 h-3 inline-block me-1" />
                {isAr ? intel.pacingLabelAr : intel.pacingLabelEn}
              </span>

              {g.deadline && (
                <span className="text-xs text-muted font-mono">
                  {isAr ? 'الموعد:' : 'Due:'} {g.deadline}{' '}
                  {intel.daysRemaining !== null && (
                    <span className={intel.daysRemaining < 0 ? 'text-[var(--tone-danger)] font-bold' : 'text-accent'}>
                      ({intel.daysRemaining >= 0 ? `${intel.daysRemaining}d left` : `${Math.abs(intel.daysRemaining)}d overdue`})
                    </span>
                  )}
                </span>
              )}
            </div>
            {g.description && <p className="text-xs text-muted max-w-2xl">{g.description}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onEditGoal(g)}
              className="btn subtle small text-xs border-[var(--border-default)] text-[var(--text-primary)] hover:bg-[var(--surface-faint)]"
            >
              <NuqtaIcon name="edit" className="w-3.5 h-3.5" />
              <span>{isAr ? 'تعديل الهدف' : 'Edit Goal'}</span>
            </button>

            {g.status === 'archived' ? (
              <button
                type="button"
                onClick={() => {
                  restoreGoal(g.id);
                  onClose();
                }}
                className="btn subtle small text-xs border-[var(--tone-info-line)] text-[var(--tone-info)] hover:bg-[var(--tone-info-wash)]"
                title={isAr ? 'استعادة الهدف إلى الأهداف النشطة' : 'Restore Goal'}
              >
                <NuqtaIcon name="restore" className="w-3.5 h-3.5" />
                <span>{isAr ? 'استعادة' : 'Restore'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  archiveGoal(g.id);
                  onClose();
                }}
                className="btn subtle small text-xs border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--surface-faint)]"
                title={isAr ? 'أرشفة الهدف (مع حفظ كامل نتائجه ومساهماته التاريخية)' : 'Archive Goal'}
              >
                <NuqtaIcon name="archive" className="w-3.5 h-3.5" />
                <span>{isAr ? 'أرشفة' : 'Archive'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Overall progress + mode */}
        <section className="rounded-[var(--r-lg)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                {isAr ? 'التقدم الكلي' : 'Overall Progress'}
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] text-[var(--brand-strong)] font-semibold">
                {isAr ? MODE_LABELS[mode].ar : MODE_LABELS[mode].en}
              </span>
              {overlaps > 0 && (
                <span className="text-[10px] px-2 py-0.5 rounded-full border border-[var(--tone-warning-line)] bg-[var(--tone-warning-wash)] text-[var(--tone-warning)] font-semibold">
                  {isAr
                    ? `${overlaps} مصدر متداخل لم يُحتسب مرتين`
                    : `${overlaps} overlapping ${overlaps === 1 ? 'source' : 'sources'} not double-counted`}
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono text-accent" aria-live="polite">
                {showOverall ? `${intel.overallProgressPercent}%` : '—'}
              </span>
              <span className="text-[11px] text-muted">{intel.progressCalculationMethod}</span>
            </div>
          </div>

          {showOverall ? (
            <ProgressBar value={intel.overallProgressPercent} />
          ) : (
            <div
              role="status"
              className="rounded-[var(--r-md)] border border-dashed border-[var(--border-default)] bg-[var(--surface-raised)] p-3 flex items-start gap-2.5"
            >
              <NuqtaIcon name="target" className="w-4 h-4 text-accent mt-0.5 shrink-0" />
              <div className="space-y-0.5">
                <p className="text-[var(--fs-xs)] font-semibold text-[var(--text-primary)]">
                  {isAr ? 'لا توجد خطة أو أدلة قابلة للقياس بعد' : 'No measurable plan or evidence yet'}
                </p>
                <p className="text-[var(--fs-micro)] text-[var(--text-secondary)] leading-relaxed">
                  {isAr
                    ? 'أضف نتائج رئيسية أو مراحل، أو اربط عملاً حقيقياً، أو سجّل تقدماً يدوياً. لن نعرض 0% كأن العمل قد بدأ قبل وجود ما يُقاس.'
                    : 'Add Key Results or milestones, link real work, or enter manual progress. 0% is not shown as if work had started before anything is measurable.'}
                </p>
              </div>
            </div>
          )}

          {/* Mode controls */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={isAr ? 'نمط حساب التقدم' : 'Progress mode'}>
            {(['auto', 'manual', 'hybrid'] as GoalProgressMode[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setGoalProgressMode(g.id, m)}
                className={`px-2.5 py-1 rounded-[var(--r-sm)] text-[var(--fs-micro)] font-semibold border transition-colors ${
                  mode === m
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-strong)] border-[var(--brand-soft-border)]'
                    : 'bg-[var(--surface-raised)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isAr ? MODE_LABELS[m].ar : MODE_LABELS[m].en}
              </button>
            ))}
            <span className="text-[var(--fs-micro)] text-[var(--text-tertiary)]">
              {mode === 'auto'
                ? isAr
                  ? 'يُحسب من البيانات الفعلية فقط.'
                  : 'Derived from real records only.'
                : mode === 'manual'
                  ? isAr
                    ? 'تُستخدم نسبتك اليدوية فقط؛ لا تُستبدل بالقيم التلقائية.'
                    : 'Uses only your manual percentage; automatic estimates never overwrite it.'
                  : isAr
                    ? 'يمزج نسبتك اليدوية مع التقدم التلقائي وفق الحصة أدناه.'
                    : 'Blends your manual percentage with automatic progress using the share below.'}
            </span>
          </div>

          {(mode === 'manual' || mode === 'hybrid') && (
            <div className="flex flex-wrap items-end gap-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3">
              <label className="space-y-1">
                <span className="block text-[var(--fs-micro)] font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'التقدم اليدوي (%)' : 'Manual progress (%)'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  inputMode="decimal"
                  value={manualDraft}
                  onChange={(e) => setManualDraft(e.target.value)}
                  onBlur={commitManual}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitManual();
                    }
                  }}
                  placeholder={isAr ? 'غير محدد' : 'Not set'}
                  aria-label={isAr ? 'نسبة التقدم اليدوي' : 'Manual progress percentage'}
                  className="input h-8 w-24 text-xs font-mono"
                />
              </label>
              {mode === 'hybrid' && (
                <label className="space-y-1">
                  <span className="block text-[var(--fs-micro)] font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'حصة اليدوي من النسبة (%)' : 'Manual share (%)'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    inputMode="decimal"
                    value={manualWeightDraft}
                    onChange={(e) => setManualWeightDraft(e.target.value)}
                    onBlur={commitManualWeight}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitManualWeight();
                      }
                    }}
                    aria-label={isAr ? 'حصة التقدم اليدوي' : 'Manual progress share'}
                    className="input h-8 w-24 text-xs font-mono"
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => {
                  commitManual();
                  if (mode === 'hybrid') commitManualWeight();
                }}
                className="btn subtle small text-xs"
              >
                {isAr ? 'حفظ' : 'Save'}
              </button>
              {g.manualProgressPercent !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    setManualDraft('');
                    setGoalManualProgress(g.id, null);
                  }}
                  className="btn subtle small text-xs text-[var(--text-muted)]"
                >
                  {isAr ? 'مسح اليدوي' : 'Clear manual'}
                </button>
              )}
              {mode === 'manual' && intel.manualProgressPercent === null && (
                <p className="text-[var(--fs-micro)] text-[var(--tone-warning)] basis-full">
                  {isAr
                    ? 'النمط اليدوي لا يعرض تقدماً حتى تُدخل نسبة يدوية.'
                    : 'Manual mode shows no progress until you enter a manual percentage.'}
                </p>
              )}
              {mode === 'hybrid' && (
                <div className="basis-full text-[var(--fs-micro)] text-[var(--text-tertiary)] space-y-0.5">
                  <p>
                    {isAr ? 'التركيب:' : 'Blend:'}{' '}
                    {intel.manualProgressPercent !== null && intel.autoProgressPercent !== null
                      ? `${Math.round((intel.manualWeight ?? 0.5) * 100)}% × ${intel.manualProgressPercent}% + ${Math.round((1 - (intel.manualWeight ?? 0.5)) * 100)}% × ${intel.autoProgressPercent}% = ${intel.overallProgressPercent}%`
                      : intel.manualProgressPercent !== null
                        ? isAr
                          ? 'لا يوجد تقدم تلقائي متاح، لذا تُستخدم النسبة اليدوية.'
                          : 'No automatic progress is available yet, so the manual value is used alone.'
                        : intel.autoProgressPercent !== null
                          ? isAr
                            ? 'لا توجد نسبة يدوية، لذا يُستخدم التقدم التلقائي.'
                            : 'No manual value is set, so automatic progress is used alone.'
                          : isAr
                            ? 'لا يوجد تقدم يدوي أو تلقائي بعد.'
                            : 'Neither manual nor automatic progress exists yet.'}
                  </p>
                </div>
              )}
              {modeError && (
                <p className="basis-full text-[var(--fs-micro)] text-[var(--tone-danger)]" role="alert">
                  {modeError}
                </p>
              )}
            </div>
          )}

          {/* Channels breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(['outcome', 'execution', 'consistency'] as const).map((channel) => {
              const data = intel.channels[channel];
              const labels: Record<typeof channel, { en: string; ar: string; icon: IconName }> = {
                outcome: { en: 'Measurable Outcome', ar: 'النتيجة القابلة للقياس', icon: 'target' },
                execution: { en: 'Execution', ar: 'التنفيذ', icon: 'check-square' },
                consistency: { en: 'Recurrence / Consistency', ar: 'الانتظام والاستمرارية', icon: 'repeat' }
              };
              const label = labels[channel];
              return (
                <div
                  key={channel}
                  className="rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                      <NuqtaIcon name={label.icon} className="w-3.5 h-3.5" />
                      {isAr ? label.ar : label.en}
                    </span>
                    <span className="font-mono text-sm font-bold text-[var(--text-primary)]">
                      {data ? `${data.percent}%` : '—'}
                    </span>
                  </div>
                  <ProgressBar value={data?.percent ?? 0} />
                  <p className="text-[10px] text-[var(--text-tertiary)] font-mono">
                    {data
                      ? isAr
                        ? `${data.itemIds.length} مصدر · وزن القناة ${data.weight}× (متوسط متساوٍ للقنوات)`
                        : `${data.itemIds.length} ${data.itemIds.length === 1 ? 'source' : 'sources'} · channel weight ${data.weight}× (equal across channels)`
                      : isAr
                        ? 'لا توجد مصادر في هذه القناة'
                        : 'No sources in this channel'}
                  </p>
                </div>
              );
            })}
          </div>

          <p className="text-[var(--fs-micro)] text-[var(--text-tertiary)] leading-relaxed">
            {channelSummary}
            {intel.autoProgressPercent !== null && (
              <>
                {' '}
                {isAr
                  ? `التقدم التلقائي الخام: ${intel.autoProgressPercent}%.`
                  : `Raw automatic progress: ${intel.autoProgressPercent}%.`}
              </>
            )}
          </p>
        </section>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label={isAr ? 'أقسام تفاصيل الهدف' : 'Goal details sections'}
          className="flex flex-wrap border-b border-[var(--border-subtle)] -mx-1"
        >
          {(
            [
              { id: 'links', label: isAr ? `العمل المرتبط (${intel.items.length})` : `Linked Work (${intel.items.length})` },
              { id: 'krs', label: isAr ? `النتائج الرئيسية (${intel.evaluatedKrs.length})` : `Key Results (${intel.evaluatedKrs.length})` },
              { id: 'milestones', label: isAr ? `المراحل الزمنية (${intel.milestonesTotal})` : `Milestones (${intel.milestonesTotal})` },
              {
                id: 'timeline',
                label: isAr
                  ? `السجل والخط الزمني (${historical.length + intel.contributions.length})`
                  : `History & Timeline (${historical.length + intel.contributions.length})`
              }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`py-2.5 px-3.5 border-b-2 font-medium text-xs transition-colors ${
                activeTab === tab.id
                  ? 'border-accent text-accent font-bold'
                  : 'border-transparent text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div role="tabpanel" className="space-y-5">
          {/* TAB: LINKED WORK & ACTIVITIES */}
          {activeTab === 'links' && (
            <div className="space-y-5">
              <div className="p-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--fs-xs)] text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'إلغاء الربط يزيل الصلة الإحصائية فقط ولا يحذف المهمة أو العادة أو الدورة أو المشروع. يمكن ربط نفس العنصر بعدة أهداف، ولكل هدف وزنه ونمطه ونطاقه.'
                  : 'Unlinking removes only the statistical link and never deletes the task, habit, course, or project. The same item can link to several goals, each with its own weight, mode, and scope.'}
              </div>

              {/* Link existing work / create new linked work */}
              <section className="rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3.5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[var(--fs-sm)] font-bold text-[var(--text-primary)]">
                      {isAr ? 'ربط عمل حقيقي بهذا الهدف' : 'Link real work to this goal'}
                    </h3>
                    <p className="text-[var(--fs-micro)] text-[var(--text-tertiary)]">
                      {isAr
                        ? 'الروابط الجديدة تشمل التقدم السابق افتراضياً؛ يمكن تغيير ذلك من إعدادات كل رابط.'
                        : 'New links count prior progress by default; change that per link in its settings.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsCreatingTask((v) => !v)}
                      className="btn subtle small text-xs"
                      aria-expanded={isCreatingTask}
                    >
                      + {isAr ? 'مهمة جديدة' : 'New task'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreatingHabit((v) => !v)}
                      className="btn subtle small text-xs"
                      aria-expanded={isCreatingHabit}
                    >
                      + {isAr ? 'عادة جديدة' : 'New habit'}
                    </button>
                  </div>
                </div>

                {isCreatingTask && (
                  <form onSubmit={handleCreateLinkedTask} className="p-3 rounded-[var(--r-md)] bg-[var(--surface-deep)] border border-[var(--border-default)] space-y-2">
                    <input
                      className="input text-xs"
                      value={quickTaskTitle}
                      onChange={(e) => setQuickTaskTitle(e.target.value)}
                      placeholder={isAr ? 'عنوان المهمة الجديدة...' : 'New task title...'}
                      aria-label={isAr ? 'عنوان المهمة الجديدة' : 'New task title'}
                      required
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <NuqtaSelect
                          value={quickTaskPriority}
                          onChange={(e) => setQuickTaskPriority(Number(e.target.value) as 1 | 2 | 3 | 4)}
                          className="text-xs"
                          ariaLabel={isAr ? 'أولوية المهمة' : 'Task priority'}
                        >
                          <option value={1}>{isAr ? 'Q1 - عاجل ومهم' : 'Q1 - Urgent & Important'}</option>
                          <option value={2}>{isAr ? 'Q2 - مهم' : 'Q2 - Important'}</option>
                          <option value={3}>{isAr ? 'Q3 - عاجل' : 'Q3 - Urgent'}</option>
                          <option value={4}>{isAr ? 'Q4 - عادي' : 'Q4 - Normal'}</option>
                        </NuqtaSelect>
                        <NuqtaDatePicker
                          className="text-xs"
                          value={quickTaskDate}
                          isAr={isAr}
                          onChange={(e) => setQuickTaskDate(e.target.value)}
                          ariaLabel={isAr ? 'تاريخ المهمة' : 'Task date'}
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button type="button" className="btn subtle small text-xs" onClick={() => setIsCreatingTask(false)}>
                          {isAr ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button type="submit" className="btn primary small text-xs">
                          {isAr ? 'إضافة وربط' : 'Add & link'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {isCreatingHabit && (
                  <form onSubmit={handleCreateLinkedHabit} className="p-3 rounded-[var(--r-md)] bg-[var(--surface-deep)] border border-[var(--border-default)] space-y-2">
                    <input
                      className="input text-xs"
                      value={quickHabitName}
                      onChange={(e) => setQuickHabitName(e.target.value)}
                      placeholder={isAr ? 'اسم العادة الجديدة...' : 'New habit name...'}
                      aria-label={isAr ? 'اسم العادة الجديدة' : 'New habit name'}
                      required
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <NuqtaSelect
                          value={quickHabitType}
                          onChange={(e) => setQuickHabitType(e.target.value as SpecializedHabitType)}
                          className="text-xs"
                          ariaLabel={isAr ? 'نوع العادة' : 'Habit type'}
                        >
                          <option value="standard">{isAr ? 'عادة قياسية' : 'Standard habit'}</option>
                          <option value="reading">{isAr ? 'قراءة' : 'Reading'}</option>
                          <option value="workout">{isAr ? 'تمارين' : 'Workout'}</option>
                          <option value="drawing">{isAr ? 'رسم' : 'Drawing'}</option>
                          <option value="quran">{isAr ? 'قرآن' : 'Quran'}</option>
                        </NuqtaSelect>
                        <input
                          className="input text-xs w-40"
                          value={quickHabitAnchor}
                          onChange={(e) => setQuickHabitAnchor(e.target.value)}
                          placeholder={isAr ? 'المحفز (اختياري)' : 'Cue (optional)'}
                          aria-label={isAr ? 'محفز العادة' : 'Habit cue'}
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button type="button" className="btn subtle small text-xs" onClick={() => setIsCreatingHabit(false)}>
                          {isAr ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button type="submit" className="btn primary small text-xs">
                          {isAr ? 'إضافة وربط' : 'Add & link'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {linkCandidates.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <NuqtaSelect
                      value={pendingLink}
                      onChange={(e) => setPendingLink(e.target.value)}
                      className="text-xs flex-1 min-w-[200px]"
                      ariaLabel={isAr ? 'اختر عنصراً لربطه' : 'Choose an item to link'}
                    >
                      <option value="">{isAr ? '-- اختر عنصراً موجوداً لربطه --' : '-- Choose an existing item to link --'}</option>
                      {linkCandidates.map((c) => (
                        <option key={`${c.entityType}:${c.entityId}`} value={`${c.entityType}:${c.entityId}`}>
                          {c.label}
                        </option>
                      ))}
                    </NuqtaSelect>
                    <button
                      type="button"
                      disabled={!pendingLink}
                      onClick={handleLinkExisting}
                      className="btn primary small text-xs disabled:opacity-50"
                    >
                      + {isAr ? 'ربط' : 'Link'}
                    </button>
                  </div>
                )}

                <div role="status" aria-live="polite" className="min-h-[18px]">
                  {linkFeedback && (
                    <p className="text-[var(--fs-xs)] text-[var(--tone-success)] inline-flex items-start gap-1.5">
                      <NuqtaIcon name="check" className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{linkFeedback}</span>
                    </p>
                  )}
                </div>
              </section>

              {intel.items.length === 0 ? (
                <div className="p-8 text-center rounded-[var(--r-lg)] border border-dashed border-[var(--border-default)] bg-[var(--surface-inset)] space-y-2">
                  <NuqtaIcon name="target" className="w-6 h-6 mx-auto text-accent" />
                  <p className="text-[var(--text-primary)] font-semibold">
                    {isAr ? 'لا يوجد عمل مرتبط بهذا الهدف بعد' : 'No work linked to this goal yet'}
                  </p>
                  <p className="text-xs text-muted max-w-md mx-auto">
                    {isAr
                      ? 'اربط مهمة أو عادة أو دورة أو مشروعاً (أو مرحلة) من الأعلى، أو من زر الهدف بجانب العنصر نفسه. عندها فقط يبدأ التقدم التلقائي بالظهور.'
                      : 'Link a task, habit, course, project (or phase) above, or from the goal button beside the item itself. Only then does automatic progress begin to appear.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {groupedItems.map(({ type, items }) => {
                    const meta = GOAL_ENTITY_META[type];
                    const measured = items.filter((i) => i.progressPercent !== null);
                    const avg =
                      measured.length > 0
                        ? Math.round(measured.reduce((sum, i) => sum + (i.progressPercent ?? 0), 0) / measured.length)
                        : null;
                    const countedCount = items.filter((i) => i.counted).length;
                    return (
                      <section key={type} className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="font-bold text-[var(--text-primary)] text-sm flex items-center gap-2">
                            <NuqtaIcon name={meta.icon} className="w-4 h-4 text-accent" />
                            <span>{isAr ? meta.pluralAr : meta.pluralEn}</span>
                            <span className="text-xs text-muted font-mono">({items.length})</span>
                          </h4>
                          <span className="text-[10px] text-muted font-mono">
                            {isAr
                              ? `${countedCount} مساهم · متوسط ${avg !== null ? `${avg}%` : '—'}`
                              : `${countedCount} contributing · avg ${avg !== null ? `${avg}%` : '—'}`}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {items.map((item) => {
                            const expanded = expandedItemId === item.relationshipId;
                            const rel = relationshipFor(item);
                            const channelLabel =
                              item.channel === 'outcome'
                                ? isAr ? 'النتيجة' : 'outcome'
                                : item.channel === 'execution'
                                  ? isAr ? 'التنفيذ' : 'execution'
                                  : item.channel === 'consistency'
                                    ? isAr ? 'الانتظام' : 'consistency'
                                    : isAr ? 'بلا قناة' : 'no channel';
                            return (
                              <article
                                key={item.relationshipId}
                                className="rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 space-y-2"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    <span className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--surface-chip)] text-accent grid place-items-center shrink-0 border border-[var(--border-default)]">
                                      <NuqtaIcon name={item.icon} className="w-3.5 h-3.5" />
                                    </span>
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[var(--fs-sm)] font-semibold text-[var(--text-primary)] break-words">
                                          {item.title}
                                        </span>
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${itemStatusTone(item.status)}`}>
                                          {isAr ? item.statusLabelAr : item.statusLabelEn}
                                        </span>
                                        {!item.included && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-default)] text-[var(--text-secondary)]">
                                            {isAr ? 'مستبعد' : 'Excluded'}
                                          </span>
                                        )}
                                        {item.contributionMode === 'informational' && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--tone-info-line)] bg-[var(--tone-info-wash)] text-[var(--tone-info)]">
                                            {isAr ? 'معلوماتي' : 'Informational'}
                                          </span>
                                        )}
                                        {item.overlap && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--tone-warning-line)] bg-[var(--tone-warning-wash)] text-[var(--tone-warning)]">
                                            {isAr ? 'متداخل — لم يُحتسب مرتين' : 'Overlap — not double-counted'}
                                          </span>
                                        )}
                                        {!item.includePriorProgress && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-default)] text-[var(--text-secondary)]">
                                            {isAr ? 'بعد الربط فقط' : 'After linking only'}
                                          </span>
                                        )}
                                        {item.scope?.note && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-tertiary)]">
                                            {item.scope.note}
                                          </span>
                                        )}
                                        {(item.scope?.startDate || item.scope?.endDate) && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-tertiary)] font-mono">
                                            {item.scope.startDate ?? '…'} → {item.scope.endDate ?? '…'}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[var(--fs-micro)] text-[var(--text-secondary)] leading-relaxed">
                                        {isAr ? item.explanationAr : item.explanationEn}
                                      </p>
                                    </div>
                                  </div>

                                  <div className="text-end shrink-0 space-y-0.5">
                                    <span className="block text-sm font-bold font-mono text-[var(--text-primary)]">
                                      {item.progressPercent !== null ? `${item.progressPercent}%` : '—'}
                                    </span>
                                    <span className="block text-[10px] text-[var(--text-tertiary)] font-mono">
                                      {item.counted
                                        ? isAr
                                          ? `مساهمة ${item.weightedPoints} نقطة · ${Math.round(item.channelShare * 100)}% من قناة ${channelLabel}`
                                          : `${item.weightedPoints} pts · ${Math.round(item.channelShare * 100)}% of ${channelLabel}`
                                        : isAr
                                          ? 'غير محتسب'
                                          : 'Not counted'}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-tertiary)] font-mono">
                                  <span>
                                    {isAr
                                      ? `الوزن: ${item.baseWeight} أساسي × ${item.weight} مضبوط = ${item.effectiveWeight}`
                                      : `Weight: base ${item.baseWeight} × configured ${item.weight} = ${item.effectiveWeight}`}
                                  </span>
                                  <span className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      className="btn subtle small text-[10px]"
                                      onClick={() => setExpandedItemId(expanded ? null : item.relationshipId)}
                                      aria-expanded={expanded}
                                    >
                                      <NuqtaIcon name="settings" className="w-3 h-3" />
                                      {expanded ? (isAr ? 'إخفاء الإعدادات' : 'Hide settings') : isAr ? 'ضبط الربط' : 'Configure link'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn subtle small text-[10px] text-[var(--tone-danger)]"
                                      onClick={() => handleUnlinkItem(item)}
                                    >
                                      <NuqtaIcon name="close" className="w-3 h-3" />
                                      {isAr ? 'إلغاء الربط' : 'Unlink'}
                                    </button>
                                  </span>
                                </div>

                                {expanded && (
                                  <RelationshipConfigPanel
                                    goal={g}
                                    relationship={rel}
                                    isAr={isAr}
                                    onSaved={(message) => setLinkFeedback(isAr ? `تم الحفظ — ${message}` : `Saved — ${message}`)}
                                  />
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: KEY RESULTS */}
          {activeTab === 'krs' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-[var(--text-primary)] text-base">
                    {isAr ? 'النتائج الرئيسية ومصادر البيانات الحية' : 'Key Results & Live Data Sources'}
                  </h3>
                  <p className="text-xs text-muted">
                    {isAr
                      ? 'تُحسب النتائج المؤتمتة مباشرة من سجلات المهام والعادات والكتب والتمارين والرسم، دون تقديرات عشوائية.'
                      : 'Automated Key Results calculate directly from real domain activities without manual estimates.'}
                  </p>
                </div>
                <button type="button" onClick={() => setIsAddingKr(!isAddingKr)} className="btn primary small">
                  {isAddingKr ? (isAr ? 'إلغاء' : 'Cancel') : `+ ${isAr ? 'نتيجة رئيسية جديدة' : 'Add Key Result'}`}
                </button>
              </div>

              {isAddingKr && (
                <form onSubmit={handleCreateKr} className="p-4 rounded-xl border border-accent/40 bg-[var(--surface-inset)] space-y-4 shadow-lg">
                  <h4 className="font-bold text-[var(--text-primary)] text-sm">
                    {isAr ? 'تعريف نتيجة رئيسية قابلة للقياس' : 'Define Measurable Key Result'}
                  </h4>

                  <div className="field">
                    <label className="text-xs text-muted mb-1 block" htmlFor="goal-kr-title">
                      {isAr ? 'عنوان النتيجة الرئيسية' : 'Key Result Metric Title'} *
                    </label>
                    <input
                      id="goal-kr-title"
                      type="text"
                      value={krTitle}
                      onChange={(e) => setKrTitle(e.target.value)}
                      className="input w-full text-xs font-semibold"
                      placeholder={isAr ? 'مثال: إتمام 15 مهمة برمجية، قراءة 300 صفحة، 400 تكرار تمرين' : 'e.g. Read 300 pages, log 400 reps'}
                      required
                      autoFocus
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="field">
                      <label className="text-xs text-muted mb-1 block">{isAr ? 'مصدر البيانات وطريقة الاحتساب' : 'Data Source Engine'}</label>
                      <NuqtaSelect
                        value={krSource}
                        onChange={(e) => handleSourceChange(e.target.value as KeyResultDataSource)}
                        className="text-xs"
                        ariaLabel={isAr ? 'مصدر البيانات' : 'Data source'}
                      >
                        <option value="tasks_completed">{isAr ? 'عدد المهام المكتملة المرتبطة' : 'Tasks: Completed Count'}</option>
                        <option value="habit_consistency">{isAr ? 'معدل التزام العادات المرتبطة (%)' : 'Habits: Cadence Rate (%)'}</option>
                        <option value="reading_books_completed">{isAr ? 'عدد الكتب المكتملة (مكتبة القراءة)' : 'Reading: Finished Books'}</option>
                        <option value="reading_pages_read">{isAr ? 'مجموع الصفحات المقروءة' : 'Reading: Pages Read'}</option>
                        <option value="reading_hours">{isAr ? 'ساعات جلسات القراءة' : 'Reading: Hours Logged'}</option>
                        <option value="workout_sessions_count">{isAr ? 'عدد حصص تمارين اللياقة' : 'Workout: Sessions Count'}</option>
                        <option value="workout_total_reps">{isAr ? 'مجموع تكرارات التمارين' : 'Workout: Total Reps'}</option>
                        <option value="workout_total_minutes">{isAr ? 'مدة التمارين الرياضية (دقائق)' : 'Workout: Total Minutes'}</option>
                        <option value="drawing_projects_completed">{isAr ? 'مشاريع الرسم المكتملة' : 'Drawing: Finished Projects'}</option>
                        <option value="drawing_flow_hours">{isAr ? 'ساعات التدفق في المرسم' : 'Drawing: Flow Hours'}</option>
                        <option value="drawing_artworks_count">{isAr ? 'عدد الأعمال والسكتشات' : 'Drawing: Artworks Count'}</option>
                        <option value="quran_ayahs_memorized">{isAr ? 'مجموع الآيات المحفوظة فعلياً' : 'Quran: Ayahs Memorized'}</option>
                        <option value="quran_surahs_completed">{isAr ? 'عدد السور المحفوظة بالكامل' : 'Quran: Surahs Completed'}</option>
                        <option value="quran_revision_sessions">{isAr ? 'عدد جلسات المراجعة والتسميع' : 'Quran: Revision Sessions'}</option>
                        <option value="quran_total_minutes">{isAr ? 'إجمالي دقائق الحفظ والمراجعة' : 'Quran: Total Minutes'}</option>
                        <option value="manual">{isAr ? 'نتيجة يدوية (تحديث مباشر)' : 'Manual Entry'}</option>
                      </NuqtaSelect>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="field">
                        <label className="text-xs text-muted mb-1 block">{isAr ? 'البداية' : 'Start'}</label>
                        <input
                          type="number"
                          value={krStart}
                          onChange={(e) => setKrStart(Number(e.target.value))}
                          className="input w-full text-xs font-mono"
                        />
                      </div>
                      <div className="field">
                        <label className="text-xs text-muted mb-1 block">{isAr ? 'الهدف' : 'Target'} *</label>
                        <input
                          type="number"
                          value={krTarget}
                          onChange={(e) => setKrTarget(Number(e.target.value))}
                          className="input w-full text-xs font-mono font-bold text-accent"
                          required
                        />
                      </div>
                      <div className="field">
                        <label className="text-xs text-muted mb-1 block">{isAr ? 'الوحدة' : 'Unit'}</label>
                        <input
                          type="text"
                          value={krUnit}
                          onChange={(e) => setKrUnit(e.target.value)}
                          className="input w-full text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button type="button" onClick={() => setIsAddingKr(false)} className="btn subtle small">
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button type="submit" className="btn primary small">
                      {isAr ? 'إضافة النتيجة' : 'Save Key Result'}
                    </button>
                  </div>
                </form>
              )}

              {intel.evaluatedKrs.length === 0 ? (
                <div className="p-8 text-center panel border border-[var(--border-subtle)] bg-[var(--surface-deep)] rounded-xl space-y-2">
                  <NuqtaIcon name="target" className="w-6 h-6 mx-auto" />
                  <p className="text-[var(--text-primary)] font-semibold">{isAr ? 'لم يتم تعريف نتائج رئيسية بعد' : 'No Key Results defined'}</p>
                  <p className="text-xs text-muted">{isAr ? 'أضف مؤشرات واضحة مستمدة من المهام أو القراءة أو التمارين لقياس تقدمك.' : 'Add measurable metrics to anchor execution.'}</p>
                  <button type="button" onClick={() => setIsAddingKr(true)} className="btn primary small mt-2">
                    + {isAr ? 'إضافة أول نتيجة' : 'Add First Key Result'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {intel.evaluatedKrs.map((kr) => {
                    const sourceInfo = dataSourceLabels[kr.dataSource || 'manual'] || dataSourceLabels.manual;
                    const isManual = !kr.dataSource || kr.dataSource === 'manual';
                    return (
                      <div
                        key={kr.id}
                        className="panel p-4 border border-[var(--border-subtle)] bg-[var(--surface-raised)] rounded-xl space-y-3 hover:border-[var(--border-strong)] transition-all"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[var(--surface-chip)] text-accent border border-[var(--border-default)] flex items-center gap-1 font-semibold">
                                <NuqtaIcon name={sourceInfo.icon} className="w-3 h-3" />
                                <span>{isAr ? sourceInfo.ar : sourceInfo.en}</span>
                              </span>
                              <h4 className="font-bold text-[var(--text-primary)] text-sm">{kr.title}</h4>
                            </div>
                            <span className="text-[11px] text-muted block">{kr.dataExplanation}</span>
                          </div>

                          <div className="flex items-center gap-3 self-end sm:self-center">
                            <div className="text-end font-mono">
                              <span className="text-sm font-bold text-[var(--text-primary)]">
                                {kr.evaluatedCurrentValue}{' '}
                                <span className="text-xs text-muted font-normal">
                                  / {kr.targetValue} {kr.unit}
                                </span>
                              </span>
                              <span className="block text-xs text-accent font-bold">{kr.progressPercent}%</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => deleteKeyResult(g.id, kr.id)}
                              className="text-muted hover:text-[var(--tone-danger)] text-xs p-1"
                              title={isAr ? 'حذف النتيجة' : 'Delete'}
                              aria-label={isAr ? 'حذف النتيجة' : 'Delete key result'}
                            >
                              <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="w-full bg-[var(--surface-chip)] rounded-full h-2 overflow-hidden border border-[var(--border-default)]">
                          <div
                            className="bg-accent h-full rounded-full transition-all duration-300"
                            style={{ width: `${kr.progressPercent}%` }}
                          />
                        </div>

                        {isManual && (
                          <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-3">
                            <span className="text-[11px] text-muted">{isAr ? 'تحديث القيمة يدوياً:' : 'Update Value:'}</span>
                            <input
                              type="number"
                              min="0"
                              max={kr.targetValue * 2}
                              value={manualKrUpdates[kr.id] ?? kr.currentValue}
                              onChange={(e) => setManualKrUpdates({ ...manualKrUpdates, [kr.id]: Number(e.target.value) })}
                              className="input w-24 text-xs font-mono font-bold py-1"
                              aria-label={isAr ? 'قيمة النتيجة اليدوية' : 'Manual key result value'}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const val = manualKrUpdates[kr.id] ?? kr.currentValue;
                                updateKeyResult(g.id, kr.id, val);
                              }}
                              className="btn subtle small text-xs py-1 text-accent border-accent/40"
                            >
                              {isAr ? 'حفظ' : 'Update'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: MILESTONES */}
          {activeTab === 'milestones' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-[var(--text-primary)] text-base">
                    {isAr ? 'المراحل الزمنية المحورية (Milestones)' : 'Strategic Goal Milestones'}
                  </h3>
                  <p className="text-xs text-muted">
                    {isAr ? 'محطات وسيطة تعينك على قياس المسار خطوة بخطوة حتى بلوغ الوجهة الكبرى.' : 'Intermediate checkpoints ensuring steady execution toward the finish line.'}
                  </p>
                </div>
                <button type="button" onClick={() => setIsAddingMs(!isAddingMs)} className="btn primary small">
                  {isAddingMs ? (isAr ? 'إلغاء' : 'Cancel') : `+ ${isAr ? 'مرحلة جديدة' : 'Add Milestone'}`}
                </button>
              </div>

              {isAddingMs && (
                <form onSubmit={handleCreateMilestone} className="p-4 rounded-xl border border-accent/40 bg-[var(--surface-inset)] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2 field">
                      <label className="text-xs text-muted mb-1 block" htmlFor="goal-ms-title">{isAr ? 'عنوان المرحلة' : 'Milestone Title'} *</label>
                      <input
                        id="goal-ms-title"
                        type="text"
                        value={msTitle}
                        onChange={(e) => setMsTitle(e.target.value)}
                        className="input w-full text-xs font-semibold"
                        placeholder={isAr ? 'مثال: إتمام المسودة الأولية، إنهاء 5 كتب' : 'e.g. Complete alpha version'}
                        required
                        autoFocus
                      />
                    </div>
                    <div className="field">
                      <label className="text-xs text-muted mb-1 block">{isAr ? 'الموعد المستهدف' : 'Target Date'}</label>
                      <NuqtaDatePicker
                        className="text-xs"
                        value={msTargetDate}
                        isAr={isAr}
                        clearable
                        onChange={(e) => setMsTargetDate(e.target.value)}
                        ariaLabel={isAr ? 'الموعد المستهدف للمرحلة' : 'Milestone target date'}
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button type="button" onClick={() => setIsAddingMs(false)} className="btn subtle small">
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button type="submit" className="btn primary small">
                      {isAr ? 'حفظ المرحلة' : 'Save Milestone'}
                    </button>
                  </div>
                </form>
              )}

              {intel.milestonesTotal === 0 ? (
                <div className="p-8 text-center panel border border-[var(--border-subtle)] bg-[var(--surface-deep)] rounded-xl space-y-2">
                  <NuqtaIcon name="flag" className="w-6 h-6 mx-auto" />
                  <p className="text-[var(--text-primary)] font-semibold">{isAr ? 'لا توجد مراحل محددة بعد' : 'No milestones defined'}</p>
                  <p className="text-xs text-muted">{isAr ? 'قسّم هدفك إلى 3-5 مراحل رئيسية لضمان الاستمرارية.' : 'Break down your goal into actionable checkpoints.'}</p>
                  <button type="button" onClick={() => setIsAddingMs(true)} className="btn primary small mt-2">
                    + {isAr ? 'إضافة أول مرحلة' : 'Add First Milestone'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {(g.milestones ?? []).map((ms) => (
                    <div
                      key={ms.id}
                      className={`panel p-3.5 border rounded-xl flex items-center justify-between transition-all ${
                        ms.isCompleted
                          ? 'border-[var(--tone-success-line)] bg-[var(--tone-success-wash)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-raised)]'
                      }`}
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <SpringCheck
                          checked={ms.isCompleted}
                          onChange={() => toggleGoalMilestone(g.id, ms.id)}
                          size="sm"
                          label={<span className="text-sm font-semibold text-[var(--text-primary)]">{ms.title}</span>}
                          doneOpacity={0.6}
                          ariaLabel={
                            ms.isCompleted
                              ? isAr
                                ? 'إلغاء إنجاز المعلم'
                                : 'Reopen milestone'
                              : isAr
                                ? 'إنجاز المعلم'
                                : 'Complete milestone'
                          }
                        />
                        {ms.targetDate && (
                          <span className="text-[11px] text-muted font-mono ps-7">
                            {isAr ? 'مستهدف:' : 'Target:'} {ms.targetDate}
                            {ms.completedDate && ` · ${isAr ? 'اكتمل في' : 'Completed on'} ${ms.completedDate}`}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => deleteGoalMilestone(g.id, ms.id)}
                        className="text-muted hover:text-[var(--tone-danger)] text-xs px-2"
                        title={isAr ? 'حذف' : 'Delete'}
                        aria-label={isAr ? 'حذف المرحلة' : 'Delete milestone'}
                      >
                        <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB: HISTORY & TIMELINE */}
          {activeTab === 'timeline' && (
            <div className="space-y-5">
              {/* Schedule Pacing Comparison Card */}
              <div className="panel p-4 border border-[var(--border-subtle)] bg-[var(--surface-raised)] rounded-xl space-y-3">
                <h4 className="font-bold text-[var(--text-primary)] text-sm">
                  {isAr ? 'مقارنة وتيرة الإنجاز بالجدول الزمني (Timeline Pacing)' : 'Timeline & Execution Velocity'}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-[var(--surface-raised)] border border-[var(--border-default)]">
                    <span className="text-muted block text-[11px]">{isAr ? 'المدة الزمنية المنقضية' : 'Time Elapsed'}</span>
                    <strong className="text-lg font-mono text-[var(--text-primary)] font-bold block mt-1">
                      {intel.timeElapsedPercent !== null ? `${intel.timeElapsedPercent}%` : (isAr ? 'غير محدد' : 'N/A')}
                    </strong>
                    <span className="text-[10px] text-muted">{isAr ? 'من تاريخ البداية حتى الموعد' : 'start to deadline'}</span>
                  </div>

                  <div className="p-3 rounded-lg bg-[var(--surface-raised)] border border-[var(--border-default)]">
                    <span className="text-muted block text-[11px]">{isAr ? 'نسبة التقدم المحرز' : 'Actual Progress'}</span>
                    <strong className="text-lg font-mono text-accent font-bold block mt-1">
                      {showOverall ? `${intel.overallProgressPercent}%` : '—'}
                    </strong>
                    <span className="text-[10px] text-muted">
                      {isAr ? `النمط: ${MODE_LABELS[mode].ar}` : `Mode: ${MODE_LABELS[mode].en}`}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-[var(--surface-raised)] border border-[var(--border-default)]">
                    <span className="text-muted block text-[11px]">{isAr ? 'تقييم الوتيرة والإيقاع' : 'Pacing Status'}</span>
                    <strong className="text-sm font-semibold text-[var(--tone-success)] mt-1 inline-flex items-center gap-1.5">
                      <NuqtaIcon name={pacingIconName(intel.pacingStatus)} className="w-3.5 h-3.5" />
                      {isAr ? intel.pacingLabelAr : intel.pacingLabelEn}
                    </strong>
                    <span className="text-[10px] text-muted">
                      {intel.lastActivityDate
                        ? isAr
                          ? `آخر نشاط: ${intel.lastActivityDate}`
                          : `Last logged: ${intel.lastActivityDate}`
                        : isAr
                          ? 'لا يوجد نشاط مسجل'
                          : 'No recent activity'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Persisted goal history */}
              <div className="space-y-3">
                <div>
                  <h4 className="font-bold text-[var(--text-primary)] text-sm">
                    {isAr ? 'سجل تغييرات الهدف' : 'Goal history'}
                  </h4>
                  <p className="text-[11px] text-muted">
                    {isAr
                      ? 'تُسجَّل الأحداث عند حدوثها فقط: الربط، إلغاء الربط، تغييرات الإعدادات والنمط، إتمام المصادر أو إعادة فتحها، وإنجاز المراحل.'
                      : 'Events are recorded only as they happen: links, unlinks, config and mode changes, source completion or reopening, and milestone updates.'}
                  </p>
                </div>
                {historical.length === 0 ? (
                  <p className="text-xs text-muted italic rounded-[var(--r-md)] border border-dashed border-[var(--border-default)] bg-[var(--surface-inset)] p-3">
                    {isAr
                      ? 'لا توجد أحداث مسجلة بعد. لن تُختلق أحداث لسجلات قديمة.'
                      : 'No history events recorded yet. Events are never backfilled for old records.'}
                  </p>
                ) : (
                  <ol className="space-y-2">
                    {historical.slice(0, 20).map((event) => (
                      <li
                        key={event.id}
                        className="p-2.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-raised)] flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-[var(--r-sm)] bg-[var(--surface-chip)] text-accent grid place-items-center shrink-0 border border-[var(--border-default)]">
                            <NuqtaIcon
                              name={
                                event.type.startsWith('relationship_')
                                  ? 'target'
                                  : event.type.startsWith('key_result_')
                                    ? 'flag'
                                    : event.type.startsWith('milestone_')
                                      ? 'check-square'
                                      : event.type === 'progress_mode_changed' ||
                                          event.type.startsWith('manual_')
                                        ? 'settings'
                                        : event.type === 'source_reopened' || event.type === 'goal_reopened'
                                          ? 'restore'
                                          : 'check'
                              }
                              className="w-3 h-3"
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[var(--text-primary)] font-medium break-words">
                              {isAr ? event.summaryAr : event.summaryEn}
                            </p>
                            <span className="text-[10px] text-[var(--text-tertiary)] font-mono">
                              {event.type}
                            </span>
                          </div>
                        </div>
                        <time
                          className="text-[10px] font-mono text-muted shrink-0"
                          dateTime={event.timestamp}
                        >
                          {event.timestamp.slice(0, 16).replace('T', ' ')}
                        </time>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* Contribution Activity Log Feed */}
              <div className="space-y-3">
                <h4 className="font-bold text-[var(--text-primary)] text-sm">
                  {isAr ? 'سجل المساهمات والأنشطة الفعلية (Contribution Audit)' : 'Activity Contribution Audit Trail'}
                </h4>

                {intel.contributions.length === 0 ? (
                  <div className="p-8 text-center panel border border-[var(--border-subtle)] bg-[var(--surface-deep)] rounded-xl space-y-2">
                    <NuqtaIcon name="hourglass" className="w-6 h-6 mx-auto" />
                    <p className="text-[var(--text-primary)] font-semibold">{isAr ? 'لا توجد مساهمات مسجلة بعد' : 'No contribution records yet'}</p>
                    <p className="text-xs text-muted">
                      {isAr
                        ? 'عند إنجاز مهامك أو تسجيل جلسات قراءة أو تمارين أو رسم مرتبطة، ستظهر هنا تلقائياً في الخط الزمني.'
                        : 'Completed linked tasks, workouts, reading, or sketches will stream here automatically.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {intel.contributions.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-[var(--surface-chip)] text-accent flex items-center justify-center shrink-0 border border-[var(--border-default)]">
                            <NuqtaIcon name={item.icon} className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <h5 className="font-bold text-[var(--text-primary)] truncate text-xs">{item.title}</h5>
                            <span className="text-[11px] text-muted block">{item.contributionNote}</span>
                          </div>
                        </div>

                        <span className="text-[11px] font-mono text-muted shrink-0">{item.date}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
