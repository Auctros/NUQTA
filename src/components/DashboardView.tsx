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
    const rawText = input.trim();
    if (!rawText) return;

    const sourceInput = inputRef.current;
    const sourceRect = sourceInput?.getBoundingClientRect();
    const sourceStyle = sourceInput ? window.getComputedStyle(sourceInput) : null;
    const createdTask = addTaskFromNLP(rawText);

    // A lightweight text-flight overlay follows the created task into its row.
    // It stays DOM-only so the animation does not rerender or alter task state.
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (sourceRect && sourceInput && !prefersReducedMotion && typeof Element.prototype.animate === 'function') {
      const flight = document.createElement('span');
      flight.className = 'todo-text-flight';
      flight.textContent = createdTask.title;
      Object.assign(flight.style, {
        left: `${sourceRect.left}px`,
        top: `${sourceRect.top}px`,
        width: `${sourceRect.width}px`,
        height: `${sourceRect.height}px`,
        font: sourceStyle?.font ?? 'inherit',
        direction: sourceStyle?.direction ?? 'inherit'
      });
      document.body.appendChild(flight);

      requestAnimationFrame(() => {
        const target = Array.from(document.querySelectorAll<HTMLElement>('.dashboard-todo-list li'))
          .find((row) => row.dataset.taskId === createdTask.id);
        if (!target) {
          flight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' })
            .onfinish = () => flight.remove();
          return;
        }

        const targetRect = target.getBoundingClientRect();
        target.style.opacity = '0';
        flight.animate(
          [
            { left: `${sourceRect.left}px`, top: `${sourceRect.top}px`, width: `${sourceRect.width}px`, height: `${sourceRect.height}px`, opacity: 1, borderRadius: '12px' },
            { left: `${targetRect.left}px`, top: `${targetRect.top}px`, width: `${targetRect.width}px`, height: `${targetRect.height}px`, opacity: 1, borderRadius: '10px', offset: 0.78 },
            { left: `${targetRect.left}px`, top: `${targetRect.top}px`, width: `${targetRect.width}px`, height: `${targetRect.height}px`, opacity: 0, borderRadius: '10px' }
          ],
          { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
        ).onfinish = () => flight.remove();
        target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 170, delay: 360, fill: 'forwards', easing: 'ease-out' })
          .onfinish = () => { target.style.opacity = ''; };
      });
    }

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
                <li key={task.id} data-task-id={task.id}>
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
