import { localDateKey } from '../lib/dateKey';
import { isTaskPending } from '../lib/taskStatus';
import React, { useState, useEffect } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { NuqtaIcon } from './NuqtaIcon';
import confetti from 'canvas-confetti';
import { NuqtaNotificationEngine } from '../lib/notifications';
import { NuqtaSelect } from './ui';
import { publishFocusSignal } from '../lib/companion/session';
import { useWorkspaceTabGuard } from '../lib/workspaceTabGuards';

export const FocusView: React.FC = () => {
  const { tasks, focusSessions, logFocusSession, updateFocusSession, profile, setActiveNavTab } = useNuqtaStore();
  const isAr = profile.language === 'ar';

  const [mode, setMode] = useState<'focus' | 'shortBreak' | 'longBreak'>('focus');
  const [preset, setPreset] = useState<number>(25);
  const [remaining, setRemaining] = useState<number>(25 * 60);
  const [running, setRunning] = useState<boolean>(false);
  const [taskId, setTaskId] = useState<string>('');
  const [beforeMood, setBeforeMood] = useState<number>(3);
  const [distractions, setDistractions] = useState<number>(0);
  const [showDistractionCheckIn, setShowDistractionCheckIn] = useState(false);
  const [distractionLevel, setDistractionLevel] = useState<0 | 1 | 2 | 3 | 4 | 5>(0);
  const [focusQuality, setFocusQuality] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [postMood, setPostMood] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [distractionSources, setDistractionSources] = useState<string[]>([]);
  const [pendingFocusSession, setPendingFocusSession] = useState<null | { id: string; durationMinutes: number }>(null);
  const [completedAt, setCompletedAt] = useState<number | null>(null);
  useWorkspaceTabGuard('focus', running || pendingFocusSession !== null);

  const todayStr = localDateKey();
  const focusTask = tasks.find((task) => task.id === taskId);

  // Publish the timer snapshot for the floating companion. The companion never
  // touches the timer; this is a one-way signal, cleared when the view unmounts.
  useEffect(() => {
    publishFocusSignal({
      active: true,
      mode,
      running,
      remaining,
      total: preset * 60,
      task: focusTask ? { title: focusTask.title, tags: focusTask.tags } : null,
      completedAt
    });
  }, [mode, running, remaining, preset, focusTask, completedAt]);

  useEffect(() => () => publishFocusSignal(null), []);

  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (running && remaining > 0) {
      timer = setInterval(() => {
        setRemaining((r) => r - 1);
      }, 1000);
    } else if (running && remaining <= 0) {
      setRunning(false);
      handleFinishSession();
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [running, remaining]);

  const setTimerPreset = (minutes: number, newMode: 'focus' | 'shortBreak' | 'longBreak' = 'focus') => {
    setRunning(false);
    setMode(newMode);
    setPreset(minutes);
    setRemaining(minutes * 60);
    setCompletedAt(null);
  };

  const handleFinishSession = () => {
    if (mode === 'focus') {
      const selectedTask = tasks.find((t) => t.id === taskId);
      const minutesSpent = Math.max(1, Math.round((preset * 60 - remaining) / 60));
      const id = logFocusSession({
        taskId: taskId || undefined,
        taskTitle: selectedTask?.title,
        durationMinutes: minutesSpent,
        targetMinutes: preset,
        interruptionCount: distractions,
        preMood: beforeMood as 1 | 2 | 3 | 4 | 5,
        productivityScore: 3
      });
      setPendingFocusSession({ id, durationMinutes: minutesSpent });
      setDistractionLevel(0);
      setFocusQuality(3);
      setPostMood(beforeMood as 1 | 2 | 3 | 4 | 5);
      setDistractionSources([]);
      setShowDistractionCheckIn(true);
      setCompletedAt(Date.now());
    } else {
      NuqtaNotificationEngine.notify({
        title: isAr ? 'انتهت الاستراحة · جاهز للعودة؟' : 'Break Ended · Ready to resume?',
        body: isAr ? 'استعد لجلسة التركيز القادمة بصفاء ذهني.' : 'Refreshed and ready for your next focused sprint.',
        tag: 'break-complete', chime: 'break-start'
      });
    }
    setRunning(false);
    setRemaining(preset * 60);
    setDistractions(0);
  };

  const submitDistractionCheckIn = () => {
    if (!pendingFocusSession) return;
    updateFocusSession(pendingFocusSession.id, {
      distractionLevel,
      focusQuality,
      distractionSources,
      postMood,
      productivityScore: focusQuality
    });
    setShowDistractionCheckIn(false);
    setPendingFocusSession(null);
    NuqtaNotificationEngine.notify({
      title: isAr ? 'اكتملت جلسة التركيز!' : 'Focus Session Completed!',
      body: isAr ? `سجلت ${pendingFocusSession.durationMinutes} دقيقة. خذ استراحة مستحقة.` : `Logged ${pendingFocusSession.durationMinutes} minutes. Time for a break.`,
      tag: 'focus-complete', chime: 'focus-complete'
    });
    try { confetti({ particleCount: 45, spread: 60, origin: { y: 0.65 } }); } catch {}
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const totalTimeSeconds = preset * 60;
  const progressRatio = totalTimeSeconds > 0 ? ((totalTimeSeconds - remaining) / totalTimeSeconds) * 100 : 0;

  // Today sessions stats
  const todaySessions = focusSessions.filter((s) => s.completedAt?.startsWith(todayStr));
  const todayMinutes = todaySessions.reduce((acc, s) => acc + s.durationMinutes, 0);
  const targetMinutes = 120; // 2 hours target
  const targetPct = Math.min(100, Math.round((todayMinutes / targetMinutes) * 100));

  return (
    <div className="space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Page Heading */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="line"></span>
            <span>NUQTA / ATTENTION</span>
          </div>
          <h1>{isAr ? 'التركيز والانتباه' : 'Focus & Attention'}</h1>
          <p>
            {isAr
              ? 'مساحة هادئة للعمل العميق بعيدًا عن التشتت والمقاطعات.'
              : 'A calibrated container for deep work, flow state, and cognitive protection.'}
          </p>
        </div>
        <div className="heading-actions">
          <button className="btn subtle" onClick={() => setActiveNavTab('tasks')}>
            <span>{isAr ? 'اختيار مهمة من القائمة' : 'Choose Task'}</span>
            <NuqtaIcon name="arrow" className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="focus-layout">
        {/* Left Timer Panel */}
        <section className="panel timer-panel">
          <span className="tag green">
            <NuqtaIcon name="sparkle" className="w-3.5 h-3.5" /> {mode === 'focus' ? (isAr ? 'جلسة تركيز' : 'Focus Session') : (isAr ? 'استراحة' : 'Break')}
          </span>

          <div className="timer-mode-label">
            {mode === 'focus'
              ? isAr ? 'عمل عميق وتركيز ذهني' : 'Deep Work Mode'
              : mode === 'shortBreak'
              ? isAr ? 'استراحة قصيرة (5 دقائق)' : 'Short Break (5 mins)'
              : isAr ? 'استراحة طويلة (15 دقيقة)' : 'Long Recovery Break'}
          </div>

          <div
            className="timer-ring"
            style={{
              background: `conic-gradient(var(--accent-strong) ${progressRatio}%, var(--track-strong) 0)`
            }}
          >
            <div className="timer-readout">
              {formatTime(remaining)}
              <small>{running ? (isAr ? 'قيد الجريان...' : 'Focusing...') : (isAr ? 'دقائق' : 'minutes')}</small>
            </div>
          </div>

          {/* Focus Presets */}
          <div className="timer-presets">
            {[25, 50, 90].map((n) => (
              <button
                key={n}
                onClick={() => setTimerPreset(n, 'focus')}
                className={mode === 'focus' && preset === n ? 'active' : ''}
              >
                {n} {isAr ? 'د' : 'min'}
              </button>
            ))}
          </div>

          {/* Break Presets */}
          <div className="timer-presets" style={{ marginTop: '9px' }}>
            <button
              onClick={() => setTimerPreset(5, 'shortBreak')}
              className={mode === 'shortBreak' ? 'active' : ''}
            >
              {isAr ? 'استراحة قصيرة · 5' : 'Short Break · 5'}
            </button>
            <button
              onClick={() => setTimerPreset(15, 'longBreak')}
              className={mode === 'longBreak' ? 'active' : ''}
            >
              {isAr ? 'استراحة طويلة · 15' : 'Long Break · 15'}
            </button>
          </div>

          {/* Timer Controls */}
          <div className="timer-controls">
            <button
              className="btn primary"
              onClick={() => {
                if (!running) setCompletedAt(null);
                setRunning(!running);
              }}
            >
              {running ? (isAr ? 'إيقاف مؤقت' : 'Pause') : remaining < preset * 60 ? (isAr ? 'استئناف' : 'Resume') : (isAr ? 'ابدأ الجلسة' : 'Start Focus')}
            </button>
            <button
              className="btn subtle"
              onClick={() => {
                setRunning(false);
                setRemaining(preset * 60);
                setCompletedAt(null);
              }}
            >
              {isAr ? 'إعادة ضبط' : 'Reset'}
            </button>
            <button
              className="btn subtle"
              onClick={handleFinishSession}
              disabled={remaining === preset * 60}
            >
              {isAr ? 'إنهاء وحفظ' : 'Log Session'}
            </button>
          </div>

          {/* Linked Task Selector */}
          <div className="field" style={{ width: 'min(330px, 100%)', marginTop: '18px', textAlign: 'start' }}>
            <label>{isAr ? 'ربط المهمة بالجلسة' : 'Link Task'}</label>
            <NuqtaSelect value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">{isAr ? '— بدون ربط مهمة —' : '— No linked task —'}</option>
              {tasks
                .filter(isTaskPending)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </NuqtaSelect>
          </div>

          {/* Pre-session state */}
          <div className="field" style={{ width: 'min(330px, 100%)', marginTop: '11px', textAlign: 'start' }}>
            <label>{isAr ? 'مستوى الطاقة قبل البدء' : 'Mental Energy Level'}</label>
            <NuqtaSelect value={beforeMood} onChange={(e) => setBeforeMood(Number(e.target.value))}>
              <option value={5}>5 / 5 — {isAr ? 'نشاط كامل وتركيز حاد' : 'Peak Clarity'}</option>
              <option value={4}>4 / 5 — {isAr ? 'طاقة جيدة ومستعدة' : 'Good Energy'}</option>
              <option value={3}>3 / 5 — {isAr ? 'متوسط ومستقر' : 'Steady / Neutral'}</option>
              <option value={2}>2 / 5 — {isAr ? 'تشتت خفيف أو إرهاق' : 'Slightly Fatigued'}</option>
              <option value={1}>1 / 5 — {isAr ? 'إرهاق شديد' : 'Depleted'}</option>
            </NuqtaSelect>
          </div>

          <p className="small-muted" style={{ marginTop: '18px' }}>
            “{isAr ? 'ما تركز عليه ينمو، وما تهمله يتلاشى بهدوء.' : 'Where your focus goes, your reality follows.'}”
          </p>
        </section>

        {/* Right Side Stats & Log */}
        <aside className="focus-side">
          {/* Today Stats Card */}
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>{isAr ? 'تركيز اليوم' : "Today's Deep Work"}</h2>
                <p>{new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</p>
              </div>
              <span className="tag">
                {todaySessions.length} {isAr ? 'جلسات' : 'sessions'}
              </span>
            </div>

            <div className="session-stat-grid">
              <div className="session-stat">
                <strong>{Math.floor(todayMinutes / 60)}h {todayMinutes % 60}m</strong>
                <small>{isAr ? 'ساعات العمل العميق' : 'deep attention'}</small>
              </div>
              <div className="session-stat">
                <strong>{todaySessions.length > 0 ? 1 : 0} {isAr ? 'يوم' : 'days'}</strong>
                <small>{isAr ? 'سلسلة التركيز' : 'daily streak'}</small>
              </div>
            </div>

            <div className="subtle-line"></div>
            <div className="progress-line">
              <span style={{ width: `${targetPct}%` }}></span>
            </div>
            <p className="small-muted" style={{ margin: '8px 0 0' }}>
              {targetPct}% {isAr ? 'من الهدف اليومي (ساعتان)' : 'of 2-hour daily deep work target'}
            </p>
          </section>

          {/* Session History */}
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>{isAr ? 'سجل الجلسات الحديثة' : 'Recent Focus Sessions'}</h2>
                <p>{isAr ? 'محفوظ محلياً وخاص بالكامل' : 'Saved strictly locally'}</p>
              </div>
            </div>

            {focusSessions.length === 0 ? (
              <div className="empty-inline">{isAr ? 'لا توجد جلسات مسجلة بعد' : 'No sessions recorded yet'}</div>
            ) : (
              <div className="space-y-1">
                {focusSessions.slice(0, 5).map((s) => (
                  <div key={s.id} className="session-log-row">
                    <span className="session-log-icon"><NuqtaIcon name="timer" className="w-3.5 h-3.5" /></span>
                    <div className="session-log-copy">
                      <strong>{s.taskTitle || (isAr ? 'جلسة تركيز عامة' : 'General Focus Session')}</strong>
                      <small className="inline-flex items-center gap-1">{s.completedAt?.slice(0, 10)} · <NuqtaIcon name="star" className="w-3 h-3" /> {s.productivityScore}/5</small>
                    </div>
                    <span className="session-log-min">{s.durationMinutes}m</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>

      {showDistractionCheckIn && pendingFocusSession && (
        <section className="panel" style={{ marginTop: '20px', maxWidth: '760px', border: '1px solid var(--accent-strong)' }} aria-labelledby="focus-checkin-title">
          <div className="panel-heading">
            <div>
              <span className="tag green"><NuqtaIcon name="sparkle" className="w-3.5 h-3.5" /> {isAr ? 'مراجعة الجلسة' : 'Session reflection'}</span>
              <h2 id="focus-checkin-title" style={{ marginTop: '10px' }}>{isAr ? 'قد إيه اتشتت أثناء الجلسة؟' : 'How distracted were you?'}</h2>
              <p>{isAr ? 'إجابتك هتساعد NUQTA يبني مؤشرًا أدق للتركيز مع الوقت.' : 'Your check-in helps NUQTA build a more accurate focus profile over time.'}</p>
            </div>
            <span className="tag">{pendingFocusSession.durationMinutes} {isAr ? 'دقيقة' : 'min'}</span>
          </div>

          <div className="field" style={{ marginTop: '18px' }}>
            <label>{isAr ? 'كيف تشعر الآن؟' : 'How do you feel now?'}</label>
            <div className="timer-presets" style={{ flexWrap: 'wrap', marginTop: '8px' }}>
              {([1, 2, 3, 4, 5] as const).map((n) => (
                <button key={n} type="button" onClick={() => setPostMood(n)} className={postMood === n ? 'active' : ''} aria-pressed={postMood === n}>{n}</button>
              ))}
            </div>
          </div>

          <div className="field" style={{ marginTop: '18px' }}>
            <label>{isAr ? 'شدة التشتت (0 = مفيش تشتت، 5 = تشتت شديد)' : 'Distraction intensity (0 = none, 5 = severe)'}</label>
            <div className="timer-presets" style={{ flexWrap: 'wrap', marginTop: '8px' }}>
              {([0, 1, 2, 3, 4, 5] as const).map((n) => (
                <button key={n} type="button" onClick={() => setDistractionLevel(n)} className={distractionLevel === n ? 'active' : ''} aria-pressed={distractionLevel === n}>{n}{n === 0 ? (isAr ? ' · إطلاقًا' : ' · None') : n === 5 ? (isAr ? ' · شديد' : ' · Severe') : ''}</button>
              ))}
            </div>
          </div>

          <div className="field" style={{ marginTop: '18px' }}>
            <label>{isAr ? 'جودة تركيزك (1 = ضعيف، 5 = ممتاز)' : 'Focus quality (1 = very low, 5 = excellent)'}</label>
            <div className="timer-presets" style={{ flexWrap: 'wrap', marginTop: '8px' }}>
              {([1, 2, 3, 4, 5] as const).map((n) => (
                <button key={n} type="button" onClick={() => setFocusQuality(n)} className={focusQuality === n ? 'active' : ''} aria-pressed={focusQuality === n}>{n}{n === 1 ? (isAr ? ' · ضعيف' : ' · Low') : n === 5 ? (isAr ? ' · ممتاز' : ' · Great') : ''}</button>
              ))}
            </div>
          </div>

          <div className="field" style={{ marginTop: '18px' }}>
            <label>{isAr ? 'إيه أكتر مصادر التشتت؟ (اختياري)' : 'Main distraction sources (optional)'}</label>
            <div className="timer-presets" style={{ flexWrap: 'wrap', marginTop: '8px' }}>
              {[
                ['phone', isAr ? 'الموبايل' : 'Phone'], ['thoughts', isAr ? 'أفكار داخلية' : 'Mind wandering'],
                ['people', isAr ? 'أشخاص / مقاطعات' : 'People / interruptions'], ['internet', isAr ? 'الإنترنت' : 'Internet'],
                ['fatigue', isAr ? 'إرهاق / نعاس' : 'Fatigue / sleepiness'], ['environment', isAr ? 'البيئة / ضوضاء' : 'Noise / environment'],
                ['task', isAr ? 'المهمة صعبة أو غير واضحة' : 'Task unclear / difficult'], ['other', isAr ? 'سبب آخر' : 'Other']
              ].map(([key, label]) => (
                <button key={key} type="button" onClick={() => setDistractionSources((prev) => prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key])} className={distractionSources.includes(key) ? 'active' : ''} aria-pressed={distractionSources.includes(key)}>{label}</button>
              ))}
            </div>
          </div>

          <div className="timer-controls" style={{ marginTop: '22px' }}>
            <button className="btn primary" type="button" onClick={submitDistractionCheckIn}>{isAr ? 'حفظ التقييم' : 'Save check-in'}</button>
            <button className="btn subtle" type="button" onClick={() => { setShowDistractionCheckIn(false); setPendingFocusSession(null); }}>{isAr ? 'تخطي التقييم' : 'Skip check-in'}</button>
          </div>
        </section>
      )}

    </div>
  );
};

