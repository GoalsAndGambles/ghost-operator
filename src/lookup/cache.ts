// Small in-memory cache with a time to live (Requirements 2.1 and 2.2: Twilio
// results 7 days, FTC results 24 hours). The clock is passed in, so tests need
// no timers. Only successful lookups are stored; a failure is never cached.
// The cache is per process: a restart starts empty.

export const DAY_MS = 24 * 60 * 60 * 1000;
export const TWILIO_TTL_MS = 7 * DAY_MS;
export const FTC_TTL_MS = DAY_MS;

export interface TtlCache<T> {
  get(key: string, now: number): T | undefined;
  set(key: string, value: T, now: number): void;
  has(key: string, now: number): boolean;
  size(): number;
}

export function createTtlCache<T>(ttlMs: number, maxEntries = 5000): TtlCache<T> {
  const map = new Map<string, { value: T; at: number }>();
  const fresh = (at: number, now: number): boolean => now >= at && now - at < ttlMs;
  return {
    get(key, now) {
      const e = map.get(key);
      if (e === undefined) return undefined;
      if (!fresh(e.at, now)) {
        map.delete(key);
        return undefined;
      }
      return e.value;
    },
    set(key, value, now) {
      if (!map.has(key) && map.size >= maxEntries) {
        const oldest = map.keys().next();
        if (!oldest.done) map.delete(oldest.value);
      }
      map.set(key, { value, at: now });
    },
    has(key, now) {
      const e = map.get(key);
      return e !== undefined && fresh(e.at, now);
    },
    size: () => map.size,
  };
}
