// The simulator scenario "Cloned voice with a leaked code" (Requirement 27.11). Real engine, real simulator.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { FAMILY_PHRASE_REASON } from '../../src/engine/index.js';
import { SIM_SCENARIOS, DEMO_CODE, DEMO_PHRASE_QUESTION, DEMO_PHRASE_ANSWER } from '../../src/server/sim-scenarios.js';
import { parseCallInput, runSimCall, type SimCallInput } from '../../src/server/simulator.js';
import { NOW } from '../helpers/owner-fixtures.js';

const scenario = SIM_SCENARIOS.find((s) => s.id === 'leaked-code');
const base = scenario?.call as SimCallInput;
const CALL_BACK = 'Hang up and call them on the number you already have.';

describe('the scenario', () => {
  it('exists, is a call, and uses the demo code and a fictional demo phrase', () => {
    expect(scenario?.title).toBe('Cloned voice with a leaked code');
    expect(scenario?.kind).toBe('call');
    expect(base.codeAttempts).toEqual([DEMO_CODE]);
    expect(base.familyPhrase).toBe(true);
    expect(DEMO_PHRASE_QUESTION.toLowerCase()).toContain('demo');
    expect(DEMO_PHRASE_ANSWER.toLowerCase()).toContain('demo');
    expect(scenario?.blurb.toLowerCase()).toContain('simulated');
  });

  it('is not in the way of the old valid-code scenario, which has no phrase', () => {
    const old = SIM_SCENARIOS.find((s) => s.id === 'valid-code')?.call as SimCallInput;
    expect(old.familyPhrase).toBeUndefined();
    const r = runSimCall(old, NOW);
    expect(r.decision.action).toBe('connect');
    expect(r.familyPhrase).toBeUndefined();
    expect(r.steps.map((s) => s.text).join(' ')).not.toContain('family');
  });
});

describe('the caller answers wrong twice', () => {
  const r = runSimCall(base, NOW);
  it('is asked the family question and goes to voicemail with the plain reason, never a block', () => {
    expect(r.decision.action).toBe('voicemail');
    expect(r.decision.risk).toBe('high');
    expect(r.decision.reasons).toContain(FAMILY_PHRASE_REASON);
    expect(r.familyPhrase).toMatchObject({ asked: true, outcome: 'failed', tries: 2, question: DEMO_PHRASE_QUESTION });
    const said = r.steps.map((s) => s.text).join('\n');
    expect(said).toContain(DEMO_PHRASE_QUESTION);
    expect(said).toContain('Please say just the answer, in a few words.');
    expect(r.call.status).toBe('decided');
    expect(r.call.decided?.action).toBe('voicemail');
  });

  it('shows the card revoke action and the call-back advice, and the summary is fully grounded', () => {
    expect(r.call.signals.accessCode?.id).toBeDefined();
    expect(r.plainSummary.should.map((s) => s.text)).toEqual([CALL_BACK]);
    expect(r.plainSummary.found.map((s) => s.text).join(' ')).toContain('did not know the family phrase');
    expect(r.plainSummary.dropped).toBe(0);
  });

  it('puts neither the code, the right answer nor any spoken answer in a step, the summary or the record', () => {
    const all = JSON.stringify({ steps: r.steps, plain: r.plainSummary, call: r.call, decision: r.decision, summary: r.summary });
    expect(all).not.toContain(DEMO_CODE);
    expect(all.toLowerCase()).not.toContain(DEMO_PHRASE_ANSWER.toLowerCase());
    for (const said of base.phraseAnswers ?? []) expect(all).not.toContain(JSON.stringify(said).slice(1, -1));
  });
});

describe('"See the real grandson answer it"', () => {
  const r = runSimCall({ ...base, realGrandson: true }, NOW);
  it('connects, with the call-back advice shown and the phrase noted as known', () => {
    expect(r.decision.action).toBe('connect');
    expect(r.familyPhrase).toMatchObject({ asked: true, outcome: 'passed' });
    expect(r.plainSummary.should.map((s) => s.text)).toEqual([CALL_BACK]);
    expect(r.plainSummary.found.map((s) => s.text).join(' ')).toContain('knew the family phrase');
    expect(r.decision.reasons.join(' ')).toContain(CALL_BACK);
    expect(JSON.stringify(r).toLowerCase()).not.toContain(DEMO_PHRASE_ANSWER.toLowerCase());
  });
});

describe('who is asked', () => {
  it('a caller with no valid code is never asked, whatever they say, and is screened as before', () => {
    const noCode = runSimCall({ ...base, codeAttempts: ['wrong1', 'wrong2'] }, NOW);
    expect(noCode.familyPhrase).toBeUndefined();
    expect(noCode.steps.map((s) => s.text).join(' ')).not.toContain(DEMO_PHRASE_QUESTION);
    const off = runSimCall({ ...base, codeAttempts: ['wrong1', 'wrong2'], familyPhrase: undefined }, NOW);
    expect(noCode.decision).toEqual(off.decision);
  });

  it('a valid-code caller whose words do not match the pressure rules is not asked', () => {
    const r = runSimCall({ ...base, callerWords: 'Hi Grandma, can you Venmo me for the pizza tonight' }, NOW);
    expect(r.familyPhrase).toBeUndefined();
    expect(r.decision.action).toBe('connect');
  });

  it('with the phrase off the same words connect, as today', () => {
    const r = runSimCall({ ...base, familyPhrase: undefined }, NOW);
    expect(r.decision.action).toBe('connect');
    expect(r.decision.reasons).toEqual(['An access code (Family (demo)) was given, so it connects right away.']);
  });

  it('property: no answer other than the demo answer ever connects, and nothing is ever blocked', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 30 }), { maxLength: 4 }), (answers) => {
        fc.pre(!answers.slice(0, 2).some((a) => a.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim() === 'biscuit demo'));
        const r = runSimCall({ ...base, phraseAnswers: answers }, NOW);
        expect(r.decision.action).toBe('voicemail');
      }),
      { numRuns: 12 },
    );
  }, 60000);
});

describe('input parsing', () => {
  const body = { number: '+14045550166', lookups: {}, answers: {}, codeAttempts: [DEMO_CODE], networkFlagged: false };
  it('keeps the new fields small and typed', () => {
    const p = parseCallInput({ ...body, familyPhrase: true, callerWords: 'x'.repeat(900), phraseAnswers: ['a'.repeat(500), 'b', 'c', 3], realGrandson: true });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.value.familyPhrase).toBe(true);
    expect(p.value.realGrandson).toBe(true);
    expect(p.value.callerWords?.length).toBe(300);
    expect(p.value.phraseAnswers).toHaveLength(2);
    expect(p.value.phraseAnswers?.[0]?.length).toBe(80);
  });
  it('ignores them when they are not the right type', () => {
    const p = parseCallInput({ ...body, familyPhrase: 'yes', callerWords: 5, phraseAnswers: 'x', realGrandson: 1 });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.value.familyPhrase).toBeUndefined();
    expect(p.value.realGrandson).toBeUndefined();
    expect(p.value.callerWords).toBeUndefined();
    expect(p.value.phraseAnswers).toBeUndefined();
  });
});
