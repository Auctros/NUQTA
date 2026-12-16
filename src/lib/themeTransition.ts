import { flushSync } from 'react-dom';
import type { UserProfile } from '../types';

type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

let activeTransition: ViewTransitionLike | null = null;

export function applyThemeClass(theme: UserProfile['theme'], accentColor?: string): void {
  if (typeof document === 'undefined') return;
  const isLight = theme === 'light';
  const root = document.documentElement;
  const body = document.body;
  root.classList.toggle('light-mode', isLight);
  body?.classList.toggle('light-mode', isLight);
  const safeAccent = typeof accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(accentColor)
    ? accentColor.toLowerCase()
    : undefined;
  [root, body].forEach((element) => {
    if (!element) return;
    if (safeAccent) {
      element.dataset.userAccent = 'true';
      element.style.setProperty('--user-accent', safeAccent);
    } else {
      delete element.dataset.userAccent;
      element.style.removeProperty('--user-accent');
    }
  });
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', safeAccent || (isLight ? '#f4f6f4' : '#0b0f13'));
}

export function isThemeTransitionActive(): boolean {
  return activeTransition !== null;
}

export function resetThemeTransitionStateForTest(): void {
  activeTransition = null;
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove(
      'theme-liquid-transition',
      'theme-liquid-simple',
      'theme-liquid-snap'
    );
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isConstrainedDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 4;
  return cores > 0 && cores <= 2;
}

/**
 * Performs a bottom-left -> top-right liquid reveal using the browser's
 * compositor-level View Transitions API when available. The mask geometry and
 * its timing live in `index.css`; this function only owns the class lifecycle
 * and the synchronous theme swap inside the snapshot callback.
 *
 * Falls back to an instant switch under reduced-motion preferences or
 * unsupported environments. Ignores overlapping toggles mid-pour so the
 * advancing front completes cleanly instead of tearing.
 */
export function runLiquidThemeTransition(
  currentTheme: UserProfile['theme'],
  targetTheme: UserProfile['theme'],
  commitStore: () => void,
  accentColor?: string
): void {
  if (currentTheme === targetTheme) {
    commitStore();
    applyThemeClass(targetTheme, accentColor);
    return;
  }

  // Prevent repeated toggles from interrupting an active liquid pour unpredictably
  if (activeTransition) {
    return;
  }

  const doc = typeof document !== 'undefined' ? (document as DocumentWithViewTransition) : null;
  const canUseViewTransition =
    doc !== null &&
    typeof doc.startViewTransition === 'function' &&
    !prefersReducedMotion();

  if (!canUseViewTransition) {
    applyThemeClass(targetTheme, accentColor);
    commitStore();
    return;
  }

  const root = doc.documentElement;
  const simpleMode = isConstrainedDevice();

  root.classList.add('theme-liquid-transition');
  if (simpleMode) {
    root.classList.add('theme-liquid-simple');
  }

  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition!(() => {
      // Disable intermediate CSS property transitions for this exact snapshot frame
      // so the new-theme view-transition layer captures final target theme colors.
      root.classList.add('theme-liquid-snap');
      try {
        flushSync(() => {
          applyThemeClass(targetTheme, accentColor);
          commitStore();
        });
      } catch {
        applyThemeClass(targetTheme, accentColor);
        commitStore();
      }
    });
  } catch {
    root.classList.remove('theme-liquid-transition', 'theme-liquid-simple', 'theme-liquid-snap');
    applyThemeClass(targetTheme, accentColor);
    commitStore();
    return;
  }

  activeTransition = transition;

  Promise.resolve(transition.ready)
    .catch(() => {})
    .finally(() => {
      root.classList.remove('theme-liquid-snap');
    });

  Promise.resolve(transition.finished)
    .catch(() => {})
    .finally(() => {
      if (activeTransition === transition) {
        activeTransition = null;
      }
      root.classList.remove('theme-liquid-transition', 'theme-liquid-simple', 'theme-liquid-snap');
    });
}
