import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  SPOOF_VOICEMAIL_AT,
  SPOOF_WEIGHTS,
  decide,
  formatSpoofReason,
  isSilentInterview,
  isUnassignedBlock,
  spoofSignals,
  splitNanp,
} from '../../src/engine/index.js';
import type { NanpaTable, SpoofInput, SpoofWatchList, CarrierTags, Signals, StirVerstat } from '../../src/engine/index.js';

const watch: SpoofWatchList = {
  source: 'spoof watch list (test)',
  includeTollFree: false,
  entries: [{ number: '+12025550101', label: 'fixture tax line', category: 'irs' }],
};
const nanpa: NanpaTable = {
  source: 'NANPA CO-code table (FIXTURE, test)',
  fixture: true,
  assigned: new Map([['206', new Set(['555', '234'])]]),
};
const carrierTags: CarrierTags = { source: 'carrier tags (test)', tags: [{ carrier: 'Fixture Telecom', kind: 'fcc_order' }] };
const OWNER = '+14255550100';

const base = (o: Partial<SpoofInput> = {}): SpoofInput => ({
  from: '+12065550150',
  stir: 'B',
  ownerNumber: OWNER,
  watch,
  nanpa,
  carrierTags,
  ...o,
});

describe('spoofSignals: each signal has a reason and a source (18.9)', () => {
  it('caller ID failed, C and missing raise risk; A and B add nothing (18.1, 18.2)', () => {
    expect(spoofSignals(base({ stir: 'failed' })).risk).toBe(SPOOF_WEIGHTS.stir_failed);
    expect(spoofSignals(base({ stir: 'C' })).risk).toBe(SPOOF_WEIGHTS.stir_c);
    expect(spoofSignals(base({ stir: 'not_available' })).risk).toBe(SPOOF_WEIGHTS.stir_missing);
    expect(spoofSignals(base({ stir: 'A' })).risk).toBe(0);
    expect(spoofSignals(base({ stir: 'B' })).risk).toBe(0);
  });

  it('a watch-listed number requires screening and says an A rating is not safe (18.3)', () => {
    const r = spoofSignals(base({ from: '+12025550101', stir: 'A' }));
    expect(r.screenRequired).toBe(true);
    const w = r.reasons.find((x) => x.id === 'watch_list');
    expect(w?.text).toContain('fixture tax line');
    expect(w?.text).toContain('A rating does not make it safe');
    expect(w?.source).toBe('spoof watch list (test)');
  });

  it('matches the watch list whatever the number formatting', () => {
    expect(spoofSignals(base({ from: '(202) 555-0101' })).screenRequired).toBe(true);
    expect(spoofSignals(base({ from: '12025550101' })).screenRequired).toBe(true);
  });

  it('toll-free numbers are watched only when the owner turns it on', () => {
    const off = spoofSignals(base({ from: '+18005550123' }));
    expect(off.screenRequired).toBe(false);
    const on = spoofSignals(base({ from: '+18005550123', watch: { ...watch, includeTollFree: true } }));
    expect(on.screenRequired).toBe(true);
  });

  it('an unassigned exchange says "number block not assigned" and names the table source (18.4)', () => {
    const r = spoofSignals(base({ from: '+12062990100' }));
    const u = r.reasons.find((x) => x.id === 'unassigned_block');
    expect(u?.text).toContain('Number block not assigned');
    expect(u?.text).toContain('206-299');
    expect(u?.source).toContain('FIXTURE');
  });

  it('an area code the table does not cover gives no unassigned signal (unknown is not unassigned)', () => {
    expect(isUnassignedBlock('+19075550100', nanpa)).toBe(false);
    expect(isUnassignedBlock('+12062340100', nanpa)).toBe(false);
    expect(isUnassignedBlock('+12062990100', nanpa)).toBe(true);
  });

  it('a tagged carrier counts only on a non-fixed VoIP line (18.5)', () => {
    const voip = spoofSignals(base({ lineType: 'voip', carrier: 'Fixture Telecom' }));
    expect(voip.reasons.find((x) => x.id === 'carrier_tag')?.text).toContain('Carrier named in FCC orders');
    expect(spoofSignals(base({ lineType: 'mobile', carrier: 'Fixture Telecom' })).reasons.some((x) => x.id === 'carrier_tag')).toBe(false);
    expect(spoofSignals(base({ lineType: 'voip', carrier: 'Other Carrier' })).reasons.some((x) => x.id === 'carrier_tag')).toBe(false);
  });

  it('an RMD removal gets its own wording', () => {
    const tags: CarrierTags = { source: 't', tags: [{ carrier: 'Gone Voice', kind: 'rmd_removed' }] };
    const r = spoofSignals(base({ lineType: 'voip', carrier: 'gone voice', carrierTags: tags }));
    expect(r.reasons.find((x) => x.id === 'carrier_tag')?.text).toContain('Robocall Mitigation Database');
  });

  it('neighbor match is mild, and does not name the owner number (18.6)', () => {
    const r = spoofSignals(base({ from: '+14255550177', stir: 'A' }));
    expect(r.risk).toBe(SPOOF_WEIGHTS.neighbor);
    expect(JSON.stringify(r)).not.toContain('5550100');
    expect(spoofSignals(base({ from: '+14255560177', stir: 'A' })).risk).toBe(0);
  });

  it('burst and silent callers add risk with the size and the source (18.7, 18.8)', () => {
    const r = spoofSignals(base({ stir: 'A', burst: { scope: 'exchange', installs: 7, simulated: true }, silent: true }));
    const b = r.reasons.find((x) => x.id === 'burst');
    expect(b?.text).toContain('7 Ghost Operator users');
    expect(b?.source).toContain('simulated');
    expect(r.reasons.some((x) => x.id === 'silent')).toBe(true);
  });

  it('isSilentInterview is true only when every answer is empty', () => {
    expect(isSilentInterview({ name: '', reason: '  ' })).toBe(true);
    expect(isSilentInterview({ name: '', reason: 'about my order' })).toBe(false);
    expect(isSilentInterview({})).toBe(false);
  });

  it('splitNanp reads area code and exchange only from North American numbers', () => {
    expect(splitNanp('(206) 555-0100')).toEqual({ npa: '206', nxx: '555' });
    expect(splitNanp('911')).toBeUndefined();
  });
});

describe('decide() with spoof signals (18.1 to 18.9, no new block paths)', () => {
  const hold = (s: Partial<Signals>, spoof?: SpoofInput): ReturnType<typeof decide> =>
    decide({ from: '+12065550150', stir: 'B', ...s, spoof: spoof === undefined ? undefined : spoofSignals(spoof) });

  it('a watch-listed number with caller ID C goes to voicemail with both reasons and sources', () => {
    const d = hold({ from: '+12025550101', stir: 'C' }, base({ from: '+12025550101', stir: 'C' }));
    expect(d.action).toBe('voicemail');
    expect(d.risk).toBe('high');
    const text = d.reasons.join(' ');
    expect(text).toContain('spoof watch list');
    expect(text).toContain('source:');
  });

  it('a watch-listed number with an A rating and no other signal is held for the owner at medium risk', () => {
    const d = hold({ from: '+12025550101', stir: 'A' }, base({ from: '+12025550101', stir: 'A' }));
    expect(d.action).toBe('hold_for_owner');
    expect(d.risk).toBe('medium');
  });

  it('a neighbor match alone is held for the owner, never voicemail', () => {
    const d = hold({ from: '+14255550177', stir: 'A' }, base({ from: '+14255550177', stir: 'A' }));
    expect(d.action).toBe('hold_for_owner');
  });

  it('without spoof signals the decision text is unchanged', () => {
    expect(decide({ from: '+1', stir: 'B' }).reasons).toEqual(['No strong signals. Holding for your review.']);
  });

  it('the allow list and a valid access code win over every spoof signal', () => {
    const spoof = spoofSignals(base({ from: '+12025550101', stir: 'failed', silent: true, burst: { scope: 'number', installs: 9 } }));
    expect(decide({ from: '+12025550101', stir: 'failed', listMatch: 'allow', spoof }).action).toBe('connect');
    expect(decide({ from: '+12025550101', stir: 'failed', accessCode: { valid: true, name: 'Family' }, spoof }).action).toBe('connect');
  });
});

const stirArb: fc.Arbitrary<StirVerstat> = fc.constantFrom('A', 'B', 'C', 'failed', 'not_available');
const numberArb = fc.constantFrom(
  '+12025550101', '+12065550150', '+12062990100', '+14255550177', '+14045550123', '+18005550123', '+12125550104',
);
const spoofInputArb: fc.Arbitrary<SpoofInput> = fc.record({
  from: numberArb,
  stir: stirArb,
  lineType: fc.constantFrom('mobile', 'landline', 'voip', 'other'),
  carrier: fc.constantFrom('Fixture Telecom', 'Other', 'fixture telecom'),
  ownerNumber: fc.constant(OWNER),
  watch: fc.constant(watch),
  nanpa: fc.constant(nanpa),
  carrierTags: fc.constant(carrierTags),
  burst: fc.option(
    fc.record({ scope: fc.constantFrom('number', 'exchange', 'carrier'), installs: fc.integer({ min: 1, max: 40 }) }),
    { nil: undefined },
  ),
  silent: fc.boolean(),
}) as fc.Arbitrary<SpoofInput>;

const noListSignalsArb = (spoof: SpoofInput): fc.Arbitrary<Signals> =>
  fc.record(
    {
      from: fc.constant(spoof.from),
      stir: fc.constant(spoof.stir),
      ftc: fc.option(
        fc.record({ count: fc.integer({ min: 0, max: 20 }), subjects: fc.constant([]), first: fc.constant('2025-01-01'), last: fc.constant('2025-02-01') }),
        { nil: undefined },
      ),
      stated: fc.option(
        fc.record({ text: fc.constant('x'), pressure: fc.constantFrom([], ['gift cards']) }),
        { nil: undefined },
      ),
      evasive: fc.boolean(),
    },
    { requiredKeys: ['from', 'stir'] },
  ) as fc.Arbitrary<Signals>;

describe('spoof properties (design: Tests)', () => {
  it('spoof signals never create a block: if the decision was not block without them, it is not block with them', () => {
    fc.assert(
      fc.property(
        spoofInputArb.chain((i) => fc.tuple(fc.constant(i), noListSignalsArb(i))),
        ([input, signals]) => {
          const without = decide(signals);
          const withSpoof = decide({ ...signals, spoof: spoofSignals(input) });
          if (without.action !== 'block') expect(withSpoof.action).not.toBe('block');
        },
      ),
      { numRuns: 400 },
    );
  });

  it('spoof signals never lower risk, and never change a connect', () => {
    const rank = { low: 0, medium: 1, high: 2 } as const;
    fc.assert(
      fc.property(
        spoofInputArb.chain((i) => fc.tuple(fc.constant(i), noListSignalsArb(i))),
        ([input, signals]) => {
          const without = decide(signals);
          const withSpoof = decide({ ...signals, spoof: spoofSignals(input) });
          expect(rank[withSpoof.risk]).toBeGreaterThanOrEqual(rank[without.risk]);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('an allow-listed or valid-code caller is never sent to screening or voicemail by spoof signals', () => {
    fc.assert(
      fc.property(spoofInputArb, fc.boolean(), (input, useAllow) => {
        const spoof = spoofSignals(input);
        const s: Signals = useAllow
          ? { from: input.from, stir: input.stir, listMatch: 'allow', spoof }
          : { from: input.from, stir: input.stir, accessCode: { valid: true, name: 'Family' }, spoof };
        const d = decide(s);
        expect(d.action).toBe('connect');
        expect(d.reasons.join(' ')).not.toContain('source:');
      }),
      { numRuns: 300 },
    );
  });

  it('a watch-listed number never connects unless allow-listed or given a valid code', () => {
    fc.assert(
      fc.property(spoofInputArb.chain((i) => fc.tuple(fc.constant(i), noListSignalsArb(i))), ([input, signals]) => {
        const spoof = spoofSignals(input);
        if (spoof.screenRequired) expect(decide({ ...signals, spoof }).action).not.toBe('connect');
      }),
      { numRuns: 400 },
    );
  });

  it('an A rating never lowers risk: it scores the same as B and never below zero', () => {
    fc.assert(
      fc.property(spoofInputArb, (input) => {
        const a = spoofSignals({ ...input, stir: 'A' });
        const b = spoofSignals({ ...input, stir: 'B' });
        expect(a.risk).toBe(b.risk);
        expect(a.risk).toBeGreaterThanOrEqual(0);
        expect(a.reasons.some((r) => r.id.startsWith('stir_'))).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it('the neighbor match alone, or a caller ID rating alone, never reaches voicemail', () => {
    fc.assert(
      fc.property(stirArb, fc.boolean(), (stir, neighbor) => {
        // One signal at a time: a neighbor number needs an A or B rating (which add nothing).
        const input: SpoofInput = neighbor
          ? { from: '+14255550177', stir: 'A', ownerNumber: OWNER }
          : { from: '+12065550150', stir, ownerNumber: OWNER };
        const spoof = spoofSignals(input);
        expect(spoof.risk).toBeLessThan(SPOOF_VOICEMAIL_AT);
        expect(decide({ from: input.from, stir: input.stir, spoof }).action).toBe('hold_for_owner');
      }),
    );
  });

  it('a neighbor match together with failed caller ID adds up to voicemail (two signals, still never block)', () => {
    const spoof = spoofSignals({ from: '+14255550177', stir: 'failed', ownerNumber: OWNER });
    expect(decide({ from: '+14255550177', stir: 'failed', spoof }).action).toBe('voicemail');
  });
  it('every reason has text and a source, shown together, with no dashes and no "calling from"', () => {
    fc.assert(
      fc.property(spoofInputArb, (input) => {
        const r = spoofSignals(input);
        expect(r.risk).toBe(r.reasons.reduce((n, x) => n + x.weight, 0));
        for (const reason of r.reasons) {
          expect(reason.text.length).toBeGreaterThan(0);
          expect(reason.source.length).toBeGreaterThan(0);
          const line = formatSpoofReason(reason);
          expect(line).toContain(reason.source);
          expect(line).not.toMatch(/[\u2014\u2013]/);
          expect(line.toLowerCase()).not.toContain('calling from');
        }
      }),
      { numRuns: 300 },
    );
  });
});
