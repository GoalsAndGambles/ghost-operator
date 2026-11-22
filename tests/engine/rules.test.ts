import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { decide } from '../../src/engine/rules.js';
import type { Signals } from '../../src/engine/types.js';

function mkSignals(over: Partial<Signals> = {}): Signals {
  return { from: '+12025550100', stir: 'not_available', ...over };
}

const stirArb = fc.constantFrom('A', 'B', 'C', 'failed', 'not_available');

describe('decide - unit rules (Requirement 5)', () => {
  it('5.1 allow list connects without holding', () => {
    const d = decide(
      mkSignals({
        listMatch: 'allow',
        stir: 'failed',
        ftc: { count: 99, subjects: [], first: 'a', last: 'b' },
        stated: { text: 'x', pressure: ['gift cards'] },
      }),
    );
    expect(d.action).toBe('connect');
    expect(d.reasons.some((r) => r.includes('allow list'))).toBe(true);
  });

  it('5.2 block list ends the call', () => {
    const d = decide(mkSignals({ listMatch: 'block' }));
    expect(d.action).toBe('block');
  });

  it('5.3 failed caller ID plus >= 3 FTC complaints blocks', () => {
    const d = decide(
      mkSignals({ stir: 'failed', ftc: { count: 3, subjects: [], first: 'a', last: 'b' } }),
    );
    expect(d.action).toBe('block');
  });

  it('5.3 does not block when caller ID is not_available', () => {
    const d = decide(
      mkSignals({ stir: 'not_available', ftc: { count: 5, subjects: [], first: 'a', last: 'b' } }),
    );
    expect(d.action).not.toBe('block');
  });

  it('5.4 pressure tactic goes to voicemail, never connect', () => {
    const d = decide(mkSignals({ stated: { text: 'x', pressure: ['gift cards'] } }));
    expect(d.action).toBe('voicemail');
  });

  it('5.5 evasive with caller ID not A goes to voicemail', () => {
    const d = decide(mkSignals({ evasive: true, stir: 'B' }));
    expect(d.action).toBe('voicemail');
  });

  it('5.5 evasive with caller ID A holds for owner', () => {
    const d = decide(mkSignals({ evasive: true, stir: 'A' }));
    expect(d.action).toBe('hold_for_owner');
  });

  it('5.6 watch list alone raises risk but does not block', () => {
    const d = decide(
      mkSignals({ stir: 'A', watchList: { reason: 'x', source: 'scam-watch' } }),
    );
    expect(d.action).not.toBe('block');
    expect(d.risk).toBe('medium');
    expect(d.reasons.some((r) => r.includes('Scam Watch'))).toBe(true);
  });

  it('5.7 every recommendation has a plain-language reason', () => {
    const cases: Signals[] = [
      mkSignals({ listMatch: 'allow' }),
      mkSignals({ listMatch: 'block' }),
      mkSignals({ stir: 'failed', ftc: { count: 3, subjects: [], first: 'a', last: 'b' } }),
      mkSignals({ stated: { text: 'x', pressure: ['gift cards'] } }),
      mkSignals({ evasive: true, stir: 'B' }),
      mkSignals({}),
    ];
    for (const s of cases) {
      expect(decide(s).reasons.length).toBeGreaterThan(0);
    }
  });

  it('5.9 valid access code connects, but block list still blocks it', () => {
    expect(decide(mkSignals({ accessCode: { valid: true, name: 'Family' } })).action).toBe(
      'connect',
    );
    expect(
      decide(mkSignals({ accessCode: { valid: true, name: 'Family' }, listMatch: 'block' }))
        .action,
    ).toBe('block');
  });

  it('5.9 access code beats pressure and failed-plus-ftc', () => {
    const d = decide(
      mkSignals({
        accessCode: { valid: true, name: 'Client' },
        stir: 'failed',
        ftc: { count: 9, subjects: [], first: 'a', last: 'b' },
        stated: { text: 'x', pressure: ['wire'] },
      }),
    );
    expect(d.action).toBe('connect');
  });

  it('default: no strong signals holds for owner', () => {
    const d = decide(mkSignals({}));
    expect(d.action).toBe('hold_for_owner');
    expect(d.risk).toBe('low');
  });
});

describe('decide - property tests', () => {
  it('5.1 allow-listed numbers always connect, whatever the other signals', () => {
    fc.assert(
      fc.property(
        stirArb,
        fc.option(fc.integer({ min: 0, max: 50 })),
        fc.array(fc.string({ maxLength: 10 }), { maxLength: 3 }),
        fc.boolean(),
        fc.option(fc.string({ maxLength: 20 })),
        (stir, ftcCount, pressure, evasive, watch) => {
          const signals = mkSignals({
            stir,
            listMatch: 'allow',
            ftc: ftcCount !== null ? { count: ftcCount, subjects: [], first: 'a', last: 'b' } : undefined,
            stated: pressure.length > 0 ? { text: 'x', pressure } : undefined,
            evasive,
            watchList: watch !== null ? { reason: watch, source: 'scam-watch' } : undefined,
          });
          return decide(signals).action === 'connect';
        },
      ),
    );
  });

  it('5.3 failed verification plus >= 3 complaints never yields connect', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.constant('block' as const), fc.constant(undefined)),
        fc.integer({ min: 3, max: 50 }),
        fc.boolean(),
        fc.array(fc.string({ maxLength: 10 }), { maxLength: 3 }),
        (listMatch, ftcCount, evasive, pressure) => {
          const signals = mkSignals({
            stir: 'failed',
            listMatch,
            ftc: { count: ftcCount, subjects: [], first: 'a', last: 'b' },
            evasive,
            stated: pressure.length > 0 ? { text: 'x', pressure } : undefined,
          });
          return decide(signals).action !== 'connect';
        },
      ),
    );
  });

  it('5.4 any pressure phrase never yields connect', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.constant('block' as const), fc.constant(undefined)),
        stirArb,
        fc.option(fc.integer({ min: 0, max: 50 })),
        fc.array(fc.string({ maxLength: 8 }), { minLength: 1, maxLength: 3 }),
        (listMatch, stir, ftcCount, pressure) => {
          const signals = mkSignals({
            stir,
            listMatch,
            ftc: ftcCount !== null ? { count: ftcCount, subjects: [], first: 'a', last: 'b' } : undefined,
            stated: { text: 'x', pressure },
          });
          return decide(signals).action !== 'connect';
        },
      ),
    );
  });

  it('5.6 a watch-list match alone never yields block', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('A', 'B', 'C', 'not_available'),
        fc.option(fc.integer({ min: 0, max: 2 })),
        (stir, ftcCount) => {
          const signals = mkSignals({
            stir,
            watchList: { reason: 'x', source: 'scam-watch' },
            ftc: ftcCount !== null ? { count: ftcCount, subjects: [], first: 'a', last: 'b' } : undefined,
          });
          return decide(signals).action !== 'block';
        },
      ),
    );
  });

  it('5.9 a valid code connects unless the number is block-listed', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant('allow' as const),
          fc.constant('block' as const),
          fc.constant(undefined),
        ),
        fc.string({ minLength: 1, maxLength: 12 }),
        (listMatch, name) => {
          const signals = mkSignals({ listMatch, accessCode: { valid: true, name } });
          const d = decide(signals);
          if (listMatch === 'block') return d.action === 'block';
          return d.action === 'connect';
        },
      ),
    );
  });
});
