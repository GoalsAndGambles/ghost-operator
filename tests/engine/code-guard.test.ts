// Requirement 35.1 to 35.5: a limit on wrong code entries across all callers. Pure module, real code.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  GLOBAL_CODE_PAUSE_MS,
  GLOBAL_WRONG_CODE_LIMIT,
  GLOBAL_WRONG_CODE_WINDOW_MS,
  codeEntryPaused,
  freshCodeGuard,
  recordWrongEntry,
  type CodeGuardState,
} from '../../src/engine/code-guard.js';
import { checkCode, createCode, freshCallState, freshNumberState } from '../../src/engine/codes.js';
import type { CallAttemptState, NumberAttemptState } from '../../src/engine/types.js';

const HOUR = 60 * 60 * 1000;
const T0 = 1_800_000_000_000;

function trip(start: number): { guard: CodeGuardState; at: number } {
  let guard = freshCodeGuard;
  let at = start;
  for (let i = 0; i < GLOBAL_WRONG_CODE_LIMIT; i += 1) {
    at = start + i;
    guard = recordWrongEntry(guard, at).guard;
  }
  return { guard, at };
}

describe('global code guard constants', () => {
  it('are 10 wrong in a rolling hour and a pause of one hour, named in one file', () => {
    expect(GLOBAL_WRONG_CODE_LIMIT).toBe(10);
    expect(GLOBAL_WRONG_CODE_WINDOW_MS).toBe(HOUR);
    expect(GLOBAL_CODE_PAUSE_MS).toBe(HOUR);
  });
});

describe('recordWrongEntry and codeEntryPaused', () => {
  it('does not pause on 9 wrong entries and pauses on the 10th, once', () => {
    let guard = freshCodeGuard;
    for (let i = 0; i < 9; i += 1) {
      const r = recordWrongEntry(guard, T0 + i);
      expect(r.justTripped).toBe(false);
      guard = r.guard;
      expect(codeEntryPaused(guard, T0 + i)).toBe(false);
    }
    const tenth = recordWrongEntry(guard, T0 + 9);
    expect(tenth.justTripped).toBe(true);
    expect(codeEntryPaused(tenth.guard, T0 + 9)).toBe(true);
  });

  it('pauses for exactly one hour from the entry that tripped it', () => {
    const { guard, at } = trip(T0);
    expect(codeEntryPaused(guard, at + GLOBAL_CODE_PAUSE_MS - 1)).toBe(true);
    expect(codeEntryPaused(guard, at + GLOBAL_CODE_PAUSE_MS)).toBe(false);
  });

  it('does not count entries that are more than an hour old (rolling window)', () => {
    let guard = freshCodeGuard;
    for (let i = 0; i < 9; i += 1) guard = recordWrongEntry(guard, T0 + i).guard;
    const late = recordWrongEntry(guard, T0 + HOUR + 20);
    expect(late.justTripped).toBe(false);
    expect(codeEntryPaused(late.guard, T0 + HOUR + 20)).toBe(false);
  });

  it('an entry during the pause changes nothing and never extends it', () => {
    const { guard, at } = trip(T0);
    const during = recordWrongEntry(guard, at + 1000);
    expect(during.justTripped).toBe(false);
    expect(during.guard).toEqual(guard);
  });

  it('the window is empty when the pause ends: 9 more wrong entries do not pause again', () => {
    const { guard, at } = trip(T0);
    let g = guard;
    const resume = at + GLOBAL_CODE_PAUSE_MS;
    for (let i = 0; i < 9; i += 1) g = recordWrongEntry(g, resume + i).guard;
    expect(codeEntryPaused(g, resume + 9)).toBe(false);
  });

  it('a state read from an old file with no fields is not paused', () => {
    expect(codeEntryPaused({ wrongTimes: [] }, T0)).toBe(false);
  });

  it('property: in any 24 hours at most 240 wrong entries are evaluated, and an evaluated entry never comes while paused', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 72 * HOUR }), { minLength: 1, maxLength: 400 }), (offsets) => {
        const times = [...offsets].sort((a, b) => a - b).map((o) => T0 + o);
        let guard = freshCodeGuard;
        const evaluated: number[] = [];
        for (const t of times) {
          if (codeEntryPaused(guard, t)) continue;
          evaluated.push(t);
          guard = recordWrongEntry(guard, t).guard;
        }
        for (const start of evaluated) {
          const inDay = evaluated.filter((t) => t >= start && t < start + 24 * HOUR).length;
          if (inDay > 240) return false;
        }
        return true;
      }),
      { numRuns: 200 },
    );
  });

  it('property: a flood of entries at one instant per hour yields 30 evaluated in the first day (pauses grow, Requirement 36.5)', () => {
    let guard = freshCodeGuard;
    let evaluated = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      const now = T0 + hour * HOUR;
      for (let i = 0; i < 1000; i += 1) {
        if (codeEntryPaused(guard, now)) continue;
        evaluated += 1;
        guard = recordWrongEntry(guard, now).guard;
      }
    }
    expect(evaluated).toBe(30);
  });
});

describe('what stays as before: per call and per number limits (Requirements 3.3 and 3.4)', () => {
  // A number that keeps calling and typing wrong codes gets 3 tries a call and is locked on the third wrong entry.
  it('one number gets 3 evaluated guesses in 24 hours, then nothing', () => {
    const codes = [createCode({ name: 'Mom', value: '493827', id: 'c1', salt: 's' })];
    let numberState: NumberAttemptState = freshNumberState;
    let evaluated = 0;
    for (let call = 0; call < 10; call += 1) {
      let callState: CallAttemptState = freshCallState;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const before = callState;
        const r = checkCode({ input: '000000', codes, callState, numberState, now: T0 + call * 1000 });
        if (r.callState !== before) evaluated += 1;
        callState = r.callState;
        numberState = r.numberState;
      }
    }
    expect(evaluated).toBe(3);
  });

  it('a correct code on a locked number is refused', () => {
    const codes = [createCode({ name: 'Mom', value: '493827', id: 'c1', salt: 's' })];
    let numberState: NumberAttemptState = freshNumberState;
    for (let call = 0; call < 3; call += 1) {
      let callState: CallAttemptState = freshCallState;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const r = checkCode({ input: '000000', codes, callState, numberState, now: T0 });
        callState = r.callState;
        numberState = r.numberState;
      }
    }
    const r = checkCode({ input: '493827', codes, callState: freshCallState, numberState, now: T0 + 1000 });
    expect(r.outcome.outcome).toBe('number_locked');
  });
});
