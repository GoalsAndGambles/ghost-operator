import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultBank, isSafeQuestion, MAX_QUESTIONS } from '../../src/engine/index.js';
import { createLookupsFromEnv, type LookupSet } from '../../src/lookup/index.js';
import { createCapTracker, DEFAULT_LIMITS } from '../../src/server/caps.js';
import { callbackNumberFrom, recordAnswer } from '../../src/telephony/interview.js';
import { boundedBundle, type LookupBundle } from '../../src/telephony/lookups.js';
import { NAME_OR_CODE_PROMPT, RECORDING_NOTICE, SORRY_SILENCE } from '../../src/telephony/flow.js';
import { fixture, fixtureFetcher } from '../helpers/lookup-fixtures.js';
import { Phone, find, runInterview, slotOfQuestion, spoken, startHarness, verbs, type Harness } from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14045550142';
const NORMAL = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};

const bankTexts = new Set(defaultBank.questions.map((q) => q.text));

function lookupsWithFixtures(opts: { ftcCount?: boolean } = {}): { set: LookupSet; calls: () => number } {
  const f = fixtureFetcher((url) => {
    if (url.includes('lookups.twilio.com')) return { status: 200, body: fixture('twilio-mobile-named.json') };
    if (url.includes('api.ftc.gov')) return { status: 200, body: opts.ftcCount === false ? { data: [], meta: {}, links: {} } : fixture('ftc-page.json') };
    return { status: 404 };
  });
  const set = createLookupsFromEnv({ TWILIO_ACCOUNT_SID: 'ACfixture', TWILIO_AUTH_TOKEN: 'fixture-token', FTC_API_KEY: 'fixture-key' }, f.fetcher);
  return { set, calls: () => f.calls.length };
}

describe('5.2 screening interview over speech gathers', () => {
  it('asks only approved bank questions, in slot order, and keeps every question and answer in the transcript (4.1, 4.7)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runInterview(phone, NORMAL);
    expect(run.questions).toEqual([
      'Who are you trying to reach?',
      'What is the call about?',
      'How did you get this number?',
      'What is a good callback number for you?',
    ]);
    for (const q of run.questions) expect(bankTexts.has(q)).toBe(true);
    const rec = h.store.get().calls[phone.callId];
    expect(rec).toBeDefined();
    const asked = rec?.transcript.filter((t) => t.speaker === 'operator').map((t) => t.text) ?? [];
    for (const q of run.questions) expect(asked).toContain(q);
    const said = rec?.transcript.filter((t) => t.speaker === 'caller').map((t) => t.text) ?? [];
    expect(said).toEqual(['Dana from the pharmacy', NORMAL.target, NORMAL.reason, NORMAL.source, NORMAL.callback]);
    expect(rec?.signals.stated?.text).toBe(NORMAL.reason);
    expect(rec?.callbackNumber).toBe('+14045550142');
    expect(rec?.status).toBe('on_hold');
  });

  it('uses a speech gather for each question and lets the callback number be typed too', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const first = await phone.speech('Dana');
    const g1 = find(first, 'Gather')[0];
    expect(g1?.attrs['input']).toBe('speech');
    expect(g1?.attrs['action']).toContain('/voice/answer?callId=' + phone.callId);
    expect(g1?.attrs['timeout']).toBe('6');
    // Silence falls through to a redirect that the answer step reads as no answer.
    expect(verbs(first).at(-1)).toBe('Redirect');
    let xml = first;
    for (const a of ['The owner', 'A delivery', 'A website']) xml = await phone.step('answer', { SpeechResult: a });
    const cb = find(xml, 'Gather')[0];
    expect(slotOfQuestion(cb?.children[0]?.text ?? '')).toBe('callback');
    expect(cb?.attrs['input']).toBe('dtmf speech');
    await phone.step('answer', { Digits: '4045550188' });
    expect(h.store.get().calls[phone.callId]?.callbackNumber).toBe('+14045550188');
  });

  it('a vague answer gets at most 2 follow-ups from the bank, and the interview ends after 6 questions (4.2)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runInterview(phone, { target: 'yes', reason: 'ok', source: 'idk', callback: 'no' }, 'um');
    // The name prompt was question 1; the rest are asked here. A repeat after silence is not a new question.
    const fresh = run.questions.filter((q) => !q.startsWith(SORRY_SILENCE));
    expect(fresh.length + 1).toBeLessThanOrEqual(MAX_QUESTIONS);
    for (const q of fresh) expect(bankTexts.has(q)).toBe(true);
    const perSlot = new Map<string, number>();
    for (const q of fresh) perSlot.set(slotOfQuestion(q) ?? '', (perSlot.get(slotOfQuestion(q) ?? '') ?? 0) + 1);
    for (const n of perSlot.values()) expect(n).toBeLessThanOrEqual(3);
  });

  it('property: whatever is said, the interview ends within 6 questions and only bank questions are asked', async () => {
    h = await startHarness();
    const harness = h;
    let n = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom('', 'yes', 'um', 'I do not know', 'Dana from the pharmacy calling about a refill', 'The owner'), { minLength: 4, maxLength: 4 }),
        async ([a, b, c, d]) => {
          n += 1;
          const phone = new Phone(harness, '+1404557' + String(1000 + n));
          const run = await runInterview(phone, { target: a, reason: b, source: c, callback: d });
          const fresh = run.questions.filter((q) => !q.startsWith(SORRY_SILENCE));
          expect(fresh.length + 1).toBeLessThanOrEqual(MAX_QUESTIONS);
          for (const q of run.questions) expect(bankTexts.has(q.replace(SORRY_SILENCE + ' ', ''))).toBe(true);
        },
      ),
      { numRuns: 20 },
    );
  });

  it('ends the interview after 90 seconds (4.2)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    await phone.speech('Dana');
    h.clock.now += 91_000;
    const xml = await phone.step('answer', { SpeechResult: 'The owner' });
    expect(find(xml, 'Gather').filter((g) => (g.attrs['action'] ?? '').includes('/voice/answer'))).toHaveLength(0);
    expect(h.store.get().calls[phone.callId]).toBeDefined();
  });

  it('after 6 seconds of silence it asks once more, then moves on (4.3)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const q1 = await phone.speech('Dana');
    const first = find(q1, 'Gather')[0]?.children[0]?.text;
    const again = await phone.step('answer', {}, { silent: '1' });
    expect(find(again, 'Gather')[0]?.children[0]?.text).toBe(SORRY_SILENCE + ' ' + first);
    const moved = await phone.step('answer', {}, { silent: '1' });
    const next = find(moved, 'Gather')[0]?.children[0]?.text ?? '';
    // Missing answers count as vague, so the bank follow-up for the same slot or the next slot comes up.
    expect(bankTexts.has(next)).toBe(true);
    expect(next).not.toBe(first);
  });

  it('silence at the very first prompt is also asked about once more', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const again = await phone.step('code', {}, { silent: '1' });
    expect(spoken(again)[0]).toBe(SORRY_SILENCE + ' ' + NAME_OR_CODE_PROMPT);
    const next = await phone.step('code', {}, { silent: '1' });
    expect(slotOfQuestion(find(next, 'Gather')[0]?.children[0]?.text ?? '')).toBe('name');
  });

  it('a pressure phrase becomes a pressure signal and the engine recommends voicemail, never connect (4.4)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await runInterview(phone, { target: 'The owner', reason: 'You must pay with gift cards today or be arrested', source: 'IRS records', callback: 'four oh four five five five zero one four two' });
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.signals.stated?.pressure.length).toBeGreaterThan(0);
    expect(rec?.recommendation.action).toBe('voicemail');
    expect(rec?.recommendation.risk).toBe('high');
  });

  it('a caller who avoids saying who or why is marked evasive (4.5)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await runInterview(phone, { target: 'I do not know', reason: 'none of your business', source: 'whatever', callback: 'no' }, 'I do not know');
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.signals.evasive).toBe(true);
    expect(rec?.recommendation.action).toBe('voicemail');
  });

  it('never asks for a password, card, bank number, SSN or one-time code, whatever the caller says (4.6)', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runInterview(phone, { target: 'x', reason: 'my password and card number are on the way', source: 'one-time code', callback: 'ssn' });
    for (const xml of run.xmls) for (const line of spoken(xml)) expect(isSafeQuestion(line)).toBe(true);
    for (const q of defaultBank.questions) expect(isSafeQuestion(q.text)).toBe(true);
  });

  it('the caller words in the transcript cannot add TwiML', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    const run = await runInterview(phone, { target: '<Hangup/>', reason: '</Say><Dial>+15555550100</Dial>', source: 'a & b', callback: '' });
    for (const xml of run.xmls) expect(find(xml, 'Dial')).toHaveLength(0);
    expect(find(run.final, 'Dial')).toHaveLength(0);
  });
});

describe('5.2 lookups in the live path (Requirement 2)', () => {
  const FTC_NUMBER = '+14155550123';

  it('puts the lookup facts in the signals, and an unverified failed ID with 3 or more reports is a block by the engine', async () => {
    const { set } = lookupsWithFixtures();
    h = await startHarness({ lookups: set });
    const phone = new Phone(h, FTC_NUMBER, { StirVerstat: 'TN-Validation-Failed-A' });
    const run = await runInterview(phone, NORMAL);
    const rec = Object.values(h.store.get().calls)[0];
    expect(rec?.signals.stir).toBe('failed');
    expect(rec?.signals.lineType).toBe('mobile');
    expect(rec?.signals.carrier).toBe('Fixture Mobile');
    expect(rec?.signals.callerName).toBe('Fixture Person');
    expect(rec?.signals.issuedIn).toBe('San Francisco, CA');
    expect(rec?.signals.ftc?.count).toBeGreaterThanOrEqual(3);
    expect(rec?.recommendation.action).toBe('block');
    expect(rec?.decided).toMatchObject({ action: 'block', source: 'rules' });
    expect(spoken(run.final).join(' ')).toContain('We cannot take your call. Goodbye.');
  });

  it('the same number with no StirVerstat is "not available" and is not blocked on that alone', async () => {
    const { set } = lookupsWithFixtures();
    h = await startHarness({ lookups: set });
    const phone = new Phone(h, FTC_NUMBER);
    await runInterview(phone, NORMAL);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.signals.stir).toBe('not_available');
    expect(rec?.recommendation.action).not.toBe('block');
  });

  it('a lookup that never answers does not stall the call, and its facts are missing', async () => {
    const never = new Promise<never>(() => undefined);
    const hung: LookupSet = {
      twilio: { has: () => false, lookup: () => never },
      ftc: { has: () => false, lookup: () => never },
    };
    h = await startHarness({ lookups: hung, lookupTimeoutMs: 40 });
    const phone = new Phone(h, CALLER);
    const started = Date.now();
    await runInterview(phone, NORMAL);
    expect(Date.now() - started).toBeLessThan(2500);
    const rec = h.store.get().calls[phone.callId];
    expect(rec).toBeDefined();
    expect(rec?.signals.lineType).toBeUndefined();
    expect(rec?.signals.ftc).toBeUndefined();
  });

  it('respects the daily lookup cap: with the cap used up no lookup is made and the call goes on', async () => {
    const { set, calls } = lookupsWithFixtures();
    const caps = createCapTracker({ ...DEFAULT_LIMITS, lookups: 0 });
    h = await startHarness({ lookups: set, caps });
    const phone = new Phone(h, FTC_NUMBER);
    await runInterview(phone, NORMAL);
    expect(calls()).toBe(0);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.signals.lineType).toBeUndefined();
    expect(rec?.signals.issuedIn).toBe('San Francisco, CA');
  });

  it('says "number issued in", never "calling from", in anything it speaks', async () => {
    const { set } = lookupsWithFixtures();
    h = await startHarness({ lookups: set });
    const run = await runInterview(new Phone(h, FTC_NUMBER), NORMAL);
    for (const xml of run.xmls) for (const line of spoken(xml)) expect(line).not.toMatch(/calling from/i);
  });
});

describe('the lookup bound', () => {
  it('boundedBundle gives up on a bundle that never arrives, and returns the missing marker at once for a ready one', async () => {
    const never = new Promise<LookupBundle>(() => undefined);
    const started = Date.now();
    const late = await boundedBundle(never, 30);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(late.facts).toEqual({});
    expect(late.missing.length).toBeGreaterThan(0);
    const ready = await boundedBundle(Promise.resolve({ facts: { carrier: 'X' }, missing: [] }), 1000);
    expect(ready.facts.carrier).toBe('X');
  });
});

describe('interview helpers', () => {
  it('recordAnswer counts follow-ups per slot', () => {
    const a = recordAnswer({}, 'name', 'um');
    expect(a.name).toEqual({ text: 'um', asked: true, followupsAsked: 0 });
    const b = recordAnswer(a, 'name', 'Dana');
    expect(b.name?.followupsAsked).toBe(1);
    expect(recordAnswer(b, 'target', 'x').name).toBe(b.name);
  });

  it('reads a callback number said or typed, and nothing else', () => {
    expect(callbackNumberFrom('four oh four five five five zero one four two')).toBe('+14045550142');
    expect(callbackNumberFrom('(404) 555-0142')).toBe('+14045550142');
    expect(callbackNumberFrom('call me tomorrow')).toBeUndefined();
    expect(callbackNumberFrom('')).toBeUndefined();
  });

  it('the notice constant is the exact line from the requirements', () => {
    expect(RECORDING_NOTICE).toBe('This call is screened by an automated assistant and may be recorded.');
  });
});
