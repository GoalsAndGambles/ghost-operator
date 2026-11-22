import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  MAX_FOLLOWUPS_PER_SLOT,
  MAX_INTERVIEW_MS,
  MAX_QUESTIONS,
  isSafeQuestion,
  pickNextQuestion,
} from '../../src/engine/questions.js';
import { defaultBank } from '../../src/engine/default-bank.js';
import type { InterviewState, SlotAnswer } from '../../src/engine/types.js';

function ans(text: string, followupsAsked = 0): SlotAnswer {
  return { text, followupsAsked, asked: true };
}

describe('question bank picker - unit (Requirement 4)', () => {
  it('asks the name slot first', () => {
    const q = pickNextQuestion({}, defaultBank, 0, 0);
    expect(q).not.toBeNull();
    if (q !== null) expect(q.slot).toBe('name');
  });

  it('fills slots in priority order', () => {
    let state: InterviewState = { name: ans('John') };
    let q = pickNextQuestion(state, defaultBank, 1, 0);
    expect(q?.slot).toBe('target');
    state = { name: ans('John'), target: ans('The owner') };
    q = pickNextQuestion(state, defaultBank, 2, 0);
    expect(q?.slot).toBe('reason');
  });

  it('4.2 asks a follow-up for a vague answer, up to 2 per slot', () => {
    let state: InterviewState = { name: ans('idk') };
    let q = pickNextQuestion(state, defaultBank, 1, 0);
    expect(q?.slot).toBe('name');
    expect(q?.questionId).toBe('q-name-f1');
    state = { name: ans('whatever', 1) };
    q = pickNextQuestion(state, defaultBank, 2, 0);
    expect(q?.questionId).toBe('q-name-f2');
    state = { name: ans('whatever', 2) };
    q = pickNextQuestion(state, defaultBank, 3, 0);
    expect(q?.slot).toBe('target');
  });

  it('4.2 ends after 6 questions', () => {
    expect(pickNextQuestion({}, defaultBank, MAX_QUESTIONS, 0)).toBeNull();
  });

  it('4.2 ends after 90 seconds', () => {
    expect(pickNextQuestion({}, defaultBank, 0, MAX_INTERVIEW_MS)).toBeNull();
  });

  it('returns null when all slots are filled', () => {
    const state: InterviewState = {
      name: ans('John'),
      target: ans('Owner'),
      reason: ans('Delivery'),
      source: ans('Website'),
      callback: ans('+12025550100'),
    };
    expect(pickNextQuestion(state, defaultBank, 5, 0)).toBeNull();
  });

  it('4.6 the starter bank never asks for sensitive data', () => {
    for (const q of defaultBank.questions) {
      expect(isSafeQuestion(q.text)).toBe(true);
    }
  });

  it('isSafeQuestion rejects sensitive asks', () => {
    expect(isSafeQuestion('What is your credit card number?')).toBe(false);
    expect(isSafeQuestion('Read back the one-time code.')).toBe(false);
    expect(isSafeQuestion('Your SSN, please.')).toBe(false);
    expect(isSafeQuestion('May I have your name?')).toBe(true);
  });
});

describe('question bank picker - property tests', () => {
  it('4.1/4.6 every returned question is in the bank and is safe', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: MAX_QUESTIONS }),
        fc.integer({ min: 0, max: MAX_INTERVIEW_MS }),
        (asked, elapsed) => {
          const q = pickNextQuestion({}, defaultBank, asked, elapsed);
          if (q === null) return true;
          const found = defaultBank.questions.find((bq) => bq.id === q.questionId);
          if (!found) return false;
          return isSafeQuestion(found.text);
        },
      ),
    );
  });

  it('4.2 never asks more than 2 follow-ups per slot', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5 }), (followups) => {
        const state: InterviewState = { name: ans('idk', followups) };
        const q = pickNextQuestion(state, defaultBank, 1, 0);
        if (followups >= MAX_FOLLOWUPS_PER_SLOT) {
          return q === null || q.slot !== 'name';
        }
        return q !== null && q.slot === 'name';
      }),
    );
  });
});
