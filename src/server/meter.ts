// A counter with a limit and a clock-aligned window (Requirement 43.2). The window is the clock hour or the UTC day, so a
// counter can be shown to the owner as "used of limit" with the time it resets. In memory, pure apart from the `now` it
// is given. A refused take is not counted as use, only as a refusal. The take shape matches RateLimiter.

export interface Meter {
  readonly limit: number;
  readonly windowMs: number;
  // Counts one use for the key and returns true, or returns false (and counts a refusal) when the key is at the limit.
  take(key: string, now: number): boolean;
  // True when a take would pass. Counts nothing.
  would(key: string, now: number): boolean;
  used(key: string, now: number): number;
  // The highest count of any key in the current window.
  peak(now: number): number;
  // Refused takes in the current window.
  refused(now: number): number;
  // When the current window ends and the counts start again.
  resetsAt(now: number): number;
}

export function createMeter(limit: number, windowMs: number, maxKeys = 5000): Meter {
  let start = -1;
  let counts = new Map<string, number>();
  let refusals = 0;

  const roll = (now: number): void => {
    const s = Math.floor(now / windowMs) * windowMs;
    if (s !== start) {
      start = s;
      counts = new Map();
      refusals = 0;
    }
  };

  return {
    limit,
    windowMs,
    take(key, now) {
      roll(now);
      const n = counts.get(key) ?? 0;
      // A full table refuses new keys, so a flood of different keys cannot grow memory without limit.
      if (n >= limit || (n === 0 && counts.size >= maxKeys)) {
        refusals += 1;
        return false;
      }
      counts.set(key, n + 1);
      return true;
    },
    would(key, now) {
      roll(now);
      const n = counts.get(key) ?? 0;
      return n < limit && !(n === 0 && counts.size >= maxKeys);
    },
    used(key, now) {
      roll(now);
      return counts.get(key) ?? 0;
    },
    peak(now) {
      roll(now);
      let p = 0;
      for (const v of counts.values()) if (v > p) p = v;
      return p;
    },
    refused(now) {
      roll(now);
      return refusals;
    },
    resetsAt(now) {
      roll(now);
      return start + windowMs;
    },
  };
}
