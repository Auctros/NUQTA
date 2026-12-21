import React from 'react';
import { Mascot } from './Mascot';
import { updateCompanionPrefs, useCompanionPrefs } from '../../lib/companion/prefs';

/**
 * The companion's three switches. Deliberately small: visibility, how it
 * starts, and whether it moves. Sound is intentionally absent — the companion
 * should never make noise on its own.
 */
export const CompanionSettings: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const prefs = useCompanionPrefs();

  return (
    <div className="panel settings-section companion-settings">
      <div className="companion-settings-head">
        <div>
          <h2>{isAr ? 'الرفيق' : 'Companion'}</h2>
          <p>
            {isAr
              ? 'شخصية صغيرة تشاركك نشاطك: بتذاكر معاك، بتقرأ، وبتسترخي لما تستريح.'
              : 'A small character that shares your activity — studying, reading, and resting alongside you.'}
          </p>
        </div>
        <div
          className="companion-settings-preview"
          data-animate={prefs.animate ? 'on' : 'off'}
          aria-hidden="true"
        >
          <Mascot activity="idle" compact />
        </div>
      </div>

      <div className="toggle-row">
        <div className="toggle-copy">
          <strong>{isAr ? 'إظهار الرفيق' : 'Show companion'}</strong>
          <small>
            {isAr
              ? 'لو أخفيته، تقدر ترجعه من هنا في أي وقت.'
              : 'If you hide it, you can bring it back here at any time.'}
          </small>
        </div>
        <input
          type="checkbox"
          className="toggle"
          checked={prefs.visible}
          onChange={(event) => updateCompanionPrefs({ visible: event.target.checked })}
          aria-label={isAr ? 'إظهار الرفيق' : 'Show companion'}
        />
      </div>

      <div className="toggle-row">
        <div className="toggle-copy">
          <strong>{isAr ? 'ابدأ مطوياً' : 'Start folded'}</strong>
          <small>
            {isAr
              ? 'يفضل زر شخصية صغير لحد ما تفتحه. على الموبايل يبدأ مطوياً دايماً.'
              : 'Keep it as a small character button until you open it. On a phone it always starts folded.'}
          </small>
        </div>
        <input
          type="checkbox"
          className="toggle"
          checked={prefs.compact}
          onChange={(event) => updateCompanionPrefs({ compact: event.target.checked })}
          aria-label={isAr ? 'ابدأ مطوياً' : 'Start folded'}
        />
      </div>

      <div className="toggle-row">
        <div className="toggle-copy">
          <strong>{isAr ? 'حركة الرفيق' : 'Companion animation'}</strong>
          <small>
            {isAr
              ? 'أوقفه لشخصية هادئة بدون حركة. إعداد تقليل الحركة في نظامك محترم دايماً.'
              : 'Turn it off for a calm, still character. Your system reduced-motion setting is always respected.'}
          </small>
        </div>
        <input
          type="checkbox"
          className="toggle"
          checked={prefs.animate}
          onChange={(event) => updateCompanionPrefs({ animate: event.target.checked })}
          aria-label={isAr ? 'حركة الرفيق' : 'Companion animation'}
        />
      </div>
    </div>
  );
};
