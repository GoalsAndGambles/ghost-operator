// Fixed-window rate limiter, keyed by caller. In memory, pure apart from the
// `now` it is given. Used on public routes (the judge simulator) and on the
// owner routes that check a secret, so guessing is slow.

export interface RateLimiter {
  // Returns true when the request is allowed, and counts it.
  take(key: string, now: number): boolean;
}

export function createRateLimiter(limit: number, windowMs: number, maxKeys = 5000): RateLimiter {
  const hits = new Map<string, { start: number; count: number }>();
  return {
    take(key: string, now: number): boolean {
      const entry = hits.get(key);
      if (entry === undefined || now - entry.start >= windowMs) {
        if (hits.size >= maxKeys) {
          for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
          if (hits.size >= maxKeys) return false;
        }
        hits.set(key, { start: now, count: 1 });
        return limit >= 1;
      }
      if (entry.count >= limit) return false;
      entry.count += 1;
      return true;
    },
  };
}
