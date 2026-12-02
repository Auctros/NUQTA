import React from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { localDateKey, localDayFrom } from '../lib/dateKey';
import { isTaskActive, isTaskDone, isTaskPending } from '../lib/taskStatus';
import { QuickCaptureBar } from './QuickCaptureBar';
import { SpringCheck } from './ui';

/**
 * Dashboard — intentionally minimal for now.
 *
 * This is a temporary holding surface: a single narrow to-do panel that lists
 * today's tasks, captures a new one and completes them. All analytics moved to
 * Insights; the real dashboard design arrives in a later step.
 */
export const DashboardView: React.FC = () => {
  const { tasks, profile, toggleTaskStatus } = useNuqtaStore();
  const isAr = profile.language === 'ar';
  const todayStr = localDateKey();

  const todayTasks = tasks
    .filter(isTaskActive)
    .filter(
      (t) => t.scheduledDate === todayStr || (t.completedAt && localDayFrom(t.completedAt) === todayStr)
    );
  const orderedTasks = [...todayTasks.filter(isTaskPending), ...todayTasks.filter(isTaskDone)];

  return (
    <div className="w-full max-w-md" dir={isAr ? 'rtl' : 'ltr'}>
      <section
        aria-label={isAr ? 'قائمة مهام اليوم' : "Today's to-do list"}
        className="panel p-4 border border-[var(--border-default)] bg-[var(--surface-raised)] rounded-2xl space-y-3"
      >
        <h1 className="text-sm font-bold text-[var(--text-primary)] m-0">
          {isAr ? 'قائمة المهام' : 'To-do'}
        </h1>

        <QuickCaptureBar compact />

        {orderedTasks.length === 0 ? (
          <p className="text-xs text-[var(--text-tertiary)] text-center py-6 m-0">
            {isAr ? 'لا مهام لهذا اليوم بعد.' : 'No tasks for today yet.'}
          </p>
        ) : (
          <ul className="m-0 p-0 list-none space-y-1">
            {orderedTasks.map((task) => {
              const done = isTaskDone(task);
              return (
                <li key={task.id}>
                  <SpringCheck
                    checked={done}
                    onChange={() => toggleTaskStatus(task.id)}
                    label={task.title}
                    ariaLabel={isAr ? `إتمام: ${task.title}` : `Complete: ${task.title}`}
                    size="sm"
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
