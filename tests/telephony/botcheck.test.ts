// Voice bot check on the live call path (Requirement 20). Signed requests go to a
// real server; only Twilio itself is simulated. The scoring, the challenge and
// the exemptions are the real engine modules.

import { afterEach, describe, expect, it } from 'vitest';
import { pickChallenge } from '../../src/engine/bot.js';
import { estimatePromptSeconds, timingFor, botAnswersFrom, challengeAnswerFrom } from '../../src/telephony/bot-live.js';
import {
  GHOST, Phone, find, post, slotOfQuestion, startHarness, type Harness,
} from '../helpers/voice-sim.js';
import type { Slot } from '../../src/engine/index.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14045550142';
const RELAY_NUMBER = '+12065550711';

interface Run {
  final: string;
  all: string[];
}

// Ring, say a name, then answer each question. gaps[i] is the silence (seconds,
// after the question is spoken) before answer i starts; Twilio's partial result
// is posted when the speech starts, as the real service does.
async function runTimed(
  phone: Phone,
  clock: { now: number },
  name: string,
  answers: Partial<Record<Slot, string>>,
  gaps: readonly number[],
): Promise<Run> {
  const all: string[] = [];
  all.push(await phone.ring());
  let xml = await phone.speech(name);
  all.push(xml);
  let i = 0;
  for (let n = 0; n < 30; n += 1) {
    const g = find(xml, 'Gather').find((x) => (x.attrs['action'] ?? '').includes('/voice/answer'));
    if (g === undefined) return { final: xml, all };
    const q = g.children[0]?.text ?? '';
    const slot = slotOfQuestion(q);
    const said = slot === undefined ? undefined : answers[slot];
    if (said === undefined || said === '') {
      xml = await phone.step('answer', {}, { silent: '1' });
    } else {
      clock.now += Math.round((estimatePromptSeconds(q) + (gaps[i] ?? 1)) * 1000);
      i += 1;
      // Post to the partial URL the TwiML gave, so its question number is the real one.
      const qNo = new URL(g.attrs['partialResultCallback'] ?? '').searchParams.get('q') ?? '';
      await phone.step('partial', { UnstableSpeechResult: said.split(' ')[0] ?? said }, { q: qNo });
      clock.now += 1000;
      xml = await phone.step('answer', { SpeechResult: said });
    }
    all.push(xml);
  }
  throw new Error('the interview did not end');
}

const BOT_ANSWERS: Partial<Record<Slot, string>> = {
  target: 'The homeowner',
  reason: 'You qualify for an exclusive offer',
  source: 'Special offer list',
  callback: 'four oh four five five five zero one four two',
};
const STEADY = [1.0, 1.0, 1.0, 1.0];

const challengeGather = (xml: string) => find(xml, 'Gather').find((x) => (x.attrs['action'] ?? '').includes('/voice/challenge'));
const noBotWord = (xmls: readonly string[]): void => {
  for (const x of xmls) expect(/\bbots?\b|robot|automaton/i.test(x.replace(/automated assistant/g, ''))).toBe(false);
};

describe('20 voice bot check on live calls', () => {
  it('a scripted bot asks for the challenge, fails it by keypad, and goes to voicemail with a score and reasons (20.2, 20.3, 20.7)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runTimed(phone, h.clock, 'Hello', BOT_ANSWERS, STEADY);
    const g = challengeGather(run.final);
    expect(g).toBeDefined();
    // 20.2 and 20.6: one short question, a keypad answer, and voicemail offered.
    const text = g?.children[0]?.text ?? '';
    const c = pickChallenge(phone.callId + '|' + CALLER);
    expect(text).toBe(c.text);
    expect(text).toContain('3 for voicemail');
    expect(g?.attrs['input']).toBe('dtmf speech');
    expect(g?.attrs['numDigits']).toBe('1');
    expect(Number(g?.attrs['timeout'])).toBeLessThanOrEqual(10);
    const wrong = c.correctIndex === 0 ? '2' : '1';
    const xml = await phone.step('challenge', { Digits: wrong });
    // Voicemail, not a block and not a hold.
    expect(find(xml, 'Record')).toHaveLength(1);
    expect(find(xml, 'Hangup').length).toBeGreaterThan(0);
    expect(find(xml, 'Enqueue')).toHaveLength(0);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.decided?.action).toBe('voicemail');
    expect(rec?.signals.bot?.exempt).toBe(false);
    expect(rec?.signals.bot?.band).toBe('high');
    expect(rec?.signals.bot?.score).toBeGreaterThanOrEqual(70);
    expect(rec?.signals.bot?.reasons.length).toBeGreaterThan(0);
    expect(rec?.signals.bot?.challenge).toBe('failed');
    expect(rec?.recommendation.action).toBe('voicemail');
    // The review card reads the score and reasons from signals.bot. Which rule words the
    // recommendation depends on the engine's rule order (an evasive rule comes first).
    expect(rec?.recommendation.reasons.length).toBeGreaterThan(0);
    noBotWord([...run.all, xml]);
  });

  it('the challenge accepts a correct keypad answer, and the call then goes on to hold (20.2)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runTimed(phone, h.clock, 'Hello', BOT_ANSWERS, STEADY);
    const c = pickChallenge(phone.callId + '|' + CALLER);
    const xml = await phone.step('challenge', { Digits: c.correctIndex === 0 ? '1' : '2' });
    expect(find(xml, 'Enqueue')).toHaveLength(1);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.status).toBe('on_hold');
    expect(rec?.signals.bot?.challenge).toBe('passed');
    expect(rec?.signals.bot?.voicemail).toBe(false);
    noBotWord([...run.all, xml]);
  });

  it('the challenge accepts a correct spoken answer, and a wrong spoken answer fails it (20.2)', async () => {
    h = await startHarness();
    const a = new Phone(h, CALLER);
    await runTimed(a, h.clock, 'Hello', BOT_ANSWERS, STEADY);
    const c = pickChallenge(a.callId + '|' + CALLER);
    const right = c.words[c.correctIndex];
    const ok = await a.step('challenge', { SpeechResult: 'It is ' + right });
    expect(find(ok, 'Enqueue')).toHaveLength(1);
    expect(h.store.get().calls[a.callId]?.signals.bot?.challenge).toBe('passed');

    const b = new Phone(h, '+14045550143');
    await runTimed(b, h.clock, 'Hello', BOT_ANSWERS, STEADY);
    const c2 = pickChallenge(b.callId + '|+14045550143');
    const wrong = c2.words[c2.correctIndex === 0 ? 1 : 0];
    const bad = await b.step('challenge', { SpeechResult: wrong });
    expect(find(bad, 'Record')).toHaveLength(1);
    expect(h.store.get().calls[b.callId]?.signals.bot?.challenge).toBe('failed');
  });

  it('a request to hear the challenge again repeats it once, then moves on without penalty (20.6)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runTimed(phone, h.clock, 'Hello', BOT_ANSWERS, STEADY);
    const first = challengeGather(run.final)?.children[0]?.text ?? '';
    const again = await phone.step('challenge', { SpeechResult: 'Sorry, can you say that again?' });
    expect(challengeGather(again)?.children[0]?.text).toBe(first);
    expect(find(again, 'Record')).toHaveLength(0);
    // A second request is not repeated again. It counts as unanswered, not as a failure.
    const next = await phone.step('challenge', { SpeechResult: 'Say that again please' });
    expect(challengeGather(next)).toBeUndefined();
    expect(find(next, 'Enqueue')).toHaveLength(1);
    const bot = h.store.get().calls[phone.callId]?.signals.bot;
    expect(bot?.challenge).toBe('unanswered');
    expect(bot?.voicemail).toBe(false);
    noBotWord([run.final, again, next]);
  });

  it('pressing 3 at the challenge sends the caller to voicemail (20.6)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await runTimed(phone, h.clock, 'Hello', BOT_ANSWERS, STEADY);
    const xml = await phone.step('challenge', { Digits: '3' });
    expect(find(xml, 'Record')).toHaveLength(1);
    expect(h.store.get().calls[phone.callId]?.decided?.action).toBe('voicemail');
  });

  it('a relay number skips the check and the challenge, even with bot-like answers (20.5)', async () => {
    h = await startHarness();
    const phone = new Phone(h, RELAY_NUMBER);
    const run = await runTimed(phone, h.clock, 'Hello', BOT_ANSWERS, STEADY);
    expect(challengeGather(run.final)).toBeUndefined();
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
    const bot = h.store.get().calls[phone.callId]?.signals.bot;
    expect(bot?.exempt).toBe(true);
    expect(bot?.score).toBe(0);
    noBotWord(run.all);
  });

  it('a caller who announces a relay call skips the check and the challenge (20.5)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runTimed(phone, h.clock, 'This is a relay call for a deaf caller', BOT_ANSWERS, STEADY);
    expect(challengeGather(run.final)).toBeUndefined();
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
    expect(h.store.get().calls[phone.callId]?.signals.bot?.exempt).toBe(true);
  });

  it('a slow, stuttering caller with grounded answers is never challenged or sent to voicemail by the check (20.4)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runTimed(
      phone,
      h.clock,
      'M-m-my name is D-Dana',
      {
        target: 'The owner, about my appointment',
        reason: 'I-I am calling from the dentist office to confirm a cleaning on Friday',
        source: 'You gave this number to our front desk',
        callback: 'four oh four five five five zero one four two',
      },
      [3.4, 6.1, 2.2, 4.8],
    );
    expect(challengeGather(run.final)).toBeUndefined();
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
    expect(find(run.final, 'Record')).toHaveLength(0);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.status).toBe('on_hold');
    expect(rec?.signals.bot?.band).toBe('low');
    expect(rec?.signals.bot?.voicemail).toBe(false);
    expect(rec?.signals.bot?.challenge).toBe('not_needed');
  });

  it('a grounded caller with steady timing but no pitch phrase is not challenged on timing alone (20.4)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runTimed(
      phone,
      h.clock,
      'Dana',
      {
        target: 'The owner, about my appointment',
        reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
        source: 'You gave this number to our front desk',
        callback: 'four oh four five five five zero one four two',
      },
      STEADY,
    );
    // Timing adds 30, below the middle band (40): no challenge.
    expect(challengeGather(run.final)).toBeUndefined();
    expect(h.store.get().calls[phone.callId]?.signals.bot?.band).toBe('low');
  });

  it('with no partial results from Twilio there is no timing, and the score never rests on timing (20.1)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    let xml = await phone.speech('Dana');
    for (const said of ['The homeowner', 'You qualify for an exclusive offer', 'Special offer list', 'four oh four five five five zero one four two']) {
      xml = await phone.step('answer', { SpeechResult: said });
    }
    // Ungrounded alone is 20: below the middle band.
    expect(challengeGather(xml)).toBeUndefined();
    const bot = h.store.get().calls[phone.callId]?.signals.bot;
    expect(bot?.score).toBe(20);
    expect(bot?.band).toBe('low');
  });

  // OWNER_NAME on the live path (20.1). The same pitch answers, but the caller asks for the owner by name.
  const NAMED_ANSWERS = ['Maria, please', 'You qualify for an exclusive offer', 'Special offer list', 'four oh four five five five zero one four two'];
  async function namedRun(ownerName: string | undefined): Promise<number | undefined> {
    h = await startHarness(ownerName === undefined ? {} : { ownerName });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    await phone.speech('Dana');
    for (const said of NAMED_ANSWERS) await phone.step('answer', { SpeechResult: said });
    const score = h.store.get().calls[phone.callId]?.signals.bot?.score;
    await h.close();
    h = undefined;
    return score;
  }

  it('with OWNER_NAME set, a caller who names the owner is grounded; without it nothing changes (20.1)', async () => {
    // Without a name the pitch phrase makes the answers ungrounded (20), as before.
    expect(await namedRun(undefined)).toBe(20);
    // With the owner's name the same answers are grounded, in any case.
    expect(await namedRun('Maria')).toBe(0);
    expect(await namedRun('maria')).toBe(0);
    // A different owner name is not named by the caller, so the call scores as before.
    expect(await namedRun('Priya')).toBe(20);
  });

  it('a signed partial result route answers with an empty document, and an unsigned one is refused (1.1)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const ok = await phone.step('partial', { UnstableSpeechResult: 'hel' });
    expect(ok).toContain('<Response');
    const bad = await post(h.server.port, '/voice/partial?callId=' + phone.callId, { UnstableSpeechResult: 'x' }, { signature: 'bogus' });
    expect(bad.status).toBe(403);
    const none = await post(h.server.port, '/voice/challenge?callId=' + phone.callId, { Digits: '1' }, { signature: null });
    expect(none.status).toBe(403);
    expect(GHOST).toBeDefined();
  });

  it('a challenge webhook for a call that is not at the challenge never drops the caller', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const xml = await phone.step('challenge', { Digits: '1' });
    expect(find(xml, 'Record')).toHaveLength(1);
  });
});

describe('bot-live helpers', () => {
  it('timing is the first partial minus the prompt, and a partial during the prompt is talk-over', () => {
    expect(timingFor(0, 3, 4500)).toEqual({ gapSeconds: 1.5, overlapped: false });
    expect(timingFor(0, 3, 1000)).toEqual({ gapSeconds: 0, overlapped: true });
    expect(timingFor(0, 3, undefined)).toBeUndefined();
    expect(timingFor(undefined, 3, 100)).toBeUndefined();
    expect(estimatePromptSeconds('one two three four five')).toBeGreaterThan(1.5);
  });

  it('answers keep only non-empty text, with their timing', () => {
    const out = botAnswersFrom(
      {
        name: { text: 'Dana', followupsAsked: 0, asked: true },
        reason: { text: '', followupsAsked: 0, asked: true },
        target: { text: 'The owner', followupsAsked: 0, asked: true },
      },
      { target: { gapSeconds: 1.2, overlapped: false } },
    );
    expect(out).toEqual([
      { slot: 'name', text: 'Dana' },
      { slot: 'target', text: 'The owner', gapSeconds: 1.2, overlapped: false },
    ]);
  });

  it('a key press wins over speech, and nothing is none', () => {
    expect(challengeAnswerFrom({ Digits: '2', SpeechResult: 'blue' })).toEqual({ kind: 'keypad', digit: '2' });
    expect(challengeAnswerFrom({ SpeechResult: ' blue ' })).toEqual({ kind: 'voice', text: 'blue' });
    expect(challengeAnswerFrom({})).toEqual({ kind: 'none' });
  });
});
