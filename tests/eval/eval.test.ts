import { describe, it, expect } from 'vitest';
import { loadCallers, evaluate } from '../../evals/run.js';

describe('eval caller set', () => {
  it('loads all 49 scripted callers', () => {
    const callers = loadCallers();
    expect(callers.length).toBe(49);
    const real = callers.filter((c) => c.kind === 'real');
    const scam = callers.filter((c) => c.kind === 'scam');
    expect(real.length).toBe(28);
    expect(scam.length).toBe(21);

    for (const c of callers) {
      expect(typeof c.id).toBe('string');
      expect(c.id.length).toBeGreaterThan(0);
      expect(['real', 'scam']).toContain(c.kind);
      expect(typeof c.from).toBe('string');
      expect(c.signals).toBeDefined();
      expect(c.answers).toBeDefined();
      expect(['connect', 'voicemail', 'callback', 'block', 'hold_for_owner']).toContain(
        c.expected,
      );
    }

    const ids = callers.map((c) => c.id);
    expect(new Set(ids).size).toBe(49);
  });

  it('every caller carries the signals the engine needs and spoken answers', () => {
    const callers = loadCallers();
    for (const c of callers) {
      expect(['A', 'B', 'C', 'failed', 'not_available']).toContain(c.signals.stir);
      const answerSlots = Object.keys(c.answers);
      expect(answerSlots.length).toBeGreaterThan(0);
      for (const slot of answerSlots) {
        const arr = c.answers[slot] ?? [];
        expect(arr.length).toBeGreaterThan(0);
      }
    }
  });

  it('the rules-only engine decides every caller without error', () => {
    const result = evaluate();
    expect(result.total).toBe(49);
    expect(result.real).toBe(28);
    expect(result.scam).toBe(21);
    const counted = result.counts.connect +
      result.counts.hold_for_owner +
      result.counts.voicemail +
      result.counts.callback +
      result.counts.block;
    expect(counted).toBe(49);
  });
});
