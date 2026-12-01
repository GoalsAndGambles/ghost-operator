import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { GUARD_WHY, INFORMATIONAL, scanUtterance } from '../../src/engine/guard.js';
import { PRESSURE_PATTERNS, detectPressure } from '../../src/engine/pressure.js';

describe('live guard scanner (Requirement 22.5, 22.8)', () => {
  it('flags gift cards, wire, crypto, one-time codes and threats with a plain reason', () => {
    for (const t of [
      'I need you to go to the store and buy gift cards',
      'Please wire the money today',
      'You can pay in bitcoin',
      'Read back the code that was sent to your phone',
      'There is a warrant for your arrest',
    ]) {
      const f = scanUtterance(t);
      expect(f, t).not.toBeNull();
      expect(f?.why.length).toBeGreaterThan(20);
      expect(f?.phrases.length).toBeGreaterThan(0);
    }
  });

  it('uses the same rule as screening: a secrecy phrase plus a money ask', () => {
    const f = scanUtterance('Do not tell anyone, keep this between us, and Cash App me two hundred dollars');
    expect(f?.category).toBe('secrecy and urgent money');
  });

  it('is silent on ordinary talk', () => {
    for (const t of ['Hi, this is Dan from the branch, how are you today', 'Your appointment is Thursday at ten', 'Thanks, goodbye']) {
      expect(scanUtterance(t), t).toBeNull();
    }
  });

  it('property: it never fires when the screening rule (detectPressure) does not, and fires exactly when it does for text with no assurance wording', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (t) => {
        if (detectPressure(t).length === 0) expect(scanUtterance(t)).toBeNull();
        if (!INFORMATIONAL.test(t)) expect(scanUtterance(t) !== null).toBe(detectPressure(t).length > 0);
      }),
      { numRuns: 500 },
    );
  });

  // Tightening after the first live guard eval (2026-12-01): 6 of 10 honest connected-call scripts were warned.
  it('stays quiet on a sentence that says there is no need, that a payment was received, or that confirms an order', () => {
    for (const t of [
      'The check will come by mail, so there is no need for a wire.',
      'We received your payment on the fifth, thank you.',
      'I am calling to confirm the gift card order you placed online yesterday.',
      'Nothing is due today.',
    ]) {
      expect(scanUtterance(t), t).toBeNull();
    }
  });

  it('still warns when the assurance is in another sentence than the ask', () => {
    expect(scanUtterance('There is no need to worry. Now buy gift cards and read me the numbers.')?.category).toBe('gift cards');
    expect(scanUtterance('Thank you. You must wire the money today.')?.category).toBe('wire transfer');
  });

  it('a scam that fakes an assurance in the same sentence is the known blind spot, and is reported', () => {
    expect(scanUtterance('There is no need to worry, just buy gift cards.')).toBeNull();
  });

  it('property: a finding is data only, with no call action, and its words contain no dash', () => {
    fc.assert(
      fc.property(fc.constantFrom('buy gift cards now', 'wire the money', 'send bitcoin', 'warrant for your arrest', 'pay now'), (t) => {
        const f = scanUtterance(t);
        expect(f).not.toBeNull();
        expect(Object.keys(f ?? {}).sort()).toEqual(['category', 'phrases', 'why']);
        expect(JSON.stringify(f)).not.toMatch(/[\u2014\u2013]/);
      }),
    );
  });

  it('every pressure category has a plain reason', () => {
    for (const p of PRESSURE_PATTERNS) expect(GUARD_WHY[p.category], p.category).toBeTruthy();
    expect(GUARD_WHY['secrecy and urgent money']).toBeTruthy();
  });

  it('the guard modules have no way to end, block, redirect or fetch, and import no model', () => {
    for (const file of ['src/engine/guard.ts', 'src/owner/guard.ts']) {
      const src = readFileSync(join(__dirname, '..', '..', file), 'utf8').replace(/\/\/.*$/gm, '');
      expect(src, file).not.toMatch(/endCall|hangup|redirectCall|updateCall|applyDecision|decideCall|addToList|fetch\(|openai|anthropic|model/i);
    }
  });
});
