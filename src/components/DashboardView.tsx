import React, { useEffect, useRef, useState } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { localDateKey, localDayFrom } from '../lib/dateKey';
import { isTaskActive, isTaskDone, isTaskPending } from '../lib/taskStatus';
import { SpringCheck } from './ui';

/** A minimal, centered dashboard to-do surface with an expanding quick capture. */
export const DashboardView: React.FC = () => {
  const { tasks, profile, toggleTaskStatus, addTaskFromNLP } = useNuqtaStore();
  const isAr = profile.language === 'ar';
  const todayStr = localDateKey();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const captureRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (captureOpen) inputRef.current?.focus();
  }, [captureOpen]);

  useEffect(() => {
    if (!captureOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!captureRootRef.current?.contains(event.target as Node)) {
        setInput('');
        setCaptureOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [captureOpen]);

  const todayTasks = tasks
    .filter(isTaskActive)
    .filter(
      (t) => t.scheduledDate === todayStr || (t.completedAt && localDayFrom(t.completedAt) === todayStr)
    );
  const orderedTasks = [...todayTasks.filter(isTaskPending), ...todayTasks.filter(isTaskDone)];

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!input.trim()) return;
    addTaskFromNLP(input);
    setInput('');
    setCaptureOpen(false);
  };

  const closeCapture = () => {
    setInput('');
    setCaptureOpen(false);
  };

  return (
    <div className="dashboard-todo-page" dir={isAr ? 'rtl' : 'ltr'}>
      <section aria-label={isAr ? 'قائمة مهام اليوم' : "Today's to-do list"} className="dashboard-todo">
        <header className="dashboard-todo-heading">
          <h1>{isAr ? 'قائمة المهام' : 'To-do list'}</h1>
          <div className="todo-capture-slot" ref={captureRootRef}>
          {!captureOpen ? (
            <button
              type="button"
              className="todo-capture-trigger"
              aria-label={isAr ? 'إضافة مهمة' : 'Add a task'}
              aria-expanded={false}
              onClick={() => setCaptureOpen(true)}
            >
              <span aria-hidden="true">+</span>
            </button>
          ) : (
            <form className="todo-capture-expanded" onSubmit={handleSubmit}>
              <input
                ref={inputRef}
                id="quick-capture-input"
                type="text"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={isAr ? 'أضف مهمة…' : 'Add a task…'}
                aria-label={isAr ? 'نص المهمة' : 'Task description'}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    closeCapture();
                  }
                }}
              />
              <button type="submit" disabled={!input.trim()} aria-label={isAr ? 'حفظ المهمة' : 'Save task'}>
                <span aria-hidden="true">↵</span>
              </button>
              <button type="button" className="todo-capture-close" onClick={closeCapture} aria-label={isAr ? 'إغلاق' : 'Close'}>
                <span aria-hidden="true">×</span>
              </button>
            </form>
          )}
          </div>
        </header>

        {orderedTasks.length === 0 ? (
          <p className="dashboard-todo-empty">{isAr ? 'لا مهام لهذا اليوم بعد.' : 'No tasks for today yet.'}</p>
        ) : (
          <ul className="dashboard-todo-list">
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
