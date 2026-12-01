// The simulator page parts for the leaked-code scenario (Requirement 27.11): the verdict panel and its button.
import { describe, expect, it } from 'vitest';
import { renderVerdict, verdictFor } from '../../src/web/simulator/render.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { runSimCall, type SimCallInput } from '../../src/server/simulator.js';
import { NOW } from '../helpers/owner-fixtures.js';

const input = SIM_SCENARIOS.find((s) => s.id === 'leaked-code')?.call as SimCallInput;
const text = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');

describe('verdict panel', () => {
  const failed = runSimCall(input, NOW);
  const passed = runSimCall({ ...input, realGrandson: true }, NOW);

  it('after two wrong answers: Voicemail, the plain reason, and the "real grandson" button', () => {
    const h = renderVerdict(failed, 'leaked-code');
    expect(verdictFor(failed).word).toBe('Voicemail');
    expect(text(h)).toContain('Gave a valid code and asked for money, but did not know the family phrase');
    expect((h.match(/data-real-grandson/g) ?? []).length).toBe(1);
    expect(text(h)).toContain('See the real grandson answer it');
    expect(text(h)).toContain('Simulated');
  });

  it('after the right answer: Connected, the call-back advice, and no button', () => {
    const h = renderVerdict(passed, 'leaked-code');
    expect(verdictFor(passed).word).toBe('Connected');
    expect(text(h)).toContain('Hang up and call them on the number you already have.');
    expect(h).not.toContain('data-real-grandson');
  });

  it('other calls never show the button, and the label is the default verdict label', () => {
    const plain = runSimCall(SIM_SCENARIOS.find((s) => s.id === 'valid-code')?.call as SimCallInput, NOW);
    expect(renderVerdict(plain)).not.toContain('data-real-grandson');
    expect(renderVerdict(plain)).toContain('aria-label="Verdict"');
  });
});
