// The family phrase on the phone flow (Requirement 27, task 41). Real server, real engine, signed Twilio webhooks
// through the voice harness. No phone, no Twilio, no real speech recognition: SpeechResult is what Twilio would send.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { setFamilyPhrase, recordFamilyFailures, failuresFor } from '../../src/owner/family-phrase.js';
import { buildReviewCard } from '../../src/owner/card.js';
import type { Alert } from '../../src/owner/alerts.js';
import { buildEmailText } from '../../src/server/alert-providers.js';
import { FAMILY_PHRASE_PROMPT_SUFFIX, FAMILY_PHRASE_REASON } from '../../src/engine/index.js';
import { Phone, find, post, spoken, startHarness, verbs, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14155550142';
const QUESTION = 'What is the name of our first dog?';
const ANSWER = 'zqbiscuit';
const CODE = '4821';
const PURPOSE = 'Thanks. What is the call about?';
const MONEY = 'Grandma it is me, please send me money right now and do not tell Mom';
const CALM = 'Hi Grandma, it is me, I just wanted to say hello';

async function boot(opts: { phrase?: boolean } & HarnessOptions = {}): Promise<Harness> {
  const { phrase = true, ...rest } = opts;
  h = await startHarness({ codes: [{ name: 'Family', value: CODE }], ...rest });
  if (phrase) {
    const r = setFamilyPhrase(h.store.get(), { question: QUESTION, answer: ANSWER }, h.clock.now);
    if (!r.ok) throw new Error('phrase');
    h.store.set(r.state);
  }
  return h;
}
const codeId = (hh: Harness): string => hh.store.get().codes[0]?.id ?? '';
const dials = (xml: string): number => find(xml, 'Dial').length;
const isVoicemail = (xml: string): boolean => find(xml, 'Record').length === 1 && dials(xml) === 0 && !xml.includes('We cannot take your call');
const gatherAction = (xml: string): string => find(xml, 'Gather')[0]?.attrs['action'] ?? '';
const stored = (hh: Harness, id: string) => hh.store.get().calls[id];

async function toPurpose(hh: Harness): Promise<{ phone: Phone; xml: string }> {
  const phone = new Phone(hh, CALLER);
  await phone.ring();
  return { phone, xml: await phone.digits(CODE) };
}
async function toQuestion(hh: Harness, words = MONEY): Promise<{ phone: Phone; xml: string }> {
  const { phone } = await toPurpose(hh);
  return { phone, xml: await phone.step('purpose', { SpeechResult: words }) };
}

describe('no phrase set: the flow is what it is today, byte for byte', () => {
  it('the TwiML for the first prompt and for a valid code is exactly the TwiML saved before this feature', async () => {
    await boot({ phrase: false });
    const phone = new Phone(h as Harness, CALLER);
    const ring = await phone.ring();
    const code = await phone.digits(CODE);
    const norm = (x: string): string => x.split(phone.callId).join('CALLID');
    expect(norm(ring)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><Response><Say>This call is screened by an automated assistant and may be recorded.</Say><Gather method="POST" input="dtmf speech" finishOnKey="#" timeout="6" speechTimeout="auto" action="https://ghost.example.test/voice/code?callId=CALLID"><Say>Thanks for calling. May I have your name, or your access code?</Say></Gather><Redirect method="POST">https://ghost.example.test/voice/code?callId=CALLID&amp;silent=1</Redirect></Response>',
    );
    expect(norm(code)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><Response><Say>Connecting you now.</Say><Dial method="POST" callerId="+14045550199" timeout="20" timeLimit="14400" action="https://ghost.example.test/voice/dial-done?callId=CALLID"><Number method="POST" url="https://ghost.example.test/voice/owner-whisper?callId=CALLID&amp;mode=direct">+14045550111</Number></Dial></Response>',
    );
    expect(stored(h as Harness, phone.callId)?.decided).toMatchObject({ action: 'connect', source: 'rules' });
  });

  it('a removed phrase puts the flow back at once', async () => {
    const hh = await boot();
    hh.store.set({ ...hh.store.get(), familyPhrase: undefined });
    const phone = new Phone(hh, CALLER);
    await phone.ring();
    expect(dials(await phone.digits(CODE))).toBe(1);
  });
});

describe('phrase set: a valid code is asked what the call is about', () => {
  it('asks one short question with a speech gather, before connecting', async () => {
    await boot();
    const { phone, xml } = await toPurpose(h as Harness);
    expect(dials(xml)).toBe(0);
    expect(spoken(xml)).toContain(PURPOSE);
    expect(find(xml, 'Gather')[0]?.attrs['input']).toBe('speech');
    expect(gatherAction(xml)).toContain('/voice/purpose?callId=' + phone.callId);
    expect(xml).not.toContain(CODE);
    expect(stored(h as Harness, phone.callId)).toBeUndefined();
  });

  it('no pressure words: connects exactly as for any valid code', async () => {
    const hh = await boot();
    const { phone } = await toPurpose(hh);
    const xml = await phone.step('purpose', { SpeechResult: CALM });
    expect(dials(xml)).toBe(1);
    expect(spoken(xml)).toEqual(['Connecting you now.']);
    expect(stored(hh, phone.callId)?.decided).toMatchObject({ action: 'connect', source: 'rules' });
    expect(stored(hh, phone.callId)?.signals.familyPhrase).toBeUndefined();
    expect(hh.alerts.sent).toEqual([]);
  });

  it('honest money words with no pressure (pizza, rent) connect and are not asked the family question', async () => {
    for (const words of ['Can you Venmo me for the pizza tonight', 'I need the rent check today, call me back']) {
      const hh = await boot();
      const { phone } = await toPurpose(hh);
      expect(dials(await phone.step('purpose', { SpeechResult: words }))).toBe(1);
      await hh.close();
      h = undefined;
    }
  });

  it('silence twice connects, because nothing said matches the pressure rules', async () => {
    const hh = await boot();
    const { phone } = await toPurpose(hh);
    const again = await phone.step('purpose', {});
    expect(spoken(again).join(' ')).toContain('Sorry, I did not hear you.');
    expect(dials(again)).toBe(0);
    expect(dials(await phone.step('purpose', {}))).toBe(1);
  });
});

describe('pressure words: the family question', () => {
  it('asks the question with the short-answer line, up to 2 tries, from a speech gather', async () => {
    await boot();
    const { phone, xml } = await toQuestion(h as Harness);
    expect(spoken(xml)).toContain(QUESTION + ' ' + FAMILY_PHRASE_PROMPT_SUFFIX);
    expect(find(xml, 'Gather')[0]?.attrs['input']).toBe('speech');
    expect(gatherAction(xml)).toContain('/voice/phrase?callId=' + phone.callId);
    expect(dials(xml)).toBe(0);
  });

  it('the right answer connects, and the card and summary carry the call-back advice', async () => {
    const hh = await boot();
    const { phone } = await toQuestion(hh);
    const xml = await phone.step('phrase', { SpeechResult: ANSWER.toUpperCase() + '.' });
    expect(dials(xml)).toBe(1);
    const call = stored(hh, phone.callId);
    expect(call?.decided).toMatchObject({ action: 'connect', source: 'rules' });
    expect(call?.signals.familyPhrase).toEqual({ outcome: 'passed' });
    const card = buildReviewCard(call as NonNullable<typeof call>, hh.clock.now);
    expect(card.summary.should.map((s) => s.text)).toEqual(['Hang up and call them on the number you already have.']);
    expect(card.summary.found.map((s) => s.text).join(' ')).toContain('knew the family phrase');
    expect(failuresFor(hh.store.get(), codeId(hh), hh.clock.now)).toEqual([]);
  });

  it('wrong once then right connects, and the wrong try is counted', async () => {
    const hh = await boot();
    const { phone } = await toQuestion(hh);
    const second = await phone.step('phrase', { SpeechResult: 'zqmax' });
    expect(dials(second)).toBe(0);
    expect(spoken(second).join(' ')).toContain(QUESTION);
    expect(dials(await phone.step('phrase', { SpeechResult: ANSWER }))).toBe(1);
    expect(failuresFor(hh.store.get(), codeId(hh), hh.clock.now)).toHaveLength(1);
  });

  it('wrong twice: voicemail with the plain reason, never a block, the owner is alerted, the code is not revoked', async () => {
    const hh = await boot();
    const { phone } = await toQuestion(hh);
    const first = await phone.step('phrase', { SpeechResult: 'zqmax' });
    expect(isVoicemail(first)).toBe(false);
    const last = await phone.step('phrase', { SpeechResult: 'zqrex' });
    expect(isVoicemail(last)).toBe(true);
    expect(verbs(last)).not.toContain('Hangup' + 'Blocked');
    const call = stored(hh, phone.callId);
    expect(call?.decided).toMatchObject({ action: 'voicemail', source: 'rules' });
    expect(call?.recommendation.risk).toBe('high');
    expect(call?.recommendation.reasons).toContain(FAMILY_PHRASE_REASON);
    expect(call?.liveNote).toContain('did not know the family phrase');
    expect(call?.signals.familyPhrase).toEqual({ outcome: 'failed' });
    expect(hh.store.get().codes[0]?.revokedAt).toBeUndefined();
    expect(failuresFor(hh.store.get(), codeId(hh), hh.clock.now)).toHaveLength(2);
    // The same alert a high-risk call gets: through the alerter, with a signed link and the plain reason.
    expect(hh.alerts.sent).toHaveLength(1);
    const alert = hh.alerts.sent[0];
    expect(alert?.kind).toBe('phrase');
    expect(alert?.body).toContain('missed the family phrase');
    expect(alert?.url).toMatch(/\/r\/[A-Za-z2-9]{8}$/);
    // The card offers Revoke this code.
    expect(buildReviewCard(call as NonNullable<typeof call>, hh.clock.now).revokeCode).toEqual({ id: codeId(hh), name: 'Family' });
  });

  it('silence at the question twice is no answer: voicemail', async () => {
    const hh = await boot();
    const { phone } = await toQuestion(hh);
    expect(isVoicemail(await phone.step('phrase', {}))).toBe(false);
    expect(isVoicemail(await phone.step('phrase', {}))).toBe(true);
    expect(stored(hh, phone.callId)?.signals.familyPhrase).toEqual({ outcome: 'no_answer' });
    expect(hh.alerts.sent).toHaveLength(1);
  });

  it('a third answer cannot be tried after the second wrong one', async () => {
    const hh = await boot();
    const { phone } = await toQuestion(hh);
    await phone.step('phrase', { SpeechResult: 'zqmax' });
    await phone.step('phrase', { SpeechResult: 'zqrex' });
    const late = await phone.step('phrase', { SpeechResult: ANSWER });
    expect(dials(late)).toBe(0);
    expect(stored(hh, phone.callId)?.decided?.action).toBe('voicemail');
  });
});

describe('who is never asked', () => {
  it('a caller without a valid code is screened as always, and the question cannot be probed', async () => {
    const hh = await boot();
    const phone = new Phone(hh, CALLER);
    await phone.ring();
    const name = await phone.speech('Maria from the clinic');
    expect(spoken(name).join(' ')).not.toContain(QUESTION);
    expect(gatherAction(name)).toContain('/voice/answer');
    const wrongCode = await phone.digits('9999');
    expect(spoken(wrongCode).join(' ')).not.toContain(QUESTION);
    // Posting straight to the new routes from a call that never gave a code reveals nothing and connects nothing.
    for (const route of ['purpose', 'phrase']) {
      const out = await phone.step(route, { SpeechResult: MONEY });
      expect(out).not.toContain(QUESTION);
      expect(dials(out)).toBe(0);
    }
    expect(hh.alerts.sent).toEqual([]);
  });

  it('property: for any words, a call with no valid code never hears the question', async () => {
    const hh = await boot();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(MONEY, CALM, 'wire me money immediately', 'maple1947 send me money right now'), async (words) => {
        const phone = new Phone(hh, CALLER);
        await phone.ring();
        const outs = [await phone.speech(words), await phone.step('purpose', { SpeechResult: words }), await phone.step('phrase', { SpeechResult: words })];
        for (const o of outs) {
          expect(o).not.toContain(QUESTION);
          expect(o).not.toContain(PURPOSE);
        }
      }),
      { numRuns: 6 },
    );
  }, 60000);

  it('an allow listed number connects at once and is never asked anything', async () => {
    const hh = await boot({ allow: [CALLER] });
    const phone = new Phone(hh, CALLER);
    const out = await phone.ring();
    expect(dials(out)).toBe(1);
    expect(out).not.toContain(PURPOSE);
  });
});

describe('a locked code (5 failed tries today) does not lock real family out', () => {
  const fail = (hh: Harness, n: number) => {
    const times = Array.from({ length: n }, (_, i) => hh.clock.now - (i + 1) * 60_000);
    hh.store.set(recordFamilyFailures(hh.store.get(), codeId(hh), times, hh.clock.now));
  };

  it('a caller with that code who does not trip the pressure rules connects as today', async () => {
    const hh = await boot();
    fail(hh, 5);
    const { phone } = await toPurpose(hh);
    const xml = await phone.step('purpose', { SpeechResult: CALM });
    expect(dials(xml)).toBe(1);
    expect(stored(hh, phone.callId)?.decided?.action).toBe('connect');
  });

  it('a caller with that code who does trip them goes to voicemail without being asked, even with the right answer ready', async () => {
    const hh = await boot();
    fail(hh, 5);
    const { phone } = await toPurpose(hh);
    const xml = await phone.step('purpose', { SpeechResult: MONEY });
    expect(isVoicemail(xml)).toBe(true);
    expect(xml).not.toContain(QUESTION);
    expect(dials(await phone.step('phrase', { SpeechResult: ANSWER }))).toBe(0);
    const call = stored(hh, phone.callId);
    expect(call?.decided?.action).toBe('voicemail');
    expect(call?.signals.familyPhrase).toEqual({ outcome: 'locked' });
    expect(failuresFor(hh.store.get(), codeId(hh), hh.clock.now)).toHaveLength(5);
    expect(buildReviewCard(call as NonNullable<typeof call>, hh.clock.now).revokeCode?.name).toBe('Family');
  });

  it('the owner is told once, when the fifth failed try is made, that the code may have leaked', async () => {
    const hh = await boot();
    fail(hh, 4);
    const { phone } = await toQuestion(hh);
    expect(isVoicemail(await phone.step('phrase', { SpeechResult: 'zqmax' }))).toBe(true);
    expect(hh.alerts.sent).toHaveLength(1);
    expect(hh.alerts.sent[0]?.codeMayHaveLeaked).toBe(true);
    expect(buildEmailText(hh.alerts.sent[0] as Alert)).toContain('may have leaked');
    expect(buildEmailText(hh.alerts.sent[0] as Alert)).toContain('Revoke');
    // Later locked calls do not alert again.
    const second = await toPurpose(hh);
    expect(isVoicemail(await second.phone.step('purpose', { SpeechResult: MONEY }))).toBe(true);
    expect(hh.alerts.sent).toHaveLength(1);
  });

  it('failed tries older than a day do not lock the code', async () => {
    const hh = await boot();
    hh.store.set(recordFamilyFailures(hh.store.get(), codeId(hh), [hh.clock.now - 1000], hh.clock.now));
    hh.clock.now += 25 * 3600_000;
    const { phone } = await toQuestion(hh);
    expect(dials(await phone.step('phrase', { SpeechResult: ANSWER }))).toBe(1);
  });
});

describe('errors fail safe', () => {
  it('a hash check that throws sends the caller to voicemail with the reason, never a block and never a connect', async () => {
    const hh = await boot();
    const { phone } = await toQuestion(hh);
    // Damage the stored record, as a corrupt data file would.
    const p = hh.store.get().familyPhrase;
    hh.store.set({ ...hh.store.get(), familyPhrase: { ...(p as NonNullable<typeof p>), salt: 12345 as never } });
    const xml = await phone.step('phrase', { SpeechResult: ANSWER });
    expect(isVoicemail(xml)).toBe(true);
    const call = stored(hh, phone.callId);
    expect(call?.decided).toMatchObject({ action: 'voicemail', source: 'rules' });
    expect(call?.liveNote).toBe('Could not check the family phrase, so the call went to voicemail.');
    expect(call?.recommendation.reasons.join(' ')).toContain('could not check the family phrase');
    expect(hh.alerts.sent).toHaveLength(1);
  });

  it('a store that throws while the question is asked also ends in voicemail', async () => {
    const hh = await boot();
    const { phone } = await toPurpose(hh);
    const real = hh.store.get;
    let calls = 0;
    // The store works for the code step above and fails when the purpose answer is read.
    (hh.store as { get: () => ReturnType<typeof real> }).get = () => {
      calls += 1;
      if (calls === 1) throw new Error('disk gone');
      return real();
    };
    const xml = await phone.step('purpose', { SpeechResult: MONEY });
    expect(dials(xml)).toBe(0);
    expect(xml).not.toContain('We cannot take your call');
    expect(find(xml, 'Record')).toHaveLength(1);
  });

  it('a call whose session was lost goes to voicemail, as every other route does', async () => {
    await boot();
    const out = await post((h as Harness).server.port, '/voice/phrase?callId=c0000000000000000', { CallSid: 'CAx', SpeechResult: ANSWER });
    expect(find(out.text, 'Record')).toHaveLength(1);
    expect(dials(out.text)).toBe(0);
  });
});

describe('the daily minutes cap still applies', () => {
  it('the new steps use minutes like every other step', async () => {
    const hh = await boot();
    const { phone } = await toPurpose(hh);
    const before = hh.caps.used('minutes', hh.clock.now);
    hh.clock.now += 30_000;
    await phone.step('purpose', { SpeechResult: MONEY });
    hh.clock.now += 30_000;
    await phone.step('phrase', { SpeechResult: ANSWER });
    expect(hh.caps.used('minutes', hh.clock.now)).toBeGreaterThan(before + 0.9);
  });

  it('with the cap already used, a valid code that asks nothing alarming still connects (the code always wins)', async () => {
    const hh = await boot();
    hh.caps.tryConsume('minutes', 1e9, hh.clock.now);
    expect(hh.caps.isHit('minutes', hh.clock.now)).toBe(true);
    const { phone } = await toPurpose(hh);
    expect(dials(await phone.step('purpose', { SpeechResult: CALM }))).toBe(1);
  });
});

describe('nothing secret leaves the flow', () => {
  it('no TwiML, alert, callback URL, log line or stored call holds the answer, the hash or the code', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const hh = await boot();
    const hash = hh.store.get().familyPhrase?.hash ?? '';
    const outs: string[] = [];
    const a = new Phone(hh, CALLER);
    outs.push(await a.ring(), await a.digits(CODE), await a.step('purpose', { SpeechResult: MONEY }), await a.step('phrase', { SpeechResult: 'zqmax' }), await a.step('phrase', { SpeechResult: 'zqrex' }));
    const b = new Phone(hh, CALLER);
    outs.push(await b.ring(), await b.digits(CODE), await b.step('purpose', { SpeechResult: MONEY + ' my code is ' + CODE }), await b.step('phrase', { SpeechResult: ANSWER }));
    const everything = [
      ...outs,
      ...hh.alerts.sent.map((x) => JSON.stringify(x)),
      ...spies.flatMap((s) => s.mock.calls.map((c) => c.map(String).join(' '))),
      JSON.stringify(hh.store.get().calls),
    ];
    for (const text of everything) {
      expect(text).not.toContain(hash);
      expect(text).not.toContain(ANSWER);
      expect(text).not.toContain('zqmax');
      expect(text).not.toContain('zqrex');
      expect(text).not.toContain(CODE);
    }
  });
});
