import { useEffect, useState } from 'react';
import { localDateKey } from './dateKey';

/* ============================================================
   NUQTA — the current local calendar day, live
   ------------------------------------------------------------
   Calling `localDateKey()` during render looks correct but is
   stale: it only re-reads the clock when something else happens
   to re-render, so a tab left open past midnight keeps showing
   yesterday until the user interacts.

   A one-shot timer for "milliseconds until midnight" is worse. It
   is suspended while the machine sleeps, so a laptop closed at
   23:00 and reopened at 09:00 fires late; and it misses manual
   clock changes and timezone edits entirely.

   The robust shape is a cheap poll that compares the day key
   itself: sleeping, waking, changing the clock or crossing
   midnight all end with a different key on the next tick. The
   same comparison also runs on focus and visibility, so a tab
   returning to the foreground updates before the next paint.
   ============================================================ */

/** How often the day key is re-read while the tab is visible. */
const POLL_MS = 30_000;

/**
 * The current local day as `YYYY-MM-DD`, re-rendering the caller when it changes.
 *
 * `today` is passed in by the caller's own render so a test can pin the date; the
 * hook still returns a live value so production code cannot accidentally freeze.
 */
export function useLocalToday(): string {
  const [today, setToday] = useState(() => localDateKey());

  useEffect(() => {
    const sync = () => {
      // Functional update: same key returns the identical string, so React bails out
      // and a 30s poll costs no renders until the day actually changes.
      setToday((prev) => {
        const next = localDateKey();
        return next === prev ? prev : next;
      });
    };

    const id = window.setInterval(sync, POLL_MS);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pageshow', sync);

    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  return today;
}
