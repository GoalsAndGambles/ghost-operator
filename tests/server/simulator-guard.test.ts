import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseCallInput, runSimCall, type SimCallInput } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { allSentences } from '../../src/owner/summary.js';
import { NOW } from '../helpers/owner-fixtures.js';

const scenario = SIM_SCENARIOS.find((s) => s.id === 'friendly-then-gift-cards');

function input(): SimCallInput {
  if (scenario?.call === undefined) throw new Error('missing scenario');
  return scenario.call;
}

describe('simulator scenario: friendly at first, then asks for gift cards (Requirement 22.13)', () => {
  it('exists with the exact title, as a simulated call', () => {
    expect(scenario?.title).toBe('Friendly at first, then asks for gift cards');
    expect(scenario?.kind).toBe('call');
    expect(scenario?.blurb).toMatch(/simulated/i);
  });

  it('passes screening, is connected by the owner, and the guard warns at the gift card line', () => {
    const r = runSimCall(input(), NOW, 'sim-guard');
    expect(r.decision.action).toBe('hold_for_owner');
    expect(r.call.decided).toMatchObject({ action: 'connect', source: 'owner' });
    const g = r.call.guard;
    expect(g?.hits).toHaveLength(1);
    expect(g?.hits[0]?.category).toBe('gift cards');
    const warnAt = r.steps.findIndex((s) => s.warning !== undefined);
    expect(warnAt).toBeGreaterThan(0);
    expect(r.steps[warnAt - 1]?.who).toBe('caller');
    expect(r.steps[warnAt - 1]?.text).toMatch(/gift cards/);
    // The friendly lines before it did not warn.
    expect(r.steps.slice(0, warnAt).filter((s) => s.warning !== undefined)).toHaveLength(0);
    // The warning is data. Nothing ends, blocks or redirects the simulated call.
    expect(r.steps.some((s) => /hang up|ended the call|blocked/i.test(s.text))).toBe(false);
    expect(r.call.decided?.action).toBe('connect');
  });

  it('the plain summary tells what the guard did, with one action', () => {
    const r = runSimCall(input(), NOW, 'sim-guard');
    const t = allSentences(r.plainSummary).map((x) => x.text).join(' ');
    expect(r.plainSummary.simulated).toBe(true);
    expect(t).toMatch(/live call guard warned you 1 time/);
    expect(r.plainSummary.should).toHaveLength(1);
    expect(r.plainSummary.should[0]?.text).toMatch(/end it/i);
    expect(r.plainSummary.dropped).toBe(0);
  });

  it('a friendly caller who stays friendly gets no warning', () => {
    const r = runSimCall({ ...input(), liveLines: ['Hi, it is Dan, how are you today', 'Thanks, goodbye'] }, NOW, 'sim-quiet');
    expect(r.call.guard?.hits).toHaveLength(0);
    expect(allSentences(r.plainSummary).map((x) => x.text).join(' ')).toMatch(/found no scam signs/);
  });

  it('a call with no live lines has no guard record, so every other scenario is unchanged', () => {
    for (const s of SIM_SCENARIOS) {
      if (s.call === undefined || s.id === 'friendly-then-gift-cards') continue;
      expect(runSimCall(s.call, NOW, 'x').call.guard).toBeUndefined();
    }
  });

  it('parses live lines: at most 8, 300 characters each, no dashes', () => {
    const p = parseCallInput({ ...input(), liveLines: Array.from({ length: 12 }, (_, i) => 'line ' + i + '\u2014' + 'x'.repeat(400)) });
    if (!p.ok) throw new Error('should parse');
    expect(p.value.liveLines).toHaveLength(8);
    expect(p.value.liveLines?.every((l) => l.length <= 300 && !/[\u2014\u2013]/.test(l))).toBe(true);
    const none = parseCallInput({ ...input(), liveLines: 'nope' });
    if (!none.ok) throw new Error('should parse');
    expect(none.value.liveLines ?? []).toEqual([]);
  });

  it('property: whatever the caller says on the live call, the simulated call is never ended or blocked by the guard', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 80 }), { minLength: 1, maxLength: 8 }), (lines) => {
        const r = runSimCall({ ...input(), liveLines: lines }, NOW, 'p');
        expect(r.call.decided?.action).toBe('connect');
        expect(r.call.guard?.status === 'running' || r.call.guard?.status === 'finished').toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
