import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { NuqtaIcon } from './NuqtaIcon';
import { NuqtaSelect } from './ui';
import { Mascot, type MascotReaction } from './companion/Mascot';
import { updateCompanionPrefs, useCompanionPrefs } from '../lib/companion/prefs';
import { useFocusSignal } from '../lib/companion/session';
import { useCompanionActivity } from '../lib/companion/useCompanionActivity';
import {
  COMPANION_MESSAGE_MS,
  COMPANION_REACTION_MS,
  SELECTABLE_COMPANION_ACTIVITIES,
  companionIcon,
  companionLabel,
  companionMessage,
  companionReactionFor,
  companionReactionMessage,
  classifyTaskActivity,
  formatCompanionClock,
  type CompanionActivity
} from '../lib/companion/state';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useReducedMotion } from '../lib/motion';

/**
 * The floating activity companion.
 *
 * It is a consumer, not an owner: the focus timer publishes a signal
 * (src/lib/companion/session.ts) and this card only interprets it. It also
 * reads the current section, so the companion reads alongside a book in the
 * Reading Vault and exercises in the Workout Studio even when no timer runs.
 *
 * On a phone it starts folded, so it never sits over the focus controls; the
 * person can open it deliberately and it stays open for that session.
 */
export const ActivityCompanion: React.FC = () => {
  const isAr = useNuqtaStore((state) => state.profile.language === 'ar');
  const route = useNuqtaStore((state) => state.activeNavTab);
  const prefs = useCompanionPrefs();
  const signal = useFocusSignal();
  const activity = useCompanionActivity(signal, route, prefs.manualActivity);
  const narrow = useMediaQuery('(max-width: 660px)');
  const reducedMotion = useReducedMotion();
  const cardId = `companion-card-${useId().replace(/:/g, '')}`;

  const [override, setOverride] = useState<'open' | 'closed' | null>(null);
  const compact = override === 'open' ? false : override === 'closed' ? true : narrow || prefs.compact;

  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden
  );
  useEffect(() => {
    const onChange = () => setPageHidden(document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  const [reaction, setReaction] = useState<MascotReaction>(null);
  const [reactionIndex, setReactionIndex] = useState(0);
  const reactionTimer = useRef<number | null>(null);

  const [messageIndex, setMessageIndex] = useState(0);
  useEffect(() => {
    setMessageIndex(0);
    setReaction(null);
    if (reactionTimer.current !== null) {
      window.clearTimeout(reactionTimer.current);
      reactionTimer.current = null;
    }
  }, [activity]);

  useEffect(() => {
    if (!prefs.visible || compact || pageHidden) return;
    const timer = window.setInterval(() => setMessageIndex((value) => value + 1), COMPANION_MESSAGE_MS);
    return () => window.clearInterval(timer);
  }, [activity, prefs.visible, compact, pageHidden]);

  useEffect(
    () => () => {
      if (reactionTimer.current !== null) window.clearTimeout(reactionTimer.current);
    },
    []
  );

  const react = useCallback(() => {
    setReaction(companionReactionFor(activity));
    setReactionIndex((value) => value + 1);
    if (reactionTimer.current !== null) window.clearTimeout(reactionTimer.current);
    reactionTimer.current = window.setTimeout(() => setReaction(null), COMPANION_REACTION_MS);
  }, [activity]);

  const expand = useCallback(() => {
    updateCompanionPrefs({ compact: false });
    setOverride('open');
  }, []);

  const collapse = useCallback(() => {
    updateCompanionPrefs({ compact: true });
    setOverride('closed');
  }, []);

  const hide = useCallback(() => {
    updateCompanionPrefs({ visible: false });
  }, []);

  if (!prefs.visible || typeof document === 'undefined') return null;

  const label = companionLabel(activity, isAr);
  const icon = companionIcon(activity);
  const message = reaction
    ? companionReactionMessage(activity, isAr, reactionIndex)
    : companionMessage(activity, isAr, messageIndex);
  const showClock =
    signal.active &&
    signal.total > 0 &&
    activity !== 'completed' &&
    signal.completedAt === null;
  const showManual =
    signal.active &&
    signal.mode === 'focus' &&
    signal.completedAt === null &&
    activity !== 'completed' &&
    (!signal.task || classifyTaskActivity(signal.task) === null);

  const copy = {
    brand: isAr ? 'رفيق نقطة' : 'NUQTA companion',
    open: isAr ? 'افتح الرفيق' : 'Open companion',
    collapse: isAr ? 'تصغير الرفيق' : 'Collapse companion',
    hide: isAr
      ? 'إخفاء الرفيق. يمكنك تفعيله من صفحة حسابك.'
      : 'Hide companion. Re-enable it in your profile.',
    interact: isAr ? 'تفاعل مع الرفيق' : 'Interact with the companion',
    clock: isAr ? 'الوقت المتبقي في الجلسة' : 'Session time remaining',
    following: isAr ? 'مع' : 'Following',
    activity: isAr ? 'نشاط الرفيق' : 'Companion activity',
    auto: isAr ? 'تلقائي (حسب المهمة)' : 'Auto (follow my task)'
  };

  return (
    <aside
      className={`companion ${compact ? 'is-compact' : 'is-expanded'}`}
      data-companion="true"
      data-activity={activity}
      data-animate={prefs.animate ? 'on' : 'off'}
      data-reduced-motion={reducedMotion ? 'true' : undefined}
      data-page-hidden={pageHidden ? 'true' : undefined}
      dir={isAr ? 'rtl' : 'ltr'}
      aria-label={isAr ? 'رفيق نقطة' : 'NUQTA companion'}
    >
      {compact ? (
        <button
          type="button"
          className="companion-peek"
          onClick={expand}
          aria-expanded={false}
          aria-label={`${copy.open} — ${label}`}
          title={copy.open}
        >
          <span className="companion-peek-art">
            <Mascot activity={activity} compact reaction={reaction} />
          </span>
          <span className="companion-peek-icon" aria-hidden="true">
            <NuqtaIcon name={icon} />
          </span>
          <span className="companion-peek-status" aria-hidden="true" />
        </button>
      ) : (
        <div className="companion-card" id={cardId}>
          <header className="companion-head">
            <span className="companion-brand">
              <span className="companion-brand-dot" aria-hidden="true" />
              {copy.brand}
            </span>
            <span className="companion-head-actions">
              <button
                type="button"
                className="companion-icon-btn"
                onClick={collapse}
                aria-expanded={true}
                aria-controls={cardId}
                aria-label={copy.collapse}
                title={copy.collapse}
              >
                <NuqtaIcon name="chevronDown" className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                className="companion-icon-btn"
                onClick={hide}
                aria-label={copy.hide}
                title={copy.hide}
              >
                <NuqtaIcon name="eyeOff" className="w-3.5 h-3.5" />
              </button>
            </span>
          </header>

          <button
            type="button"
            className="companion-stage"
            onClick={react}
            aria-label={copy.interact}
            title={copy.interact}
          >
            <Mascot activity={activity} reaction={reaction} />
            <span className="companion-bubble" aria-live="off">
              {message}
            </span>
            <span className="companion-bubble-tail" aria-hidden="true" />
          </button>

          <div className="companion-meta">
            <span className="companion-state" role="status" aria-live="polite">
              <NuqtaIcon name={icon} className="companion-state-icon" />
              <span>{label}</span>
            </span>
            {showClock && (
              <span className="companion-clock" dir="ltr" aria-label={copy.clock} aria-live="off">
                {formatCompanionClock(signal.remaining)}
              </span>
            )}
          </div>

          {signal.active && signal.task && (
            <p className="companion-following" title={signal.task.title}>
              <span>{copy.following}</span> <strong>{signal.task.title}</strong>
            </p>
          )}

          {showManual && (
            <label className="companion-manual">
              <span>{copy.activity}</span>
              <NuqtaSelect
                size="sm"
                value={prefs.manualActivity ?? 'auto'}
                ariaLabel={copy.activity}
                onChange={(event) =>
                  updateCompanionPrefs({
                    manualActivity:
                      event.target.value === 'auto' ? null : (event.target.value as CompanionActivity)
                  })
                }
              >
                <option value="auto">{copy.auto}</option>
                {SELECTABLE_COMPANION_ACTIVITIES.map((option) => (
                  <option key={option} value={option}>
                    {companionLabel(option, isAr)}
                  </option>
                ))}
              </NuqtaSelect>
            </label>
          )}
        </div>
      )}
    </aside>
  );
};
