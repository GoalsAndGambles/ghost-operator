// Tests for src/network/hotspots.ts and src/network/evidence.ts
// Requirements: 17.1, 17.2, 17.3, 17.4
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildHotspots, DAY_MS, TRACEBACK_NOTE } from '../../src/network/hotspots.js';
import { buildEvidencePack, MIN_FILED_REPORTS } from '../../src/network/evidence.js';
import type { FiledReport } from '../../src/network/evidence.js';
import { buildSignal } from '../../src/network/signal.js';
import type { Signal, SignalInput } from '../../src/network/signal.js';

const NOW = 1_700_000_000_000;
let counter = 0;

function sig(over: Partial<SignalInput> = {}): Signal {
  counter += 1;
  return buildSignal(
    {
      number: '+12025550100',
      category: 'robocall',
      decision: 'block',
      callerIdRating: 'failed',
      issuedAreaCode: '202',
      carrier: 'Acme VoIP',
      lineType: 'voip',
      hourBucket: 10,
      installId: 'install-' + counter,
      timestamp: NOW,
      nonce: 'n' + counter,
      ...over,
    },
    'k',
  ).signal;
}

describe('hotspots (17.1 to 17.3)', () => {
  it('17.1 builds 7 and 28 day tables with every dimension', () => {
    const h = buildHotspots(
      [
        sig({ issuedAreaCode: '202', carrier: 'A', lineType: 'voip', category: 'irs', hourBucket: 9 }),
        sig({ issuedAreaCode: '202', carrier: 'B', lineType: 'mobile', category: 'irs', hourBucket: 9 }),
        sig({ issuedAreaCode: '415', carrier: 'A', lineType: 'voip', category: 'gift', hourBucket: 14 }),
      ],
      NOW,
    );
    expect(h.tables.map((t) => t.windowDays)).toEqual([7, 28]);
    const t7 = h.tables[0]!;
    expect(t7.total).toBe(3);
    expect(t7.byAreaCode[0]).toEqual({ key: '202', count: 2 });
    expect(t7.byCarrier[0]).toEqual({ key: 'A', count: 2 });
    expect(t7.byLineType[0]).toEqual({ key: 'voip', count: 2 });
    expect(t7.byCategory[0]).toEqual({ key: 'irs', count: 2 });
    expect(t7.byHour[0]).toEqual({ key: '9', count: 2 });
  });

  it('caller ID failure rate is the share of failed ratings', () => {
    const h = buildHotspots(
      [sig({ callerIdRating: 'failed' }), sig({ callerIdRating: 'A' }), sig({ callerIdRating: 'A' }), sig({ callerIdRating: 'B' })],
      NOW,
    );
    expect(h.tables[0]!.callerIdFailureRate).toBeCloseTo(0.25, 10);
  });

  it('an empty input gives zero totals and a zero failure rate', () => {
    const h = buildHotspots([], NOW);
    for (const t of h.tables) {
      expect(t.total).toBe(0);
      expect(t.callerIdFailureRate).toBe(0);
    }
  });

  it('a signal 10 days old is in the 28 day table only', () => {
    const h = buildHotspots([sig({ timestamp: NOW - 10 * DAY_MS })], NOW);
    expect(h.tables[0]!.total).toBe(0);
    expect(h.tables[1]!.total).toBe(1);
  });

  it('counter-signals are not counted', () => {
    const h = buildHotspots([sig({ counter: true, decision: 'connect-real' })], NOW);
    expect(h.tables[0]!.total).toBe(0);
  });

  it('one install reporting one number many times counts once', () => {
    const many = Array.from({ length: 20 }, () => sig({ installId: 'same' }));
    expect(buildHotspots(many, NOW).tables[0]!.total).toBe(1);
  });

  it('17.3 the note says numbers issued in and names who traces calls', () => {
    const h = buildHotspots([], NOW);
    expect(h.note).toBe(TRACEBACK_NOTE);
    expect(h.note).toContain('issued in');
    expect(h.note).toContain('carriers, the FCC and the FTC');
    expect(h.note).not.toMatch(/calling from/i);
  });

  it('property: 28 day total is never smaller than the 7 day total', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            age: fc.integer({ min: 0, max: 40 * DAY_MS }),
            inst: fc.constantFrom('a', 'b', 'c', 'd'),
            num: fc.constantFrom('+12025550100', '+12025550101'),
          }),
          { maxLength: 30 },
        ),
        (items) => {
          const signals = items.map((i) => sig({ timestamp: NOW - i.age, installId: i.inst, number: i.num }));
          const h = buildHotspots(signals, NOW);
          return h.tables[1]!.total >= h.tables[0]!.total;
        },
      ),
    );
  });

  it('property: total never exceeds distinct install and number pairs, rate stays in 0..1', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            inst: fc.constantFrom('a', 'b', 'c'),
            num: fc.constantFrom('+12025550100', '+12025550101'),
            rating: fc.constantFrom('A', 'failed', 'not_available'),
          }),
          { maxLength: 40 },
        ),
        (items) => {
          const signals = items.map((i) =>
            sig({ installId: i.inst, number: i.num, callerIdRating: i.rating }),
          );
          const pairs = new Set(items.map((i) => i.inst + '|' + i.num)).size;
          return buildHotspots(signals, NOW).tables.every(
            (t) => t.total <= pairs && t.callerIdFailureRate >= 0 && t.callerIdFailureRate <= 1,
          );
        },
      ),
    );
  });

  it('property: hotspot output has no field that could hold a transcript or owner number', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('a', 'b'), { maxLength: 10 }), (installs) => {
        const h = buildHotspots(installs.map((i) => sig({ installId: i })), NOW);
        const json = JSON.stringify(h);
        return !/transcript|ownerNumber|recording|voice/i.test(json.replace(TRACEBACK_NOTE, ''));
      }),
    );
  });
});

describe('evidence packs (17.4)', () => {
  const report = (installId: string, askedFor: string[] = ['gift cards']): FiledReport => ({
    installId,
    filedAt: NOW,
    askedFor,
  });

  it('17.4 returns null with fewer than 2 filed reports', () => {
    expect(buildEvidencePack('+12025550100', [sig()], [])).toBeNull();
    expect(buildEvidencePack('+12025550100', [sig()], [report('a')])).toBeNull();
  });

  it('17.4 builds a pack with dates, installs, carrier, ratings, categories and asked-for', () => {
    const signals = [
      sig({ installId: 'a', timestamp: NOW - 3 * DAY_MS, category: 'irs', carrier: 'Acme VoIP', callerIdRating: 'failed' }),
      sig({ installId: 'b', timestamp: NOW, category: 'gift', carrier: 'Acme VoIP', callerIdRating: 'not_available' }),
    ];
    const pack = buildEvidencePack('+12025550100', signals, [
      report('a', ['gift cards']),
      report('b', ['wire transfer']),
    ]);
    expect(pack).not.toBeNull();
    expect(pack!.filedReports).toBe(2);
    expect(pack!.installs).toBe(2);
    expect(pack!.carriers).toEqual(['Acme VoIP']);
    expect(pack!.callerIdRatings).toEqual(['failed', 'not_available']);
    expect(pack!.categories).toEqual(['gift', 'irs']);
    expect(pack!.askedFor).toEqual(['gift cards', 'wire transfer']);
    expect(pack!.firstSeen < pack!.lastSeen).toBe(true);
    expect(pack!.text).toContain('unverified consumer reports');
    expect(pack!.text).toContain('carriers, the FCC and the FTC');
  });

  it('ignores signals about other numbers and counter-signals', () => {
    const signals = [
      sig({ installId: 'a', number: '+12025550199', category: 'other_number' }),
      sig({ installId: 'c', counter: true, category: 'counter_cat' }),
    ];
    const pack = buildEvidencePack('+12025550100', signals, [report('a'), report('b')])!;
    expect(pack.categories).toEqual([]);
  });

  it('property: no pack under the minimum, a pack at or above it', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 6 }), (n) => {
        const reports = Array.from({ length: n }, (_, i) => report('i' + i));
        const pack = buildEvidencePack('+12025550100', [sig()], reports);
        return n < MIN_FILED_REPORTS ? pack === null : pack !== null;
      }),
    );
  });

  it('property: pack text has no em dash, no install id, no transcript word', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1, maxLength: 12 }), { minLength: 2, maxLength: 5 }),
        (asked) => {
          const reports = asked.map((a, i) => report('secret-install-' + i, [a + '\u2014x']));
          const signals = reports.map((r) => sig({ installId: r.installId }));
          const pack = buildEvidencePack('+12025550100', signals, reports)!;
          return (
            !/[\u2014\u2013]/.test(pack.text) &&
            !pack.text.includes('secret-install-') &&
            !/transcript/i.test(pack.text)
          );
        },
      ),
    );
  });
});
