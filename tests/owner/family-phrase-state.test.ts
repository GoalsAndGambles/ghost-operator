// Family phrase in the owner's data (Requirement 27, task 35). Pure functions, real module.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { emptyOwnerState } from '../../src/owner/state.js';
import {
  familyPhraseView,
  failuresFor,
  recordFamilyFailures,
  removeFamilyPhrase,
  sanitizeQuestion,
  setFamilyPhrase,
} from '../../src/owner/family-phrase.js';
import { checkFamilyAnswer } from '../../src/engine/family-phrase.js';
import { NOW } from '../helpers/owner-fixtures.js';

const Q = 'What is the name of our first dog?';
const set = (q = Q, a = 'Biscuit') => setFamilyPhrase(emptyOwnerState, { question: q, answer: a }, NOW);

describe('sanitizeQuestion', () => {
  it('trims, collapses spaces, and turns dashes and control characters into plain text', () => {
    expect(sanitizeQuestion('  What \u2014 is   our\tfirst\u0000 dog?  ')).toBe('What is our first dog?');
  });
  it('needs 8 to 120 characters', () => {
    expect(sanitizeQuestion('Dog?')).toBeUndefined();
    expect(sanitizeQuestion('x'.repeat(121))).toBeUndefined();
    expect(sanitizeQuestion('x'.repeat(120))).toBeDefined();
  });
  it('property: the result has no dash, control character or double space', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 140 }), (s) => {
        const r = sanitizeQuestion(s);
        if (r !== undefined) {
          expect(r).not.toMatch(/[\u2014\u2013\u0000-\u001f\u007f]/);
          expect(r).not.toMatch(/\s{2,}/);
          expect(r).toBe(r.trim());
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe('setFamilyPhrase', () => {
  it('stores the question, a hash and a salt, and returns the normalized answer once', () => {
    const r = set();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.shownOnce).toBe('biscuit');
    const p = r.state.familyPhrase;
    expect(p?.question).toBe(Q);
    expect(p?.setAt).toBe(NOW);
    expect(checkFamilyAnswer('Biscuit!', p!)).toBe(true);
    expect(JSON.stringify(r.state).toLowerCase()).not.toContain('biscuit');
  });

  it('can be changed: the new answer works, the old one does not, and old failures are cleared', () => {
    const a = set();
    if (!a.ok) throw new Error('set');
    const failed = recordFamilyFailures(a.state, 'c1', [NOW, NOW], NOW);
    const b = setFamilyPhrase(failed, { question: 'Where did we meet on holiday?', answer: 'Lisbon' }, NOW + 1);
    if (!b.ok) throw new Error('change');
    expect(checkFamilyAnswer('lisbon', b.state.familyPhrase!)).toBe(true);
    expect(checkFamilyAnswer('biscuit', b.state.familyPhrase!)).toBe(false);
    expect(failuresFor(b.state, 'c1', NOW + 1)).toEqual([]);
  });

  it('refuses a bad question or answer with a plain reason', () => {
    expect(set('Dog?', 'Biscuit')).toEqual({ ok: false, reason: 'invalid_question' });
    expect(set(Q, 'ab')).toEqual({ ok: false, reason: 'answer_too_short' });
    expect(set(Q, 'x'.repeat(81))).toEqual({ ok: false, reason: 'answer_too_long' });
  });

  it('refuses a question that contains the answer', () => {
    expect(set('Is our first dog named Biscuit or Max?', 'biscuit')).toEqual({ ok: false, reason: 'answer_in_question' });
    expect(set('What was the name of our first dog?', 'dog')).toEqual({ ok: false, reason: 'answer_in_question' });
  });
});

describe('remove, view and failure counts', () => {
  it('remove returns to the empty state and drops the failure counts', () => {
    const a = set();
    if (!a.ok) throw new Error('set');
    const gone = removeFamilyPhrase(recordFamilyFailures(a.state, 'c1', [NOW], NOW));
    expect(gone.familyPhrase).toBeUndefined();
    expect(familyPhraseView(gone)).toEqual({ set: false });
  });

  it('the view has the question and the date and nothing else', () => {
    const a = set();
    if (!a.ok) throw new Error('set');
    expect(familyPhraseView(a.state)).toEqual({ set: true, question: Q, setAt: NOW });
  });

  it('records failures per code, prunes anything older than 24 hours, and ignores a state with no phrase', () => {
    const a = set();
    if (!a.ok) throw new Error('set');
    const old = NOW - 25 * 3600_000;
    const s = recordFamilyFailures(a.state, 'c1', [old, NOW - 1000, NOW], NOW);
    expect(failuresFor(s, 'c1', NOW)).toEqual([NOW - 1000, NOW]);
    expect(failuresFor(s, 'c2', NOW)).toEqual([]);
    expect(recordFamilyFailures(emptyOwnerState, 'c1', [NOW], NOW)).toBe(emptyOwnerState);
  });

  it('property: the view and the saved state never contain the answer', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{5,12}$/), (answer) => {
        const r = setFamilyPhrase(emptyOwnerState, { question: 'Which pet did we have at the lake house?', answer }, NOW);
        if (!r.ok) return;
        expect(JSON.stringify(familyPhraseView(r.state))).not.toContain(answer);
        expect(JSON.stringify(r.state)).not.toContain(answer);
      }),
      { numRuns: 6 },
    );
  }, 60000);
});
