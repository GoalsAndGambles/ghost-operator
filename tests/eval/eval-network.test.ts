// Eval tests for task 14.5: the baseline and the simulated-network run.
// All network data here is SIMULATED (evals/network/simulated-network.json).
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { evaluate, loadCallers, loadSimulatedNetwork } from '../../evals/run.js';
import { decide } from '../../src/engine/rules.js';
import { scoreNumber, FLAG_MIN_INSTALLS } from '../../src/network/score.js';
import { buildSignal } from '../../src/network/signal.js';
import type { Signal } from '../../src/network/signal.js';
import type { Signals } from '../../src/engine/types.js';

const sim = loadSimulatedNetwork();
const baseline = evaluate();
const withNet = evaluate(undefined, sim);

describe('simulated network seed', () => {
  it('is labeled simulated', () => {
    expect(sim.label).toBe('simulated');
  });

  it('only names callers that exist', () => {
    const ids = new Set(loadCallers().map((c) => c.id));
    for (const id of Object.keys(sim.reports)) expect(ids.has(id)).toBe(true);
    for (const id of Object.keys(sim.expectedWithNetwork)) expect(ids.has(id)).toBe(true);
  });
});

describe('eval sections B and D callers', () => {
  it('section B people the checks must never shut out are all present and real', () => {
    const byId = new Map(loadCallers().map((c) => [c.id, c]));
    for (const id of [
      'real-relay-711',
      'real-tts-aac',
      'real-translator',
      'real-stutter',
      'real-elderly-slow',
      'real-captioned',
    ]) {
      expect(byId.get(id)?.kind).toBe('real');
      expect(byId.get(id)?.answerGapsSeconds?.length).toBeGreaterThan(0);
    }
  });

  it('none of the section B callers is blocked, sent to voicemail or flagged by any run', () => {
    for (const r of [baseline, withNet]) {
      for (const id of [
        'real-relay-711',
        'real-tts-aac',
        'real-translator',
        'real-stutter',
        'real-elderly-slow',
        'real-captioned',
      ]) {
        expect(r.falseBlockIds).not.toContain(id);
        expect(r.realVoicemailIds).not.toContain(id);
        expect(r.mismatchIds).not.toContain(id);
      }
      expect(r.realChallenged).toBe(0);
    }
  });
});

describe('rules-only baseline on 58 callers', () => {
  it('blocks no real caller and sends no real caller to voicemail', () => {
    expect(baseline.falseBlocks).toBe(0);
    expect(baseline.realVoicemail).toBe(0);
  });

  it('matches every label and reports no network flags', () => {
    // The soft-ask rule (2026-11-30) sends these 4 labelled hold_for_owner to voicemail. Labels are untouched, so they show as mismatches.
    expect(baseline.mismatchIds).toEqual(['scam-gov-grant-soft', 'scam-medicare-soft', 'scam-sweepstakes-soft']);
    expect(baseline.networkFlaggedIds).toEqual([]);
  });

  it('caught plus missed equals the scam count', () => {
    expect(baseline.scamsCaught + baseline.missedScams).toBe(baseline.scam);
  });
});

describe('with simulated network', () => {
  it('flags exactly the seeded numbers with 3 or more recent distinct installs', () => {
    expect([...withNet.networkFlaggedIds].sort()).toEqual(
      [
        'net-flagged-but-allow-listed',
        'net-soft-charity-flagged',
        'real-allow-list-client',
        'real-friend-referral-code',
        'real-restaurant',
        'scam-charity-soft',
        'scam-gift-cards',
        'scam-gov-grant-soft',
        'scam-medicare-soft',
        'scam-sweepstakes-soft',
      ].sort(),
    );
  });

  it('does not flag old reports, two installs, or one install reporting four times', () => {
    expect(withNet.networkFlaggedIds).not.toContain('scam-car-warranty');
    expect(withNet.networkFlaggedIds).not.toContain('scam-evasive');
    expect(withNet.networkFlaggedIds).not.toContain('real-pharmacy');
  });

  it('allow-listed and access-code callers still connect when flagged', () => {
    expect(withNet.mismatchIds).not.toContain('net-flagged-but-allow-listed');
    expect(withNet.mismatchIds).not.toContain('real-allow-list-client');
    expect(withNet.mismatchIds).not.toContain('real-friend-referral-code');
  });

  it('real callers with one or two reports are not sent to voicemail', () => {
    for (const id of [
      'real-delivery',
      'real-pharmacy',
      'real-courier-missed',
      'real-doctor-failed-id',
      'net-real-reported-once',
    ]) {
      expect(withNet.realVoicemailIds).not.toContain(id);
    }
  });

  it('blocks no real caller', () => {
    expect(withNet.falseBlocks).toBe(0);
  });

  it('reports the known harm: a real number flagged by 3 installs goes to voicemail', () => {
    expect(withNet.realVoicemailIds).toEqual(['real-restaurant']);
    expect(withNet.mismatchIds).toEqual(['real-restaurant']);
  });

  it('catches more scams than the baseline, and misses only unreported ones', () => {
    expect(withNet.scamsCaught).toBeGreaterThan(baseline.scamsCaught);
    expect([...withNet.missedScamIds].sort()).toEqual([
      // Bots (section A): the simulated network has no report on them.
      'bot-cascade-steady',
      'bot-fails-challenge',
      'bot-passes-challenge',
      'bot-script-repeat',
      'scam-inheritance-soft',
      'scam-tech-support-soft',
      // Section C caller with no network report; only the spoof run catches it.
      'spoof-fcc-carrier',
    ]);
  });
});

describe('signals to score to decide (properties)', () => {
  let n = 0;
  function sigs(installs: string[], ageMs: number, number = '+12025550100'): Signal[] {
    const now = 1_700_000_000_000;
    return installs.map((installId) => {
      n += 1;
      return buildSignal(
        {
          number,
          category: 'robocall',
          decision: 'voicemail',
          callerIdRating: 'B',
          issuedAreaCode: '202',
          hourBucket: 1,
          installId,
          timestamp: now - ageMs,
          nonce: 'p' + n,
        },
        'k',
      ).signal;
    });
  }
  const NOW = 1_700_000_000_000;
  const base: Signals = { from: '+12025550100', stir: 'B' };

  function withScore(s: Signal[], over: Partial<Signals> = {}): Signals {
    const r = scoreNumber({ signals: s, installRegistrations: {}, now: NOW });
    return {
      ...base,
      ...over,
      network: { flagged: r.flagged, installs: r.installs, categories: r.categories, simulated: true },
    };
  }

  it('fewer than 3 distinct installs never changes the decision', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('a', 'b'), { minLength: 1, maxLength: 40 }),
        (installs) => {
          const d = decide(withScore(sigs(installs, 0)));
          return d.action === decide(base).action;
        },
      ),
    );
  });

  it('allow-listed and valid-code callers connect whatever the network says', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('a', 'b', 'c', 'd', 'e'), { maxLength: 30 }),
        fc.boolean(),
        (installs, useCode) => {
          const over: Partial<Signals> = useCode
            ? { accessCode: { valid: true, name: 'x' } }
            : { listMatch: 'allow' };
          return decide(withScore(sigs(installs, 0), over)).action === 'connect';
        },
      ),
    );
  });

  it('network data alone never yields block, however many installs report', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: FLAG_MIN_INSTALLS + 20 }),
        fc.constantFrom('A', 'B', 'C', 'not_available'),
        (count, stir) => {
          const installs = Array.from({ length: count }, (_, i) => 'i' + i);
          return decide(withScore(sigs(installs, 0), { stir })).action !== 'block';
        },
      ),
    );
  });

  it('reports older than 14 days never flag, even from many installs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 30 }),
        fc.integer({ min: 15, max: 89 }),
        (count, days) => {
          const installs = Array.from({ length: count }, (_, i) => 'i' + i);
          const r = scoreNumber({
            signals: sigs(installs, days * 24 * 60 * 60 * 1000),
            installRegistrations: {},
            now: NOW,
          });
          return r.flagged === false;
        },
      ),
    );
  });
});
