import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assessScam, decide, isHighConfidenceScam } from '../../src/engine/index.js';
import type { Signals } from '../../src/engine/types.js';
import { buildSignals, loadCallers } from '../../evals/run.js';

const pressureArb = fc.array(fc.constantFrom('gift cards', 'wire', 'IRS', 'payment'), { maxLength: 2 });

const signalsArb: fc.Arbitrary<Signals> = fc
  .record({
    stir: fc.constantFrom('A', 'B', 'C', 'failed', 'not_available'),
    ftcCount: fc.option(fc.integer({ min: 0, max: 10 }), { nil: undefined }),
    watch: fc.boolean(),
    list: fc.constantFrom('allow', 'block', undefined),
    code: fc.boolean(),
    network: fc.constantFrom('flagged', 'clear', undefined),
    pressure: pressureArb,
    hasStated: fc.boolean(),
  })
  .map((r) => ({
    from: '+14045550100',
    stir: r.stir,
    ftc: r.ftcCount === undefined ? undefined : { count: r.ftcCount, subjects: [], first: '2025-01-01', last: '2025-02-01' },
    watchList: r.watch ? { reason: 'test', source: 'scam-watch' as const } : undefined,
    listMatch: r.list,
    accessCode: r.code ? { valid: true as const, name: 'Mom' } : undefined,
    network: r.network === undefined ? undefined : { flagged: r.network === 'flagged', installs: 4, categories: [], simulated: true },
    stated: r.hasStated ? { text: 'x', pressure: r.pressure } : undefined,
  }));

const base: Signals = { from: '+14045550100', stir: 'not_available' };
const press = { text: 'x', pressure: ['gift cards'] };

describe('assessScam examples', () => {
  it('says yes for each confident combination when decoy is on', () => {
    expect(assessScam({ ...base, listMatch: 'block', stated: press }, true)).toMatchObject({ highConfidence: true, basis: 'list_pressure' });
    expect(assessScam({ ...base, watchList: { reason: 'r', source: 'scam-watch' }, stated: press }, true)).toMatchObject({ highConfidence: true });
    expect(
      assessScam({ ...base, stir: 'failed', ftc: { count: 3, subjects: [], first: 'a', last: 'b' }, stated: press }, true),
    ).toMatchObject({ highConfidence: true, basis: 'failed_id_ftc_pressure' });
    expect(
      assessScam({ ...base, network: { flagged: true, installs: 3, categories: [] }, stated: press }, true),
    ).toMatchObject({ highConfidence: true, basis: 'network_pressure' });
  });

  it('says no when one piece is missing', () => {
    const failedFtc = { ...base, stir: 'failed' as const, ftc: { count: 3, subjects: [], first: 'a', last: 'b' } };
    expect(isHighConfidenceScam(failedFtc, true)).toBe(false); // no pressure
    expect(isHighConfidenceScam({ ...failedFtc, ftc: { ...failedFtc.ftc, count: 2 }, stated: press }, true)).toBe(false);
    expect(isHighConfidenceScam({ ...failedFtc, stir: 'B', stated: press }, true)).toBe(false);
    expect(isHighConfidenceScam({ ...base, stated: press }, true)).toBe(false); // pressure alone
    expect(isHighConfidenceScam({ ...failedFtc, stated: press }, false)).toBe(false); // decoy off
  });

  it('never for an allow-listed number or a valid access code', () => {
    const scammy: Signals = { ...base, watchList: { reason: 'r', source: 'scam-watch' }, stated: press };
    expect(isHighConfidenceScam({ ...scammy, listMatch: 'allow' }, true)).toBe(false);
    expect(isHighConfidenceScam({ ...scammy, accessCode: { valid: true, name: 'Mom' } }, true)).toBe(false);
  });

  it('always explains itself in plain words', () => {
    const r = assessScam({ ...base, listMatch: 'block', stated: press }, true);
    expect(r.why).toContain('block list');
    expect(r.why).not.toMatch(/[\u2014\u2013]/);
  });
});

describe('assessScam properties', () => {
  it('decoy off means never', () => {
    fc.assert(fc.property(signalsArb, (s) => {
      expect(isHighConfidenceScam(s, false)).toBe(false);
    }));
  });

  it('a yes always has decoy on, no allow list, no code and a pressure tactic', () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        if (!isHighConfidenceScam(s, true)) return;
        expect(s.listMatch).not.toBe('allow');
        expect(s.accessCode?.valid).not.toBe(true);
        expect((s.stated?.pressure ?? []).length).toBeGreaterThan(0);
      }),
    );
  });

  it('is exactly the documented rule, nothing more and nothing less', () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        const pressure = (s.stated?.pressure ?? []).length > 0;
        const notTrusted = s.listMatch !== 'allow' && s.accessCode?.valid !== true;
        const basis =
          s.listMatch === 'block' ||
          s.watchList !== undefined ||
          (s.stir === 'failed' && s.ftc !== undefined && s.ftc.count >= 3) ||
          s.network?.flagged === true;
        expect(isHighConfidenceScam(s, true)).toBe(pressure && notTrusted && basis);
      }),
    );
  });

  it('no pressure tactic means never, whatever else is true', () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        expect(isHighConfidenceScam({ ...s, stated: s.stated === undefined ? undefined : { ...s.stated, pressure: [] } }, true)).toBe(false);
      }),
    );
  });

  it('a model field on the input changes nothing (a model flag alone never starts a decoy)', () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        const withModel = { ...s, model: { scam: true, confidence: 1 }, modelScam: true } as unknown as Signals;
        expect(isHighConfidenceScam(withModel, true)).toBe(isHighConfidenceScam(s, true));
        const onlyModel = { ...base, model: { scam: true } } as unknown as Signals;
        expect(isHighConfidenceScam(onlyModel, true)).toBe(false);
      }),
    );
  });
});

describe('assessScam on the eval callers', () => {
  const callers = loadCallers();
  it('would never start a decoy for a real caller', () => {
    const real = callers.filter((c) => c.kind === 'real');
    expect(real.length).toBeGreaterThan(0);
    const engaged = real.filter((c) => isHighConfidenceScam(buildSignals(c), true)).map((c) => c.id);
    expect(engaged).toEqual([]);
  });

  it('engages only on scam callers the rules already send to voicemail or block (count printed)', () => {
    const scams = callers.filter((c) => c.kind === 'scam');
    const engaged = scams.filter((c) => isHighConfidenceScam(buildSignals(c), true)).map((c) => c.id);
    console.log('Decoy would engage for ' + engaged.length + ' of ' + scams.length + ' scam callers: ' + engaged.join(', '));
    for (const id of engaged) {
      const c = scams.find((x) => x.id === id);
      expect(['voicemail', 'block']).toContain(decide(buildSignals(c!)).action);
    }
  });
});
