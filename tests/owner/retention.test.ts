import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { DAY_MS, DEFAULT_RETENTION_DAYS, pruneOwnerState, retentionDaysFromEnv } from '../../src/owner/retention.js';
import { emptyOwnerState, addCall, type OwnerState } from '../../src/owner/state.js';
import type { TextRecord } from '../../src/owner/texts.js';
import type { CodeRecord } from '../../src/engine/types.js';
import { createRetentionJob } from '../../src/server/retention-job.js';
import { createOwnerStore } from '../../src/server/store.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const text = (id: string, receivedAt: number): TextRecord => ({ id, receivedAt }) as unknown as TextRecord;
const code = { id: 'code-1', name: 'Mom' } as unknown as CodeRecord;

function seeded(): OwnerState {
  let s: OwnerState = emptyOwnerState;
  s = addCall(s, makeCall({ id: 'old', receivedAt: NOW - 31 * DAY_MS }));
  s = addCall(s, makeCall({ id: 'edge', receivedAt: NOW - 30 * DAY_MS }));
  s = addCall(s, makeCall({ id: 'new', receivedAt: NOW - DAY_MS }));
  return {
    ...s,
    allow: ['+14045550100'],
    block: ['+14045550199'],
    codes: [code],
    texts: { t1: text('t1', NOW - 40 * DAY_MS), t2: text('t2', NOW - DAY_MS) },
    callbacks: [
      { id: 'cb-old', callId: 'old', number: '+14045550101', requestedAt: NOW - 31 * DAY_MS },
      { id: 'cb-new', callId: 'new', number: '+14045550102', requestedAt: NOW - DAY_MS },
    ],
    reportsFiled: { old: { ftc: NOW - 31 * DAY_MS }, new: { dnc: NOW - DAY_MS } },
    textState: { optOuts: ['+14045550103'], lastReplyDay: {}, codeAttempts: {} },
  };
}

describe('retention', () => {
  it('reads RETENTION_DAYS, with 30 as the default', () => {
    expect(DEFAULT_RETENTION_DAYS).toBe(30);
    for (const v of [undefined, '', 'abc', '0', '-5', '1.5', '99999999']) expect(retentionDaysFromEnv(v)).toBe(30);
    expect(retentionDaysFromEnv('7')).toBe(7);
    expect(retentionDaysFromEnv(' 90 ')).toBe(90);
  });

  it('deletes calls, texts, callbacks and filed marks older than the window', () => {
    const r = pruneOwnerState(seeded(), NOW, 30);
    expect(Object.keys(r.state.calls).sort()).toEqual(['edge', 'new']);
    expect(Object.keys(r.state.texts)).toEqual(['t2']);
    expect(r.state.callbacks.map((c) => c.id)).toEqual(['cb-new']);
    expect(Object.keys(r.state.reportsFiled)).toEqual(['new']);
    expect(r.removedCalls).toBe(1);
    expect(r.removedTexts).toBe(1);
  });

  it('never touches allow and block lists, access codes, opt-outs or push subscriptions', () => {
    const before = seeded();
    const r = pruneOwnerState(before, NOW + 3650 * DAY_MS, 30);
    expect(Object.keys(r.state.calls)).toEqual([]);
    expect(r.state.allow).toEqual(before.allow);
    expect(r.state.block).toEqual(before.block);
    expect(r.state.codes).toEqual(before.codes);
    expect(r.state.textState).toEqual(before.textState);
    expect(r.state.pushSubscriptions).toEqual(before.pushSubscriptions);
  });

  it('property: lists and codes survive any clock and window, and nothing newer than the cutoff is lost', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 400 }), fc.integer({ min: 0, max: 800 }), (days, ageDays) => {
        const before = seeded();
        const r = pruneOwnerState(before, NOW + ageDays * DAY_MS, days);
        expect(r.state.allow).toEqual(before.allow);
        expect(r.state.block).toEqual(before.block);
        expect(r.state.codes).toEqual(before.codes);
        for (const c of Object.values(r.state.calls)) expect(c.receivedAt).toBeGreaterThanOrEqual(NOW + ageDays * DAY_MS - days * DAY_MS);
      }),
    );
  });

  it('returns the same state object when there is nothing to delete', () => {
    const s = seeded();
    expect(pruneOwnerState(s, NOW - 100 * DAY_MS, 30).state).toBe(s);
  });

  it('the job prunes at start and again each day, using a fake clock and timer', () => {
    const store = createOwnerStore();
    store.set(seeded());
    let clock = NOW;
    let tick: (() => void) | undefined;
    let stopped = false;
    const job = createRetentionJob({
      store,
      days: 30,
      now: () => clock,
      every: (ms, fn) => {
        expect(ms).toBe(DAY_MS);
        tick = fn;
        return () => {
          stopped = true;
        };
      },
    });
    const stop = job.start();
    expect(Object.keys(store.get().calls).sort()).toEqual(['edge', 'new']);
    clock = NOW + 2 * DAY_MS;
    tick?.();
    expect(Object.keys(store.get().calls)).toEqual(['new']);
    clock = NOW + 40 * DAY_MS;
    tick?.();
    expect(Object.keys(store.get().calls)).toEqual([]);
    expect(store.get().allow).toEqual(['+14045550100']);
    stop();
    expect(stopped).toBe(true);
  });
});
