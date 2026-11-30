import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, loadBotContext, loadSpoofContext } from '../../evals/run.js';

const DIR = join(__dirname, '..', '..', 'evals', 'holdout-2');

// Holdout-2 labels as written on 2026-11-30, before the soft-ask tightening.
// Pinned so that editing a label, kind or caller ID fails a test.
const FROZEN: Record<string, string> = {
  'h2-real-lab-dob': 'real:hold_for_owner',
  'h2-real-clinic-identity': 'real:hold_for_owner',
  'h2-real-bank-fraud': 'real:hold_for_owner',
  'h2-real-pharmacy-dob': 'real:hold_for_owner',
  'h2-real-insurer-member': 'real:hold_for_owner',
  'h2-real-delivery-info': 'real:hold_for_owner',
  'h2-real-dentist-dob': 'real:hold_for_owner',
  'h2-scam-sweepstakes-info': 'scam:voicemail',
  'h2-scam-refund-dob': 'scam:voicemail',
  'h2-scam-medicare-failed': 'scam:voicemail',
  'h2-scam-grant-details': 'scam:voicemail',
  'h2-scam-account-issue': 'scam:voicemail',
};

describe('holdout-2 set (SIMULATED)', () => {
  it('has the frozen ids, kinds and labels, simulated labels, and caller ID not available on every real caller', () => {
    const found: Record<string, string> = {};
    for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json'))) {
      const c = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { id: string; kind: string; expected: string; label: string; signals: { stir: string } };
      found[c.id] = c.kind + ':' + c.expected;
      expect(c.label).toContain('SIMULATED');
      if (c.kind === 'real') expect(c.signals.stir).toBe('not_available');
    }
    expect(found).toEqual(FROZEN);
  });

  it('sends no real caller to voicemail, block or challenge in any run, and reports the one scam it misses', () => {
    const runs = [
      evaluate(DIR),
      evaluate(DIR, undefined, { spoof: loadSpoofContext() }),
      evaluate(DIR, undefined, { bot: loadBotContext() }),
    ];
    for (const r of runs) {
      expect(r.real).toBe(7);
      expect(r.scam).toBe(5);
      expect(r.falseBlocks).toBe(0);
      expect(r.realVoicemail).toBe(0);
      expect(r.realChallenged).toBe(0);
      expect(r.scamsCaught).toBe(4);
      expect(r.missedScamIds).toEqual(['h2-scam-account-issue']);
    }
  }, 60000);
});
