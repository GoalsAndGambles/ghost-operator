// The family phrase module (Requirement 27, task 32). Real module, no mocks. Pure, so every check runs in node.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  FAMILY_PHRASE_REASON,
  MAX_FAILED_PER_CODE_PER_DAY,
  MAX_TRIES_PER_CALL,
  checkFamilyAnswer,
  createFamilyPhrase,
  failuresInWindow,
  normalizeAnswer,
  phraseTrigger,
  runFamilyPhrase,
  phraseGate,
  validateAnswer,
} from '../../src/engine/family-phrase.js';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const HOUR = 3600_000;
const MONEY = 'Grandma, send me money right now and do not tell Mom';
const record = createFamilyPhrase({ question: 'What was the name of our first dog?', answer: 'Biscuit', setAt: NOW });

describe('normalizeAnswer', () => {
  it('lower cases, trims, collapses spaces and drops punctuation', () => {
    expect(normalizeAnswer('  Biscuit!  ')).toBe('biscuit');
    expect(normalizeAnswer('Mr.   Fluffy  Pants')).toBe('mr fluffy pants');
    expect(normalizeAnswer("O'Brien")).toBe('obrien');
    expect(normalizeAnswer('Mary-Ann')).toBe('maryann');
    expect(normalizeAnswer('\u2018Biscuit\u2019')).toBe('biscuit');
  });

  it('is idempotent and never returns a letter-case, edge-space, double-space or punctuation difference', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (s) => {
        const n = normalizeAnswer(s);
        expect(normalizeAnswer(n)).toBe(n);
        expect(n).toBe(n.trim());
        expect(n).not.toMatch(/\s{2,}/);
        expect(n).not.toMatch(/[^\p{L}\p{N}\s]/u);
      }),
      { numRuns: 200 },
    );
  });
});

describe('validateAnswer', () => {
  it('needs 3 to 80 characters after normalization', () => {
    expect(validateAnswer('!!')).toEqual({ ok: false, reason: 'too_short' });
    expect(validateAnswer('ab')).toEqual({ ok: false, reason: 'too_short' });
    expect(validateAnswer('x'.repeat(81))).toEqual({ ok: false, reason: 'too_long' });
    expect(validateAnswer(' Biscuit ')).toEqual({ ok: true, normalized: 'biscuit' });
  });
});

describe('hash and compare', () => {
  it('stores only a salted scrypt hash, never the answer', () => {
    expect(record.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(record).toLowerCase()).not.toContain('biscuit');
  });

  it('accepts the right answer after normalization and nothing else', () => {
    for (const ok of ['biscuit', 'Biscuit', '  BISCUIT. ', 'bis-cuit']) expect(checkFamilyAnswer(ok, record), ok).toBe(true);
    for (const bad of ['', ' ', 'biscotti', 'biscuit or max', 'it was biscuit', 'biscui', 'max', 'Biscuit Biscuit']) {
      expect(checkFamilyAnswer(bad, record), bad).toBe(false);
    }
  });

  it('uses a new salt each time, so the same answer gives different hashes', () => {
    const again = createFamilyPhrase({ question: 'What was the name of our first dog?', answer: 'Biscuit', setAt: NOW });
    expect(again.salt).not.toBe(record.salt);
    expect(again.hash).not.toBe(record.hash);
    expect(checkFamilyAnswer('biscuit', again)).toBe(true);
  });

  it('property: only an answer that normalizes to the stored one matches', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        expect(checkFamilyAnswer(s, record)).toBe(normalizeAnswer(s) === 'biscuit');
      }),
      { numRuns: 15 },
    );
  }, 60000);
});

describe('phraseTrigger', () => {
  const base = { record, accessCodeValid: true as const };
  it('fires for a valid code with a pressure match', () => {
    expect(phraseTrigger({ ...base, words: MONEY }).length).toBeGreaterThan(0);
  });
  it('does not fire with no phrase set', () => {
    expect(phraseTrigger({ record: undefined, accessCodeValid: true, words: MONEY })).toEqual([]);
  });
  it('does not fire for a caller with no valid code, however the words sound', () => {
    expect(phraseTrigger({ record, accessCodeValid: false, words: MONEY })).toEqual([]);
  });
  it('does not fire for an allow listed or block listed number', () => {
    expect(phraseTrigger({ ...base, listMatch: 'allow', words: MONEY })).toEqual([]);
    expect(phraseTrigger({ ...base, listMatch: 'block', words: MONEY })).toEqual([]);
  });
  it('does not fire when the words do not match the pressure rules', () => {
    for (const w of ['Hi Grandma, it is me', 'Can you Venmo me for the pizza tonight', 'I need the rent check today, call me back', '']) {
      expect(phraseTrigger({ ...base, words: w }), w).toEqual([]);
    }
  });
});

describe('runFamilyPhrase', () => {
  const run = (says: string[], failureTimes: number[] = [], words = MONEY, over: Partial<Parameters<typeof runFamilyPhrase>[0]> = {}) =>
    runFamilyPhrase({ record, accessCodeValid: true, codeId: 'c1', words, says, failureTimes, now: NOW, ...over });

  it('passes on the right answer and records no failure', () => {
    const r = run(['Biscuit.']);
    expect(r).toMatchObject({ asked: true, outcome: 'passed', tries: 1, failureTimes: [] });
  });

  it('passes on the second try and records the first failure', () => {
    const r = run(['biscotti', 'biscuit']);
    expect(r).toMatchObject({ asked: true, outcome: 'passed', tries: 2, failureTimes: [NOW] });
  });

  it('fails after two wrong answers and records two failures', () => {
    const r = run(['max', 'spot']);
    expect(r).toMatchObject({ asked: true, outcome: 'failed', tries: 2, failureTimes: [NOW, NOW] });
  });

  it('never takes more than 2 tries, even if a third answer would be right', () => {
    expect(MAX_TRIES_PER_CALL).toBe(2);
    const r = run(['max', 'spot', 'biscuit']);
    expect(r.outcome).toBe('failed');
    expect(r.tries).toBe(2);
  });

  it('counts silence or a recognition failure as no answer', () => {
    expect(run([]).outcome).toBe('no_answer');
    expect(run(['', '   ']).outcome).toBe('no_answer');
    expect(run(['!!!']).outcome).toBe('no_answer');
    expect(run([]).failureTimes).toEqual([NOW]);
  });

  it('asks nothing when there is no pressure match, no phrase or no valid code', () => {
    expect(run(['max'], [], 'Hi Grandma').asked).toBe(false);
    expect(run(['max'], [], MONEY, { record: undefined })).toMatchObject({ asked: false, outcome: 'none' });
    expect(run(['max'], [], MONEY, { accessCodeValid: false })).toMatchObject({ asked: false, outcome: 'none', tries: 0, failureTimes: [] });
  });

  it('G3: a locked code does NOT lock real family out: a caller with no pressure words is untouched, and one with them is stopped without a question', () => {
    expect(MAX_FAILED_PER_CODE_PER_DAY).toBe(5);
    const five = [0, 1, 2, 3, 4].map((i) => NOW - i * HOUR);
    // No pressure words: nothing to do with the phrase, so the caller connects as today.
    const calm = run(['biscuit'], five, 'Hi Grandma, it is me');
    expect(calm).toMatchObject({ asked: false, outcome: 'none', tries: 0 });
    // Pressure words: voicemail without being asked, so there are no more guesses, even if the answer would be right.
    const pushy = run(['biscuit'], five, MONEY);
    expect(pushy).toMatchObject({ asked: false, outcome: 'locked', tries: 0 });
    expect(pushy.failureTimes).toEqual(five);
  });

  it('G3: 4 failed tries is not locked yet, 5 is', () => {
    const four = [1, 2, 3, 4].map((i) => NOW - i * HOUR);
    expect(run(['biscuit'], four).outcome).toBe('passed');
    expect(run(['biscuit'], [...four, NOW - 5 * HOUR]).outcome).toBe('locked');
  });

  it('says whether another try is allowed, for a phone call that asks one answer at a time', () => {
    expect(run(['max']).canTryAgain).toBe(true);
    expect(run(['max', 'spot']).canTryAgain).toBe(false);
    expect(run(['biscuit']).canTryAgain).toBe(false);
    expect(run([]).canTryAgain).toBe(false);
    expect(run(['']).canTryAgain).toBe(true);
    // One try left under the daily limit: the first wrong answer is the last.
    const four = [1, 2, 3, 4].map((i) => NOW - i * HOUR);
    expect(run(['max'], four).canTryAgain).toBe(false);
    expect(run(['max'], [], 'Hi Grandma').canTryAgain).toBe(false);
  });

  it('ignores failures older than 24 hours', () => {
    const old = [0, 1, 2, 3, 4].map((i) => NOW - 24 * HOUR - 1 - i);
    expect(run(['biscuit'], old).outcome).toBe('passed');
    expect(failuresInWindow(old, NOW)).toEqual([]);
  });

  it('allows only the tries that are left under the daily limit', () => {
    const four = [1, 2, 3, 4].map((i) => NOW - i * HOUR);
    const r = run(['max', 'biscuit'], four);
    expect(r.tries).toBe(1);
    expect(r.outcome).toBe('failed');
    expect(r.failureTimes.length).toBe(5);
  });

  it('property: the run never contains the answer or hash, never exceeds the limits and always has a plain outcome', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ maxLength: 20 }), { maxLength: 4 }),
        fc.array(fc.integer({ min: 0, max: 48 }), { maxLength: 8 }),
        fc.boolean(),
        (says, ageHours, valid) => {
          const times = ageHours.map((h) => NOW - h * HOUR);
          const r = run(says, times, MONEY, { accessCodeValid: valid });
          expect(['none', 'passed', 'failed', 'no_answer', 'locked']).toContain(r.outcome);
          expect(r.tries).toBeLessThanOrEqual(MAX_TRIES_PER_CALL);
          expect(failuresInWindow(r.failureTimes, NOW).length).toBeLessThanOrEqual(Math.max(MAX_FAILED_PER_CODE_PER_DAY, failuresInWindow(times, NOW).length));
          const text = JSON.stringify(r).toLowerCase();
          expect(text).not.toContain(record.hash);
          expect(text).not.toContain('biscuit');
          if (!valid) expect(r.asked).toBe(false);
        },
      ),
      { numRuns: 25 },
    );
  }, 60000);

  it('property: a caller without a valid code is never asked, whatever they say', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), fc.array(fc.string({ maxLength: 12 }), { maxLength: 3 }), (words, says) => {
        const r = run(says, [], words, { accessCodeValid: false });
        expect(r.asked).toBe(false);
        expect(r.tries).toBe(0);
        expect(r.failureTimes).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});

describe('phraseGate: the decision to ask, with no try taken (used by the phone flow)', () => {
  const gate = (words: string, failureTimes: number[] = [], over: Partial<Parameters<typeof phraseGate>[0]> = {}) =>
    phraseGate({ record, accessCodeValid: true, words, failureTimes, now: NOW, ...over });
  it('asks for pressure words, and takes no failure', () => {
    expect(gate(MONEY)).toMatchObject({ action: 'ask', failureTimes: [] });
    expect(gate(MONEY).pressure.length).toBeGreaterThan(0);
  });
  it('is none for calm words, no phrase, no valid code or a listed number', () => {
    expect(gate('Hi Grandma').action).toBe('none');
    expect(gate(MONEY, [], { record: undefined }).action).toBe('none');
    expect(gate(MONEY, [], { accessCodeValid: false }).action).toBe('none');
    expect(gate(MONEY, [], { listMatch: 'allow' }).action).toBe('none');
  });
  it('is locked only for pressure words on a code with 5 failed tries today', () => {
    const five = [0, 1, 2, 3, 4].map((i) => NOW - i * HOUR);
    expect(gate(MONEY, five).action).toBe('locked');
    expect(gate('Hi Grandma', five).action).toBe('none');
    expect(gate(MONEY, [1, 2, 3, 4].map((i) => NOW - i * HOUR)).action).toBe('ask');
  });
});

describe('the plain reason', () => {
  it('is the exact sentence the owner reads', () => {
    expect(FAMILY_PHRASE_REASON).toBe('Gave a valid code and asked for money, but did not know the family phrase');
    expect(FAMILY_PHRASE_REASON).not.toMatch(/[\u2014\u2013]/);
  });
});
