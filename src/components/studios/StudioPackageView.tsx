import React, { useState } from 'react';
import { localDateKey } from '../../lib/dateKey';
import { isTaskDone, isTaskPending } from '../../lib/taskStatus';
import { useCompletionHold } from '../../lib/useCompletionHold';
import { NuqtaStorageEngine } from '../../lib/storage';
import { useNuqtaStore } from '../../store/nuqtaStore';
import type { StudioInstallation, Task } from '../../types';
import { isDeclarativeStudioPackage, type DeclarativeStudioPackage } from '../../../studio-marketplace/shared/schema';
import type { IconName } from '../NuqtaIcon';
import { NuqtaIcon } from '../NuqtaIcon';
import { feedback, SpringCheck } from '../ui';

const localized = (value: { en: string; ar: string }, isAr: boolean) => isAr ? value.ar : value.en;
const CATEGORY_NAMES = {
  productivity: { en: 'Productivity', ar: 'الإنتاجية' },
  wellbeing: { en: 'Wellbeing', ar: 'العافية' },
  learning: { en: 'Learning', ar: 'التعلّم' },
  creative: { en: 'Creative', ar: 'الإبداع' }
} as const;
type DeclarativeInstallation = Omit<StudioInstallation, 'package'> & { package: DeclarativeStudioPackage };

function isAvailableDeclarativeInstallation(
  installation: StudioInstallation | undefined
): installation is DeclarativeInstallation {
  return Boolean(installation &&
    isDeclarativeStudioPackage(installation.package) &&
    installation.installed !== false &&
    installation.enabled !== false);
}

const StudioTaskBlock: React.FC<{
  title: string;
  tasks: Task[];
  limit: number;
  isAr: boolean;
  onToggle: (id: string) => void;
  onAdd?: (event: React.FormEvent) => void;
  value: string;
  onValueChange: (value: string) => void;
}> = ({ title, tasks, limit, isAr, onToggle, onAdd, value, onValueChange }) => {
  const pending = tasks.filter(isTaskPending).slice(0, limit);
  const { rows, hold, isExiting } = useCompletionHold(pending, tasks, 620);
  return <section className="studio-block">
    <div className="studio-block-head"><h4>{title}</h4><span>{pending.length}</span></div>
    {rows.length ? <div className="studio-task-list">{rows.map((task) => <div className={`studio-task-row${isExiting(task.id) ? ' task-row-exiting' : ''}`} key={task.id}><SpringCheck checked={isTaskDone(task)} onChange={() => { if (!isTaskDone(task)) hold(task.id, pending.findIndex((item) => item.id === task.id)); onToggle(task.id); }} label={task.title} ariaLabel={isAr ? `إتمام: ${task.title}` : `Complete: ${task.title}`} size="sm" /></div>)}</div> : <p className="studio-muted">{isAr ? 'لا توجد مهام معلقة. أضف خطوة تالية صغيرة.' : 'Nothing pending here. Add one small next step.'}</p>}
    {onAdd && <form className="studio-task-form" onSubmit={onAdd}><input value={value} onChange={(event) => onValueChange(event.target.value)} aria-label={isAr ? 'مهمة جديدة' : 'New task'} placeholder={isAr ? 'أضف مهمة إلى نقطة…' : 'Add a task to NUQTA…'} /><button className="btn small primary" type="submit" disabled={!value.trim()}><NuqtaIcon name="plus" className="w-3.5 h-3.5" /> {isAr ? 'أضف' : 'Add'}</button></form>}
  </section>;
};

function renderStudioBlock(
  block: DeclarativeStudioPackage['blocks'][number],
  index: number,
  installation: DeclarativeInstallation,
  isAr: boolean,
  data: {
    tasks: Task[];
    habits: ReturnType<typeof useNuqtaStore.getState>['habits'];
    expenses: ReturnType<typeof useNuqtaStore.getState>['expenses'];
    goals: ReturnType<typeof useNuqtaStore.getState>['goals'];
    notes: Record<string, string>;
    onToggleTask: (id: string) => void;
    onAddTask: (event: React.FormEvent) => void;
    taskDraft: string;
    setTaskDraft: (value: string) => void;
    saveNote: (noteId: string, value: string) => void;
  }) {
  const { tasks, habits, expenses, goals } = data;
  const key = `${block.type}-${index}`;
  if (block.type === 'intro') return <section className="studio-block" key={key}><h4>{localized(block.title, isAr)}</h4><p>{localized(block.body, isAr)}</p></section>;
  if (block.type === 'task-list') return installation.package.permissions.includes('tasks:read')
    ? <StudioTaskBlock key={key} title={localized(block.title, isAr)} tasks={tasks} limit={block.limit ?? 8} isAr={isAr} onToggle={data.onToggleTask} onAdd={installation.package.permissions.includes('tasks:write') ? data.onAddTask : undefined} value={data.taskDraft} onValueChange={data.setTaskDraft} />
    : <section className="studio-block" key={key}><h4>{localized(block.title, isAr)}</h4><p className="studio-muted">{isAr ? 'لم تُمنح صلاحية المهام.' : 'Task access was not granted.'}</p></section>;
  if (block.type === 'habit-summary') return <section className="studio-block" key={key}><div className="studio-block-head"><h4>{localized(block.title, isAr)}</h4><span>{habits.length}</span></div>{installation.package.permissions.includes('habits:read') ? <p className="studio-muted">{isAr ? `${habits.filter((habit) => habit.completedDates.includes(localDateKey())).length} عادات مكتملة اليوم` : `${habits.filter((habit) => habit.completedDates.includes(localDateKey())).length} habits completed today`}</p> : <p className="studio-muted">{isAr ? 'لم تُمنح صلاحية العادات.' : 'Habit access was not granted.'}</p>}</section>;
  if (block.type === 'expense-summary') {
    const monthKey = localDateKey().slice(0, 7);
    const monthExpenses = expenses.filter((expense) => expense.date.startsWith(monthKey));
    const outgoing = monthExpenses.filter((expense) => expense.type === 'expense').reduce((sum, expense) => sum + expense.amount, 0);
    const incoming = monthExpenses.filter((expense) => expense.type === 'income').reduce((sum, expense) => sum + expense.amount, 0);
    const amountLabel = (amount: number) => new Intl.NumberFormat(isAr ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 }).format(amount);
    return <section className="studio-block" key={key}><div className="studio-block-head"><h4>{localized(block.title, isAr)}</h4><span>{monthExpenses.length}</span></div>{installation.package.permissions.includes('expenses:read') ? <div className="studio-finance-summary"><div><span>{isAr ? 'مصروفات هذا الشهر' : 'Spent this month'}</span><strong>{amountLabel(outgoing)}</strong></div><div><span>{isAr ? 'دخل هذا الشهر' : 'Income this month'}</span><strong>{amountLabel(incoming)}</strong></div></div> : <p className="studio-muted">{isAr ? 'لم تُمنح صلاحية المصروفات.' : 'Expense access was not granted.'}</p>}</section>;
  }
  if (block.type === 'goal-list') return <section className="studio-block" key={key}><div className="studio-block-head"><h4>{localized(block.title, isAr)}</h4><span>{goals.filter((goal) => goal.status === 'active').length}</span></div>{installation.package.permissions.includes('goals:read') ? goals.filter((goal) => goal.status === 'active').slice(0, block.limit ?? 5).map((goal) => <p className="studio-goal-row" key={goal.id}><NuqtaIcon name="target" className="w-3.5 h-3.5" />{goal.title}</p>) : <p className="studio-muted">{isAr ? 'لم تُمنح صلاحية الأهداف.' : 'Goal access was not granted.'}</p>}</section>;
  return <section className="studio-block" key={key}><label className="studio-field-label" htmlFor={`studio-note-${installation.id}-${block.id}`}>{localized(block.title, isAr)}</label><textarea id={`studio-note-${installation.id}-${block.id}`} defaultValue={data.notes[block.id] ?? ''} placeholder={localized(block.placeholder, isAr)} onBlur={(event) => data.saveNote(block.id, event.currentTarget.value)} /></section>;
}

export const StudioPackageView: React.FC<{
  installationId: string;
  isAr: boolean;
}> = ({ installationId, isAr }) => {
  const tasks = useNuqtaStore((state) => state.tasks);
  const habits = useNuqtaStore((state) => state.habits);
  const expenses = useNuqtaStore((state) => state.expenses);
  const goals = useNuqtaStore((state) => state.goals);
  const createTask = useNuqtaStore((state) => state.createTask);
  const toggleTaskStatus = useNuqtaStore((state) => state.toggleTaskStatus);
  const [taskDraft, setTaskDraft] = useState('');
  const installation = NuqtaStorageEngine.getStudioInstallations().find((item) => item.id === installationId);

  if (!isAvailableDeclarativeInstallation(installation)) {
    return <p role="status">{isAr ? 'هذا الاستوديو غير متاح.' : 'This studio is unavailable.'}</p>;
  }

  const label = (en: string, ar: string) => isAr ? ar : en;
  const saveNote = (noteId: string, value: string) => {
    if (!NuqtaStorageEngine.saveStudioNote(installation.id, noteId, value)) {
      feedback.error(label('Could not save this studio note.', 'تعذر حفظ ملاحظة الاستوديو.'));
      return;
    }
  };
  const onAddTask = (event: React.FormEvent) => {
    event.preventDefault();
    const title = taskDraft.trim();
    if (!title || !installation.package.permissions.includes('tasks:write')) return;
    createTask({ title, notes: `${label('Created from studio:', 'أُنشئت من الاستوديو:')} ${localized(installation.package.name, isAr)}`, tags: [`studio:${installation.id}`] });
    setTaskDraft('');
    feedback.success(label('Added to your NUQTA tasks.', 'أُضيفت المهمة إلى قائمة مهامك.'));
  };

  const rendererData = {
    tasks, habits, expenses, goals, notes: NuqtaStorageEngine.getStudioNotes(installation.id),
    onToggleTask: toggleTaskStatus, onAddTask,
    taskDraft, setTaskDraft, saveNote
  };
  const hasNotes = installation.package.blocks.some((block) => block.type === 'personal-note');

  return <div className="studio-runtime">
    <div className="studio-runtime-title"><span className="studio-runtime-icon"><NuqtaIcon name={installation.package.icon as IconName} className="w-5 h-5" /></span><div><span className="extensions-category-label">{localized(CATEGORY_NAMES[installation.package.category], isAr)} · v{installation.package.version}</span><h3>{localized(installation.package.name, isAr)}</h3><p>{localized(installation.package.description, isAr)}</p></div></div>
    <div className="studio-runtime-blocks">{installation.package.blocks.map((block, index) => renderStudioBlock(block, index, installation, isAr, rendererData))}</div>
    <p className="studio-local-note"><NuqtaIcon name="lock" className="w-3.5 h-3.5" />{hasNotes
      ? label('Tasks you complete are updated in your NUQTA task list. Studio notes are stored locally and kept if the package is removed.', 'المهام التي تنجزها تتحدث في قائمة نقطة. تُحفظ ملاحظات الاستوديو محليًا وتبقى عند إزالة الحزمة.')
      : label('Tasks you complete are updated in your NUQTA task list.', 'المهام التي تنجزها تتحدث في قائمة نقطة.')}</p>
  </div>;
};
