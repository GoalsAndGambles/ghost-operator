import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { detectEvasive, detectPressure } from '../../src/engine/pressure.js';
import type { InterviewState, SlotAnswer } from '../../src/engine/types.js';

function ans(text: string, followupsAsked = 0): SlotAnswer {
  return { text, followupsAsked, asked: true };
}

describe('pressure and evasive detectors - unit (Requirement 4)', () => {
  it('detectPressure matches gift cards', () => {
    expect(detectPressure('You need to pay with gift cards now').length).toBeGreaterThan(0);
  });
  it('detectPressure matches wire transfer', () => {
    expect(detectPressure('wire the money via Western Union').length).toBeGreaterThan(0);
  });
  it('detectPressure matches crypto', () => {
    expect(detectPressure('send bitcoin to this wallet').length).toBeGreaterThan(0);
  });
  it('detectPressure matches one-time code', () => {
    expect(detectPressure('read back the one-time code').length).toBeGreaterThan(0);
  });
  it('detectPressure matches a payment demand', () => {
    expect(detectPressure('your balance due must be paid now').length).toBeGreaterThan(0);
  });
  it('detectPressure matches a government threat', () => {
    expect(detectPressure('the IRS will arrest you for taxes owed').length).toBeGreaterThan(0);
  });
  it('detectPressure matches a bank threat', () => {
    expect(detectPressure('your account will be frozen').length).toBeGreaterThan(0);
  });
  it('detectPressure is empty for clean text', () => {
    expect(detectPressure('Hi, this is the pharmacy calling about your prescription')).toEqual([]);
  });

  it('4.5 detectEvasive is true when name or reason stays vague after follow-ups', () => {
    const state: InterviewState = { name: ans('idk', 2), reason: ans('nothing', 2) };
    expect(detectEvasive(state)).toBe(true);
  });
  it('detectEvasive is false when a clear answer is given', () => {
    const state: InterviewState = { name: ans('John Smith', 0), reason: ans('Delivery', 0) };
    expect(detectEvasive(state)).toBe(false);
  });
  it('detectEvasive is false before follow-ups are exhausted', () => {
    const state: InterviewState = { name: ans('idk', 1), reason: ans('nothing', 1) };
    expect(detectEvasive(state)).toBe(false);
  });
  it('detectEvasive is true if only the name is vague after follow-ups', () => {
    const state: InterviewState = { name: ans('idk', 2), reason: ans('Delivery', 0) };
    expect(detectEvasive(state)).toBe(true);
  });
});

describe('pressure detector - property tests', () => {
  it('4.4 every pressure pattern is detected in a sentence', () => {
    const samples: string[] = [
      'pay with a gift card',
      'wire the money',
      'send bitcoin',
      'the verification code',
      'pay the balance due now',
      'the IRS will arrest you',
      'your account will be closed',
    ];
    fc.assert(
      fc.property(fc.constantFrom(...samples), (s) => detectPressure(s).length > 0),
    );
  });

  it('4.4 clean sentences produce no pressure phrase', () => {
    const clean: string[] = [
      'this is the pharmacy with your prescription',
      'your delivery is at the door',
      'i am a new customer calling about a quote',
    ];
    fc.assert(
      fc.property(fc.constantFrom(...clean), (s) => detectPressure(s).length === 0),
    );
  });
});
