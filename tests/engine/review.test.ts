import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildReviewText, checkReview } from '../../src/engine/review.js';
import type { Signals } from '../../src/engine/types.js';

function opt<T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> {
  return fc.option(arb).map((v) => (v === null ? undefined : v));
}

const stirArb = fc.constantFrom('A', 'B', 'C', 'failed', 'not_available');
const lineTypeArb = fc.constantFrom('mobile', 'landline', 'voip', 'other');
// A token with no whitespace, for date-range fields.
const tokenArb = fc
  .string({ maxLength: 10 })
  .map((s) => s.replace(/[^\w]/g, '').trim() || 'x');
// A phrase with no newlines, commas, colons or parentheses, for line fields.
const wordArb = fc
  .string({ maxLength: 12 })
  .map((s) =>
    s.replace(/[\n,:()]/g, ' ').replace(/\s+/g, ' ').replace(/calling from/gi, 'calling').trim() || 'x',
  );

const signalsArb = fc.record({
  from: fc.constant('+12025550100'),
  stir: stirArb,
  lineType: opt(lineTypeArb),
  carrier: opt(wordArb),
  callerName: opt(wordArb),
  issuedIn: opt(wordArb),
  ftc: opt(
    fc.record({
      count: fc.nat({ max: 50 }),
      subjects: fc.array(wordArb, { maxLength: 3 }),
      first: tokenArb,
      last: tokenArb,
    }),
  ),
  watchList: opt(fc.record({ reason: wordArb, source: fc.constant('scam-watch' as const) })),
  listMatch: opt(fc.constantFrom('allow', 'block')),
  stated: opt(
    fc.record({ text: fc.string({ maxLength: 30 }), pressure: fc.array(wordArb, { maxLength: 3 }) }),
  ),
  evasive: fc.boolean(),
  accessCode: opt(fc.record({ valid: fc.constant(true as const), name: wordArb })),
});

function mkSignals(over: Partial<Signals> = {}): Signals {
  return { from: '+12025550100', stir: 'not_available', ...over };
}

describe('review text checker - unit (Requirement 2.4, 2.5)', () => {
  it('builds and accepts a full review card', () => {
    const s = mkSignals({
      stir: 'failed',
      lineType: 'mobile',
      carrier: 'T-Mobile',
      callerName: 'John Smith',
      issuedIn: 'Dallas, TX',
      ftc: {
        count: 5,
        subjects: ['impersonator', 'gift cards'],
        first: '2024-01-01',
        last: '2024-11-01',
      },
      watchList: { reason: 'reported impersonator', source: 'scam-watch' },
      listMatch: 'allow',
      accessCode: { valid: true, name: 'Family' },
      stated: { text: 'x', pressure: ['gift cards', 'wire'] },
      evasive: true,
    });
    const text = buildReviewText(s);
    expect(text).not.toContain('calling from');
    expect(text).not.toContain('\u2014');
    const res = checkReview(text, s);
    expect(res.ok).toBe(true);
  });

  it('rejects "calling from"', () => {
    const s = mkSignals({ issuedIn: 'Dallas, TX' });
    const res = checkReview('Caller is calling from Dallas, TX', s);
    expect(res.ok).toBe(false);
  });

  it('rejects em dashes', () => {
    const s = mkSignals({});
    const res = checkReview('Caller ID verification: A\u2014ok', s);
    expect(res.ok).toBe(false);
  });

  it('rejects a number location not in the signals', () => {
    const s = mkSignals({ issuedIn: 'Dallas, TX' });
    const res = checkReview('Number issued in: Portland, OR', s);
    expect(res.ok).toBe(false);
  });

  it('accepts the matching number location', () => {
    const s = mkSignals({ issuedIn: 'Dallas, TX' });
    const res = checkReview('Number issued in: Dallas, TX', s);
    expect(res.ok).toBe(true);
  });

  it('rejects a complaint count not in the signals', () => {
    const s = mkSignals({ ftc: { count: 5, subjects: [], first: 'a', last: 'b' } });
    const res = checkReview('FTC complaints: 9 unverified consumer reports from a to b.', s);
    expect(res.ok).toBe(false);
  });

  it('rejects FTC numbers without the unverified label', () => {
    const s = mkSignals({ ftc: { count: 5, subjects: [], first: 'a', last: 'b' } });
    const res = checkReview('FTC complaints: 5 consumer reports from a to b.', s);
    expect(res.ok).toBe(false);
  });

  it('rejects FTC numbers without a date range', () => {
    const s = mkSignals({ ftc: { count: 5, subjects: [], first: 'a', last: 'b' } });
    const res = checkReview('FTC complaints: 5 unverified consumer reports here.', s);
    expect(res.ok).toBe(false);
  });

  it('rejects a caller name not in the signals', () => {
    const s = mkSignals({ callerName: 'John Smith' });
    const res = checkReview('Caller name: Jane Doe', s);
    expect(res.ok).toBe(false);
  });

  it('accepts a minimal review card', () => {
    const s = mkSignals({});
    const res = checkReview(buildReviewText(s), s);
    expect(res.ok).toBe(true);
  });
});

describe('review text checker - property tests', () => {
  it('2.5 review text never contains a fact absent from the signals', () => {
    fc.assert(
      fc.property(signalsArb, (s) => checkReview(buildReviewText(s), s).ok),
    );
  });

  it('2.5 a wrong number location is always rejected', () => {
    fc.assert(
      fc.property(wordArb, (a) => {
        const s = mkSignals({ issuedIn: a });
        return !checkReview('Number issued in: ' + a + 'z', s).ok;
      }),
    );
  });

  it('2.5 a wrong complaint count is always rejected', () => {
    fc.assert(
      fc.property(fc.nat({ max: 49 }), (n) => {
        const s = mkSignals({ ftc: { count: n, subjects: [], first: 'a', last: 'b' } });
        const wrong = (n + 1) % 50;
        return !checkReview(
          'FTC complaints: ' + wrong + ' unverified consumer reports from a to b.',
          s,
        ).ok;
      }),
    );
  });

  it('never says "calling from" and never contains an em dash', () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        const text = buildReviewText(s);
        return (
          !text.includes('calling from') && !text.includes('\u2014') && !text.includes('\u2013')
        );
      }),
    );
  });
});
