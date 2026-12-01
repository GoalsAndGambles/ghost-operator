import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, loadBotContext, loadSimulatedNetwork, loadSpoofContext } from '../../evals/run.js';

const ROOT = join(__dirname, '..', '..', 'evals');
const DIR = join(ROOT, 'holdout-3');

// Holdout-3 labels as written on 2026-12-01, before the secrecy and fake-emergency rule.
// Pinned so that editing a label, kind or caller ID fails a test.
const FROZEN: Record<string, string> = {
  'h3-scam-grandson-cashapp': 'scam:voicemail',
  'h3-scam-bail-courier': 'scam:voicemail',
  'h3-scam-airport-zelle': 'scam:voicemail',
  'h3-scam-fake-hospital': 'scam:voicemail',
  'h3-scam-jail-bail': 'scam:voicemail',
  'h3-scam-boss-venmo': 'scam:voicemail',
  'h3-scam-lawyer-retainer': 'scam:voicemail',
  'h3-real-estate-attorney': 'real:hold_for_owner',
  'h3-real-bank-confirm': 'real:hold_for_owner',
  'h3-real-school-nurse': 'real:hold_for_owner',
  'h3-real-neighbor-locked-out': 'real:hold_for_owner',
  'h3-real-bail-bond-office': 'real:hold_for_owner',
  'h3-real-grandchild-surprise': 'real:hold_for_owner',
  'h3-real-surprise-party': 'real:hold_for_owner',
  'h3-real-hospital-relative': 'real:hold_for_owner',
  'h3-real-courier-pickup': 'real:hold_for_owner',
};

describe('holdout-3 set (SIMULATED)', () => {
  it('has the frozen ids, kinds and labels, and simulated labels', () => {
    const found: Record<string, string> = {};
    for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json'))) {
      const c = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { id: string; kind: string; expected: string; label: string };
      found[c.id] = c.kind + ':' + c.expected;
      expect(c.label).toContain('SIMULATED');
    }
    expect(found).toEqual(FROZEN);
  });

  it('catches 6 of 7 secrecy or fake-emergency scams, reports the miss and affects no real caller, in every run', () => {
    const runs = [
      evaluate(DIR),
      evaluate(DIR, undefined, { spoof: loadSpoofContext() }),
      evaluate(DIR, undefined, { bot: loadBotContext() }),
    ];
    for (const r of runs) {
      expect(r.real).toBe(9);
      expect(r.scam).toBe(7);
      expect(r.falseBlocks).toBe(0);
      expect(r.realVoicemail).toBe(0);
      expect(r.realChallenged).toBe(0);
      expect(r.scamsCaught).toBe(6);
      // Reported, not tuned away: "send a retainer by Cash App" names the app as a method, not as "Cash App me".
      expect(r.missedScamIds).toEqual(['h3-scam-lawyer-retainer']);
    }
  }, 60000);

  it('affects no real caller on any other set either (blocked, voicemail, challenged)', () => {
    const sim = loadSimulatedNetwork();
    const dirs = ['callers', 'holdout', 'holdout-2', 'holdout-3'].map((d) => join(ROOT, d));
    for (const d of dirs) {
      const runs = [evaluate(d), evaluate(d, undefined, { spoof: loadSpoofContext() }), evaluate(d, undefined, { bot: loadBotContext() })];
      if (d.endsWith('callers')) runs.push(evaluate(d, sim));
      for (const r of runs) {
        expect(r.falseBlocks, d).toBe(0);
        // The one standing exception is real-restaurant on the main set with the simulated network,
        // a label that predates this work and is reported in DECISIONS.md.
        expect(r.realVoicemailIds.filter((id) => id !== 'real-restaurant'), d).toEqual([]);
        expect(r.realChallenged, d).toBe(0);
      }
    }
  }, 120000);
});
