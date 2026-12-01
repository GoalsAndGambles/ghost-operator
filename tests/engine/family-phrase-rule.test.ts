// The family phrase decision rule (Requirement 27, task 33). Real engine, real eval callers.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decide, defaultRules, detectPressure, FAMILY_PHRASE_LOCKED_REASON, FAMILY_PHRASE_REASON } from '../../src/engine/index.js';
import type { Signals } from '../../src/engine/index.js';
import { buildSignals, loadBotContext, loadCallers, loadSpoofContext } from '../../evals/run.js';

const WORDS = 'Grandma, send me money right now and do not tell Mom';
const withCode = (extra: Partial<Signals> = {}): Signals => ({
  from: '+14045550111',
  stir: 'B',
  accessCode: { valid: true, name: 'Family', id: 'c1' },
  stated: { text: WORDS, pressure: detectPressure(WORDS) },
  ...extra,
});

describe('valid code and the family phrase', () => {
  it('passed: connects as today, and adds the call-back reason', () => {
    const d = decide(withCode({ familyPhrase: { outcome: 'passed' } }));
    expect(d.action).toBe('connect');
    expect(d.reasons[0]).toBe('An access code (Family) was given, so it connects right away.');
    expect(d.reasons.join(' ')).toContain('asked for money');
    expect(d.reasons.join(' ')).toContain('Hang up and call them on the number you already have.');
  });

  it('failed, no answer: voicemail, risk high, with the plain reason', () => {
    for (const outcome of ['failed', 'no_answer'] as const) {
      const d = decide(withCode({ familyPhrase: { outcome } }));
      expect(d.action).toBe('voicemail');
      expect(d.risk).toBe('high');
      expect(d.reasons).toContain(FAMILY_PHRASE_REASON);
    }
  });

  it('locked: voicemail, risk high, says the code used its tries today', () => {
    const d = decide({ from: '+14045550111', stir: 'B', accessCode: { valid: true, name: 'Family', id: 'c1' }, familyPhrase: { outcome: 'locked' } });
    expect(d.action).toBe('voicemail');
    expect(d.risk).toBe('high');
    expect(d.reasons).toContain(FAMILY_PHRASE_LOCKED_REASON);
  });

  it('never blocks, for any outcome and any other signal', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('passed', 'failed', 'no_answer', 'locked', undefined),
        fc.constantFrom('A', 'B', 'C', 'failed', 'not_available'),
        fc.integer({ min: 0, max: 20 }),
        fc.boolean(),
        (outcome, stir, ftc, watch) => {
          const s: Signals = {
            ...withCode(outcome === undefined ? {} : { familyPhrase: { outcome } }),
            stir,
            ftc: ftc > 0 ? { count: ftc, subjects: [], first: '2025-01-01', last: '2025-02-01' } : undefined,
            watchList: watch ? { reason: 'x', source: 'scam-watch' } : undefined,
          };
          expect(decide(s).action).not.toBe('block');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('the block list and the allow list still win over the phrase', () => {
    expect(decide(withCode({ listMatch: 'block', familyPhrase: { outcome: 'passed' } })).action).toBe('block');
    expect(decide(withCode({ listMatch: 'allow', familyPhrase: { outcome: 'failed' } })).action).toBe('connect');
  });

  it('a caller with no valid code ignores the phrase signal completely', () => {
    const base: Signals = { from: '+14045550111', stir: 'B', stated: { text: WORDS, pressure: detectPressure(WORDS) } };
    expect(decide({ ...base, familyPhrase: { outcome: 'passed' } })).toEqual(decide(base));
  });
});

describe('with no phrase set, nothing changes', () => {
  interface Saved { action: string; risk: string; reasons: string[] }
  const saved = JSON.parse(readFileSync(join(__dirname, '..', 'fixtures', 'decisions-before-family-phrase.json'), 'utf8')) as Record<string, Saved>;
  const spoof = loadSpoofContext();
  const bot = loadBotContext();

  it('every decision on the main set, holdout, holdout-2 and holdout-3 equals the decision saved before this feature, in every run', () => {
    let n = 0;
    for (const d of ['callers', 'holdout', 'holdout-2', 'holdout-3']) {
      for (const c of loadCallers(join(__dirname, '..', '..', 'evals', d))) {
        const runs: [string, Signals][] = [
          ['rules', buildSignals(c)],
          ['spoof', buildSignals(c, undefined, spoof)],
          ['bot', buildSignals(c, undefined, undefined, bot)],
        ];
        for (const [name, s] of runs) {
          const before = saved[d + '/' + name + '/' + c.id];
          expect(before, d + '/' + name + '/' + c.id).toBeDefined();
          const now = decide(s, defaultRules);
          expect({ action: now.action, risk: now.risk, reasons: [...now.reasons] }, d + '/' + name + '/' + c.id).toEqual(before);
          n += 1;
        }
      }
    }
    expect(n).toBe(Object.keys(saved).length);
  });
});
