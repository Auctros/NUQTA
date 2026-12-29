/**
 * An ISO timestamp that is guaranteed to move forward. Two writes can land in
 * the same millisecond; reusing the clock value would make an older write look
 * current and defeat conflict detection.
 */
export function nextIsoTimestamp(previous?: string, nowMs = Date.now()): string {
  const previousMs = previous ? Date.parse(previous) : Number.NaN;
  const ms = Number.isFinite(previousMs) && previousMs >= nowMs ? previousMs + 1 : nowMs;
  return new Date(ms).toISOString();
}
