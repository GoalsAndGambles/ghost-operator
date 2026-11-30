// Tests for src/network/score.ts
// Requirements: 15.4, 15.5, 15.6, 15.7

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  scoreNumber,
  HALF_LIFE_MS,
  SIGNAL_DROP_MS,
  FLAG_WINDOW_MS,
  FLAG_MIN_INSTALLS,
  YOUNG_INSTALL_MS,
} from '../../src/network/score.js';
import type { ScoreInput } from '../../src/network/score.js';
import { buildSignal } from '../../src/network/signal.js';
import type { Signal, SignalInput } from '../../src/network/signal.js';

const NOW = 1_700_000_000_000;
const KEY = 'test-key';

function makeSignal(over: Partial<SignalInput> = {}): Signal {
  const input: SignalInput = {
    number: '+12025550100',
    category: 'robocall',
    decision: 'block',
    callerIdRating: 'not_available',
    issuedAreaCode: '202',
    installId: 'install-a',
    hourBucket: 10,
    timestamp: NOW,
    nonce: Math.random().toString(36).slice(2),
    ...over,
  };
  return buildSignal(input, KEY).signal;
}

function input(signals: Signal[], registrations: Record<string, number> = {}, now = NOW): ScoreInput {
  return { signals, installRegistrations: registrations, now };
}

// --- Unit tests ---

describe('scoreNumber - basic counts', () => {
  it('no signals: not flagged, 0 installs, 0 weight', () => {
    const r = scoreNumber(input([]));
    expect(r.flagged).toBe(false);
    expect(r.installs).toBe(0);
    expect(r.weight).toBe(0);
    expect(r.categories).toHaveLength(0);
  });

  it('two distinct installs: not flagged', () => {
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1' }),
      makeSignal({ installId: 'b', nonce: 'n2' }),
    ];
    const r = scoreNumber(input(sigs));
    expect(r.flagged).toBe(false);
    expect(r.installs).toBe(2);
  });

  it('15.5 three distinct installs in FLAG_WINDOW_MS: flagged', () => {
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1', timestamp: NOW }),
      makeSignal({ installId: 'b', nonce: 'n2', timestamp: NOW }),
      makeSignal({ installId: 'c', nonce: 'n3', timestamp: NOW }),
    ];
    const r = scoreNumber(input(sigs));
    expect(r.flagged).toBe(true);
    expect(r.installs).toBe(3);
  });

  it('15.5 install count outside FLAG_WINDOW_MS does not count toward flag', () => {
    const old = NOW - FLAG_WINDOW_MS - 1;
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1', timestamp: NOW }),
      makeSignal({ installId: 'b', nonce: 'n2', timestamp: NOW }),
      // This one is just outside the flag window.
      makeSignal({ installId: 'c', nonce: 'n3', timestamp: old }),
    ];
    const r = scoreNumber(input(sigs));
    expect(r.flagged).toBe(false);
    expect(r.installs).toBe(2);
  });
});

describe('scoreNumber - dedupe (Requirement 15.4)', () => {
  it('15.4 multiple signals from the same install count as one', () => {
    // Three signals from the same install.
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1', timestamp: NOW - 100 }),
      makeSignal({ installId: 'a', nonce: 'n2', timestamp: NOW - 50 }),
      makeSignal({ installId: 'a', nonce: 'n3', timestamp: NOW }),
    ];
    const r = scoreNumber(input(sigs));
    expect(r.installs).toBe(1); // Only one distinct install.
  });

  it('one install reporting the same number 1000 times never flags it without 2 more installs', () => {
    const sigs = Array.from({ length: 1000 }, (_, i) =>
      makeSignal({ installId: 'spammer', nonce: 'n' + i, timestamp: NOW }),
    );
    const r = scoreNumber(input(sigs));
    expect(r.flagged).toBe(false);
  });
});

describe('scoreNumber - young install weight (Requirement 15.4)', () => {
  it('young install at half weight still contributes', () => {
    const signalTs = NOW;
    const reg = signalTs - (YOUNG_INSTALL_MS - 1); // Registered just under 7 days ago.
    const sigs = [makeSignal({ installId: 'young', nonce: 'y1', timestamp: signalTs })];
    const rYoung = scoreNumber(input(sigs, { young: reg }));

    const rMature = scoreNumber(input(sigs, {})); // No registration = not young.
    // Young weight should be half of mature weight.
    expect(rYoung.weight).toBeCloseTo(rMature.weight * 0.5, 10);
  });

  it('mature install (older than YOUNG_INSTALL_MS) gets full weight', () => {
    const signalTs = NOW;
    const reg = signalTs - YOUNG_INSTALL_MS - 1; // Registered just over 7 days ago.
    const sigs = [makeSignal({ installId: 'mature', nonce: 'm1', timestamp: signalTs })];
    const rMature = scoreNumber(input(sigs, { mature: reg }));
    const rNoReg = scoreNumber(input(sigs, {}));
    // Both should be full weight.
    expect(rMature.weight).toBeCloseTo(rNoReg.weight, 10);
  });
});

describe('scoreNumber - decay (Requirement 15.6)', () => {
  it('15.6 a signal at HALF_LIFE_MS age has half weight compared to a fresh signal', () => {
    const freshSig = makeSignal({ installId: 'fresh', nonce: 'f1', timestamp: NOW });
    const oldSig = makeSignal({
      installId: 'old',
      nonce: 'o1',
      timestamp: NOW - HALF_LIFE_MS,
    });
    const rFresh = scoreNumber(input([freshSig]));
    const rOld = scoreNumber(input([oldSig]));
    expect(rOld.weight).toBeCloseTo(rFresh.weight * 0.5, 5);
  });

  it('15.6 a signal older than SIGNAL_DROP_MS is ignored', () => {
    const dropped = makeSignal({
      installId: 'old',
      nonce: 'o1',
      timestamp: NOW - SIGNAL_DROP_MS - 1,
    });
    const r = scoreNumber(input([dropped]));
    expect(r.weight).toBe(0);
    expect(r.installs).toBe(0);
    expect(r.flagged).toBe(false);
  });

  it('15.6 a signal exactly at SIGNAL_DROP_MS is not ignored', () => {
    const atLimit = makeSignal({
      installId: 'edge',
      nonce: 'e1',
      timestamp: NOW - SIGNAL_DROP_MS,
    });
    const r = scoreNumber(input([atLimit]));
    expect(r.weight).toBeGreaterThan(0);
  });

  it('score only goes down as time passes without new signals', () => {
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1', timestamp: NOW }),
      makeSignal({ installId: 'b', nonce: 'n2', timestamp: NOW }),
      makeSignal({ installId: 'c', nonce: 'n3', timestamp: NOW }),
    ];
    const r0 = scoreNumber(input(sigs, {}, NOW));
    const r1 = scoreNumber(input(sigs, {}, NOW + HALF_LIFE_MS));
    const r2 = scoreNumber(input(sigs, {}, NOW + 2 * HALF_LIFE_MS));
    expect(r0.weight).toBeGreaterThan(r1.weight);
    expect(r1.weight).toBeGreaterThan(r2.weight);
  });
});

describe('scoreNumber - counter-signals (Requirement 15.7)', () => {
  it('15.7 counter-signal from an install lowers the score', () => {
    const regularSig = makeSignal({ installId: 'a', nonce: 'n1', timestamp: NOW, decision: 'block' });
    const counterSig = makeSignal({
      installId: 'a',
      nonce: 'n2',
      timestamp: NOW + 1000,
      decision: 'connect-real',
      counter: true,
    });
    const withoutCounter = scoreNumber(input([regularSig]));
    const withCounter = scoreNumber(input([regularSig, counterSig]));
    expect(withCounter.weight).toBeLessThan(withoutCounter.weight);
  });

  it('counter-signal without a matching regular signal still reduces score', () => {
    const counterOnly = makeSignal({
      installId: 'b',
      nonce: 'nc',
      timestamp: NOW,
      decision: 'connect-real',
      counter: true,
    });
    const r = scoreNumber(input([counterOnly]));
    expect(r.weight).toBeLessThan(0);
  });

  it('counter-signals do not add to the flagging install count', () => {
    // 2 real signals + 1 counter signal from a third install that never reported.
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1', timestamp: NOW }),
      makeSignal({ installId: 'b', nonce: 'n2', timestamp: NOW }),
      makeSignal({
        installId: 'c',
        nonce: 'n3',
        timestamp: NOW,
        decision: 'connect-real',
        counter: true,
      }),
    ];
    const r = scoreNumber(input(sigs));
    expect(r.flagged).toBe(false); // Only 2 real reporting installs.
    expect(r.installs).toBe(2);
  });
});

describe('scoreNumber - categories', () => {
  it('top categories are ordered by frequency', () => {
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1', category: 'gift_card', timestamp: NOW }),
      makeSignal({ installId: 'b', nonce: 'n2', category: 'gift_card', timestamp: NOW }),
      makeSignal({ installId: 'c', nonce: 'n3', category: 'irs', timestamp: NOW }),
    ];
    const r = scoreNumber(input(sigs));
    expect(r.categories[0]).toBe('gift_card');
    expect(r.categories[1]).toBe('irs');
  });

  it('categories from outside the flag window are not included', () => {
    const old = NOW - FLAG_WINDOW_MS - 1;
    const sigs = [
      makeSignal({ installId: 'a', nonce: 'n1', category: 'old_cat', timestamp: old }),
      makeSignal({ installId: 'b', nonce: 'n2', category: 'new_cat', timestamp: NOW }),
    ];
    const r = scoreNumber(input(sigs));
    expect(r.categories).not.toContain('old_cat');
    expect(r.categories).toContain('new_cat');
  });
});

// --- Property tests ---

describe('score.ts property tests', () => {
  it('property: one install reporting a number many times never makes it flagged', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 8, maxLength: 16 }), { minLength: 1, maxLength: 100 }),
        (nonces) => {
          const sigs: Signal[] = nonces.map((nonce, i) =>
            makeSignal({ installId: 'one-install', nonce, timestamp: NOW - i }),
          );
          const r = scoreNumber(input(sigs));
          return r.flagged === false;
        },
      ),
    );
  });

  it('property: score only goes down as time advances without new signals', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            installId: fc.constantFrom('a', 'b', 'c', 'd'),
            nonce: fc.string({ minLength: 4, maxLength: 8 }),
          }),
          { minLength: 1, maxLength: 20 },
        ),
        fc.integer({ min: 1, max: 30 }).map((d) => d * 24 * 60 * 60 * 1000),
        (sigDescs, dt) => {
          const sigs: Signal[] = sigDescs.map(({ installId, nonce }) =>
            makeSignal({ installId, nonce, timestamp: NOW }),
          );
          const r0 = scoreNumber(input(sigs, {}, NOW));
          const r1 = scoreNumber(input(sigs, {}, NOW + dt));
          return r1.weight <= r0.weight + 1e-10; // Allow tiny float rounding.
        },
      ),
    );
  });

  it('property: signals never reaching FLAG_MIN_INSTALLS from distinct installs never flag a number', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: FLAG_MIN_INSTALLS - 1 }),
        fc.array(fc.string({ minLength: 4, maxLength: 8 }), { minLength: 1, maxLength: 10 }),
        (numInstalls, nonces) => {
          // Create exactly numInstalls distinct installs.
          const sigs: Signal[] = nonces.map((nonce, i) =>
            makeSignal({
              installId: 'install-' + (i % numInstalls),
              nonce,
              timestamp: NOW,
            }),
          );
          const r = scoreNumber(input(sigs));
          return r.flagged === false;
        },
      ),
    );
  });

  it('property: a signal dropped by age does not affect score or installs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        (extraAgeDays) => {
          const dropped = makeSignal({
            installId: 'dropped',
            nonce: 'dn1',
            timestamp: NOW - SIGNAL_DROP_MS - extraAgeDays * 24 * 60 * 60 * 1000,
          });
          const fresh = makeSignal({ installId: 'fresh', nonce: 'fn1', timestamp: NOW });
          const rFresh = scoreNumber(input([fresh]));
          const rBoth = scoreNumber(input([dropped, fresh]));
          // Weight and installs must be identical because the dropped signal contributes nothing.
          return (
            Math.abs(rFresh.weight - rBoth.weight) < 1e-10 &&
            rFresh.installs === rBoth.installs
          );
        },
      ),
    );
  });
});
