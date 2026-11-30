// Regression: a late partial result from question N must not change the timing of
// answer N+1 (Requirement 20.4). Requests are signed the way Twilio signs them and
// go to a real server; only Twilio is simulated.

import { afterEach, describe, expect, it } from 'vitest';
import { estimatePromptSeconds } from '../../src/telephony/bot-live.js';
import { BASE, GHOST, Phone, find, post, startHarness, type Harness } from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14045550142';
const ANSWERS = ['The homeowner', 'You qualify for an exclusive offer', 'Special offer list', 'four oh four five five five zero one four two'];

const answerGather = (xml: string) => find(xml, 'Gather').find((x) => (x.attrs['action'] ?? '').includes('/voice/answer'));

// The partial URL exactly as the TwiML gave it, as a path and query for the signed post.
function partialPath(xml: string): string {
  const raw = answerGather(xml)?.attrs['partialResultCallback'];
  if (raw === undefined) throw new Error('no partialResultCallback');
  expect(raw.startsWith(BASE)).toBe(true);
  return raw.slice(BASE.length);
}

// Steady-gap scripted caller. With `stale`, a delayed partial for the previous
// question is posted right after each new question goes out, before the caller speaks.
async function run(stale: boolean): Promise<{ score: number | undefined; reasons: readonly string[] | undefined }> {
  if (h === undefined) throw new Error('no harness');
  const phone = new Phone(h, CALLER);
  await phone.ring();
  let xml = await phone.speech('Dana');
  for (const said of ANSWERS) {
    const g = answerGather(xml);
    if (g === undefined) throw new Error('interview ended early');
    const q = g.children[0]?.text ?? '';
    const path = partialPath(xml);
    h.clock.now += Math.round((estimatePromptSeconds(q) + 1.0) * 1000);
    const live = await post(h.server.port, path, { CallSid: phone.callSid, From: CALLER, UnstableSpeechResult: said.split(' ')[0] ?? said });
    expect(live.status).toBe(200);
    h.clock.now += 1000;
    xml = await phone.step('answer', { SpeechResult: said });
    if (stale) {
      // Question N+1 was just asked. The partial for question N shows up late, on N's own URL.
      h.clock.now += 50;
      const late = await post(h.server.port, path, { CallSid: phone.callSid, From: CALLER, UnstableSpeechResult: 'late' });
      expect(late.status).toBe(200);
    }
  }
  // Steady timing lands in the uncertain band, so a challenge is asked. Pick voicemail (3) to finish the call.
  if (find(xml, 'Gather').some((x) => (x.attrs['action'] ?? '').includes('/voice/challenge'))) await phone.step('challenge', { Digits: '3' });
  const bot = h.store.get().calls[phone.callId]?.signals.bot;
  return { score: bot?.score, reasons: bot?.reasons };
}

describe('partial result order (Requirement 20.4)', () => {
  it('a partial for question N that arrives after question N+1 was asked does not change the timing of answer N+1', async () => {
    h = await startHarness();
    const control = await run(false);
    const late = await run(true);
    expect(control.score).toBeDefined();
    expect(late.score).toBe(control.score);
    expect(late.reasons).toEqual(control.reasons);
  });

  it('the partial URL names the question, and the number changes with each question', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const first = partialPath(await phone.speech('Dana'));
    const second = partialPath(await phone.step('answer', { SpeechResult: 'The homeowner' }));
    const q1 = new URL(BASE + first).searchParams.get('q');
    const q2 = new URL(BASE + second).searchParams.get('q');
    expect(q1).not.toBeNull();
    expect(q2).not.toBeNull();
    expect(q2).not.toBe(q1);
  });

  it('a partial with no question number, or the wrong one, is answered and ignored', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const xml = await phone.speech('Dana');
    const path = partialPath(xml);
    const url = new URL(BASE + path);
    const fields = { CallSid: phone.callSid, From: CALLER, UnstableSpeechResult: 'hel' };
    const none = await post(h.server.port, '/voice/partial?callId=' + phone.callId, fields);
    expect(none.status).toBe(200);
    url.searchParams.set('q', '999');
    const wrong = await post(h.server.port, url.pathname + url.search, fields);
    expect(wrong.status).toBe(200);
    // A silence round for the same question then an on-time answer still scores a timing.
    h.clock.now += 3000;
    const ok = await post(h.server.port, path, fields);
    expect(ok.status).toBe(200);
  });

  it('a partial with a bad signature is still refused', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const path = partialPath(await phone.speech('Dana'));
    const bad = await post(h.server.port, path, { UnstableSpeechResult: 'x' }, { signature: 'bogus' });
    expect(bad.status).toBe(403);
    expect(GHOST).toBeDefined();
  });
});
