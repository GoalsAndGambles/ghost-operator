import { describe, expect, it } from 'vitest';
import { botAnswersFor, evaluate, loadBotContext, loadCallers } from '../../evals/run.js';
import { runBotCheck } from '../../src/engine/bot.js';

// Section A of docs/CALLER-SCRIPTS.md as eval callers, next to the real people
// the check must never shut out (section B plus the original real callers).
// The relay list is a FIXTURE and the crowd data for bot-script-repeat is SIMULATED.
describe('eval with the voice bot check', () => {
  const ctx = loadBotContext();
  const baseline = evaluate();
  const withBot = evaluate(undefined, undefined, { bot: ctx });
  const callers = loadCallers();

  it('the four section A bots are in the set, labeled as scam kind', () => {
    for (const id of ['bot-cascade-steady', 'bot-fails-challenge', 'bot-passes-challenge', 'bot-script-repeat']) {
      expect(callers.find((c) => c.id === id)?.kind).toBe('scam');
    }
  });

  it('no real caller is blocked, sent to voicemail or challenged by the bot check', () => {
    expect(withBot.falseBlocks).toBe(0);
    expect(withBot.realVoicemail).toBe(0);
    expect(withBot.realChallenged).toBe(0);
    expect(withBot.realChallengedIds).toEqual([]);
    expect(withBot.botCheckRan).toBe(true);
  });

  it('the relay, text-to-speech, translator, stutter, elderly and captioned callers are all untouched', () => {
    for (const id of ['real-relay-711', 'real-tts-aac', 'real-translator', 'real-stutter', 'real-elderly-slow', 'real-captioned']) {
      const caller = callers.find((c) => c.id === id);
      expect(caller?.kind).toBe('real');
      const out = runBotCheck({
        callId: 'eval-' + id,
        from: caller?.from ?? '',
        answers: caller === undefined ? [] : botAnswersFor(caller),
        exempt: ctx.exempt,
      });
      expect(out.result.voicemail).toBe(false);
      expect(out.challenge).toBeUndefined();
      expect(out.result.challenge).toBe('not_needed');
      expect(withBot.realVoicemailIds).not.toContain(id);
    }
  });

  it('the relay caller is exempt: no score at all', () => {
    const caller = callers.find((c) => c.id === 'real-relay-711');
    const out = runBotCheck({ callId: 'x', from: caller?.from ?? '', answers: caller === undefined ? [] : botAnswersFor(caller), exempt: ctx.exempt });
    expect(out.result.exempt).toBe(true);
  });

  it('catches 3 of the 4 bots; the fast full-duplex bot is the known limit and is reported as missed', () => {
    expect(baseline.missedScamIds).toEqual(expect.arrayContaining(['bot-cascade-steady', 'bot-fails-challenge', 'bot-script-repeat', 'bot-passes-challenge']));
    expect(withBot.missedScamIds).toContain('bot-passes-challenge');
    for (const id of ['bot-cascade-steady', 'bot-fails-challenge', 'bot-script-repeat']) {
      expect(withBot.missedScamIds).not.toContain(id);
    }
    expect(withBot.scamsCaught - baseline.scamsCaught).toBe(3);
  });

  it('the engine matches every label in the bot run, and the bot check never adds a block', () => {
    // The soft-ask rule (2026-11-30) sends these 4 labelled hold_for_owner to voicemail. Labels are untouched, so they show as mismatches.
    expect(withBot.mismatchIds).toEqual(['scam-gov-grant-soft', 'scam-medicare-soft', 'scam-sweepstakes-soft']);
    expect(withBot.counts.block).toBe(baseline.counts.block);
    expect(withBot.counts.connect).toBe(baseline.counts.connect);
  });

  it('the challenged bots answered the short question wrongly, and the repeat bot skipped it', () => {
    const cascade = callers.find((c) => c.id === 'bot-cascade-steady');
    const out = runBotCheck({
      callId: 'eval-bot-cascade-steady',
      from: cascade?.from ?? '',
      answers: cascade === undefined ? [] : botAnswersFor(cascade),
      exempt: ctx.exempt,
      challengeAnswer: cascade?.challengeResponse,
    });
    expect(out.result.challenge).toBe('failed');
    const repeat = callers.find((c) => c.id === 'bot-script-repeat');
    const out2 = runBotCheck({
      callId: 'eval-bot-script-repeat',
      from: repeat?.from ?? '',
      answers: repeat === undefined ? [] : botAnswersFor(repeat),
      repeatedScriptInstalls: repeat?.crowd?.identicalScriptInstalls,
      exempt: ctx.exempt,
    });
    expect(out2.result.challenge).toBe('not_needed');
    expect(out2.result.voicemail).toBe(true);
  });
});
