import React, { useEffect, useRef, useState } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { localDateKey, localDayFrom } from '../lib/dateKey';
import { isTaskActive, isTaskDone, isTaskPending } from '../lib/taskStatus';
import { isHabitDueOn } from '../lib/habitSchedule';
import { useNavigation } from '../lib/useNavigation';
import { NuqtaIcon } from './NuqtaIcon';
import { SpringCheck } from './ui';

export const DashboardView: React.FC = () => {
  const { tasks, habits, goals, profile, toggleTaskStatus, addTaskFromNLP, requestFocus } = useNuqtaStore();
  const { navigate } = useNavigation();
  const isAr = profile.language === 'ar';
  const todayKey = localDateKey();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (captureOpen) inputRef.current?.focus();
  }, [captureOpen]);

  const todayTasks = tasks
    .filter(isTaskActive)
    .filter((task) => task.scheduledDate === todayKey || (task.completedAt && localDayFrom(task.completedAt) === todayKey));
  const pendingTasks = todayTasks.filter(isTaskPending).sort((a, b) => a.priority - b.priority);
  const completedCount = todayTasks.filter(isTaskDone).length;
  const todayHabits = habits.filter((habit) => !habit.isArchived && habit.status !== 'paused' && isHabitDueOn(habit, todayKey));
  const completedHabits = todayHabits.filter((habit) => habit.completedDates.includes(todayKey)).length;
  const activeGoals = goals.filter((goal) => goal.status === 'active').length;
  const progress = todayTasks.length ? Math.round((completedCount / todayTasks.length) * 100) : 0;
  const dateLabel = new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-GB', {
    weekday: 'long', day: 'numeric', month: 'long'
  }).format(new Date());

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const title = input.trim();
    if (!title) return;
    addTaskFromNLP(title);
    setInput('');
    setCaptureOpen(false);
  };

  return (
    <div className="dashboard-home" dir={isAr ? 'rtl' : 'ltr'}>
      <header className="dashboard-home-header">
        <div>
          <div className="dashboard-date"><span className="dashboard-date-mark" aria-hidden="true" />{dateLabel}</div>
          <h1>{isAr ? 'مساحة يومك' : 'Your day, in focus'}</h1>
          <p>{isAr ? 'خطوة واضحة في كل مرة. يومك ملكك.' : 'One clear step at a time. Make the day yours.'}</p>
        </div>
        <button
          className="dashboard-add-button"
          type="button"
          aria-expanded={captureOpen}
          aria-controls={captureOpen ? 'dashboard-task-capture' : undefined}
          aria-label={captureOpen ? (isAr ? 'إغلاق إضافة المهمة' : 'Close task entry') : (isAr ? 'إضافة مهمة' : 'Add a task')}
          onClick={() => { setCaptureOpen((open) => !open); setInput(''); }}
        >
          <NuqtaIcon name={captureOpen ? 'close' : 'plus'} className="w-4 h-4" />
          <span>{captureOpen ? (isAr ? 'إغلاق' : 'Close') : (isAr ? 'مهمة جديدة' : 'New task')}</span>
        </button>
      </header>

      {captureOpen && (
        <form id="dashboard-task-capture" className="dashboard-capture" onSubmit={handleSubmit}>
          <label className="sr-only" htmlFor="dashboard-task-input">{isAr ? 'وصف المهمة' : 'Task description'}</label>
          <input
            ref={inputRef}
            id="dashboard-task-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={isAr ? 'ما الذي تريد إنجازه؟' : 'What would you like to get done?'}
            onKeyDown={(event) => { if (event.key === 'Escape') { setCaptureOpen(false); setInput(''); } }}
          />
          <button className="dashboard-capture-submit" disabled={!input.trim()} type="submit">{isAr ? 'إضافة' : 'Add task'}</button>
        </form>
      )}

      <section className="dashboard-overview" aria-label={isAr ? 'ملخص اليوم' : 'Today overview'}>
        <div className="dashboard-focus-card">
          <div className="dashboard-focus-topline">
            <span className="dashboard-focus-kicker"><NuqtaIcon name="sparkle" className="w-4 h-4" />{isAr ? 'ابدأ بما يهم' : 'START WITH WHAT MATTERS'}</span>
            <span className="dashboard-focus-count">{isAr ? `${pendingTasks.length} مهام متبقية` : `${pendingTasks.length} left today`}</span>
          </div>
          {pendingTasks[0] ? (
            <>
              <h2>{pendingTasks[0].title}</h2>
              <p>{pendingTasks[0].estimatedMinutes
                ? (isAr ? `حوالي ${pendingTasks[0].estimatedMinutes} دقيقة تكفي للبدء.` : `About ${pendingTasks[0].estimatedMinutes} minutes to get started.`)
                : (isAr ? 'ابدأ بها، وبعدها اختر خطوتك التالية.' : 'Start here, then choose your next step.')}</p>
              <div className="dashboard-focus-actions">
                <button type="button" className="dashboard-primary-action" onClick={() => { requestFocus('tasks', pendingTasks[0].id); navigate('tasks'); }}>
                  {isAr ? 'افتح المهمة' : 'Open task'}<NuqtaIcon name={isAr ? 'chevronLeft' : 'chevronRight'} className="w-4 h-4" />
                </button>
                <span className="dashboard-focus-hint"><NuqtaIcon name="clock" className="w-3.5 h-3.5" />{isAr ? 'تقدم هادئ، بلا استعجال' : 'Steady progress, no rush'}</span>
              </div>
            </>
          ) : (
            <>
              <h2>{isAr ? (todayTasks.length ? 'أنجزت مهام اليوم.' : 'ابدأ يومك بخطوة واحدة.') : (todayTasks.length ? 'You’ve cleared today’s tasks.' : 'Choose one small first step.')}</h2>
              <p>{isAr ? 'أضف مهمة أو انتقل إلى مساحة التخطيط.' : 'Add a task or head to your planning space.'}</p>
              <div className="dashboard-focus-actions">
                <button type="button" className="dashboard-primary-action" onClick={() => setCaptureOpen(true)}>
                {isAr ? 'أضف أول مهمة' : 'Add your first task'}<NuqtaIcon name="plus" className="w-4 h-4" />
                </button>
                <button type="button" className="dashboard-secondary-action" onClick={() => navigate('tasks')}>{isAr ? 'عرض التخطيط' : 'View planning'}</button>
              </div>
            </>
          )}
          <div className="dashboard-focus-orbit" aria-hidden="true"><span /><span /><span /></div>
        </div>

        <aside className="dashboard-progress-card">
          <div className="dashboard-progress-heading"><span>{isAr ? 'إيقاع اليوم' : 'TODAY’S RHYTHM'}</span><NuqtaIcon name="chart" className="w-4 h-4" /></div>
          <div className="dashboard-progress-value"><strong>{progress}<small>%</small></strong><span>{isAr ? 'من المهام' : 'of tasks done'}</span></div>
          <div className="dashboard-progress-track" role="progressbar" aria-label={isAr ? 'إنجاز مهام اليوم' : 'Today’s task progress'} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="dashboard-progress-foot"><span>{isAr ? 'المهام' : 'Tasks'}</span><strong>{completedCount}<i> / </i>{todayTasks.length}</strong></div>
          <div className="dashboard-progress-foot"><span>{isAr ? 'العادات' : 'Habits'}</span><strong>{completedHabits}<i> / </i>{todayHabits.length}</strong></div>
          <button type="button" className="dashboard-link-action" onClick={() => navigate('habits')}>{isAr ? 'راجع عاداتك' : 'Check your habits'}<NuqtaIcon name={isAr ? 'chevronLeft' : 'chevronRight'} className="w-3.5 h-3.5" /></button>
        </aside>
      </section>

      <section className="dashboard-lower-grid">
        <div className="dashboard-tasks-panel">
          <div className="dashboard-section-heading">
            <div><span className="dashboard-section-kicker">{isAr ? 'خطواتك التالية' : 'YOUR NEXT STEPS'}</span><h2>{isAr ? 'مهام اليوم' : 'Today’s tasks'}</h2></div>
            <button type="button" onClick={() => navigate('tasks')}>{isAr ? 'كل المهام' : 'All tasks'}<NuqtaIcon name="arrow" className="w-3.5 h-3.5" /></button>
          </div>
          {todayTasks.length ? (
            <ul className="dashboard-task-list">
              {todayTasks.slice(0, 5).map((task) => (
                <li key={task.id} className={isTaskDone(task) ? 'is-done' : ''}>
                  <SpringCheck checked={isTaskDone(task)} onChange={() => toggleTaskStatus(task.id)} label={task.title} ariaLabel={isAr ? `إتمام: ${task.title}` : `Complete: ${task.title}`} size="sm" />
                  {task.scheduledTime && <span className="dashboard-task-time">{task.scheduledTime}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="dashboard-empty-tasks"><span><NuqtaIcon name="check" className="w-4 h-4" /></span><p>{isAr ? 'قائمتك هادئة الآن. أضف ما تريد إنجازه اليوم.' : 'A clear list. Add what you want to accomplish today.'}</p><button type="button" onClick={() => setCaptureOpen(true)}>{isAr ? 'أضف مهمة' : 'Add a task'}<NuqtaIcon name="plus" className="w-3.5 h-3.5" /></button></div>
          )}
          {todayTasks.length > 5 && <p className="dashboard-more-tasks">{isAr ? `و${todayTasks.length - 5} مهام أخرى` : `And ${todayTasks.length - 5} more tasks`}</p>}
        </div>

        <aside className="dashboard-continue-panel">
          <div className="dashboard-section-heading"><div><span className="dashboard-section-kicker">{isAr ? 'مساحاتك' : 'YOUR SPACES'}</span><h2>{isAr ? 'واصل من هنا' : 'Pick up where you left off'}</h2></div></div>
          <button type="button" className="dashboard-space-link" onClick={() => navigate('quran')}>
            <span className="dashboard-space-icon"><NuqtaIcon name="book-open" className="w-5 h-5" /></span>
            <span><strong>{isAr ? 'حفظ القرآن' : 'Quran memorization'}</strong><small>{isAr ? 'حفظ ومراجعة على وتيرتك' : 'Memorize and revise at your pace'}</small></span>
            <NuqtaIcon name={isAr ? 'chevronLeft' : 'chevronRight'} className="w-4 h-4" />
          </button>
          <div className="dashboard-small-stat"><span>{isAr ? 'أهداف نشطة' : 'Active goals'}</span><strong>{activeGoals}</strong><NuqtaIcon name="target" className="w-4 h-4" /></div>
          <button type="button" className="dashboard-link-action" onClick={() => navigate('goals')}>{isAr ? 'افتح أهدافك' : 'See your goals'}<NuqtaIcon name={isAr ? 'chevronLeft' : 'chevronRight'} className="w-3.5 h-3.5" /></button>
        </aside>
      </section>
    </div>
  );
};
