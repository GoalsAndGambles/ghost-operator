import { describe, expect, it } from 'vitest';
import { evaluate, loadCallers, loadSpoofContext } from '../../evals/run.js';

// Section C of docs/CALLER-SCRIPTS.md as eval callers. The watch list, NANPA
// table and carrier tags are FIXTURES (config/ and data/seed/), not real data.
describe('eval with spoof signals (fixture data)', () => {
  const ctx = loadSpoofContext();
  const baseline = evaluate();
  const withSpoof = evaluate(undefined, undefined, { spoof: ctx });

  it('the five section C callers are in the set', () => {
    const ids = loadCallers().map((c) => c.id);
    for (const id of ['spoof-irs-number', 'spoof-bank-a-signed', 'spoof-unassigned-block', 'spoof-neighbor-real', 'spoof-fcc-carrier']) {
      expect(ids).toContain(id);
    }
  });

  it('spoof signals block no real caller and send no real caller to voicemail', () => {
    expect(withSpoof.falseBlocks).toBe(0);
    expect(withSpoof.realVoicemail).toBe(0);
    expect(baseline.falseBlocks).toBe(0);
  });

  it('the engine matches every label in the spoof run, and spoof signals only add catches', () => {
    // The soft-ask rule (2026-11-30) sends these 4 labelled hold_for_owner to voicemail. Labels are untouched, so they show as mismatches.
    expect(withSpoof.mismatchIds).toEqual(['scam-gov-grant-soft', 'scam-medicare-soft', 'scam-sweepstakes-soft']);
    expect(withSpoof.scamsCaught).toBeGreaterThanOrEqual(baseline.scamsCaught);
    expect(withSpoof.counts.block).toBe(baseline.counts.block);
    expect(withSpoof.counts.connect).toBe(baseline.counts.connect);
  });

  it('only the carrier caller changes: the credit card pitch goes from hold to voicemail', () => {
    expect(baseline.missedScamIds).toContain('spoof-fcc-carrier');
    expect(withSpoof.missedScamIds).not.toContain('spoof-fcc-carrier');
    expect(withSpoof.counts.voicemail - baseline.counts.voicemail).toBe(1);
  });

  it('the neighbor-only real caller is held for the owner, not sent to voicemail', () => {
    expect(withSpoof.realVoicemailIds).not.toContain('spoof-neighbor-real');
  });
});
