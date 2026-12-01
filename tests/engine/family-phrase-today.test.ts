// What the engine does TODAY with a caller who gives a valid access code and then uses a pressure
// tactic (Requirement 27, task 31.1). Written before any change for the family phrase, and passing
// on the unchanged engine. It pins the fact the feature exists to fix: a valid code connects first.
import { describe, expect, it } from 'vitest';
import { decide, detectPressure } from '../../src/engine/index.js';
import type { Signals } from '../../src/engine/index.js';

const WORDS = [
  'Grandma, send me money right now and do not tell Mom',
  'I need you to buy gift cards today',
  'Cash App me $400 immediately, keep this between us',
];

function valid(words: string): Signals {
  return { from: '+14045550111', stir: 'B', accessCode: { valid: true, name: 'Family' }, stated: { text: words, pressure: detectPressure(words) } };
}

describe('today: a valid access code and a pressure tactic', () => {
  it('the words do match the pressure rules', () => {
    for (const w of WORDS) expect(detectPressure(w).length, w).toBeGreaterThan(0);
  });

  it('connects with risk low, and never reads the pressure rule', () => {
    for (const w of WORDS) {
      const d = decide(valid(w));
      expect(d.action, w).toBe('connect');
      expect(d.risk, w).toBe('low');
      expect(d.reasons, w).toEqual(['An access code (Family) was given, so it connects right away.']);
    }
  });

  it('connects an allow listed number with a pressure tactic the same way', () => {
    const d = decide({ from: '+14045550111', stir: 'B', listMatch: 'allow', stated: { text: WORDS[0] ?? '', pressure: detectPressure(WORDS[0] ?? '') } });
    expect(d.action).toBe('connect');
    expect(d.risk).toBe('low');
    expect(d.reasons).toEqual(['The number is on your allow list, so it connects right away.']);
  });

  it('the same words without a code are sent to voicemail with risk high', () => {
    const d = decide({ from: '+14045550111', stir: 'B', stated: { text: WORDS[0] ?? '', pressure: detectPressure(WORDS[0] ?? '') } });
    expect(d.action).toBe('voicemail');
    expect(d.risk).toBe('high');
  });
});
