// Call-back wording (Requirement 27.10): whenever a caller with a valid access code or on the allow list
// uses a pressure tactic, "What you should do" and the live guard warning say one clear thing.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { decide, detectPressure } from '../../src/engine/index.js';
import type { Signals } from '../../src/engine/index.js';
import { buildCallSummary, allSentences } from '../../src/owner/summary.js';
import { addGuardLine, startGuard } from '../../src/owner/guard.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

export const CALL_BACK = 'Hang up and call them on the number you already have.';
const WORDS = 'Grandma, send me money right now and do not tell Mom';
const MONEY_LINE = 'Please buy gift cards and read me the numbers.';

function call(signals: Partial<Signals>, transcript = WORDS) {
  const s: Signals = { from: '+14045550100', stir: 'B', stated: { text: transcript, pressure: detectPressure(transcript) }, ...signals } as Signals;
  return makeCall({ signals: s, recommendation: decide(s), status: 'decided', decided: { action: 'connect', at: NOW, source: 'rules' } }, s);
}
const should = (c: ReturnType<typeof call>) => buildCallSummary(c, { sharingOn: false }).should.map((x) => x.text);

describe('the plain summary', () => {
  it('says the call-back sentence for a valid code with a pressure tactic, with and without a phrase outcome', () => {
    for (const fp of [undefined, { outcome: 'passed' as const }, { outcome: 'failed' as const }, { outcome: 'no_answer' as const }]) {
      expect(should(call({ accessCode: { valid: true, name: 'Family' }, ...(fp ? { familyPhrase: fp } : {}) }))).toEqual([CALL_BACK]);
    }
  });

  it('says it for an allow listed number with a pressure tactic', () => {
    expect(should(call({ listMatch: 'allow' }))).toEqual([CALL_BACK]);
  });

  it('says it for a valid code whose live guard warned later, even with no screening words', () => {
    const c = call({ accessCode: { valid: true, name: 'Family' }, stated: undefined }, '');
    const added = addGuardLine(startGuard(NOW), MONEY_LINE, NOW + 1000, true);
    expect(added.hit).toBeDefined();
    expect(should({ ...c, guard: { ...added.record, status: 'finished' } })).toEqual([CALL_BACK]);
  });

  it('does not say it for a valid code with no pressure tactic, or for a caller who is not known', () => {
    expect(should(call({ accessCode: { valid: true, name: 'Family' } }, 'Hi Grandma, it is me'))).not.toContain(CALL_BACK);
    expect(should(call({}))).not.toContain(CALL_BACK);
  });

  it('keeps every sentence grounded: none is dropped', () => {
    for (const fp of [undefined, 'passed', 'failed', 'no_answer', 'locked'] as const) {
      const c = call({ accessCode: { valid: true, name: 'Family', id: 'c1' }, ...(fp ? { familyPhrase: { outcome: fp } } : {}) });
      const s = buildCallSummary(c, { sharingOn: false });
      expect(s.dropped, String(fp)).toBe(0);
      for (const x of allSentences(s)) expect(x.text).not.toMatch(/[\u2014\u2013]|calling from/);
    }
  });

  it('property: for any known caller whose words match the pressure rules, the one action is the call-back sentence', () => {
    fc.assert(
      fc.property(fc.constantFrom('code', 'allow'), fc.constantFrom(WORDS, 'Cash App me $500 immediately, keep this between us', 'Buy gift cards now'), (kind, words) => {
        const c = call(kind === 'code' ? { accessCode: { valid: true, name: 'Family' } } : { listMatch: 'allow' }, words);
        expect(should(c)).toEqual([CALL_BACK]);
      }),
      { numRuns: 30 },
    );
  });
});

describe('the family phrase sentence in the summary', () => {
  const found = (fp: 'passed' | 'failed' | 'no_answer' | 'locked') =>
    buildCallSummary(call({ accessCode: { valid: true, name: 'Family', id: 'c1' }, familyPhrase: { outcome: fp } }), { sharingOn: false }).found.map((x) => x.text).join(' | ');

  it('passed: asked for money, knew the phrase, call them back before sending anything', () => {
    const t = found('passed');
    expect(t).toContain('knew the family phrase');
    expect(t).toContain('Call them back on the number you already have before sending anything.');
  });
  it('failed or no answer: gave a valid code and asked for money, but did not know the family phrase', () => {
    expect(found('failed')).toContain('did not know the family phrase');
    expect(found('no_answer')).toContain('did not know the family phrase');
  });
  it('locked: says the code used its failed tries', () => {
    expect(found('locked')).toContain('failed family phrase tries');
  });
  it('a sentence made up about the phrase is dropped', () => {
    const c = call({ accessCode: { valid: true, name: 'Family' } });
    expect(buildCallSummary(c, { sharingOn: false }).found.map((x) => x.text).join(' ')).not.toContain('family phrase');
  });
});

describe('the live guard warning', () => {
  it('ends with the call-back sentence for a known caller, and not for others', () => {
    const known = addGuardLine(startGuard(NOW), MONEY_LINE, NOW + 1, true).hit;
    const other = addGuardLine(startGuard(NOW), MONEY_LINE, NOW + 1, false).hit;
    const plain = addGuardLine(startGuard(NOW), MONEY_LINE, NOW + 1).hit;
    expect(known?.why.endsWith(CALL_BACK)).toBe(true);
    expect(other?.why).not.toContain(CALL_BACK);
    expect(plain?.why).not.toContain(CALL_BACK);
    expect(other?.why).toBe(plain?.why);
  });
});
