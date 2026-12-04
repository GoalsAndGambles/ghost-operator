import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createMeter } from '../../src/server/meter.js';
import { abuseLimitsFromEnv, createSafetyMeters, DEFAULT_ABUSE_LIMITS, safetyRows } from '../../src/server/abuse-limits.js';
import { createCapTracker } from '../../src/server/caps.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.parse('2026-12-07T10:00:00Z');

describe('a meter (Requirement 43.2)', () => {
  it('passes below the limit, refuses at it, and does not count a refused take', () => {
    const m = createMeter(3, HOUR);
    expect([1, 2, 3].map(() => m.take('a', T0))).toEqual([true, true, true]);
    expect(m.take('a', T0)).toBe(false);
    expect(m.used('a', T0)).toBe(3);
    expect(m.refused(T0)).toBe(1);
  });

  it('resets when the window ends, and says when', () => {
    const m = createMeter(1, HOUR);
    expect(m.take('a', T0)).toBe(true);
    expect(m.take('a', T0 + 1000)).toBe(false);
    expect(m.resetsAt(T0)).toBe(Date.parse('2026-12-07T11:00:00Z'));
    expect(m.take('a', m.resetsAt(T0))).toBe(true);
    expect(m.refused(m.resetsAt(T0))).toBe(0);
  });

  it('keeps one count for each key and reports the highest', () => {
    const m = createMeter(5, DAY);
    m.take('a', T0);
    m.take('b', T0);
    m.take('b', T0);
    expect(m.used('a', T0)).toBe(1);
    expect(m.peak(T0)).toBe(2);
    expect(m.would('b', T0)).toBe(true);
  });

  it('property: it never allows more than its limit in one window', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), fc.array(fc.integer({ min: 0, max: HOUR - 1 }), { maxLength: 80 }), (limit, offsets) => {
        const m = createMeter(limit, HOUR);
        const start = Math.floor(T0 / HOUR) * HOUR;
        const allowed = offsets.filter((o) => m.take('k', start + o)).length;
        return allowed <= limit && allowed === Math.min(limit, offsets.length);
      }),
    );
  });

  it('a limit of 0 allows nothing', () => {
    expect(createMeter(0, HOUR).take('a', T0)).toBe(false);
  });
});

describe('the abuse limits (Requirement 43.2)', () => {
  it('has the defaults of the requirement', () => {
    expect(DEFAULT_ABUSE_LIMITS).toMatchObject({
      lineCallsPerHour: 60,
      lineCallsPerDay: 300,
      numberCallsPerHour: 10,
      numberCallsPerDay: 20,
      callSeconds: 300,
      decoySeconds: 180,
      alertEmailsPerHour: 20,
      alertEmailsPerDay: 100,
      alertPushPerHour: 20,
      alertPushPerDay: 100,
      textsPerNumberPerHour: 20,
      publicRequestsPerMinute: 1200,
    });
  });

  it('reads an override from the environment and ignores a bad one', () => {
    const l = abuseLimitsFromEnv({ CAP_LINE_CALLS_PER_HOUR: '5', CAP_LINE_CALLS_PER_DAY: 'lots', CAP_NUMBER_CALLS_PER_DAY: '0', CAP_CALL_SECONDS: '5', CAP_DECOY_SECONDS: ' 90 ' });
    expect(l.lineCallsPerHour).toBe(5);
    expect(l.lineCallsPerDay).toBe(300);
    expect(l.numberCallsPerDay).toBe(20);
    expect(l.callSeconds).toBe(300);
    expect(l.decoySeconds).toBe(90);
  });

  it('the desk rows are plain words with the count, the limit and no jargon', () => {
    const limits = { ...DEFAULT_ABUSE_LIMITS, lineCallsPerHour: 2 };
    const meters = createSafetyMeters(limits);
    meters.lineHour.take('line', T0);
    meters.lineHour.take('line', T0);
    meters.lineHour.take('line', T0);
    meters.busy.take('busy', T0);
    const caps = createCapTracker();
    caps.tryConsume('lookups', 7, T0);
    const rows = safetyRows(meters, caps, limits, T0);
    const calls = rows.find((r) => r.id === 'line-hour');
    expect(calls).toMatchObject({ used: 2, limit: 2 });
    expect(calls?.words).toContain('2 of 2');
    expect(rows.find((r) => r.id === 'busy')?.used).toBe(1);
    expect(rows.find((r) => r.id === 'lookups')).toMatchObject({ used: 7, limit: 200 });
    expect(rows.map((r) => r.id)).toEqual(
      expect.arrayContaining(['line-hour', 'line-day', 'number-day', 'busy', 'email-hour', 'email-day', 'push-hour', 'push-day', 'held', 'lookups', 'minutes', 'call-length', 'texts']),
    );
    for (const r of rows) expect(r.words).not.toMatch(/\u2014|\u2013/);
  });
});
