// Requirement 36.1 to 36.3, 36.5 to 36.7: 3 chances for each number across all its calls, and pauses that grow.
// Pure modules, real code.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  GLOBAL_CODE_PAUSE_RESET_MS,
  GLOBAL_CODE_PAUSE_STEPS_MS,
  codeEntryPaused,
  freshCodeGuard,
  recordWrongEntry,
  type CodeGuardState,
} from '../../src/engine/code-guard.js';
import { checkCode, createCode, freshCallState, freshNumberState } from '../../src/engine/codes.js';
import type { CallAttemptState, NumberAttemptState } from '../../src/engine/types.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = 1_800_000_000_000;
const codes = [createCode({ name: 'Mom', value: '493827', id: 'c1', salt: 's' })];

function wrong(callState: CallAttemptState, numberState: NumberAttemptState, now: number) {
  return checkCode({ input: '000000', codes, callState, numberState, now });
}

describe('3 wrong entries in total for each number in 24 hours (Requirement 36.1, 36.2)', () => {
  it('2 wrong on call one and 1 wrong on call two lock the number, even for the right code', () => {
    let ns: NumberAttemptState = freshNumberState;
    let cs: CallAttemptState = freshCallState;
    cs = wrong(cs, ns, T0).callState;
    ns = wrong(freshCallState, ns, T0).numberState;
    const second = wrong(cs, ns, T0 + 1000);
    ns = second.numberState;
    // Call two, one wrong entry: the third in total.
    const third = wrong(freshCallState, ns, T0 + HOUR);
    expect(third.outcome.outcome).toBe('number_locked');
    ns = third.numberState;
    const right = checkCode({ input: '493827', codes, callState: freshCallState, numberState: ns, now: T0 + HOUR + 1000 });
    expect(right.outcome.outcome).toBe('number_locked');
  });

  it('a correct code on the first or the second try still works', () => {
    const first = checkCode({ input: '493827', codes, callState: freshCallState, numberState: freshNumberState, now: T0 });
    expect(first.outcome.outcome).toBe('valid');
    const w = wrong(freshCallState, freshNumberState, T0);
    const second = checkCode({ input: '493827', codes, callState: w.callState, numberState: w.numberState, now: T0 + 1000 });
    expect(second.outcome.outcome).toBe('valid');
  });

  it('the number is unlocked 24 hours after the third wrong entry, and not before', () => {
    let ns: NumberAttemptState = freshNumberState;
    for (let i = 0; i < 3; i += 1) ns = wrong(freshCallState, ns, T0 + i).numberState;
    const early = checkCode({ input: '493827', codes, callState: freshCallState, numberState: ns, now: T0 + 2 + DAY - 1 });
    expect(early.outcome.outcome).toBe('number_locked');
    const later = checkCode({ input: '493827', codes, callState: freshCallState, numberState: ns, now: T0 + 2 + DAY });
    expect(later.outcome.outcome).toBe('valid');
  });

  it('wrong entries older than 24 hours roll off', () => {
    let ns: NumberAttemptState = freshNumberState;
    ns = wrong(freshCallState, ns, T0).numberState;
    ns = wrong(freshCallState, ns, T0 + 1000).numberState;
    const r = wrong(freshCallState, ns, T0 + DAY + 2000);
    expect(r.outcome.outcome).toBe('invalid');
  });

  it('property: one number gets at most 3 checked guesses in any 24 hours, over any number of calls', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 3 * DAY }), fc.boolean()), { minLength: 1, maxLength: 120 }), (events) => {
        const sorted = [...events].sort((a, b) => a[0] - b[0]);
        let ns: NumberAttemptState = freshNumberState;
        let cs: CallAttemptState = freshCallState;
        const checked: number[] = [];
        for (const [offset, newCall] of sorted) {
          if (newCall) cs = freshCallState;
          const before = cs;
          const r = wrong(cs, ns, T0 + offset);
          if (r.callState !== before) checked.push(T0 + offset);
          cs = r.callState;
          ns = r.numberState;
        }
        return checked.every((start) => checked.filter((t) => t >= start && t < start + DAY).length <= 3);
      }),
      { numRuns: 200 },
    );
  });
});

function tripAt(guard: CodeGuardState | undefined, start: number): { guard: CodeGuardState; pauseMs: number | undefined } {
  let g = guard ?? freshCodeGuard;
  let pauseMs: number | undefined;
  for (let i = 0; i < 10; i += 1) {
    const r = recordWrongEntry(g, start + i);
    g = r.guard;
    if (r.justTripped) pauseMs = r.pauseMs;
  }
  return { guard: g, pauseMs };
}

describe('the pause grows each time it trips within 7 days (Requirement 36.5)', () => {
  it('the steps are 1 hour, 4 hours and 24 hours, and the reset is 7 days', () => {
    expect(GLOBAL_CODE_PAUSE_STEPS_MS).toEqual([HOUR, 4 * HOUR, DAY]);
    expect(GLOBAL_CODE_PAUSE_RESET_MS).toBe(7 * DAY);
  });

  it('1 hour, then 4 hours, then 24 hours, then 24 hours again', () => {
    const lengths: (number | undefined)[] = [];
    let guard: CodeGuardState | undefined;
    let at = T0;
    for (let i = 0; i < 5; i += 1) {
      const t = tripAt(guard, at);
      lengths.push(t.pauseMs);
      guard = t.guard;
      expect(codeEntryPaused(guard, at + 9 + (t.pauseMs ?? 0) - 1)).toBe(true);
      expect(codeEntryPaused(guard, at + 9 + (t.pauseMs ?? 0))).toBe(false);
      at = at + 9 + (t.pauseMs ?? 0);
    }
    expect(lengths).toEqual([HOUR, 4 * HOUR, DAY, DAY, DAY]);
  });

  it('resets to 1 hour after 7 quiet days', () => {
    const a = tripAt(undefined, T0);
    const b = tripAt(a.guard, T0 + 2 * HOUR);
    expect(b.pauseMs).toBe(4 * HOUR);
    const quiet = tripAt(b.guard, T0 + 2 * HOUR + GLOBAL_CODE_PAUSE_RESET_MS + HOUR);
    expect(quiet.pauseMs).toBe(HOUR);
  });

  it('does not reset when the next trip is just inside 7 days', () => {
    const a = tripAt(undefined, T0);
    const b = tripAt(a.guard, T0 + GLOBAL_CODE_PAUSE_RESET_MS - 1000);
    expect(b.pauseMs).toBe(4 * HOUR);
  });

  it('an entry during a pause reports no pause and changes nothing', () => {
    const t = tripAt(undefined, T0);
    const during = recordWrongEntry(t.guard, T0 + 20);
    expect(during.justTripped).toBe(false);
    expect(during.pauseMs).toBeUndefined();
    expect(during.guard).toEqual(t.guard);
  });
});

describe('worst case for a bot with unlimited numbers (Requirement 36.7)', () => {
  // The bot sends a flood the moment each pause ends. Counted over 7 days.
  function flood(days: number): number[] {
    let guard: CodeGuardState = freshCodeGuard;
    const perDay = new Array<number>(days).fill(0);
    for (let minute = 0; minute < days * 24 * 60; minute += 1) {
      const now = T0 + minute * 60 * 1000;
      for (let i = 0; i < 50; i += 1) {
        if (codeEntryPaused(guard, now)) break;
        const day = Math.floor(minute / (24 * 60));
        perDay[day] = (perDay[day] ?? 0) + 1;
        guard = recordWrongEntry(guard, now).guard;
      }
    }
    return perDay;
  }

  it('is 30 checked guesses on the first day and 10 a day after that', () => {
    const perDay = flood(7);
    expect(perDay).toEqual([30, 10, 10, 10, 10, 10, 10]);
  });
});
