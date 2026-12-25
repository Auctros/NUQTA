import React, { useEffect, useMemo, useState } from 'react';
import { useNuqtaStore } from '../../store/nuqtaStore';
import { Badge, Button, Field, IconButton, Input, NuqtaDatePicker, NuqtaSelect, NuqtaTimePicker, ProgressBar } from '../ui';
import { feedback } from '../ui/dialogController';
import { localDateKey } from '../../lib/dateKey';
import { weekDayLabel } from '../../lib/week';
import { blockerNames, dependentTasks, sanitizeBlockedBy } from '../../lib/timeline/dependencies';
import { editCapability } from '../../lib/timeline/edit';
import type { TimelineItem } from '../../lib/timeline/types';
import type { PriorityLevel, ProjectPhase } from '../../types';

export interface TimelineInspectorProps {
  item: TimelineItem | null;
  isAr: boolean;
  onClose: () => void;
  onOpenSource: (item: TimelineItem) => void;
}

const formatMoment = (date: Date, allDay: boolean, isAr: boolean): string => {
  const day = date.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
  if (allDay) return day;
  const time = date.toLocaleTimeString(isAr ? 'ar-EG' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
};

const priorityOptions = (isAr: boolean) => [
  { value: '1', label: isAr ? 'عاجل ومهم' : 'Urgent & important' },
  { value: '2', label: isAr ? 'مهم' : 'Important' },
  { value: '3', label: isAr ? 'عاجل' : 'Urgent' },
  { value: '4', label: isAr ? 'عادي' : 'Neither' }
];

const recurrenceLabel = (habit: ReturnType<typeof useNuqtaStore.getState>['habits'][number], isAr: boolean): string => {
  const rule = habit.recurrence;
  if (rule?.freq === 'weekdays') return isAr ? 'أيام العمل (السبت–الخميس)' : 'Working days (Sat–Thu)';
  if (rule?.freq === 'weekly' || rule?.freq === 'custom') {
    const days = (rule.days ?? habit.customDays ?? []).map((dow) => weekDayLabel(dow, isAr)).join(isAr ? '، ' : ', ');
    return days || (isAr ? 'أيام محددة' : 'Chosen days');
  }
  if (rule?.freq === 'monthly') return isAr ? 'شهرياً' : 'Monthly';
  if (rule?.freq === 'interval') return isAr ? `كل ${rule.intervalDays ?? 1} يوم` : `Every ${rule.intervalDays ?? 1} days`;
  if (habit.frequency === 'weekdays') return isAr ? 'أيام العمل' : 'Working days';
  if (habit.frequency === 'custom') {
    const days = (habit.customDays ?? []).map((dow) => weekDayLabel(dow, isAr)).join(isAr ? '، ' : ', ');
    return days || (isAr ? 'أيام محددة' : 'Chosen days');
  }
  return isAr ? 'كل يوم' : 'Every day';
};

/**
 * The Timeline inspector.
 *
 * It is deliberately a *focused* surface, not a copy of the owning module. It shows
 * the facts the axis can explain, offers the edits the owning store action can
 * actually persist, and hands the reader back to the module for everything else.
 */
export const TimelineInspector: React.FC<TimelineInspectorProps> = ({
  item,
  isAr,
  onClose,
  onOpenSource
}) => {
  const tasks = useNuqtaStore((s) => s.tasks);
  const goals = useNuqtaStore((s) => s.goals);
  const projects = useNuqtaStore((s) => s.projects);
  const habits = useNuqtaStore((s) => s.habits);
  const updateTask = useNuqtaStore((s) => s.updateTask);
  const updateGoal = useNuqtaStore((s) => s.updateGoal);
  const updateProject = useNuqtaStore((s) => s.updateProject);
  const updateProjectPhase = useNuqtaStore((s) => s.updateProjectPhase);

  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDate, setTaskDate] = useState('');
  const [taskTime, setTaskTime] = useState('');
  const [taskMinutes, setTaskMinutes] = useState('');
  const [taskPriority, setTaskPriority] = useState('3');
  const [taskGoal, setTaskGoal] = useState('');
  const [taskProject, setTaskProject] = useState('');
  const [taskBlocker, setTaskBlocker] = useState('');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalStart, setGoalStart] = useState('');
  const [goalDeadline, setGoalDeadline] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [projectStart, setProjectStart] = useState('');
  const [projectTarget, setProjectTarget] = useState('');
  const [phaseTitle, setPhaseTitle] = useState('');

  const task = item?.domain === 'tasks' ? tasks.find((t) => t.id === item.entityId) : undefined;
  const goal = item?.domain === 'goals' ? goals.find((g) => g.id === item.entityId) : undefined;
  const project = item?.domain === 'projects' ? projects.find((p) => p.id === item.entityId) : undefined;
  const phase = project && item?.subEntityId ? project.phases.find((p) => p.id === item.subEntityId) : undefined;
  const habit = item?.domain === 'habits' ? habits.find((h) => h.id === item.entityId) : undefined;
  const milestone =
    goal && item?.id.includes(':milestone:')
      ? goal.milestones?.find((m) => item.id.endsWith(`:${m.id}`))
      : undefined;

  const capability = item ? editCapability(item) : null;
  const canEdit =
    Boolean(capability?.move) &&
    Boolean(item) &&
    (item!.domain === 'tasks' || item!.domain === 'goals' || item!.domain === 'projects');

  useEffect(() => {
    setEditing(false);
    setError('');
  }, [item?.id]);

  useEffect(() => {
    if (!editing || !item) return;
    if (item.domain === 'tasks' && task) {
      setTaskTitle(task.title);
      setTaskDate(task.scheduledDate ?? localDateKey(item.start));
      setTaskTime(task.scheduledTime ?? '');
      setTaskMinutes(String(task.estimatedMinutes ?? ''));
      setTaskPriority(String(task.priority));
      setTaskGoal(task.linkedGoalId ?? '');
      setTaskProject(task.projectId ?? '');
      setTaskBlocker(task.blockedBy?.[0] ?? '');
    } else if (item.domain === 'goals' && goal) {
      setGoalTitle(goal.title);
      setGoalStart(goal.startDate ?? '');
      setGoalDeadline(goal.deadline ?? '');
    } else if (item.domain === 'projects' && project) {
      setProjectTitle(phase?.title ?? project.title);
      setProjectStart((phase?.startDate ?? project.startDate) ?? '');
      setProjectTarget((phase?.targetDate ?? project.targetDate) ?? '');
      setPhaseTitle(phase?.title ?? '');
    }
  }, [editing, item, task, goal, project, phase]);

  const goalOptions = useMemo(
    () => goals.filter((g) => g.status !== 'archived').map((g) => ({ value: g.id, label: g.title })),
    [goals]
  );
  const projectOptions = useMemo(
    () => projects.filter((p) => p.status !== 'archived').map((p) => ({ value: p.id, label: p.title })),
    [projects]
  );
  const blockerOptions = useMemo(
    () =>
      tasks
        .filter((t) => t.id !== task?.id)
        .map((t) => ({ value: t.id, label: t.title })),
    [tasks, task?.id]
  );

  if (!item) {
    return (
      <aside className={`tl-inspector${item ? '' : ' is-empty'}`} id="tl-inspector" aria-label={isAr ? 'تفاصيل العنصر' : 'Item details'}>
        <div className="tl-inspector-empty">
          <span className="tl-inspector-orbit" aria-hidden="true">
            <span />
          </span>
          <p>{isAr ? 'اختر عنصرًا من المحور لعرض تفاصيله.' : 'Select an item on the canvas to see its details.'}</p>
          <span className="tl-inspector-kbd">{isAr ? 'نصيحة: انقر نقرًا مزدوجًا على مسار فارغ للإنشاء' : 'Tip: double-click an empty lane to create'}</span>
        </div>
      </aside>
    );
  }

  const title = milestone?.title ?? phase?.title ?? goal?.title ?? project?.title ?? task?.title ?? habit?.name ?? item.title;

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const t = (ar: string, en: string) => (isAr ? ar : en);

    if (item.domain === 'tasks' && task) {
      const nextTitle = taskTitle.trim();
      if (!nextTitle) return setError(t('العنوان مطلوب.', 'A title is required.'));
      if (!taskDate) return setError(t('التاريخ مطلوب.', 'A date is required.'));
      const blockedBy = sanitizeBlockedBy(task.id, taskBlocker ? [taskBlocker] : [], tasks);
      updateTask(task.id, {
        title: nextTitle,
        scheduledDate: taskDate,
        scheduledTime: taskTime || undefined,
        estimatedMinutes: Number(taskMinutes) > 0 ? Number(taskMinutes) : undefined,
        priority: Number(taskPriority) as PriorityLevel,
        linkedGoalId: taskGoal || undefined,
        projectId: taskProject || undefined,
        blockedBy: blockedBy.length ? blockedBy : undefined
      });
      feedback.success(t('حُدّثت المهمة.', 'Task updated.'));
      setEditing(false);
      return;
    }

    if (item.domain === 'goals' && goal) {
      const nextTitle = goalTitle.trim();
      if (!nextTitle) return setError(t('العنوان مطلوب.', 'A title is required.'));
      if (goalStart && goalDeadline && goalDeadline < goalStart) {
        return setError(t('الموعد النهائي قبل البداية.', 'The deadline is before the start.'));
      }
      updateGoal(goal.id, {
        title: nextTitle,
        startDate: goalStart || undefined,
        deadline: goalDeadline || undefined
      });
      feedback.success(t('حُدّث الهدف.', 'Goal updated.'));
      setEditing(false);
      return;
    }

    if (item.domain === 'projects' && project) {
      if (projectStart && projectTarget && projectTarget < projectStart) {
        return setError(t('تاريخ الهدف قبل البداية.', 'The target date is before the start.'));
      }
      if (phase) {
        const nextPhaseTitle = phaseTitle.trim();
        if (!nextPhaseTitle) return setError(t('عنوان المرحلة مطلوب.', 'A phase title is required.'));
        updateProjectPhase(project.id, phase.id, {
          title: nextPhaseTitle,
          startDate: projectStart || undefined,
          targetDate: projectTarget || undefined
        } as Partial<ProjectPhase>);
      } else {
        const nextTitle = projectTitle.trim();
        if (!nextTitle) return setError(t('عنوان المشروع مطلوب.', 'A project title is required.'));
        updateProject(project.id, {
          title: nextTitle,
          startDate: projectStart || undefined,
          targetDate: projectTarget || undefined
        });
      }
      feedback.success(t('حُدّث المشروع.', 'Project updated.'));
      setEditing(false);
    }
  };

  return (
    <aside className={`tl-inspector${item ? '' : ' is-empty'}`} id="tl-inspector" aria-label={isAr ? 'تفاصيل العنصر' : 'Item details'}>
      <div className="tl-inspector-head">
        <Badge tone={item.reality === 'actual' ? 'success' : 'brand'}>
          {item.reality === 'actual' ? (isAr ? 'فعلي' : 'Actual') : isAr ? 'مخطّط' : 'Planned'}
        </Badge>
        <div className="tl-inspector-head-actions">
          {canEdit && !editing && (
            <Button variant="ghost" size="sm" icon="edit" onClick={() => setEditing(true)}>
              {isAr ? 'تعديل' : 'Edit'}
            </Button>
          )}
          <IconButton icon="close" label={isAr ? 'إغلاق' : 'Close'} onClick={onClose} />
        </div>
      </div>

      <h2 className="tl-inspector-title">{title}</h2>
      {item.subtitle && <p className="tl-inspector-sub">{item.subtitle}</p>}

      {!editing && (
        <>
          <dl className="tl-facts">
            <div>
              <dt>{isAr ? 'البداية' : 'Starts'}</dt>
              <dd>{formatMoment(item.start, item.allDay, isAr)}</dd>
            </div>
            {item.end && (
              <div>
                <dt>{isAr ? 'النهاية' : 'Ends'}</dt>
                <dd>{formatMoment(item.end, item.allDay, isAr)}</dd>
              </div>
            )}
            {item.durationMinutes !== undefined && (
              <div>
                <dt>{isAr ? 'المدة' : 'Duration'}</dt>
                <dd>
                  {item.durationMinutes} {isAr ? 'دقيقة' : 'min'}
                </dd>
              </div>
            )}
            {item.facts?.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>

          {item.progress !== undefined && (
            <div className="tl-inspector-progress">
              <div className="tl-inspector-progress-label">
                <span>{isAr ? 'التقدم' : 'Progress'}</span>
                <strong>{Math.round(item.progress * 100)}%</strong>
              </div>
              <ProgressBar value={item.progress * 100} tone="brand" height={5} />
            </div>
          )}

          {task && item.reality === 'planned' && (
            <div className="tl-inspector-section">
              <h3>{isAr ? 'الاعتماديات' : 'Dependencies'}</h3>
              {blockerNames(task, tasks).length > 0 ? (
                <ul className="tl-inspector-list">
                  {blockerNames(task, tasks).map((name) => (
                    <li key={name}>{isAr ? `بانتظار: ${name}` : `Waiting on: ${name}`}</li>
                  ))}
                </ul>
              ) : (
                <p className="tl-muted-copy">{isAr ? 'لا توجد مهمة سابقة تحجب هذه.' : 'No blocking task.'}</p>
              )}
              {dependentTasks(task.id, tasks).length > 0 && (
                <ul className="tl-inspector-list">
                  {dependentTasks(task.id, tasks).map((dependent) => (
                    <li key={dependent.id}>{isAr ? `تحجب: ${dependent.title}` : `Blocks: ${dependent.title}`}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {goal && item.kind === 'range' && (
            <div className="tl-inspector-section">
              <h3>{isAr ? 'المحطات' : 'Milestones'}</h3>
              {(goal.milestones ?? []).length ? (
                <ul className="tl-inspector-list">
                  {(goal.milestones ?? []).map((m) => (
                    <li key={m.id}>
                      <span className={m.isCompleted ? 'is-done' : ''}>{m.title}</span>
                      {m.targetDate && <time>{m.targetDate}</time>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="tl-muted-copy">{isAr ? 'لا محطات بعد.' : 'No milestones yet.'}</p>
              )}
            </div>
          )}

          {habit && (
            <div className="tl-inspector-section">
              <h3>{isAr ? 'الإيقاع' : 'Rhythm'}</h3>
              <p className="tl-inspector-note">{recurrenceLabel(habit, isAr)}</p>
              <p className="tl-muted-copy">
                {isAr
                  ? `${habit.completedDates?.length ?? 0} إنجاز مسجل · سلسلة ${habit.currentStreak}`
                  : `${habit.completedDates?.length ?? 0} recorded completions · ${habit.currentStreak} streak`}
              </p>
            </div>
          )}

          {phase && (
            <div className="tl-inspector-section">
              <h3>{isAr ? 'المرحلة' : 'Phase'}</h3>
              <p className="tl-inspector-note">{project?.title}</p>
              <p className="tl-muted-copy">
                {phase.completedAt
                  ? isAr
                    ? 'مرحلة مكتملة — سجل فعلي.'
                    : 'Completed phase — recorded history.'
                  : isAr
                    ? 'مرحلة مخططة داخل المشروع.'
                    : 'Planned phase inside the project.'}
              </p>
            </div>
          )}

          {milestone && (
            <div className="tl-inspector-section">
              <h3>{isAr ? 'الهدف الأب' : 'Parent goal'}</h3>
              <p className="tl-inspector-note">{goal?.title}</p>
            </div>
          )}

          {!capability?.move && (capability?.readOnlyReasonAr || capability?.readOnlyReasonEn) && (
            <p className="tl-readonly">
              {isAr ? capability?.readOnlyReasonAr : capability?.readOnlyReasonEn}
            </p>
          )}

          <Button variant="secondary" size="sm" icon="arrow" onClick={() => onOpenSource(item)}>
            {isAr ? 'افتح في وحدته' : 'Open in its module'}
          </Button>
        </>
      )}

      {editing && (
        <form className="tl-inspector-edit" onSubmit={save}>
          {item.domain === 'tasks' && task && (
            <div className="tl-form-grid">
              <Field label={isAr ? 'العنوان' : 'Title'} className="tl-span-2">
                <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
              </Field>
              <Field label={isAr ? 'التاريخ' : 'Date'}>
                <NuqtaDatePicker value={taskDate} onChange={(e) => setTaskDate(e.target.value)} isAr={isAr} />
              </Field>
              <Field label={isAr ? 'الوقت' : 'Time'}>
                <NuqtaTimePicker value={taskTime} onChange={(e) => setTaskTime(e.target.value)} isAr={isAr} clearable />
              </Field>
              <Field label={isAr ? 'المدة (دقيقة)' : 'Minutes'}>
                <Input type="number" min={5} value={taskMinutes} onChange={(e) => setTaskMinutes(e.target.value)} />
              </Field>
              <Field label={isAr ? 'الأولوية' : 'Priority'}>
                <NuqtaSelect
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value)}
                  ariaLabel={isAr ? 'الأولوية' : 'Priority'}
                  options={priorityOptions(isAr)}
                  className="w-full"
                />
              </Field>
              <Field label={isAr ? 'الهدف' : 'Goal'}>
                <NuqtaSelect
                  value={taskGoal}
                  onChange={(e) => setTaskGoal(e.target.value)}
                  ariaLabel={isAr ? 'الهدف' : 'Goal'}
                  options={[{ value: '', label: isAr ? 'بدون هدف' : 'No goal' }, ...goalOptions]}
                  className="w-full"
                />
              </Field>
              <Field label={isAr ? 'المشروع' : 'Project'}>
                <NuqtaSelect
                  value={taskProject}
                  onChange={(e) => setTaskProject(e.target.value)}
                  ariaLabel={isAr ? 'المشروع' : 'Project'}
                  options={[{ value: '', label: isAr ? 'بدون مشروع' : 'No project' }, ...projectOptions]}
                  className="w-full"
                />
              </Field>
              <Field label={isAr ? 'بانتظار' : 'Blocked by'} className="tl-span-2">
                <NuqtaSelect
                  value={taskBlocker}
                  onChange={(e) => setTaskBlocker(e.target.value)}
                  ariaLabel={isAr ? 'بانتظار' : 'Blocked by'}
                  options={[{ value: '', label: isAr ? 'لا شيء' : 'Nothing' }, ...blockerOptions]}
                  className="w-full"
                />
              </Field>
            </div>
          )}

          {item.domain === 'goals' && goal && (
            <div className="tl-form-grid">
              <Field label={isAr ? 'العنوان' : 'Title'} className="tl-span-2">
                <Input value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} />
              </Field>
              <Field label={isAr ? 'البداية' : 'Start'}>
                <NuqtaDatePicker value={goalStart} onChange={(e) => setGoalStart(e.target.value)} isAr={isAr} clearable />
              </Field>
              <Field label={isAr ? 'الموعد النهائي' : 'Deadline'}>
                <NuqtaDatePicker value={goalDeadline} onChange={(e) => setGoalDeadline(e.target.value)} isAr={isAr} clearable />
              </Field>
            </div>
          )}

          {item.domain === 'projects' && project && (
            <div className="tl-form-grid">
              <Field label={isAr ? 'العنوان' : 'Title'} className="tl-span-2">
                <Input
                  value={phase ? phaseTitle : projectTitle}
                  onChange={(e) => (phase ? setPhaseTitle(e.target.value) : setProjectTitle(e.target.value))}
                />
              </Field>
              <Field label={isAr ? 'البداية' : 'Start'}>
                <NuqtaDatePicker value={projectStart} onChange={(e) => setProjectStart(e.target.value)} isAr={isAr} clearable />
              </Field>
              <Field label={isAr ? 'الهدف' : 'Target'}>
                <NuqtaDatePicker value={projectTarget} onChange={(e) => setProjectTarget(e.target.value)} isAr={isAr} clearable />
              </Field>
            </div>
          )}

          {error && (
            <p className="tl-form-error" role="alert">
              {error}
            </p>
          )}

          <div className="tl-inspector-edit-actions">
            <Button variant="ghost" size="sm" type="button" onClick={() => setEditing(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button variant="primary" size="sm" type="submit" icon="save">
              {isAr ? 'حفظ' : 'Save'}
            </Button>
          </div>
        </form>
      )}
    </aside>
  );
};

export default TimelineInspector;
