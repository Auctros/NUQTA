import { localDateKey } from '../lib/dateKey';
import { dayOfWeek, elapsedWeekDayKeys, WEEK_DAY_ORDER, weekDayLabel, weekDayNarrow } from '../lib/week';
import { habitCompliance, isHabitDueOn } from '../lib/habitSchedule';
import React, { useState } from 'react';
import { HabitDeleteSnapshot, useNuqtaStore } from '../store/nuqtaStore';
import { Habit, RecurrenceRule, SpecializedHabitType } from '../types';
import { NuqtaIcon } from './NuqtaIcon';
import { EmptyState, FloatingField, LegacyModal, NuqtaSelect, PageHeader, SpringCheck, TabBar } from './ui';
import { ContextMenu } from './motion/ContextMenu';
import { buildBasicMenu } from './motion/entityMenus';
import { dialogs, feedback } from './ui/dialogController';
import { useCreateIntent } from './ui/CreateMenu';
import { ReadingAppModal } from './ReadingAppModal';
import { WorkoutAppModal } from './WorkoutAppModal';
import { GoalLinkControl, getEntityGoalLinks } from './GoalLinkControl';

/**
 * Habits that are recorded in a dedicated studio. `standard` (and the studio-less
 * `walking`) are plain check-offs; the rest open the surface that captures the detail.
 */
function studioTabFor(
  type: SpecializedHabitType | undefined
): 'quran' | 'reading' | 'workout' | 'drawing' | null {
  switch (type) {
    case 'quran':
    case 'reading':
    case 'workout':
    case 'drawing':
      return type;
    default:
      return null;
  }
}

/**
 * Map the habit frequency picker to a recurrence rule. `weekdays` means NUQTA's
 * working week (Sat..Thu, Friday off); `custom` becomes a weekly rule over the
 * chosen days. Daily habits keep the plain `frequency` path.
 */
function buildHabitRecurrence(
  frequency: 'daily' | 'weekdays' | 'custom',
  customDays: number[]
): RecurrenceRule | undefined {
  if (frequency === 'weekdays') return { freq: 'weekdays' };
  if (frequency === 'custom' && customDays.length > 0) return { freq: 'weekly', days: customDays };
  return undefined;
}

export const HabitsView: React.FC = () => {
  const {
    habits,
    toggleHabitToday,
    useStreakFreeze,
    createHabit,
    updateHabit,
    deleteHabit,
    undoDeleteHabit,
    profile,
    goals,
    archiveHabit,
    restoreHabit,
    setActiveNavTab
  } = useNuqtaStore();

  const isAr = profile.language === 'ar';

  /**
   * Deleting a habit is the one destructive action here that also edits other
   * records: the store prunes the habit's links out of every goal. So it asks
   * first, and the toast offers a real undo — `undoDeleteHabit` restores the
   * habit together with those pruned links, rather than only re-adding a row.
   */
  const confirmDeleteHabit = async (habit: Habit) => {
    const linked = goals.filter(
      (g) =>
        (g.linkedHabitIds ?? []).includes(habit.id) ||
        (g.linkedBookIds ?? []).some((id) => (habit.readingData?.books ?? []).some((b) => b.id === id))
    );
    const ok = await dialogs.confirm({
      title: isAr ? 'حذف العادة' : 'Delete habit',
      description:
        (isAr
          ? `سيُحذف «${habit.name}» ومعه سجلّه بالكامل.`
          : `“${habit.name}” and its whole history will be removed.`) +
        (linked.length > 0
          ? isAr
            ? `\n\nستُفصل أيضاً عن ${linked.length} هدف. يمكن التراجع فوراً بعد الحذف.`
            : `\n\nIt will also be unlinked from ${linked.length} goal${
                linked.length === 1 ? '' : 's'
              }. You can undo right after.`
          : ''),
      confirmLabel: isAr ? 'حذف' : 'Delete',
      cancelLabel: isAr ? 'إلغاء' : 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    const snapshot: HabitDeleteSnapshot = { habit, goals };
    deleteHabit(habit.id);

    feedback.success(isAr ? 'حُذفت العادة' : 'Habit deleted', {
      duration: 8000,
      action: {
        label: isAr ? 'تراجع' : 'Undo',
        onClick: () => {
          const restoredGoals = undoDeleteHabit(snapshot);
          feedback.success(
            restoredGoals > 0
              ? isAr
                ? `أُعيدت العادة و${restoredGoals} هدف`
                : `Habit restored with ${restoredGoals} goal link${restoredGoals === 1 ? '' : 's'}`
              : isAr
                ? 'أُعيدت العادة'
                : 'Habit restored'
          );
        }
      }
    });
  };
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  // Active specialized sub-app modal state
  const [activeReadingModalHabit, setActiveReadingModalHabit] = useState<Habit | null>(null);
  const [activeWorkoutModalHabit, setActiveWorkoutModalHabit] = useState<Habit | null>(null);

  const [formName, setFormName] = useState('');
  const [formAnchor, setFormAnchor] = useState('');
  const [formTimeOfDay, setFormTimeOfDay] = useState<Habit['timeOfDay']>('morning');
  const [formCategory, setFormCategory] = useState<Habit['category']>('health');
  const [formSpecializedType, setFormSpecializedType] = useState<SpecializedHabitType>('standard');
  const [formLinkedGoalId, setFormLinkedGoalId] = useState<string>('');
  const [formFrequency, setFormFrequency] = useState<'daily' | 'weekdays' | 'custom'>('daily');
  const [formCustomDays, setFormCustomDays] = useState<number[]>([]);

  const todayStr = localDateKey();

  const past7Days = Array.from({ length: 7 }).map((_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - idx));
    const key = localDateKey(d);
    return {
      key,
      label: weekDayNarrow(dayOfWeek(d), isAr),
      isToday: key === todayStr
    };
  });

  // 14 days chain
  const past14Days = Array.from({ length: 14 }).map((_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - idx));
    return localDateKey(d);
  });

  const habitsDoneToday = habits.filter((h) => h.completedDates.includes(todayStr)).length;
  const bestStreak = habits.length > 0 ? Math.max(...habits.map((h) => h.currentStreak || 0)) : 0;

  // Weekly consistency, week-to-date: NUQTA's week runs Sat..Fri, and only elapsed
  // days count. Days a habit was not due (e.g. Friday for a weekdays habit) are
  // excluded, so neither a rest day nor a freeze deflates the rate.
  const weekWindow = elapsedWeekDayKeys(todayStr);
  const weekTotals = habits.reduce(
    (acc, h) => {
      const c = habitCompliance(h, weekWindow);
      return { due: acc.due + c.due, done: acc.done + c.done };
    },
    { due: 0, done: 0 }
  );
  const weekRate = weekTotals.due > 0 ? Math.round((weekTotals.done / weekTotals.due) * 100) : 0;

  const openNewModal = () => {
    setEditingHabit(null);
    setFormName('');
    setFormAnchor('');
    setFormTimeOfDay('morning');
    setFormCategory('health');
    setFormSpecializedType('standard');
    setFormLinkedGoalId('');
    setFormFrequency('daily');
    setFormCustomDays([]);
    setIsModalOpen(true);
  };

  useCreateIntent('habit', openNewModal);

  const openEditModal = (habit: Habit) => {
    setEditingHabit(habit);
    setFormName(habit.name);
    setFormAnchor(habit.anchor || '');
    setFormTimeOfDay(habit.timeOfDay);
    setFormCategory(habit.category);
    setFormSpecializedType(habit.specializedType || 'standard');
    setFormLinkedGoalId(habit.linkedGoalId || '');
    setFormFrequency(habit.frequency || 'daily');
    setFormCustomDays(habit.customDays || []);
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    // A custom schedule with no day selected would silently never come due.
    if (formFrequency === 'custom' && formCustomDays.length === 0) return;

    const schedule: Pick<Habit, 'frequency' | 'customDays' | 'recurrence'> = {
      frequency: formFrequency,
      customDays: formFrequency === 'custom' ? formCustomDays : undefined,
      recurrence: buildHabitRecurrence(formFrequency, formCustomDays)
    };

    if (editingHabit) {
      updateHabit(editingHabit.id, {
        name: formName.trim(),
        anchor: formAnchor.trim(),
        timeOfDay: formTimeOfDay,
        category: formCategory,
        specializedType: formSpecializedType,
        linkedGoalId: formLinkedGoalId || undefined,
        ...schedule
      });
    } else {
      createHabit({
        name: formName.trim(),
        anchor: formAnchor.trim() || (isAr ? 'بعد شرب الماء صباحاً -> أبدأ العادة' : 'After morning water -> start habit'),
        timeOfDay: formTimeOfDay,
        category: formCategory,
        specializedType: formSpecializedType,
        linkedGoalId: formLinkedGoalId || undefined,
        targetPerDay: 1,
        ...schedule
      });
    }
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Page Heading */}
      <PageHeader
        eyebrow="NUQTA / RHYTHM"
        title={isAr ? 'العادات والإيقاع' : 'Habits & Rhythm'}
        description={
          isAr
            ? 'تكرار يومي صغير ومدروس يصنع تحولاً جذرياً في مسار حياتك.'
            : 'Small, intentional daily actions that create profound shifts over time.'
        }
        actions={
          <>
          {(() => {
            const openOrCreateStudio = (type: 'quran' | 'reading' | 'workout' | 'drawing' | 'walking') => {
              const existing = habits.find((h) => h.specializedType === type);
              if (existing) {
                useNuqtaStore.getState().setActiveNavTab(type);
                return;
              }

              // Instant auto-initialization of studio habit if not created yet
              if (type === 'quran') {
                createHabit({
                  name: isAr ? 'حفظ ومراجعة القرآن الكريم' : 'Quran Memorization & Revision',
                  anchor: isAr ? 'بعد صلاة الفجر -> أحفظ نصف صفحة وأراجع ورداً' : 'After Fajr prayer -> memorize & revise portion',
                  category: 'learning',
                  timeOfDay: 'morning',
                  specializedType: 'quran'
                });
              } else if (type === 'reading') {
                createHabit({
                  name: isAr ? 'قراءة 20 صفحة يومياً' : 'Read 20 Pages Daily',
                  anchor: isAr ? 'بعد شرب القهوة صباحاً -> أفتح كتابي' : 'After morning coffee -> open book',
                  category: 'mind',
                  timeOfDay: 'morning',
                  specializedType: 'reading'
                });
              } else if (type === 'workout') {
                createHabit({
                  name: isAr ? 'تمارين وزن الجسم والرشاقة' : 'Home Calisthenics & Fitness',
                  anchor: isAr ? 'بعد إنهاء العمل -> أبدأ تمارين الضغط والسكوات' : 'After work -> start home workout',
                  category: 'health',
                  timeOfDay: 'afternoon',
                  specializedType: 'workout'
                });
              } else if (type === 'drawing') {
                createHabit({
                  name: isAr ? 'اسكتش ورسم إبداعي يومي' : 'Daily Creative Sketch',
                  anchor: isAr ? 'في المساء -> أرسم لمدة 20 دقيقة' : 'In the evening -> draw 20 min sketch',
                  category: 'mind',
                  timeOfDay: 'evening',
                  specializedType: 'drawing'
                });
              } else if (type === 'walking') {
                createHabit({
                  name: isAr ? 'مشي يومي' : 'Daily Walk',
                  anchor: isAr ? 'بعد الغداء -> أمشي 20 دقيقة' : 'After lunch -> walk 20 minutes',
                  category: 'health',
                  timeOfDay: 'afternoon',
                  specializedType: 'walking'
                });
              }

              useNuqtaStore.getState().setActiveNavTab(type);
            };

            return (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="btn subtle text-[var(--tone-success)] border-[var(--tone-success-line)] hover:bg-[var(--tone-success-wash)]"
                  onClick={() => openOrCreateStudio('quran')}
                  title={isAr ? 'استوديو حفظ ومراجعة القرآن الكريم' : 'Quran Memorization Studio'}
                >
                  <NuqtaIcon name="mosque" className="w-4 h-4" />
                  <span>{isAr ? 'حفظ القرآن' : 'Quran Studio'}</span>
                </button>

                <button
                  className="btn subtle text-[var(--tone-warning)] border-[var(--tone-warning-line)] hover:bg-[var(--tone-warning-wash)]"
                  onClick={() => openOrCreateStudio('reading')}
                  title={isAr ? 'استوديو ومكتبة القراءة' : 'Reading Studio & Library'}
                >
                  <NuqtaIcon name="book-open" className="w-4 h-4" />
                  <span>{isAr ? 'استوديو القراءة' : 'Reading Studio'}</span>
                </button>

                <button
                  className="btn subtle text-[var(--tone-info)] border-[var(--tone-info-line)] hover:bg-[var(--tone-info-wash)]"
                  onClick={() => openOrCreateStudio('workout')}
                  title={isAr ? 'استوديو التمارين واللياقة' : 'Home Workout Studio'}
                >
                  <NuqtaIcon name="dumbbell" className="w-4 h-4" />
                  <span>{isAr ? 'استوديو التمارين' : 'Workout Studio'}</span>
                </button>

                <button
                  className="btn subtle text-[var(--tone-purple)] border-[var(--tone-purple-line)] hover:bg-[var(--tone-purple-wash)]"
                  onClick={() => openOrCreateStudio('drawing')}
                  title={isAr ? 'مرسم ومعرض الأعمال الفنية' : 'Art Studio & Vault'}
                >
                  <NuqtaIcon name="brush" className="w-4 h-4" />
                  <span>{isAr ? 'مرسم الفن' : 'Art Studio'}</span>
                </button>

                <button
                  className="btn subtle text-[var(--tone-success)] border-[var(--tone-success-line)] hover:bg-[var(--tone-success-wash)]"
                  onClick={() => openOrCreateStudio('walking')}
                  title={isAr ? 'استوديو المشي ومؤقت النزهات' : 'Walking Studio & Walk Timer'}
                >
                  <NuqtaIcon name="footprints" className="w-4 h-4" />
                  <span>{isAr ? 'استوديو المشي' : 'Walking Studio'}</span>
                </button>

                <button
                  className="btn subtle text-zinc-300 border-zinc-700/50 hover:bg-zinc-800"
                  onClick={() => setActiveNavTab('archive')}
                  title={isAr ? 'فتح أرشيف وسجل العادات' : 'Open Habits Archive & History'}
                >
                  <NuqtaIcon name="archive" className="w-4 h-4" />
                  <span>{isAr ? 'الذاكرة والأرشيف' : 'Archive'}</span>
                </button>

                <button className="btn primary" onClick={openNewModal}>
                  <span className="btn-icon">+</span>
                  <span>{isAr ? 'عادة جديدة' : 'New Habit'}</span>
                </button>
              </div>
            );
          })()}
          </>
        }
      />

      {/* Summary Metrics */}
      <div className="money-summary" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <div className="panel money-card">
          <span className="money-label">{isAr ? 'إنجاز اليوم' : 'Done Today'}</span>
          <strong>{habitsDoneToday}/{habits.length}</strong>
          <small>{isAr ? 'عادة مكتملة اليوم' : 'habits completed'}</small>
        </div>
        <div className="panel money-card">
          <span className="money-label">{isAr ? 'نسبة الالتزام الأسبوعي' : 'Weekly Rate'}</span>
          <strong>{weekRate}%</strong>
          <div className="progress-line mt-2">
            <span style={{ width: `${weekRate}%` }}></span>
          </div>
        </div>
        <div className="panel money-card">
          <span className="money-label">{isAr ? 'أطول سلسلة استمرار' : 'Best Streak'}</span>
          <strong>{bestStreak} {isAr ? 'يوم' : 'days'}</strong>
          <small>{isAr ? 'حافظ على السلسلة متصلة' : 'keep the chain unbroken'}</small>
        </div>
      </div>

      {/* Section Head */}
      <div className="section-head">
        <div>
          <h2>{isAr ? 'العادات النشطة والسلاسل' : 'Active Habits & Chains'}</h2>
          <p>{isAr ? 'سلسلة 14 يوماً ورابط المحفز المكاني والزماني' : '14-day chain & Implementation Intentions'}</p>
        </div>
      </div>

      {/* Toggle View: Active vs Archived */}
      <TabBar
        items={[
          {
            id: 'active',
            label: `${isAr ? 'العادات النشطة' : 'Active Habits'} (${habits.filter((h) => !h.isArchived && h.status !== 'archived').length})`
          },
          {
            id: 'archived',
            label: `${isAr ? 'المؤرشفة' : 'Archived'} (${habits.filter((h) => h.isArchived || h.status === 'archived').length})`
          }
        ]}
        value={showArchived ? 'archived' : 'active'}
        onChange={(id) => setShowArchived(id === 'archived')}
        ariaLabel={isAr ? 'عرض العادات' : 'Habit views'}
      />

      {/* Habits Grid */}
      {(() => {
        const displayedHabits = habits.filter((h) => {
          const isArch = h.isArchived || h.status === 'archived';
          return showArchived ? isArch : !isArch;
        });

        if (displayedHabits.length === 0) {
          return (
            <EmptyState
              icon="repeat"
              title={
                showArchived
                  ? isAr
                    ? 'لا توجد عادات مؤرشفة'
                    : 'No archived habits'
                  : isAr
                  ? 'لا توجد عادات مسجلة بعد'
                  : 'No habits yet'
              }
              description={
                isAr
                  ? 'العادات هي البنية الأساسية للإنتاجية المستدامة. ابدأ بعادة واحدة بسيطة الآن.'
                  : 'Habits are the compound interest of self-improvement. Build your first atomic habit now.'
              }
              action={
                !showArchived ? (
                  <button className="btn primary" onClick={openNewModal}>
                    + {isAr ? 'عادة جديدة' : 'New Habit'}
                  </button>
                ) : undefined
              }
            />
          );
        }

        return (
          <div className="habit-grid">
            {displayedHabits.map((habit, index) => {
              const isDoneToday = habit.completedDates.includes(todayStr);
              const iconVariant = index % 3 === 1 ? 'blue' : index % 3 === 2 ? 'purple' : '';
              const isArchived = habit.isArchived || habit.status === 'archived';

            return (
              <ContextMenu
                key={habit.id}
                ariaLabel={isAr ? 'خيارات العادة' : 'Habit actions'}
                items={buildBasicMenu({
                  isAr,
                  done: isDoneToday,
                  archived: isArchived,
                  onOpen: () => openEditModal(habit),
                  onToggle: () => toggleHabitToday(habit.id),
                  onArchive: isArchived ? undefined : () => archiveHabit(habit.id),
                  onRestore: isArchived ? () => restoreHabit(habit.id) : undefined,
                  onDelete: () => void confirmDeleteHabit(habit)
                })}
              >
              <article className="panel habit-card">
                <div className="habit-card-head">
                  <span className={`habit-icon ${iconVariant}`}>
                    <NuqtaIcon name={habit.category === 'health' ? 'leaf' : habit.category === 'mind' ? 'coffee' : 'repeat'} className="w-5 h-5 text-accent" />
                  </span>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <GoalLinkControl
                        entityType="habit"
                        entityId={habit.id}
                        entityTitle={habit.name}
                        isAr={isAr}
                        legacyGoalId={habit.linkedGoalId}
                        variant="icon"
                        onOpenGoal={() => setActiveNavTab('goals')}
                      />
                      <button
                        className="mini-icon"
                        onClick={() => openEditModal(habit)}
                        title={isAr ? 'تعديل' : 'Edit'}
                      >
                        <NuqtaIcon name="edit" className="w-3.5 h-3.5" />
                      </button>

                      {isArchived ? (
                        <button
                          className="mini-icon text-[var(--tone-info)] hover:text-[var(--text-primary)]"
                          onClick={() => restoreHabit(habit.id)}
                          title={isAr ? 'استعادة العادة' : 'Restore habit'}
                          aria-label={isAr ? 'استعادة العادة' : 'Restore habit'}
                        >
                          <NuqtaIcon name="restore" className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          className="mini-icon hover:text-[var(--tone-warning)]"
                          onClick={() => archiveHabit(habit.id)}
                          title={isAr ? 'أرشفة العادة مع الاحتفاظ بسجلها' : 'Archive habit (keeps history intact)'}
                          aria-label={isAr ? 'أرشفة العادة' : 'Archive habit'}
                        >
                          <NuqtaIcon name="archive" className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        className="mini-icon"
                        onClick={() => void confirmDeleteHabit(habit)}
                        title={isAr ? 'حذف' : 'Delete'}
                        aria-label={isAr ? 'حذف العادة' : 'Delete habit'}
                      >
                      <NuqtaIcon name="trash" className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <h3>{habit.name}</h3>
                  {habit.specializedType === 'quran' && (
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--tone-success-wash)] text-[var(--tone-success)] border border-[var(--tone-success-line)]">
                      <NuqtaIcon name="mosque" className="w-3 h-3 inline-block" /> {isAr ? 'استوديو حفظ القرآن' : 'Quran Studio'}
                    </span>
                  )}
                  {habit.specializedType === 'reading' && (
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--tone-warning-wash)] text-[var(--tone-warning)] border border-[var(--tone-warning-line)]">
                      <NuqtaIcon name="book-open" className="w-3 h-3 inline-block" /> {isAr ? 'استوديو القراءة' : 'Reading Studio'}
                    </span>
                  )}
                  {habit.specializedType === 'workout' && (
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--tone-info-wash)] text-[var(--tone-info)] border border-[var(--tone-info-line)]">
                      <NuqtaIcon name="dumbbell" className="w-3 h-3 inline-block" /> {isAr ? 'استوديو التدريب' : 'Workout Studio'}
                    </span>
                  )}
                  {habit.specializedType === 'drawing' && (
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--tone-purple-wash)] text-[var(--tone-purple)] border border-[var(--tone-purple-line)]">
                      <NuqtaIcon name="palette" className="w-3 h-3 inline-block" /> {isAr ? 'مرسم الفن' : 'Drawing Studio'}
                    </span>
                  )}
                </div>

                {(() => {
                  const goalLinks = getEntityGoalLinks(goals, 'habit', habit.id, habit.linkedGoalId);
                  if (goalLinks.length === 0) return null;
                  return (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {goalLinks.map(({ goal: g }) => (
                        <span
                          key={g.id}
                          className="tag text-[10px] bg-accent/10 text-accent border border-accent/25 truncate max-w-full inline-flex items-center gap-1"
                          title={g.title}
                        >
                          <NuqtaIcon name="target" className="w-3 h-3" />
                          <span className="truncate">{g.title}</span>
                        </span>
                      ))}
                    </div>
                  );
                })()}

                <p>
                  {habit.anchor ? `${isAr ? 'المحفز: ' : 'Cue: '}${habit.anchor}` : (isAr ? 'عادة ذرية متكررة' : 'Atomic daily habit')}
                </p>

                {/* Specialized Studio Launch Banner */}
                {habit.specializedType === 'quran' && habit.quranData && (
                  <div className="p-2.5 rounded-lg bg-[var(--tone-success-wash)] border border-[var(--tone-success-line)] flex items-center justify-between text-xs my-2">
                    <div className="min-w-0">
                      <span className="text-[10px] text-[var(--tone-success)] font-mono block">
                        {isAr ? 'إنجاز الحفظ المتقن' : 'Quran Memorized'}
                      </span>
                      <strong className="text-[var(--text-primary)] truncate block text-[11px]">
                        {habit.quranData.totalAyahsMemorized} {isAr ? 'آية مثبتة' : 'distinct ayahs'} · {habit.quranData.totalSurahsCompleted}/114 {isAr ? 'سورة' : 'surahs'}
                      </strong>
                    </div>
                    <button
                      onClick={() => useNuqtaStore.getState().setActiveNavTab('quran')}
                      className="btn subtle small text-[var(--tone-success)] border-[var(--tone-success-line)] hover:bg-[var(--tone-success-wash)] text-[11px] py-1 px-2.5 flex-shrink-0"
                    >
                      <span>{isAr ? 'فتح استوديو القرآن' : 'Open Quran Studio'}</span>
                    </button>
                  </div>
                )}

                {habit.specializedType === 'reading' && habit.readingData && (
                  <div className="p-2.5 rounded-lg bg-[var(--tone-warning-wash)] border border-[var(--tone-warning-line)] flex items-center justify-between text-xs my-2">
                    <div className="min-w-0">
                      <span className="text-[10px] text-[var(--tone-warning)] font-mono block">
                        {isAr ? 'الكتاب الحالي' : 'Active Book'}
                      </span>
                      <strong className="text-[var(--text-primary)] truncate block text-[11px]">
                        {habit.readingData.books.find((b) => b.id === habit.readingData?.activeBookId)?.title || habit.readingData.books[0]?.title || 'Reading Vault'}
                      </strong>
                    </div>
                    <button
                      onClick={() => useNuqtaStore.getState().setActiveNavTab('reading')}
                      className="btn subtle small text-[var(--tone-warning)] border-[var(--tone-warning-line)] hover:bg-[var(--tone-warning-wash)] text-[11px] py-1 px-2.5 flex-shrink-0"
                    >
                      <span>{isAr ? 'فتح استوديو القراءة' : 'Open Reading Studio'}</span>
                    </button>
                  </div>
                )}

                {habit.specializedType === 'workout' && habit.workoutData && (
                  <div className="p-2.5 rounded-lg bg-[var(--tone-info-wash)] border border-[var(--tone-info-line)] flex items-center justify-between text-xs my-2">
                    <div className="min-w-0">
                      <span className="text-[10px] text-[var(--tone-info)] font-mono block">
                        {isAr ? 'الحمل التراكمي' : 'Total Volume'}
                      </span>
                      <strong className="text-[var(--text-primary)] truncate block text-[11px]">
                        {habit.workoutData.totalVolumeKg.toLocaleString()} kg · {habit.workoutData.totalWorkouts} {isAr ? 'حصص' : 'workouts'}
                      </strong>
                    </div>
                    <button
                      onClick={() => useNuqtaStore.getState().setActiveNavTab('workout')}
                      className="btn subtle small text-[var(--tone-info)] border-[var(--tone-info-line)] hover:bg-[var(--tone-info-wash)] text-[11px] py-1 px-2.5 flex-shrink-0"
                    >
                      <span>{isAr ? 'فتح استوديو التدريب' : 'Open Workout Studio'}</span>
                    </button>
                  </div>
                )}

                {habit.specializedType === 'drawing' && habit.drawingData && (
                  <div className="p-2.5 rounded-lg bg-[var(--tone-purple-wash)] border border-[var(--tone-purple-line)] flex items-center justify-between text-xs my-2">
                    <div className="min-w-0">
                      <span className="text-[10px] text-[var(--tone-purple)] font-mono block">
                        {isAr ? 'مرسم الإبداع' : 'Creative Studio'}
                      </span>
                      <strong className="text-[var(--text-primary)] truncate block text-[11px]">
                        {habit.drawingData.totalSketches} {isAr ? 'أعمال فنية' : 'artworks'} · {Math.floor(habit.drawingData.totalDrawingMinutes / 60)}h {habit.drawingData.totalDrawingMinutes % 60}m
                      </strong>
                    </div>
                    <button
                      onClick={() => useNuqtaStore.getState().setActiveNavTab('drawing')}
                      className="btn subtle small text-[var(--tone-purple)] border-[var(--tone-purple-line)] hover:bg-[var(--tone-purple-wash)] text-[11px] py-1 px-2.5 flex-shrink-0"
                    >
                      <span>{isAr ? 'فتح المرسم' : 'Open Art Studio'}</span>
                    </button>
                  </div>
                )}

                {/* Week View (7 Days) */}
                <div className="habit-week">
                  {past7Days.map((d) => {
                    const isDone = habit.completedDates.includes(d.key);
                    const isFrozen = (habit.freezesUsedDates || []).includes(d.key);
                    const isDue = isHabitDueOn(habit, d.key);
                    const state = isDone ? 'done' : isFrozen ? 'freeze' : !isDue ? 'off' : '';
                    return (
                      <span
                        key={d.key}
                        className={`${state} ${d.isToday ? 'today' : ''}`}
                        title={d.key}
                      >
                        {isDone ? (
                          <NuqtaIcon name="check" className="w-3 h-3" />
                        ) : isFrozen ? (
                          <NuqtaIcon name="snowflake" className="w-3 h-3" />
                        ) : (
                          d.label
                        )}
                      </span>
                    );
                  })}
                </div>

                {/* 14 Days Chain */}
                <div className="chain" aria-label="Recent 14 days chain">
                  {past14Days.map((key) => {
                    const filled = habit.completedDates.includes(key) || (habit.freezesUsedDates || []).includes(key);
                    return (
                      <span
                        key={key}
                        className={`${filled ? 'filled' : ''} ${key === todayStr ? 'today' : ''}`}
                      />
                    );
                  })}
                </div>

                {/* Foot: Streak + Toggle */}
                <div className="habit-card-foot">
                  <span className="streak">
                    <NuqtaIcon name="flame" className="w-3.5 h-3.5 inline-block" /> {habit.currentStreak || 0} {isAr ? 'يوم متواصل' : 'streak'}
                  </span>
                  {studioTabFor(habit.specializedType) ? (
                    <button
                      className={`btn small ${isDoneToday ? 'subtle' : 'primary'}`}
                      onClick={() => {
                        if (isDoneToday) {
                          toggleHabitToday(habit.id);
                          return;
                        }
                        // A specialised habit is logged in its studio, not toggled here:
                        // the button opens the surface that records the real detail.
                        useNuqtaStore.getState().setActiveNavTab(studioTabFor(habit.specializedType)!);
                      }}
                    >
                      {isDoneToday
                        ? (isAr ? 'إلغاء الإنجاز' : 'Undo')
                        : habit.specializedType === 'quran'
                        ? (isAr ? 'جلسة حفظ/مراجعة' : 'Log Quran')
                        : habit.specializedType === 'reading'
                        ? (isAr ? 'تسجيل قراءة' : 'Log Reading')
                        : habit.specializedType === 'workout'
                        ? (isAr ? 'تسجيل تمرين' : 'Log Workout')
                        : (isAr ? 'تسجيل رسم' : 'Log Art')}
                    </button>
                  ) : (
                    <SpringCheck
                      checked={isDoneToday}
                      onChange={() => toggleHabitToday(habit.id)}
                      size="sm"
                      label={isDoneToday ? (isAr ? 'أُنجز اليوم' : 'Done today') : (isAr ? 'تم الإنجاز' : 'Mark done')}
                      doneOpacity={0.55}
                    />
                  )}
                </div>

                <div className="subtle-line"></div>

                {/* Streak Freeze Button */}
                <button
                  className="text-link flex items-center justify-between w-full"
                  onClick={() => useStreakFreeze(habit.id)}
                  title={isAr ? 'تجميد السلسلة في الحالات الطارئة دون فقدان تقدمك' : 'Emergency freeze without breaking streak'}
                >
                  <span className="inline-flex items-center gap-1.5"><NuqtaIcon name="snowflake" className="w-3.5 h-3.5" /> {isAr ? 'تجميد السلسلة' : 'Streak Freeze'}</span>
                  <span className="tag text-[9px]">
                    {habit.freezesRemaining ?? 2} {isAr ? 'متبقي هذا الشهر' : 'left'}
                  </span>
                </button>
              </article>
              </ContextMenu>
            );
          })}
        </div>
      );
    })()}

      {/* Habit Science Insight Panel */}
      <section className="panel panel-pad" style={{ marginTop: '15px' }}>
        <div className="panel-heading">
          <div>
            <h2>{isAr ? 'قاعدة تثبيت العادات (Habit Stacking)' : 'Habit Stacking & Atomic Cues'}</h2>
            <p>{isAr ? `معدل إنجاز الأسبوع الحالي: ${weekRate}%` : `Current week consistency: ${weekRate}%`}</p>
          </div>
          <span className="tag green">{isAr ? 'علم السلوك' : 'Behavioral Science'}</span>
        </div>
        <p className="muted" style={{ fontSize: '11px', lineHeight: 1.8, margin: 0 }}>
          {isAr
            ? 'وفق كتاب العادات الذرية (جيمس كلير) ونموذج بي جي فوغ، فإن أفضل طريقة لتثبيت عادة جديدة هي ربطها بمحفز قائم بالفعل في جدولك (مثال: "بعد أن أصب قهوة الصباح -> سأقرأ صفحتين"). هذا يقلل المقاومة العصبية إلى الصفر.'
            : 'Based on James Clear and BJ Fogg’s behavior model, the fastest way to form a habit is linking it to an established anchor: "After [Current Habit] -> I will [New Habit]". This removes friction and automates execution.'}
        </p>
      </section>

      {/* Habit Create / Edit Modal */}
        <LegacyModal
          open={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          label={editingHabit ? (isAr ? 'تعديل العادة' : 'Edit Habit') : (isAr ? 'بناء عادة ذرية جديدة' : 'New Atomic Habit')}
        >
            <div className="modal-head">
              <div>
                <h2>{editingHabit ? (isAr ? 'تعديل العادة' : 'Edit Habit') : (isAr ? 'بناء عادة ذرية جديدة' : 'New Atomic Habit')}</h2>
                <p>
                  {isAr
                    ? 'حدد المحفز المكاني والزماني بوضوح لضمان استمرارية العادة.'
                    : 'Set a specific cue and time anchor to solidify the neurological loop.'}
                </p>
              </div>
              <button className="modal-close" onClick={() => setIsModalOpen(false)}>
                ×
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <FloatingField
                label={isAr ? 'اسم العادة' : 'Habit Name'}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={isAr ? 'مثال: القراءة اليومية، شرب 2 لتر ماء، المشي...' : 'e.g. Read 10 pages, morning walk'}
                autoFocus
                required
              />

              <FloatingField
                label={isAr ? 'المحفز (رابط العادة)' : 'Anchor Trigger (Habit Stacking)'}
                value={formAnchor}
                onChange={(e) => setFormAnchor(e.target.value)}
                placeholder={isAr ? 'بعد أن [أصب القهوة] -> سأفعل [العادة]' : 'After I [pour coffee] -> I will [habit]'}
              />

              <div className="form-grid">
                <div className="field">
                  <label>{isAr ? 'الوقت المفضل' : 'Time of Day'}</label>
                  <NuqtaSelect value={formTimeOfDay} onChange={(e) => setFormTimeOfDay(e.target.value as any)}>
                    <option value="morning">{isAr ? 'الصباح' : 'Morning'}</option>
                    <option value="afternoon">{isAr ? 'بعد الظهر' : 'Afternoon'}</option>
                    <option value="evening">{isAr ? 'المساء' : 'Evening'}</option>
                    <option value="anytime">{isAr ? 'في أي وقت' : 'Anytime'}</option>
                  </NuqtaSelect>
                </div>

                <div className="field">
                  <label>{isAr ? 'التصنيف' : 'Category'}</label>
                  <NuqtaSelect value={formCategory} onChange={(e) => setFormCategory(e.target.value as any)}>
                    <option value="health">{isAr ? 'صحة وجسد' : 'Health & Body'}</option>
                    <option value="mind">{isAr ? 'صفاء ذهني وتأمل' : 'Mind & Focus'}</option>
                    <option value="productivity">{isAr ? 'إنتاجية وعمل' : 'Productivity'}</option>
                    <option value="learning">{isAr ? 'تعلم وتطوير' : 'Learning'}</option>
                    <option value="relationships">{isAr ? 'علاقات وتواصل' : 'Relationships'}</option>
                  </NuqtaSelect>
                </div>
              </div>

              <div className="field">
                <label>{isAr ? 'التكرار' : 'Frequency'}</label>
                <NuqtaSelect value={formFrequency} onChange={(e) => setFormFrequency(e.target.value as 'daily' | 'weekdays' | 'custom')}>
                  <option value="daily">{isAr ? 'كل يوم' : 'Every day'}</option>
                  <option value="weekdays">{isAr ? 'أيام العمل (السبت–الخميس)' : 'Weekdays (Sat–Thu)'}</option>
                  <option value="custom">{isAr ? 'أيام محددة' : 'Specific days'}</option>
                </NuqtaSelect>
                {formFrequency === 'custom' && (
                  <>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {WEEK_DAY_ORDER.map((dow) => {
                        const active = formCustomDays.includes(dow);
                        return (
                          <button
                            key={dow}
                            type="button"
                            onClick={() =>
                              setFormCustomDays((prev) =>
                                prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow]
                              )
                            }
                            className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${
                              active
                                ? 'bg-[var(--brand)] text-[var(--text-on-accent)] border-[var(--brand)]'
                                : 'bg-[var(--surface-inset)] text-[var(--text-secondary)] border-[var(--border-default)]'
                            }`}
                            aria-pressed={active}
                          >
                            {weekDayLabel(dow, isAr)}
                          </button>
                        );
                      })}
                    </div>
                    {formCustomDays.length === 0 && (
                      <span className="text-[var(--fs-micro)] text-[var(--state-warning)] mt-1.5 block">
                        {isAr ? 'اختر يوماً واحداً على الأقل.' : 'Pick at least one day.'}
                      </span>
                    )}
                  </>
                )}
              </div>

              {/* Linked Strategic Goal Selector */}
              <div className="field">
                <label>{isAr ? 'الهدف الاستراتيجي المرتبط' : 'Linked Strategic Goal'}</label>
                <NuqtaSelect value={formLinkedGoalId} onChange={(e) => setFormLinkedGoalId(e.target.value)}>
                  <option value="">{isAr ? 'بدون هدف استراتيجي (عادة عامة)' : 'No linked goal (general habit)'}</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} ({g.timeframe})
                    </option>
                  ))}
                </NuqtaSelect>
              </div>

              {/* Habit Quick Presets & Types (One-Click Selection) */}
              <div className="field">
                <label className="text-xs font-semibold text-accent block mb-1.5">
                  {isAr ? 'اختر نوع أو قالب العادة (بضغطة واحدة):' : 'Select Habit Type / Template (1-Click Setup):'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFormName(isAr ? 'حفظ ومراجعة القرآن الكريم' : 'Quran Memorization & Revision');
                      setFormCategory('learning');
                      setFormTimeOfDay('morning');
                      setFormAnchor(isAr ? 'بعد صلاة الفجر -> أحفظ نصف صفحة وأراجع ورداً' : 'After Fajr prayer -> memorize & revise portion');
                      setFormSpecializedType('quran');
                    }}
                    className={`p-2.5 rounded-xl border text-start transition-all ${
                      formSpecializedType === 'quran'
                        ? 'border-[var(--tone-success-line)] bg-[var(--tone-success-wash)] text-[var(--text-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--surface-raised)] text-muted hover:border-[var(--tone-success-line)]'
                    }`}
                  >
                    <span className="block mb-1 text-[var(--tone-success)]"><NuqtaIcon name="mosque" className="w-5 h-5" /></span>
                    <strong className="text-xs block text-[var(--text-primary)]">{isAr ? 'حفظ القرآن' : 'Quran Studio'}</strong>
                    <small className="text-[10px] text-muted block mt-0.5">{isAr ? 'تثبيت الآيات والمراجعة' : 'Ayahs & revision'}</small>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormName(isAr ? 'القراءة اليومية وتلخيص الفكر' : 'Daily Reading Sanctuary');
                      setFormCategory('learning');
                      setFormTimeOfDay('evening');
                      setFormAnchor(isAr ? 'بعد شاي المساء -> أفتح كتابي وأقرأ ٢٠ صفحة' : 'After evening tea -> sit and read 20 pages');
                      setFormSpecializedType('reading');
                    }}
                    className={`p-2.5 rounded-xl border text-start transition-all ${
                      formSpecializedType === 'reading'
                        ? 'border-[var(--tone-warning-line)] bg-[var(--tone-warning-wash)] text-[var(--text-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--surface-raised)] text-muted hover:border-[var(--tone-warning-line)]'
                    }`}
                  >
                    <span className="block mb-1 text-[var(--tone-warning)]"><NuqtaIcon name="book-open" className="w-5 h-5" /></span>
                    <strong className="text-xs block text-[var(--text-primary)]">{isAr ? 'عادة القراءة' : 'Reading Habit'}</strong>
                    <small className="text-[10px] text-muted block mt-0.5">{isAr ? 'نظام الكتب والصفحات' : 'Book tracker & speed'}</small>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormName(isAr ? 'تمارين منزلية ولياقة بدنية' : 'Daily Home Calisthenics');
                      setFormCategory('health');
                      setFormTimeOfDay('afternoon');
                      setFormAnchor(isAr ? 'بعد الانتهاء من العمل -> أمارس ٣٠ دقيقة وزن الجسم' : 'After work cutoff -> 30 min bodyweight session');
                      setFormSpecializedType('workout');
                    }}
                    className={`p-2.5 rounded-xl border text-start transition-all ${
                      formSpecializedType === 'workout'
                        ? 'border-[var(--tone-info-line)] bg-[var(--tone-info-wash)] text-[var(--text-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--surface-raised)] text-muted hover:border-[var(--tone-info-line)]'
                    }`}
                  >
                    <span className="block mb-1 text-[var(--tone-info)]"><NuqtaIcon name="dumbbell" className="w-5 h-5" /></span>
                    <strong className="text-xs block text-[var(--text-primary)]">{isAr ? 'عادة التمرين' : 'Workout Habit'}</strong>
                    <small className="text-[10px] text-muted block mt-0.5">{isAr ? 'تمارين منزلية وحصص' : 'Home workout sets'}</small>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormName(isAr ? 'الرسم والإبداع البصري' : 'Daily Creative Sketch');
                      setFormCategory('mind');
                      setFormTimeOfDay('evening');
                      setFormAnchor(isAr ? 'بعد هدوء البيت -> أرسم لوحة أو اسكتش في دفتري' : 'After dinner -> sketch for 20 mins');
                      setFormSpecializedType('drawing');
                    }}
                    className={`p-2.5 rounded-xl border text-start transition-all ${
                      formSpecializedType === 'drawing'
                        ? 'border-[var(--tone-purple-line)] bg-[var(--tone-purple-wash)] text-[var(--text-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--surface-raised)] text-muted hover:border-[var(--tone-purple-line)]'
                    }`}
                  >
                    <span className="block mb-1 text-[var(--tone-purple)]"><NuqtaIcon name="palette" className="w-5 h-5" /></span>
                    <strong className="text-xs block text-[var(--text-primary)]">{isAr ? 'عادة الرسم' : 'Drawing Habit'}</strong>
                    <small className="text-[10px] text-muted block mt-0.5">{isAr ? 'استوديو الإبداع' : 'Sketch & art studio'}</small>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormSpecializedType('standard');
                    }}
                    className={`p-2.5 rounded-xl border text-start transition-all ${
                      formSpecializedType === 'standard'
                        ? 'border-accent bg-accent/15 text-[var(--text-primary)]'
                        : 'border-[var(--border-default)] bg-[var(--surface-raised)] text-muted hover:border-accent/50'
                    }`}
                  >
                    <span className="block mb-1 text-accent"><NuqtaIcon name="check" className="w-5 h-5" /></span>
                    <strong className="text-xs block text-[var(--text-primary)]">{isAr ? 'عادة يومية مخصصة' : 'Custom Habit'}</strong>
                    <small className="text-[10px] text-muted block mt-0.5">{isAr ? 'تتبع يومي وسلاسل' : 'Standard daily streak'}</small>
                  </button>
                </div>
              </div>

              <div className="form-actions">
                <button type="button" className="btn subtle" onClick={() => setIsModalOpen(false)}>
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={formFrequency === 'custom' && formCustomDays.length === 0}
                >
                  {editingHabit ? (isAr ? 'حفظ التعديل' : 'Save Changes') : (isAr ? 'إنشاء العادة' : 'Create Habit')}
                </button>
              </div>
            </form>
        </LegacyModal>

      {/* Specialized Mini-App Modals */}
      {activeReadingModalHabit && (
        <ReadingAppModal
          habit={activeReadingModalHabit}
          onClose={() => setActiveReadingModalHabit(null)}
        />
      )}

      {activeWorkoutModalHabit && (
        <WorkoutAppModal
          habit={activeWorkoutModalHabit}
          onClose={() => setActiveWorkoutModalHabit(null)}
        />
      )}
    </div>
  );
};

