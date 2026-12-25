import React, { useMemo, useState } from 'react';
import { useNuqtaStore } from '../../store/nuqtaStore';
import { Button, Field, IconButton, Input, NuqtaDatePicker, NuqtaSelect, NuqtaTimePicker, Textarea } from '../ui';
import { feedback } from '../ui/dialogController';
import { WEEK_DAY_ORDER, weekDayLabel } from '../../lib/week';
import type { GoalPriority, PriorityLevel, ProjectCategory, RecurrenceRule } from '../../types';
import type { TimelineDomain } from '../../lib/timeline/types';
import type { TimelineCreateKind } from '../../lib/timeline/creation';

export type { TimelineCreateKind } from '../../lib/timeline/creation';

export interface TimelineCreated {
  domain: TimelineDomain;
  entityId: string;
  itemId?: string;
  date?: string;
}

export interface TimelineCreatePanelProps {
  isAr: boolean;
  defaultDate: string;
  /** The lane's contextual type, so "more fields" starts in the right tab. */
  initialKind?: TimelineCreateKind;
  onClose: () => void;
  onCreated: (created: TimelineCreated) => void;
}

const TASK_PRIORITIES: Array<{ value: PriorityLevel; ar: string; en: string }> = [
  { value: 1, ar: 'عاجل ومهم', en: 'Urgent & important' },
  { value: 2, ar: 'مهم', en: 'Important' },
  { value: 3, ar: 'عاجل', en: 'Urgent' },
  { value: 4, ar: 'عادي', en: 'Neither' }
];

const GOAL_CATEGORIES = [
  { value: 'career', ar: 'مهني وعمل', en: 'Career' },
  { value: 'health', ar: 'صحة وجسد', en: 'Health' },
  { value: 'finance', ar: 'مالي واستثمار', en: 'Finance' },
  { value: 'personal', ar: 'شخصي وعائلة', en: 'Personal' },
  { value: 'intellect', ar: 'فكري وثقافي', en: 'Intellect' }
] as const;

const GOAL_PRIORITIES: Array<{ value: GoalPriority; ar: string; en: string }> = [
  { value: 'urgent', ar: 'عاجل', en: 'Urgent' },
  { value: 'high', ar: 'مرتفع', en: 'High' },
  { value: 'medium', ar: 'متوسط', en: 'Medium' },
  { value: 'low', ar: 'عادي', en: 'Low' }
];

const HABIT_CATEGORIES = [
  { value: 'health', ar: 'صحة', en: 'Health' },
  { value: 'mind', ar: 'ذهن', en: 'Mind' },
  { value: 'productivity', ar: 'إنتاجية', en: 'Productivity' },
  { value: 'learning', ar: 'تعلّم', en: 'Learning' },
  { value: 'relationships', ar: 'علاقات', en: 'Relationships' }
] as const;

const HABIT_TIMES = [
  { value: 'morning', ar: 'صباحاً', en: 'Morning' },
  { value: 'afternoon', ar: 'بعد الظهر', en: 'Afternoon' },
  { value: 'evening', ar: 'مساءً', en: 'Evening' },
  { value: 'anytime', ar: 'أي وقت', en: 'Anytime' }
] as const;

const PROJECT_CATEGORIES = [
  { value: 'personal', ar: 'شخصي', en: 'Personal' },
  { value: 'learning', ar: 'تعلّم', en: 'Learning' },
  { value: 'creative', ar: 'إبداعي', en: 'Creative' },
  { value: 'technical', ar: 'تقني', en: 'Technical' },
  { value: 'financial', ar: 'مالي', en: 'Financial' },
  { value: 'administrative', ar: 'إداري', en: 'Administrative' },
  { value: 'other', ar: 'أخرى', en: 'Other' }
] as const;

const label = (isAr: boolean, ar: string, en: string) => (isAr ? ar : en);

function recurrenceFor(frequency: 'daily' | 'weekdays' | 'custom', days: number[]): RecurrenceRule | undefined {
  if (frequency === 'weekdays') return { freq: 'weekdays' };
  if (frequency === 'custom' && days.length) return { freq: 'weekly', days };
  return undefined;
}

export const TimelineCreatePanel: React.FC<TimelineCreatePanelProps> = ({
  isAr,
  defaultDate,
  initialKind = 'task',
  onClose,
  onCreated
}) => {
  const createTask = useNuqtaStore((s) => s.createTask);
  const createGoal = useNuqtaStore((s) => s.createGoal);
  const createHabit = useNuqtaStore((s) => s.createHabit);
  const createProject = useNuqtaStore((s) => s.createProject);
  const addGoalMilestone = useNuqtaStore((s) => s.addGoalMilestone);
  const goals = useNuqtaStore((s) => s.goals);
  const projects = useNuqtaStore((s) => s.projects);
  const tasks = useNuqtaStore((s) => s.tasks);

  const [kind, setKind] = useState<TimelineCreateKind>(initialKind);
  const [error, setError] = useState('');

  const [taskTitle, setTaskTitle] = useState('');
  const [taskDate, setTaskDate] = useState(defaultDate);
  const [taskTime, setTaskTime] = useState('');
  const [taskMinutes, setTaskMinutes] = useState('30');
  const [taskPriority, setTaskPriority] = useState('3');
  const [taskGoal, setTaskGoal] = useState('');
  const [taskProject, setTaskProject] = useState('');
  const [taskBlocker, setTaskBlocker] = useState('');
  const [taskNotes, setTaskNotes] = useState('');

  const [goalTitle, setGoalTitle] = useState('');
  const [goalDescription, setGoalDescription] = useState('');
  const [goalCategory, setGoalCategory] = useState('career');
  const [goalPriority, setGoalPriority] = useState('medium');
  const [goalTimeframe, setGoalTimeframe] = useState('quarterly');
  const [goalStart, setGoalStart] = useState(defaultDate);
  const [goalDeadline, setGoalDeadline] = useState('');

  const [habitName, setHabitName] = useState('');
  const [habitCategory, setHabitCategory] = useState('productivity');
  const [habitFrequency, setHabitFrequency] = useState<'daily' | 'weekdays' | 'custom'>('daily');
  const [habitDays, setHabitDays] = useState<number[]>([]);
  const [habitTime, setHabitTime] = useState('morning');
  const [habitGoal, setHabitGoal] = useState('');
  const [habitAnchor, setHabitAnchor] = useState('');

  const [projectTitle, setProjectTitle] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [projectCategory, setProjectCategory] = useState('personal');
  const [projectGoal, setProjectGoal] = useState('');
  const [projectStart, setProjectStart] = useState(defaultDate);
  const [projectTarget, setProjectTarget] = useState('');

  const [milestoneGoal, setMilestoneGoal] = useState('');
  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [milestoneDate, setMilestoneDate] = useState(defaultDate);

  const goalOptions = useMemo(
    () => goals.filter((g) => g.status !== 'archived').map((g) => ({ value: g.id, label: g.title })),
    [goals]
  );
  const projectOptions = useMemo(
    () =>
      projects
        .filter((p) => p.status !== 'archived')
        .map((p) => ({ value: p.id, label: p.title })),
    [projects]
  );
  const blockerOptions = useMemo(
    () => tasks.map((t) => ({ value: t.id, label: t.title })),
    [tasks]
  );

  const title = label(isAr, 'إنشاء في الجدول الزمني', 'Create on the timeline');

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const t = (ar: string, en: string) => label(isAr, ar, en);

    if (kind === 'task') {
      const title = taskTitle.trim();
      if (!title) return setError(t('أدخل عنوان المهمة.', 'Enter a task title.'));
      if (!taskDate) return setError(t('اختر تاريخاً للمهمة.', 'Choose a task date.'));
      const before = new Set(useNuqtaStore.getState().tasks.map((task) => task.id));
      createTask({
        title,
        notes: taskNotes.trim() || undefined,
        scheduledDate: taskDate,
        scheduledTime: taskTime || undefined,
        estimatedMinutes: Number(taskMinutes) > 0 ? Number(taskMinutes) : undefined,
        priority: Number(taskPriority) as PriorityLevel,
        linkedGoalId: taskGoal || undefined,
        projectId: taskProject || undefined,
        blockedBy: taskBlocker ? [taskBlocker] : undefined
      });
      const created = useNuqtaStore.getState().tasks.find((task) => !before.has(task.id));
      if (!created) return setError(t('لم تُنشأ المهمة. حاول مرة أخرى.', 'The task was not created. Try again.'));
      feedback.success(t('أُضيفت المهمة إلى الجدول.', 'Task added to the timeline.'));
      onCreated({ domain: 'tasks', entityId: created.id, itemId: `tasks:${created.id}:planned`, date: created.scheduledDate });
      onClose();
      return;
    }

    if (kind === 'goal') {
      const title = goalTitle.trim();
      if (!title) return setError(t('أدخل عنوان الهدف.', 'Enter a goal title.'));
      if (goalStart && goalDeadline && goalDeadline < goalStart) {
        return setError(t('الموعد النهائي قبل تاريخ البداية.', 'The deadline is before the start date.'));
      }
      const before = new Set(useNuqtaStore.getState().goals.map((goal) => goal.id));
      createGoal({
        title,
        description: goalDescription.trim() || undefined,
        category: goalCategory as 'career' | 'health' | 'finance' | 'personal' | 'intellect',
        priority: goalPriority as GoalPriority,
        timeframe: goalTimeframe as 'quarterly' | 'annual' | 'life',
        startDate: goalStart || defaultDate,
        deadline: goalDeadline || undefined,
        keyResults: [],
        status: 'active'
      });
      const created = useNuqtaStore.getState().goals.find((goal) => !before.has(goal.id));
      if (!created) return setError(t('لم يُنشأ الهدف. حاول مرة أخرى.', 'The goal was not created. Try again.'));
      feedback.success(t('أُضيف الهدف إلى الجدول.', 'Goal added to the timeline.'));
      onCreated({ domain: 'goals', entityId: created.id, itemId: `goals:${created.id}:range`, date: created.startDate });
      onClose();
      return;
    }

    if (kind === 'habit') {
      const name = habitName.trim();
      if (!name) return setError(t('أدخل اسم العادة.', 'Enter a habit name.'));
      if (habitFrequency === 'custom' && habitDays.length === 0) {
        return setError(t('اختر يوماً واحداً على الأقل.', 'Choose at least one weekday.'));
      }
      const before = new Set(useNuqtaStore.getState().habits.map((habit) => habit.id));
      createHabit({
        name,
        anchor: habitAnchor.trim() || t('بعد إشارة واضحة -> أبدأ العادة', 'After a clear cue -> start the habit'),
        category: habitCategory as 'health' | 'mind' | 'productivity' | 'learning' | 'relationships',
        timeOfDay: habitTime as 'morning' | 'afternoon' | 'evening' | 'anytime',
        frequency: habitFrequency,
        customDays: habitFrequency === 'custom' ? habitDays : undefined,
        recurrence: recurrenceFor(habitFrequency, habitDays),
        linkedGoalId: habitGoal || undefined,
        targetPerDay: 1
      });
      const created = useNuqtaStore.getState().habits.find((habit) => !before.has(habit.id));
      if (!created) return setError(t('لم تُنشأ العادة. حاول مرة أخرى.', 'The habit was not created. Try again.'));
      feedback.success(t('أُضيفت العادة إلى الجدول.', 'Habit added to the timeline.'));
      onCreated({ domain: 'habits', entityId: created.id, date: defaultDate });
      onClose();
      return;
    }

    if (kind === 'project') {
      const title = projectTitle.trim();
      if (!title) return setError(t('أدخل اسم المشروع.', 'Enter a project name.'));
      if (projectStart && projectTarget && projectTarget < projectStart) {
        return setError(t('تاريخ الهدف قبل تاريخ البداية.', 'The target date is before the start date.'));
      }
      const created = createProject({
        title,
        description: projectDescription.trim() || undefined,
        category: projectCategory as ProjectCategory,
        goalIds: projectGoal ? [projectGoal] : [],
        status: 'active',
        startDate: projectStart || undefined,
        targetDate: projectTarget || undefined
      });
      feedback.success(t('أُضيف المشروع إلى الجدول.', 'Project added to the timeline.'));
      onCreated({ domain: 'projects', entityId: created.id, itemId: `projects:${created.id}:range`, date: created.startDate });
      onClose();
      return;
    }

    const goal = goals.find((g) => g.id === milestoneGoal);
    if (!goal) return setError(t('اختر الهدف الأب.', 'Choose a parent goal.'));
    const title = milestoneTitle.trim();
    if (!title) return setError(t('أدخل عنوان المحطة.', 'Enter a milestone title.'));
    const before = new Set((goal.milestones ?? []).map((milestone) => milestone.id));
    addGoalMilestone(goal.id, { title, targetDate: milestoneDate, isCompleted: false });
    const updated = useNuqtaStore.getState().goals.find((g) => g.id === goal.id);
    const created = (updated?.milestones ?? []).find((milestone) => !before.has(milestone.id));
    if (!created) return setError(t('لم تُنشأ المحطة. حاول مرة أخرى.', 'The milestone was not created. Try again.'));
    feedback.success(t('أُضيفت المحطة إلى الجدول.', 'Milestone added to the timeline.'));
    onCreated({
      domain: 'goals',
      entityId: goal.id,
      itemId: `goals:${goal.id}:milestone:${created.id}`,
      date: created.targetDate
    });
    onClose();
  };

  const kindLabel = (value: TimelineCreateKind) => {
    switch (value) {
      case 'task':
        return label(isAr, 'مهمة', 'Task');
      case 'goal':
        return label(isAr, 'هدف', 'Goal');
      case 'habit':
        return label(isAr, 'عادة', 'Habit');
      case 'project':
        return label(isAr, 'مشروع', 'Project');
      case 'milestone':
        return label(isAr, 'محطة', 'Milestone');
    }
  };

  return (
    <section className="tl-create" aria-label={title}>
      <header className="tl-create-head">
        <div>
          <span className="tl-create-eyebrow">{label(isAr, 'إضافة إلى المحور', 'Add to the axis')}</span>
          <h2>{title}</h2>
        </div>
        <IconButton icon="close" label={label(isAr, 'إغلاق', 'Close')} onClick={onClose} size="sm" />
      </header>

      <div className="tl-create-kinds" role="tablist" aria-label={label(isAr, 'نوع العنصر', 'Item type')}>
        {(['task', 'goal', 'habit', 'project', 'milestone'] as TimelineCreateKind[]).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={kind === value}
            className={`tl-create-kind${kind === value ? ' is-active' : ''}`}
            onClick={() => {
              setKind(value);
              setError('');
            }}
          >
            {kindLabel(value)}
          </button>
        ))}
      </div>

      <form className="tl-create-form" onSubmit={submit}>
        {kind === 'task' && (
          <div className="tl-form-grid">
            <Field label={label(isAr, 'العنوان', 'Title')} className="tl-span-2" required htmlFor="tl-task-title">
              <Input
                id="tl-task-title"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder={label(isAr, 'ماذا ستفعل؟', 'What will you do?')}
                autoFocus
              />
            </Field>
            <Field label={label(isAr, 'التاريخ', 'Date')}>
              <NuqtaDatePicker value={taskDate} onChange={(e) => setTaskDate(e.target.value)} isAr={isAr} />
            </Field>
            <Field label={label(isAr, 'الوقت', 'Time')}>
              <NuqtaTimePicker
                value={taskTime}
                onChange={(e) => setTaskTime(e.target.value)}
                isAr={isAr}
                clearable
                minuteStep={5}
              />
            </Field>
            <Field label={label(isAr, 'المدة المتوقعة (دقيقة)', 'Estimated minutes')}>
              <Input
                type="number"
                min={5}
                step={5}
                value={taskMinutes}
                onChange={(e) => setTaskMinutes(e.target.value)}
              />
            </Field>
            <Field label={label(isAr, 'الأولوية', 'Priority')}>
              <NuqtaSelect
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value)}
                ariaLabel={label(isAr, 'الأولوية', 'Priority')}
                options={TASK_PRIORITIES.map((p) => ({ value: String(p.value), label: isAr ? p.ar : p.en }))}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'الهدف المرتبط', 'Linked goal')}>
              <NuqtaSelect
                value={taskGoal}
                onChange={(e) => setTaskGoal(e.target.value)}
                ariaLabel={label(isAr, 'الهدف المرتبط', 'Linked goal')}
                placeholder={label(isAr, 'بدون هدف', 'No goal')}
                options={[{ value: '', label: label(isAr, 'بدون هدف', 'No goal') }, ...goalOptions]}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'المشروع', 'Project')}>
              <NuqtaSelect
                value={taskProject}
                onChange={(e) => setTaskProject(e.target.value)}
                ariaLabel={label(isAr, 'المشروع', 'Project')}
                placeholder={label(isAr, 'بدون مشروع', 'No project')}
                options={[{ value: '', label: label(isAr, 'بدون مشروع', 'No project') }, ...projectOptions]}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'بانتظار مهمة', 'Blocked by')}>
              <NuqtaSelect
                value={taskBlocker}
                onChange={(e) => setTaskBlocker(e.target.value)}
                ariaLabel={label(isAr, 'بانتظار مهمة', 'Blocked by')}
                placeholder={label(isAr, 'لا شيء', 'Nothing')}
                options={[{ value: '', label: label(isAr, 'لا شيء', 'Nothing') }, ...blockerOptions]}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'ملاحظات', 'Notes')} className="tl-span-2">
              <Textarea
                rows={2}
                value={taskNotes}
                onChange={(e) => setTaskNotes(e.target.value)}
                placeholder={label(isAr, 'تفاصيل اختيارية', 'Optional detail')}
              />
            </Field>
          </div>
        )}

        {kind === 'goal' && (
          <div className="tl-form-grid">
            <Field label={label(isAr, 'عنوان الهدف', 'Goal title')} className="tl-span-2" required htmlFor="tl-goal-title">
              <Input id="tl-goal-title" value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} autoFocus />
            </Field>
            <Field label={label(isAr, 'الوصف', 'Description')} className="tl-span-2">
              <Textarea rows={2} value={goalDescription} onChange={(e) => setGoalDescription(e.target.value)} />
            </Field>
            <Field label={label(isAr, 'المجال', 'Category')}>
              <NuqtaSelect
                value={goalCategory}
                onChange={(e) => setGoalCategory(e.target.value)}
                ariaLabel={label(isAr, 'المجال', 'Category')}
                options={GOAL_CATEGORIES.map((c) => ({ value: c.value, label: isAr ? c.ar : c.en }))}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'الأولوية', 'Priority')}>
              <NuqtaSelect
                value={goalPriority}
                onChange={(e) => setGoalPriority(e.target.value)}
                ariaLabel={label(isAr, 'الأولوية', 'Priority')}
                options={GOAL_PRIORITIES.map((p) => ({ value: p.value, label: isAr ? p.ar : p.en }))}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'الإطار الزمني', 'Timeframe')}>
              <NuqtaSelect
                value={goalTimeframe}
                onChange={(e) => setGoalTimeframe(e.target.value)}
                ariaLabel={label(isAr, 'الإطار الزمني', 'Timeframe')}
                options={[
                  { value: 'quarterly', label: label(isAr, 'ربع سنوي', 'Quarterly') },
                  { value: 'annual', label: label(isAr, 'سنوي', 'Annual') },
                  { value: 'life', label: label(isAr, 'حياة', 'Life') }
                ]}
                className="w-full"
              />
            </Field>
            <div className="tl-form-spacer" />
            <Field label={label(isAr, 'تاريخ البداية', 'Start date')}>
              <NuqtaDatePicker value={goalStart} onChange={(e) => setGoalStart(e.target.value)} isAr={isAr} clearable />
            </Field>
            <Field label={label(isAr, 'الموعد النهائي', 'Deadline')}>
              <NuqtaDatePicker
                value={goalDeadline}
                onChange={(e) => setGoalDeadline(e.target.value)}
                isAr={isAr}
                clearable
                min={goalStart || undefined}
              />
            </Field>
          </div>
        )}

        {kind === 'habit' && (
          <div className="tl-form-grid">
            <Field label={label(isAr, 'اسم العادة', 'Habit name')} className="tl-span-2" required htmlFor="tl-habit-name">
              <Input
                id="tl-habit-name"
                value={habitName}
                onChange={(e) => setHabitName(e.target.value)}
                placeholder={label(isAr, 'مثال: أقرأ ٢٠ صفحة', 'e.g. Read 20 pages')}
                autoFocus
              />
            </Field>
            <Field label={label(isAr, 'المجال', 'Category')}>
              <NuqtaSelect
                value={habitCategory}
                onChange={(e) => setHabitCategory(e.target.value)}
                ariaLabel={label(isAr, 'المجال', 'Category')}
                options={HABIT_CATEGORIES.map((c) => ({ value: c.value, label: isAr ? c.ar : c.en }))}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'وقت اليوم', 'Time of day')}>
              <NuqtaSelect
                value={habitTime}
                onChange={(e) => setHabitTime(e.target.value)}
                ariaLabel={label(isAr, 'وقت اليوم', 'Time of day')}
                options={HABIT_TIMES.map((t) => ({ value: t.value, label: isAr ? t.ar : t.en }))}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'التكرار', 'Recurrence')}>
              <NuqtaSelect
                value={habitFrequency}
                onChange={(e) => setHabitFrequency(e.target.value as 'daily' | 'weekdays' | 'custom')}
                ariaLabel={label(isAr, 'التكرار', 'Recurrence')}
                options={[
                  { value: 'daily', label: label(isAr, 'كل يوم', 'Every day') },
                  { value: 'weekdays', label: label(isAr, 'أيام العمل (السبت–الخميس)', 'Working days (Sat–Thu)') },
                  { value: 'custom', label: label(isAr, 'أيام محددة', 'Chosen days') }
                ]}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'الهدف المرتبط', 'Linked goal')}>
              <NuqtaSelect
                value={habitGoal}
                onChange={(e) => setHabitGoal(e.target.value)}
                ariaLabel={label(isAr, 'الهدف المرتبط', 'Linked goal')}
                options={[{ value: '', label: label(isAr, 'بدون هدف', 'No goal') }, ...goalOptions]}
                className="w-full"
              />
            </Field>
            {habitFrequency === 'custom' && (
              <div className="tl-form-grid tl-span-2">
                <span className="tl-form-caption">{label(isAr, 'أيام التكرار', 'Repeat on')}</span>
                <div className="tl-weekday-row">
                  {WEEK_DAY_ORDER.map((dow) => {
                    const on = habitDays.includes(dow);
                    return (
                      <button
                        key={dow}
                        type="button"
                        className={`tl-weekday${on ? ' is-on' : ''}`}
                        aria-pressed={on}
                        onClick={() =>
                          setHabitDays((prev) => (prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow]))
                        }
                      >
                        {weekDayLabel(dow, isAr)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <Field label={label(isAr, 'الإشارة اليومية', 'Daily cue')} className="tl-span-2">
              <Input
                value={habitAnchor}
                onChange={(e) => setHabitAnchor(e.target.value)}
                placeholder={label(isAr, 'بعد [حدث] -> أفعل [العادة]', 'After [event] -> I will [habit]')}
              />
            </Field>
          </div>
        )}

        {kind === 'project' && (
          <div className="tl-form-grid">
            <Field label={label(isAr, 'اسم المشروع', 'Project name')} className="tl-span-2" required htmlFor="tl-project-title">
              <Input id="tl-project-title" value={projectTitle} onChange={(e) => setProjectTitle(e.target.value)} autoFocus />
            </Field>
            <Field label={label(isAr, 'الوصف', 'Description')} className="tl-span-2">
              <Textarea rows={2} value={projectDescription} onChange={(e) => setProjectDescription(e.target.value)} />
            </Field>
            <Field label={label(isAr, 'المجال', 'Category')}>
              <NuqtaSelect
                value={projectCategory}
                onChange={(e) => setProjectCategory(e.target.value)}
                ariaLabel={label(isAr, 'المجال', 'Category')}
                options={PROJECT_CATEGORIES.map((c) => ({ value: c.value, label: isAr ? c.ar : c.en }))}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'الهدف المرتبط', 'Linked goal')}>
              <NuqtaSelect
                value={projectGoal}
                onChange={(e) => setProjectGoal(e.target.value)}
                ariaLabel={label(isAr, 'الهدف المرتبط', 'Linked goal')}
                options={[{ value: '', label: label(isAr, 'بدون هدف', 'No goal') }, ...goalOptions]}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'تاريخ البداية', 'Start date')}>
              <NuqtaDatePicker value={projectStart} onChange={(e) => setProjectStart(e.target.value)} isAr={isAr} clearable />
            </Field>
            <Field label={label(isAr, 'تاريخ الهدف', 'Target date')}>
              <NuqtaDatePicker
                value={projectTarget}
                onChange={(e) => setProjectTarget(e.target.value)}
                isAr={isAr}
                clearable
                min={projectStart || undefined}
              />
            </Field>
          </div>
        )}

        {kind === 'milestone' && (
          <div className="tl-form-grid">
            <Field label={label(isAr, 'الهدف الأب', 'Parent goal')} className="tl-span-2" required>
              <NuqtaSelect
                value={milestoneGoal}
                onChange={(e) => setMilestoneGoal(e.target.value)}
                ariaLabel={label(isAr, 'الهدف الأب', 'Parent goal')}
                placeholder={label(isAr, 'اختر هدفاً', 'Choose a goal')}
                options={goalOptions}
                className="w-full"
              />
            </Field>
            <Field label={label(isAr, 'عنوان المحطة', 'Milestone title')} className="tl-span-2" required htmlFor="tl-milestone-title">
              <Input id="tl-milestone-title" value={milestoneTitle} onChange={(e) => setMilestoneTitle(e.target.value)} />
            </Field>
            <Field label={label(isAr, 'التاريخ', 'Date')}>
              <NuqtaDatePicker value={milestoneDate} onChange={(e) => setMilestoneDate(e.target.value)} isAr={isAr} />
            </Field>
          </div>
        )}

        {error && (
          <p className="tl-form-error" role="alert">
            {error}
          </p>
        )}

        <footer className="tl-create-actions">
          <span className="tl-form-hint">
            {label(
              isAr,
              'كل ما تُنشئه هنا يبقى في وحدته الأصلية.',
              'Everything created here stays in its original module.'
            )}
          </span>
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>
            {label(isAr, 'إلغاء', 'Cancel')}
          </Button>
          <Button variant="primary" size="sm" type="submit" icon="plus">
            {label(isAr, 'إنشاء', 'Create')}
          </Button>
        </footer>
      </form>
    </section>
  );
};

export default TimelineCreatePanel;
