// Daily caps (Requirement 11.1): call minutes, lookups and model calls. Limits
// come from environment variables and fall back to safe defaults. A cap that is
// reached stays reached until the next UTC day. The tracker is in memory and
// pure apart from the `now` it is given.

export type CapKind = 'minutes' | 'lookups' | 'modelCalls' | 'guardMinutes';
export const CAP_KINDS: readonly CapKind[] = ['minutes', 'lookups', 'modelCalls', 'guardMinutes'];

export type CapLimits = Readonly<Record<CapKind, number>>;

export const DEFAULT_LIMITS: CapLimits = { minutes: 60, lookups: 200, modelCalls: 100, guardMinutes: 30 };

const ENV_NAMES: Readonly<Record<CapKind, string>> = {
  minutes: 'CAP_MINUTES_PER_DAY',
  lookups: 'CAP_LOOKUPS_PER_DAY',
  modelCalls: 'CAP_MODEL_CALLS_PER_DAY',
  guardMinutes: 'CAP_GUARD_MINUTES_PER_DAY',
};

// A cap of 0 is allowed and means none are allowed today. Anything that is not
// a whole number from 0 to 100000 is ignored and the default is used.
export function limitsFromEnv(env: Readonly<Record<string, string | undefined>>): CapLimits {
  const out = { ...DEFAULT_LIMITS } as Record<CapKind, number>;
  for (const kind of CAP_KINDS) {
    const raw = env[ENV_NAMES[kind]];
    if (raw !== undefined && /^\d{1,6}$/.test(raw.trim())) {
      const n = Number(raw.trim());
      if (n <= 100_000) out[kind] = n;
    }
  }
  return out;
}

export function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export interface CapTracker {
  // Use `amount` of a cap if it fits. Returns false, and uses nothing, if it would pass the limit.
  tryConsume(kind: CapKind, amount: number, now: number): boolean;
  used(kind: CapKind, now: number): number;
  limit(kind: CapKind): number;
  // True once the day's cap has been used up (or hit by a refused request).
  isHit(kind: CapKind, now: number): boolean;
}

export function createCapTracker(limits: CapLimits = DEFAULT_LIMITS): CapTracker {
  let day = '';
  const used: Record<CapKind, number> = { minutes: 0, lookups: 0, modelCalls: 0, guardMinutes: 0 };
  const hit: Record<CapKind, boolean> = { minutes: false, lookups: false, modelCalls: false, guardMinutes: false };

  const roll = (now: number): void => {
    const k = dayKey(now);
    if (k !== day) {
      day = k;
      for (const kind of CAP_KINDS) {
        used[kind] = 0;
        hit[kind] = false;
      }
    }
  };

  return {
    tryConsume(kind, amount, now): boolean {
      roll(now);
      if (!Number.isFinite(amount) || amount <= 0) return false;
      if (used[kind] + amount > limits[kind]) {
        hit[kind] = true;
        return false;
      }
      used[kind] += amount;
      if (used[kind] >= limits[kind]) hit[kind] = true;
      return true;
    },
    used(kind, now): number {
      roll(now);
      return used[kind];
    },
    limit: (kind) => limits[kind],
    isHit(kind, now): boolean {
      roll(now);
      return hit[kind] || used[kind] >= limits[kind];
    },
  };
}
