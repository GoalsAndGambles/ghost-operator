import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { codeInputFromDigits, codeInputFromSpeech } from '../../src/telephony/code-input.js';
import { decoyOnFromEnv, holdKeypressFromEnv, telephonyConfigFromEnv } from '../../src/telephony/config.js';
import { parseInbound, stirFromVerstat } from '../../src/telephony/inbound.js';
import { NAME_OR_CODE_PROMPT, RECORDING_NOTICE } from '../../src/telephony/flow.js';
import { escapeXml, say, speakDigits } from '../../src/telephony/twiml.js';
import {
  BASE, GHOST, OWNER, Phone, find, post, spoken, startHarness, verbs,
  type Harness,
} from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14045550142';

describe('settings from the environment', () => {
  it('HOLD_KEYPRESS is "during" unless it is exactly "before"', () => {
    expect(holdKeypressFromEnv(undefined)).toBe('during');
    expect(holdKeypressFromEnv('')).toBe('during');
    expect(holdKeypressFromEnv('during')).toBe('during');
    expect(holdKeypressFromEnv('before')).toBe('before');
    expect(holdKeypressFromEnv('  BEFORE ')).toBe('before');
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const got = holdKeypressFromEnv(raw);
        expect(got).toBe(raw.trim().toLowerCase() === 'before' ? 'before' : 'during');
      }),
    );
  });

  it('decoy mode is off unless DECOY_MODE is "on"', () => {
    expect(decoyOnFromEnv(undefined)).toBe(false);
    expect(decoyOnFromEnv('yes')).toBe(false);
    expect(decoyOnFromEnv('ON')).toBe(true);
  });

  it('reads the owner number, the Ghost Operator number and a music link only when valid', () => {
    const c = telephonyConfigFromEnv({
      OWNER_PHONE_NUMBER: '(404) 555-0111',
      GHOST_OPERATOR_NUMBER: '+14045550199',
      HOLD_MUSIC_URL: 'http://insecure.example/music.mp3',
      HOLD_KEYPRESS: 'before',
      DECOY_MODE: 'on',
    });
    expect(c.ownerNumber).toBe('+14045550111');
    expect(c.ghostNumber).toBe('+14045550199');
    expect(c.holdMusicUrl).toBeUndefined();
    expect(c.holdKeypress).toBe('before');
    expect(c.decoyOn).toBe(true);
    expect(telephonyConfigFromEnv({ HOLD_MUSIC_URL: 'https://cdn.example/loop.mp3' }).holdMusicUrl).toBe('https://cdn.example/loop.mp3');
    expect(telephonyConfigFromEnv({}).ownerNumber).toBeUndefined();
  });
});

describe('caller ID rating from StirVerstat (Requirements 1.2 and 1.3)', () => {
  it('maps the documented values', () => {
    expect(stirFromVerstat('TN-Validation-Passed-A')).toBe('A');
    expect(stirFromVerstat('TN-Validation-Passed-B')).toBe('B');
    expect(stirFromVerstat('TN-Validation-Passed-C')).toBe('C');
    expect(stirFromVerstat('TN-Validation-Failed-A')).toBe('failed');
    expect(stirFromVerstat('TN-Validation-Failed-C')).toBe('failed');
  });

  it('a missing value, "No-TN-Validation" and unknown text are "not available", never passed or failed', () => {
    expect(stirFromVerstat(undefined)).toBe('not_available');
    expect(stirFromVerstat('')).toBe('not_available');
    expect(stirFromVerstat('No-TN-Validation')).toBe('not_available');
    expect(stirFromVerstat('something new')).toBe('not_available');
  });

  it('property: only a Failed value is "failed", only a Passed value is A, B or C', () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const got = stirFromVerstat(raw);
        if (got === 'failed') expect(raw.trim()).toMatch(/^TN-Validation-Failed-[ABC]$/);
        if (got === 'A' || got === 'B' || got === 'C') expect(raw.trim()).toMatch(/^TN-Validation-Passed-[ABC]$/);
      }),
    );
  });

  it('parseInbound keeps the optional fields optional', () => {
    const bare = parseInbound({ CallSid: 'CA00000000000000000000000000000001', From: '4045550142', To: GHOST });
    expect(bare.ok && bare.call.stir).toBe('not_available');
    expect(bare.ok && bare.call.forwardedFrom).toBeUndefined();
    expect(bare.ok && bare.call.stirVerstat).toBeUndefined();
    expect(bare.ok && bare.call.from).toBe('+14045550142');
    const full = parseInbound({
      CallSid: 'CA00000000000000000000000000000002', From: '+14045550142', To: GHOST,
      ForwardedFrom: OWNER, StirVerstat: 'TN-Validation-Passed-A', CallToken: 'tok',
    });
    expect(full.ok && full.call.stir).toBe('A');
    expect(full.ok && full.call.forwardedFrom).toBe(OWNER);
    expect(parseInbound({ From: CALLER }).ok).toBe(false);
    expect(parseInbound({ CallSid: 'CA00000000000000000000000000000003' }).ok).toBe(false);
  });
});

describe('TwiML builders', () => {
  it('escape markup and never write an em dash or en dash', () => {
    expect(say('a < b & "c"')).toBe('<Say>a &lt; b &amp; &quot;c&quot;</Say>');
    fc.assert(
      fc.property(fc.string(), (t) => {
        const out = escapeXml(t);
        expect(out).not.toMatch(/[\u2014\u2013]/);
        expect(out).not.toMatch(/[<>"']/);
        expect(out.replace(/&(amp|lt|gt|quot|apos);/g, '')).not.toContain('&');
      }),
    );
  });

  it('speaks a number digit by digit', () => {
    expect(speakDigits('+14045550100')).toBe('4, 0, 4, 5, 5, 5, 0, 1, 0, 0');
  });
});

describe('code input from the keypad or speech (Requirement 3.1)', () => {
  it('digits are a counted attempt', () => {
    expect(codeInputFromDigits('4821')).toEqual({ candidates: ['4821'], counts: true });
    expect(codeInputFromDigits('')).toBeNull();
    expect(codeInputFromDigits('12a')).toBeNull();
  });

  it('spoken digits and filler words become a code', () => {
    expect(codeInputFromSpeech('my code is 4 8 2 1')?.candidates[0]).toBe('4821');
    expect(codeInputFromSpeech('Four eight two one.')?.candidates[0]).toBe('4821');
    expect(codeInputFromSpeech('four eight two one')?.counts).toBe(true);
  });

  it('a name is checked but never counted as a wrong try', () => {
    const maria = codeInputFromSpeech('Maria');
    expect(maria?.counts).toBe(false);
    expect(codeInputFromSpeech('This is Dana from the pharmacy')).toBeNull();
    expect(codeInputFromSpeech('John 555 1234')).toBeNull();
    expect(codeInputFromSpeech('')).toBeNull();
    expect(codeInputFromSpeech('Bob')).toBeNull();
  });

  it('a spoken code is tried with the cases speech cannot give', () => {
    expect(codeInputFromSpeech('maple7')?.candidates).toEqual(['maple7', 'MAPLE7', 'Maple7']);
  });
});

describe('POST /voice/incoming: signature (Requirement 1.1)', () => {
  const fields = { CallSid: 'CA00000000000000000000000000000009', From: CALLER, To: GHOST };

  it('refuses a request with no signature, a wrong token or a changed field', async () => {
    h = await startHarness();
    const port = h.server.port;
    expect((await post(port, '/voice/incoming', fields, { signature: null })).status).toBe(403);
    expect((await post(port, '/voice/incoming', fields, { token: 'not-the-token' })).status).toBe(403);
    expect((await post(port, '/voice/incoming', fields, { signature: 'AAAA' })).status).toBe(403);
    // A signature made for other fields does not fit these.
    expect((await post(port, '/voice/incoming', { ...fields, From: '+14045550999' }, { signFields: fields })).status).toBe(403);
    expect((await post(port, '/voice/incoming?x=1', fields, { signature: 'bad' })).status).toBe(403);
    expect(h.store.get().calls).toEqual({});
  });

  it('a signature for another path or query does not work', async () => {
    h = await startHarness();
    const { computeTwilioSignature } = await import('../../src/server/twilio-signature.js');
    const wrongUrl = computeTwilioSignature('voice-test-auth-token', BASE + '/voice/code', fields);
    expect((await post(h.server.port, '/voice/incoming', fields, { signature: wrongUrl })).status).toBe(403);
  });

  it('accepts only POST, and only known routes', async () => {
    h = await startHarness();
    expect((await post(h.server.port, '/voice/incoming', fields, { method: 'GET' })).status).toBe(405);
    expect((await post(h.server.port, '/voice/nothing', fields)).status).toBe(404);
  });

  it('is off (503) without the auth token or public URL, never unchecked', async () => {
    h = await startHarness({ twilioAuthToken: undefined });
    expect((await post(h.server.port, '/voice/incoming', fields)).status).toBe(503);
    await h.close();
    h = await startHarness({ publicBaseUrl: undefined });
    expect((await post(h.server.port, '/voice/incoming', fields)).status).toBe(503);
  });

  it('a signed request answers with TwiML', async () => {
    h = await startHarness();
    const r = await post(h.server.port, '/voice/incoming', fields);
    expect(r.status).toBe(200);
    expect(r.type).toContain('text/xml');
  });
});

describe('POST /voice/incoming: notice and prompt (Requirements 1.4 and 3.1)', () => {
  it('says the recording notice first, then asks for a name or code with a keypad and speech gather', async () => {
    h = await startHarness();
    const xml = await new Phone(h, CALLER).ring();
    const v = verbs(xml);
    expect(v[0]).toBe('Say');
    expect(spoken(xml)[0]).toBe(RECORDING_NOTICE);
    expect(spoken(xml)[0]).toBe('This call is screened by an automated assistant and may be recorded.');
    const gather = find(xml, 'Gather')[0];
    expect(gather?.attrs['input']).toBe('dtmf speech');
    expect(gather?.children[0]?.text).toBe(NAME_OR_CODE_PROMPT);
    expect(NAME_OR_CODE_PROMPT).toBe('Thanks for calling. May I have your name, or your access code?');
    expect(v.indexOf('Say')).toBeLessThan(v.indexOf('Gather'));
    // Silence falls through to a redirect that the code step reads as no answer.
    expect(v[v.length - 1]).toBe('Redirect');
  });

  it('every kind of caller hears the notice before anything else', async () => {
    h = await startHarness({ allow: ['+14045550150'], block: ['+14045550151'], codes: [{ name: 'Mom', value: '4821' }] });
    for (const from of ['+14045550150', '+14045550151', '+14045550152']) {
      const xml = await new Phone(h, from).ring();
      expect(verbs(xml)[0]).toBe('Say');
      expect(spoken(xml)[0]).toBe(RECORDING_NOTICE);
    }
  });

  it('a bad request (no CallSid) gets a spoken goodbye, not a crash', async () => {
    h = await startHarness();
    const r = await post(h.server.port, '/voice/incoming', { From: CALLER });
    expect(r.status).toBe(200);
    expect(verbs(r.text)).toEqual(['Say', 'Hangup']);
  });
});

describe('POST /voice/incoming: what is recorded, with and without StirVerstat and ForwardedFrom (Requirements 1.2, 1.3)', () => {
  const cases: readonly { name: string; extra: Record<string, string>; stir: string; fwd?: string; verstat?: string }[] = [
    { name: 'both present, passed A', extra: { StirVerstat: 'TN-Validation-Passed-A', ForwardedFrom: OWNER }, stir: 'A', fwd: OWNER, verstat: 'TN-Validation-Passed-A' },
    { name: 'failed validation', extra: { StirVerstat: 'TN-Validation-Failed-A', ForwardedFrom: OWNER }, stir: 'failed', fwd: OWNER, verstat: 'TN-Validation-Failed-A' },
    { name: 'StirVerstat missing', extra: { ForwardedFrom: OWNER }, stir: 'not_available', fwd: OWNER },
    { name: 'ForwardedFrom missing', extra: { StirVerstat: 'TN-Validation-Passed-B' }, stir: 'B', verstat: 'TN-Validation-Passed-B' },
    { name: 'both missing', extra: {}, stir: 'not_available' },
    { name: 'No-TN-Validation', extra: { StirVerstat: 'No-TN-Validation' }, stir: 'not_available', verstat: 'No-TN-Validation' },
  ];

  for (const c of cases) {
    it(c.name + ': the call works and the facts are recorded as sent', async () => {
      h = await startHarness({ allow: [CALLER] });
      const phone = new Phone(h, CALLER, c.extra);
      const xml = await phone.ring();
      expect(find(xml, 'Dial')).toHaveLength(1);
      const rec = h.store.get().calls[phone.callId];
      expect(rec?.signals.stir).toBe(c.stir);
      expect(rec?.telephony?.forwardedFrom).toBe(c.fwd);
      expect(rec?.telephony?.stirVerstat).toBe(c.verstat);
      expect(rec?.telephony?.to).toBe(GHOST);
      expect(rec?.receivedAt).toBe(h.clock.now);
    });
  }

  it('an unscreened caller with no StirVerstat still gets the code prompt', async () => {
    h = await startHarness();
    const xml = await new Phone(h, CALLER).ring();
    expect(find(xml, 'Gather')).toHaveLength(1);
  });
});

describe('allow list, block list (Requirements 5.1 and 5.2)', () => {
  it('an allow-listed number connects at once without a question', async () => {
    h = await startHarness({ allow: [CALLER] });
    const phone = new Phone(h, CALLER);
    const xml = await phone.ring();
    expect(find(xml, 'Gather')).toHaveLength(0);
    const dial = find(xml, 'Dial')[0];
    expect(dial?.attrs['callerId']).toBe(GHOST);
    expect(dial?.children[0]?.name).toBe('Number');
    expect(dial?.children[0]?.text).toBe(OWNER);
    expect(dial?.children[0]?.attrs['url']).toContain('/voice/owner-whisper?callId=' + phone.callId);
    expect(dial?.attrs['action']).toContain('/voice/dial-done?callId=' + phone.callId);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.decided).toMatchObject({ action: 'connect', source: 'rules' });
    expect(rec?.recommendation.action).toBe('connect');
  });

  it('a block-listed number gets a polite goodbye and the call is logged', async () => {
    h = await startHarness({ block: [CALLER] });
    const phone = new Phone(h, CALLER);
    const xml = await phone.ring();
    expect(verbs(xml)).toEqual(['Say', 'Say', 'Hangup']);
    expect(spoken(xml)[1]).toBe('We cannot take your call. Goodbye.');
    // The goodbye has no call id in it, so find the record by number.
    const logged = Object.values(h.store.get().calls);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.signals.from).toBe(CALLER);
    expect(logged[0]?.decided).toMatchObject({ action: 'block', source: 'rules' });
  });

  it('without the owner number set, Connect falls back to voicemail instead of dropping the call', async () => {
    h = await startHarness({ allow: [CALLER], telephony: {} });
    const xml = await new Phone(h, CALLER).ring();
    expect(find(xml, 'Dial')).toHaveLength(0);
    expect(find(xml, 'Record')).toHaveLength(1);
  });
});

describe('access code fast lane (Requirements 3.1 to 3.5)', () => {
  const codes = [{ name: 'Mom', value: '4821' }];

  it('a valid code typed on the keypad connects, logs the code name, and never stores the value', async () => {
    h = await startHarness({ codes });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const xml = await phone.digits('4821');
    expect(find(xml, 'Dial')).toHaveLength(1);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.signals.accessCode).toEqual({ valid: true, name: 'Mom' });
    expect(rec?.decided).toMatchObject({ action: 'connect', source: 'rules' });
    expect(JSON.stringify(rec)).not.toContain('4821');
    expect(xml).not.toContain('4821');
  });

  it('a valid code said aloud connects', async () => {
    h = await startHarness({ codes });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const xml = await phone.speech('my code is four eight two one');
    expect(find(xml, 'Dial')).toHaveLength(1);
  });

  it('a wrong code asks again, and the code value is never spoken or recorded', async () => {
    h = await startHarness({ codes });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const xml = await phone.digits('1111');
    expect(find(xml, 'Gather')).toHaveLength(1);
    expect(spoken(xml)[0]).toContain('That code did not work');
    expect(xml).not.toContain('1111');
  });

  it('after 3 wrong codes on one call, even the right code is not accepted (3.3)', async () => {
    h = await startHarness({ codes });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    await phone.digits('1111');
    await phone.digits('2222');
    const third = await phone.digits('3333');
    expect(spoken(third)[0]).toContain('cannot take any more codes');
    const after = await phone.digits('4821').catch(() => '');
    expect(after).not.toContain('<Dial');
    expect(h.store.get().calls[phone.callId]?.decided).toBeUndefined();
  });

  it('property: once a call has had 3 wrong codes, no input connects it (3.3)', async () => {
    h = await startHarness({ codes });
    const harness = h;
    let n = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(fc.stringMatching(/^[0-9]{4,6}$/).filter((s) => s !== '4821'), { minLength: 3, maxLength: 3 }), fc.constantFrom('4821', 'four eight two one'), async (wrong, right) => {
        // A new number each time so the number lock of 3.4 never explains the result.
        n += 1;
        const phone = new Phone(harness, '+1404556' + String(1000 + n));
        await phone.ring();
        for (const w of wrong) await phone.digits(w);
        const out = right.includes(' ') ? await phone.speech(right) : await phone.digits(right);
        expect(out).not.toContain('<Dial');
      }),
      { numRuns: 15 },
    );
  });

  it('3 calls with wrong codes in 24 hours lock that number out of codes (3.4)', async () => {
    h = await startHarness({ codes });
    for (let i = 0; i < 3; i += 1) {
      const p = new Phone(h, CALLER);
      await p.ring();
      await p.digits('9' + String(i).repeat(3));
    }
    const p4 = new Phone(h, CALLER);
    await p4.ring();
    const xml = await p4.digits('4821');
    expect(xml).not.toContain('<Dial');
    // A different number is not affected.
    const other = new Phone(h, '+14045550177');
    await other.ring();
    expect(await other.digits('4821')).toContain('<Dial');
    // After 24 hours the lock is over.
    h.clock.now += 25 * 60 * 60 * 1000;
    const later = new Phone(h, CALLER);
    await later.ring();
    expect(await later.digits('4821')).toContain('<Dial');
  });

  it('saying a name is not a wrong code try, even many times', async () => {
    h = await startHarness({ codes });
    for (let i = 0; i < 5; i += 1) {
      const p = new Phone(h, CALLER);
      await p.ring();
      await p.speech('Maria');
    }
    const p = new Phone(h, CALLER);
    await p.ring();
    expect(await p.digits('4821')).toContain('<Dial');
  });

  it('a revoked or expired code does not connect', async () => {
    h = await startHarness({ codes });
    const state = h.store.get();
    const id = state.codes[0]?.id ?? '';
    const { revokeAccessCode } = await import('../../src/owner/lists.js');
    const r = revokeAccessCode(state, id, h.clock.now - 1);
    if (r.ok) h.store.set(r.state);
    const p = new Phone(h, CALLER);
    await p.ring();
    expect(await p.digits('4821')).not.toContain('<Dial');
  });
});

describe('lost sessions are never dropped', () => {
  it('a webhook for an unknown call id offers a voicemail', async () => {
    h = await startHarness();
    const r = await post(h.server.port, '/voice/code?callId=c0000000000000000', { CallSid: 'CA1', Digits: '1' });
    expect(find(r.text, 'Record')).toHaveLength(1);
  });
});
