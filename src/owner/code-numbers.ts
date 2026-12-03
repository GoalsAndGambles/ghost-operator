// Wrong code entries for each caller number, saved in the owner file (Requirement 36.3). A number gets 3 wrong entries in
// total in any rolling 24 hours, across all its calls; after the third it is locked for 24 hours. The state holds the
// number, the times of wrong entries and the lock time. It never holds a code value. Pure: state in, state out.

import { freshNumberState } from '../engine/codes.js';
import type { NumberAttemptState } from '../engine/types.js';
import type { OwnerState } from './state.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_CODE_NUMBERS = 5000;

export function numberStateOf(state: OwnerState, from: string): NumberAttemptState {
  const saved = state.codeNumbers?.[from];
  // A state saved by an older version has no wrongTimes. It is read as empty.
  return saved === undefined || !Array.isArray(saved.wrongTimes) ? freshNumberState : saved;
}

// Keep the new state for a number. Entries with no wrong time in the last 24 hours and no live lock are dropped, and
// when the table is still over the cap the numbers with the oldest last wrong entry go first.
export function withNumberState(state: OwnerState, from: string, next: NumberAttemptState, now: number): OwnerState {
  const live = (s: NumberAttemptState): boolean =>
    (s.lockedUntil !== undefined && s.lockedUntil > now) || (Array.isArray(s.wrongTimes) && s.wrongTimes.some((t) => t > now - DAY_MS));
  const table: Record<string, NumberAttemptState> = {};
  for (const [k, v] of Object.entries(state.codeNumbers ?? {})) if (k !== from && live(v)) table[k] = v;
  if (live(next)) table[from] = next;
  const keys = Object.keys(table);
  if (keys.length > MAX_CODE_NUMBERS) {
    const last = (k: string): number => Math.max(0, ...(table[k]?.wrongTimes ?? []));
    keys.sort((a, b) => last(a) - last(b));
    for (const k of keys.slice(0, keys.length - MAX_CODE_NUMBERS)) delete table[k];
  }
  return { ...state, codeNumbers: table };
}
