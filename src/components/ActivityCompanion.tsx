import React, { useState } from 'react';
import { createPortal } from 'react-dom';

type Activity = 'study' | 'work' | 'read' | 'creative' | 'movement' | 'general';

interface Props {
  isAr: boolean;
  running: boolean;
  remaining: number;
  taskTitle?: string;
}

const classify = (title: string): Activity => {
  const text = title.toLowerCase();
  if (/قرآن|حفظ|مذاكر|درس|study|learn|course|lecture|exam/.test(text)) return 'study';
  if (/قراءة|كتاب|read|book/.test(text)) return 'read';
  if (/رسم|تصميم|كتابة|draw|design|write|creative/.test(text)) return 'creative';
  if (/تمرين|رياض|مشي|workout|exercise|walk|fitness/.test(text)) return 'movement';
  if (/عمل|شغل|برمج|مشروع|work|code|develop|project/.test(text)) return 'work';
  return 'general';
};

const labels: Record<Activity, [string, string]> = {
  study: ['مذاكرة', 'Studying'],
  work: ['عمل', 'Working'],
  read: ['قراءة', 'Reading'],
  creative: ['إبداع', 'Creating'],
  movement: ['حركة', 'Moving'],
  general: ['تركيز هادئ', 'Quiet focus'],
};

export const ActivityCompanion: React.FC<Props> = ({ isAr, running, remaining, taskTitle }) => {
  const inferred = taskTitle ? classify(taskTitle) : 'general';
  const [manual, setManual] = useState<Activity>('study');
  const [collapsed, setCollapsed] = useState(false);
  const activity = taskTitle ? inferred : manual;
  const mm = Math.floor(remaining / 60).toString().padStart(2, '0');
  const ss = (remaining % 60).toString().padStart(2, '0');
  const [arLabel, enLabel] = labels[activity];

  return createPortal(
    (
    <aside className={`activity-companion ${running ? 'is-running' : ''} ${collapsed ? 'is-collapsed' : ''}`} dir={isAr ? 'rtl' : 'ltr'} aria-label={isAr ? 'رفيق التركيز' : 'Focus companion'}>
      <button className="activity-companion-toggle" onClick={() => setCollapsed(v => !v)} aria-expanded={!collapsed} title={isAr ? (collapsed ? 'إظهار الرفيق' : 'إخفاء الرفيق') : (collapsed ? 'Show companion' : 'Hide companion')}>
        <span className="companion-dot" /> {isAr ? (collapsed ? 'رفيق التركيز' : 'إخفاء') : (collapsed ? 'Focus buddy' : 'Hide')}
      </button>
      {!collapsed && <div className="activity-companion-content">
        <div className={`companion-character activity-${activity}`} aria-hidden="true">
          <svg viewBox="0 0 92 100" role="img">
            <ellipse cx="46" cy="91" rx="27" ry="5" className="buddy-shadow"/>
            <path d="M24 48 Q20 23 46 18 Q72 23 68 48 L64 63 Q46 73 28 63Z" className="buddy-hair"/>
            <circle cx="46" cy="42" r="23" className="buddy-face"/>
            <path d="M26 34 Q32 13 54 20 Q67 23 68 35 Q54 27 42 29 Q33 31 26 34Z" className="buddy-hair"/>
            <circle cx="38" cy="42" r="2" className="buddy-eye"/><circle cx="54" cy="42" r="2" className="buddy-eye"/>
            <path d="M40 51 Q46 55 52 51" className="buddy-smile"/>
            <path d="M25 67 Q46 58 67 67 L72 87 Q46 94 20 87Z" className="buddy-shirt"/>
            <path d="M25 70 Q15 74 17 85 M67 70 Q77 74 75 85" className="buddy-arm"/>
            <path d="M34 87 L32 94 M58 87 L60 94" className="buddy-leg"/>
            <path d="M29 95h9 M55 95h9" className="buddy-shoe"/>
            {activity === 'study' && <g className="buddy-prop"><path d="M9 57h18v22H9z M9 57l9 4 9-4" /></g>}
            {activity === 'read' && <g className="buddy-prop"><path d="M9 57q9-4 18 2v20q-9-6-18-2z M27 59q9-6 18-2v20q-9-6-18-2z" /></g>}
            {activity === 'work' && <g className="buddy-prop"><rect x="8" y="58" width="23" height="16" rx="2"/><path d="M12 78h15"/></g>}
            {activity === 'creative' && <g className="buddy-prop"><path d="M13 75L25 56l5 3-12 19z"/></g>}
            {activity === 'movement' && <g className="buddy-prop"><path d="M12 65l7-7 7 7-7 7z M13 76h14"/></g>}
          </svg>
        </div>
        <div className="companion-copy">
          <span className="companion-kicker">{isAr ? 'رفيقك الهادئ' : 'A QUIET COMPANION'}</span>
          <strong>{isAr ? arLabel : enLabel}</strong>
          <span className="companion-time" aria-live="off">{mm}:{ss}</span>
          <small>{running ? (isAr ? 'أنا هنا… خليك مع مهمتك.' : 'Here with you. Stay with your task.') : (isAr ? 'جاهز لما تبدأ.' : 'Ready when you are.')}</small>
          {!taskTitle && <label className="companion-activity-select">
            <span>{isAr ? 'النشاط' : 'Activity'}</span>
            <select value={manual} onChange={e => setManual(e.target.value as Activity)}>
              {(['study','work','read','creative','movement','general'] as Activity[]).map(a => <option key={a} value={a}>{isAr ? labels[a][0] : labels[a][1]}</option>)}
            </select>
          </label>}
          {taskTitle && <span className="companion-task" title={taskTitle}>{taskTitle}</span>}
        </div>
      </div>}
    </aside>
    ),
    document.body
  );
};
