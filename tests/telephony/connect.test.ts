import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildReviewCard } from '../../src/owner/card.js';
import { createTwilioRest, RestError, type RestFetcher } from '../../src/telephony/rest.js';
import { whisperText } from '../../src/telephony/whisper.js';
import type { Signals } from '../../src/engine/index.js';
import {
  ACCOUNT_SID, GHOST, OWNER, TOKEN, Phone, find, ownerDecide, post, runInterview, spoken, startHarness, verbs,
  type Harness, type HarnessOptions,
} from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14155550142';
const NORMAL = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};

async function held(opts: HarnessOptions = {}) {
  h = await startHarness(opts);
  const phone = new Phone(h, CALLER);
  await runInterview(phone, NORMAL);
  return phone;
}
const restUrls = (): string[] => (h?.restCalls ?? []).map((c) => c.url);

describe('5.4 Connect from the review card (Requirement 6.3)', () => {
  it('calls the owner from the Ghost Operator number with a whisper URL, and leaves the caller on hold', async () => {
    const phone = await held();
    const r = await ownerDecide(h as Harness, phone.callId, 'connect');
    expect(r.status).toBe(200);
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    const call = h?.restCalls[0];
    expect(call?.url).toBe('https://api.twilio.com/2010-04-01/Accounts/' + ACCOUNT_SID + '/Calls.json');
    expect(call?.form['To']).toBe(OWNER);
    expect(call?.form['From']).toBe(GHOST);
    expect(call?.form['Url']).toContain('/voice/owner-whisper?callId=' + phone.callId + '&mode=queue');
    expect(call?.form['StatusCallback']).toContain('/voice/owner-status?callId=' + phone.callId);
    expect(call?.headers['authorization']).toBe('Basic ' + Buffer.from(ACCOUNT_SID + ':' + TOKEN).toString('base64'));
    // The caller keeps hearing the hold loop while the owner's phone rings.
    const wait = await phone.step('hold-wait');
    expect(find(wait, 'Redirect')).toHaveLength(1);
    expect(find(wait, 'Leave')).toHaveLength(0);
    expect(h?.store.get().calls[phone.callId]?.decided).toMatchObject({ action: 'connect', source: 'owner' });
  });

  it('the whisper is one sentence of facts, then the owner presses 1 and the waiting caller is bridged from the queue', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    const w = await post((h as Harness).server.port, '/voice/owner-whisper?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001' });
    const line = spoken(w.text)[0] ?? '';
    expect(line).toContain('Press 1 to take the call.');
    expect(line).toContain('number issued in San Francisco, CA');
    expect(line).toContain('said I am calling from the dentist office');
    expect(line).not.toMatch(/\u2014|number calling from/);
    const g = find(w.text, 'Gather')[0];
    expect(g?.attrs['numDigits']).toBe('1');
    expect(g?.attrs['action']).toContain('/voice/owner-accept?callId=' + phone.callId + '&mode=queue');
    // No key means hang up (and the status callback sends the caller to voicemail).
    expect(verbs(w.text).slice(-2)).toEqual(['Say', 'Hangup']);

    const accept = await post((h as Harness).server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001', Digits: '1' });
    const dial = find(accept.text, 'Dial')[0];
    expect(dial?.children[0]?.name).toBe('Queue');
    expect(dial?.children[0]?.text).toBe(phone.callId);
    // The queue name matches the Enqueue the caller is in.
    expect(find(await phone.step('after-queue', { QueueResult: 'bridged' }), 'Hangup')).toHaveLength(1);
  });

  it('a bridge in progress never pulls the caller out of the queue', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await post((h as Harness).server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001', Digits: '1' });
    expect(find(await phone.step('hold-wait'), 'Leave')).toHaveLength(0);
  });

  it('if the owner presses another key, or does not answer, the caller goes to voicemail and the card says so', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    const declined = await post((h as Harness).server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001', Digits: '2' });
    expect(verbs(declined.text)).toEqual(['Say', 'Hangup']);
    await post((h as Harness).server.port, '/voice/owner-status?callId=' + phone.callId, { CallSid: 'CAowner0001', CallStatus: 'completed' });
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(2));
    expect(restUrls()[1]).toContain('/Calls/' + phone.callSid + '.json');
    expect(h?.restCalls[1]?.form['Url']).toContain('/voice/route?callId=' + phone.callId);
    const route = await phone.step('route');
    expect(find(route, 'Record')).toHaveLength(1);
    const rec = h?.store.get().calls[phone.callId];
    expect(rec?.liveNote).toContain('did not press 1');
    expect(buildReviewCard(rec as NonNullable<typeof rec>, (h as Harness).clock.now).outcome).toContain('did not press 1');
  });

  it('no answer from the owner (no-answer, busy, failed) also sends the caller to voicemail', async () => {
    for (const status of ['no-answer', 'busy', 'failed', 'canceled']) {
      const phone = await held();
      await ownerDecide(h as Harness, phone.callId, 'connect');
      await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
      await post((h as Harness).server.port, '/voice/owner-status?callId=' + phone.callId, { CallSid: 'CAowner0001', CallStatus: status });
      await vi.waitFor(() => expect(h?.restCalls).toHaveLength(2));
      expect(h?.store.get().calls[phone.callId]?.liveNote).toContain(status);
      await (h as Harness).close();
      h = undefined;
    }
  });

  it('after a bridge, the owner call ending does not move the caller', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await post((h as Harness).server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001', Digits: '1' });
    await post((h as Harness).server.port, '/voice/owner-status?callId=' + phone.callId, { CallSid: 'CAowner0001', CallStatus: 'completed' });
    await new Promise((r) => setTimeout(r, 30));
    expect(h?.restCalls).toHaveLength(1);
    expect(h?.store.get().calls[phone.callId]?.liveNote).toBeUndefined();
  });

  it('when Twilio cannot place the call the caller goes to voicemail and the owner is told on the card', async () => {
    const phone = await held();
    (h as Harness).restFail.value = true;
    await ownerDecide(h as Harness, phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.store.get().calls[phone.callId]?.liveNote).toBeDefined());
    expect(h?.store.get().calls[phone.callId]?.liveNote).toContain('could not reach your phone');
    // The redirect failed too, so the hold loop is what moves the caller (within one loop).
    expect(find(await phone.step('hold-wait'), 'Leave')).toHaveLength(1);
    expect(find(await phone.step('after-queue', { QueueResult: 'leave' }), 'Record')).toHaveLength(1);
  });

  it('with no Twilio keys, Connect still never drops the caller', async () => {
    const phone = await held({ noRest: true });
    await ownerDecide(h as Harness, phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.store.get().calls[phone.callId]?.liveNote).toBeDefined());
    expect(find(await phone.step('hold-wait'), 'Leave')).toHaveLength(1);
    expect(find(await phone.step('after-queue', { QueueResult: 'leave' }), 'Record')).toHaveLength(1);
  });

  it('with no owner phone number set, Connect sends the caller to voicemail', async () => {
    const phone = await held({ telephony: {} });
    await ownerDecide(h as Harness, phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.store.get().calls[phone.callId]?.liveNote).toContain('not set up'));
    expect(h?.restCalls.filter((c) => c.url.endsWith('/Calls.json'))).toHaveLength(0);
  });
});

describe('5.4 Voicemail, Block and Callback from the review card (Requirements 6.4, 7.1, 7.2)', () => {
  it('Voicemail moves the caller by REST at once, to a 2 minute recording', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'voicemail');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    expect(restUrls()[0]).toBe('https://api.twilio.com/2010-04-01/Accounts/' + ACCOUNT_SID + '/Calls/' + phone.callSid + '.json');
    expect(h?.restCalls[0]?.form['Url']).toContain('/voice/route?callId=' + phone.callId);
    const route = await phone.step('route');
    const rec = find(route, 'Record')[0];
    expect(rec?.attrs['maxLength']).toBe('120');
    expect(rec?.attrs['action']).toContain('/voice/voicemail-done?callId=' + phone.callId);
    expect(h?.restCalls.filter((c) => c.url.endsWith('/Calls.json'))).toHaveLength(0);
  });

  it('Block says goodbye politely', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'block');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    const route = await phone.step('route');
    expect(verbs(route)).toEqual(['Say', 'Hangup']);
    expect(spoken(route)[0]).toBe('We cannot take your call. Goodbye.');
  });

  it('without REST, the hold loop moves the caller on its next pass (at most 10 seconds)', async () => {
    const phone = await held({ noRest: true });
    await ownerDecide(h as Harness, phone.callId, 'voicemail');
    await vi.waitFor(() => expect(h?.store.get().calls[phone.callId]?.status).toBe('decided'));
    expect(find(await phone.step('hold-wait'), 'Leave')).toHaveLength(1);
    expect(find(await phone.step('after-queue', { QueueResult: 'leave' }), 'Record')).toHaveLength(1);
  });

  it('Callback reads the number back digit by digit and a press of 1 confirms it', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'callback');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    const route = await phone.step('route');
    const g = find(route, 'Gather')[0];
    expect(g?.attrs['input']).toBe('dtmf');
    expect(g?.children[0]?.text).toContain('4, 0, 4, 5, 5, 5, 0, 1, 4, 2');
    expect(g?.attrs['action']).toContain('/voice/callback-confirm?callId=' + phone.callId);
    const done = await phone.step('callback-confirm', { Digits: '1' });
    expect(verbs(done)).toEqual(['Say', 'Hangup']);
    const state = h?.store.get();
    expect(state?.callbacks).toHaveLength(1);
    expect(state?.callbacks[0]?.number).toBe('+14045550142');
    expect(state?.calls[phone.callId]?.callbackNumber).toBe('+14045550142');
  });

  it('a corrected callback number is read back once more, then saved on the call and the list', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'callback');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await phone.step('route');
    const again = await phone.step('callback-confirm', { Digits: '4045550188' });
    expect(find(again, 'Gather')[0]?.children[0]?.text).toContain('4, 0, 4, 5, 5, 5, 0, 1, 8, 8');
    await phone.step('callback-confirm', { Digits: '1' });
    expect(h?.store.get().callbacks[0]?.number).toBe('+14045550188');
    expect(h?.store.get().calls[phone.callId]?.callbackNumber).toBe('+14045550188');
  });

  it('a second correction is not taken, the first one stays', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'callback');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await phone.step('route');
    await phone.step('callback-confirm', { Digits: '4045550188' });
    await phone.step('callback-confirm', { Digits: '4045550199' });
    expect(h?.store.get().callbacks[0]?.number).toBe('+14045550188');
  });

  it('silence keeps the number that was read back', async () => {
    const phone = await held();
    await ownerDecide(h as Harness, phone.callId, 'callback');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await phone.step('route');
    await phone.step('callback-confirm', {}, { silent: '1' });
    expect(h?.store.get().calls[phone.callId]?.callbackNumber).toBe('+14045550142');
    expect(h?.store.get().callbacks[0]?.number).toBe('+14045550142');
  });

  it('a caller who already pressed 1 is not moved again by the owner', async () => {
    const phone = await held();
    await phone.step('hold-key', { Digits: '1' });
    await ownerDecide(h as Harness, phone.callId, 'block');
    await new Promise((r) => setTimeout(r, 30));
    expect(h?.restCalls).toHaveLength(0);
  });

  it('the first decision wins: a second tap is refused and moves nothing', async () => {
    const phone = await held();
    expect((await ownerDecide(h as Harness, phone.callId, 'voicemail')).status).toBe(200);
    expect((await ownerDecide(h as Harness, phone.callId, 'block')).status).toBe(409);
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(h?.restCalls).toHaveLength(1);
  });
});

describe('5.4 voicemail recording (Requirement 7.1) and goodbye', () => {
  it('keeps the recording link and length on the call and shows it on the card', async () => {
    const phone = await held();
    await phone.step('hold-key', { Digits: '1' });
    const out = await phone.step('voicemail-done', {
      RecordingUrl: 'https://api.twilio.com/2010-04-01/Accounts/' + ACCOUNT_SID + '/Recordings/RE0001',
      RecordingDuration: '23',
    });
    expect(verbs(out)).toEqual(['Say', 'Hangup']);
    const rec = h?.store.get().calls[phone.callId];
    expect(rec?.voicemail?.durationSec).toBe(23);
    expect(buildReviewCard(rec as NonNullable<typeof rec>, (h as Harness).clock.now).outcome).toContain('voicemail of 23 seconds');
  });

  it('refuses a recording link that is not on twilio.com', async () => {
    const phone = await held();
    await phone.step('voicemail-done', { RecordingUrl: 'https://evil.example/x', RecordingDuration: '5' });
    await phone.step('voicemail-done', { RecordingUrl: 'http://api.twilio.com/x', RecordingDuration: '5' });
    expect(h?.store.get().calls[phone.callId]?.voicemail).toBeUndefined();
  });

  it('does not open or fetch a recording link', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const phone = await held();
    await phone.step('voicemail-done', { RecordingUrl: 'https://api.twilio.com/x/Recordings/RE1', RecordingDuration: '5' });
    expect(spy.mock.calls.filter((c) => String(c[0]).includes('twilio.com'))).toHaveLength(0);
    spy.mockRestore();
  });
});

describe('5.4 direct connect (allow list and access code)', () => {
  it('whispers the allow-list reason, and a declined or unanswered call goes to voicemail with a note', async () => {
    h = await startHarness({ allow: [CALLER] });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const w = await post(h.server.port, '/voice/owner-whisper?callId=' + phone.callId + '&mode=direct', { CallSid: 'CAowner0002' });
    expect(spoken(w.text)[0]).toContain('on your allow list');
    const accept = await post(h.server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=direct', { CallSid: 'CAowner0002', Digits: '1' });
    expect(verbs(accept.text)).toEqual([]);
    const done = await phone.step('dial-done', { DialCallStatus: 'completed' });
    expect(verbs(done)).toEqual(['Hangup']);

    const second = new Phone(h, CALLER);
    await second.ring();
    const missed = await second.step('dial-done', { DialCallStatus: 'no-answer' });
    expect(find(missed, 'Record')).toHaveLength(1);
    expect(h.store.get().calls[second.callId]?.liveNote).toContain('did not take the call');
  });

  it('a call the owner hung up on while the whisper played is treated as not taken, even if Twilio says completed', async () => {
    h = await startHarness({ allow: [CALLER] });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const out = await phone.step('dial-done', { DialCallStatus: 'completed' });
    expect(find(out, 'Record')).toHaveLength(1);
  });

  it('the whisper for an access code names the code, never its value', async () => {
    h = await startHarness({ codes: [{ name: 'Mom', value: '4821' }] });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    await phone.digits('4821');
    const w = await post(h.server.port, '/voice/owner-whisper?callId=' + phone.callId + '&mode=direct', { CallSid: 'CAowner0003' });
    expect(spoken(w.text)[0]).toContain('access code Mom');
    expect(w.text).not.toContain('4821');
  });

  it('an owner webhook for an unknown call hangs up politely', async () => {
    h = await startHarness();
    const w = await post(h.server.port, '/voice/owner-whisper?callId=c0000000000000000&mode=queue', { CallSid: 'CAowner0004' });
    expect(verbs(w.text)).toEqual(['Say', 'Hangup']);
  });
});

describe('the owner whisper (pure)', () => {
  const sig = (over: Partial<Signals>): Signals => ({ from: '+14155550142', stir: 'not_available', ...over });

  it('is one short sentence with only known facts', () => {
    expect(whisperText(sig({}))).toBe('A screened caller is on the line.');
    expect(whisperText(sig({ stir: 'A', issuedIn: 'Dallas, TX', stated: { text: 'a refill for my dog', pressure: [] } }))).toBe(
      'Screened caller, caller ID rated A, number issued in Dallas, TX, said a refill for my dog.',
    );
  });

  it('property: no markup, no dash, no "calling from", one sentence, whatever the caller said', () => {
    fc.assert(
      fc.property(fc.string().filter((x) => !/calling from/i.test(x)), fc.string(), (said, name) => {
        const out = whisperText(sig({ stir: 'failed', callerName: name, stated: { text: said, pressure: ['gift cards'] } }));
        expect(out).not.toMatch(/[<>&"\u2014\u2013]/);
        expect(out).not.toMatch(/calling from/i);
        expect(out.match(/[.!?]/g)).toHaveLength(1);
        expect(out.endsWith('.')).toBe(true);
        expect(out.split(' ').length).toBeLessThan(80);
      }),
    );
  });
});

describe('the Twilio REST adapter (recording fetcher, no network)', () => {
  const calls: { url: string; body: string; auth: string | undefined }[] = [];
  const fetcher: RestFetcher = async (url, init) => {
    calls.push({ url, body: init.body, auth: init.headers['authorization'] });
    return { status: url.includes('/Fail') ? 500 : 201 };
  };

  it('redirects a live call, creates a call and starts a recording with the documented fields', async () => {
    const rest = createTwilioRest({ accountSid: 'ACabc123def', authToken: 'secret-token-value', fetcher });
    await rest.redirectCall('CA12345678', 'https://x.example/voice/route?callId=c1');
    await rest.createCall({ to: '+14045550111', from: '+14045550199', url: 'https://x.example/w', statusCallback: 'https://x.example/s', timeoutSec: 20 });
    await rest.startRecording('CA12345678', 'https://x.example/r');
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.twilio.com/2010-04-01/Accounts/ACabc123def/Calls/CA12345678.json',
      'https://api.twilio.com/2010-04-01/Accounts/ACabc123def/Calls.json',
      'https://api.twilio.com/2010-04-01/Accounts/ACabc123def/Calls/CA12345678/Recordings.json',
    ]);
    expect(new URLSearchParams(calls[0]?.body).get('Url')).toBe('https://x.example/voice/route?callId=c1');
    expect(new URLSearchParams(calls[1]?.body).get('Timeout')).toBe('20');
    expect(calls[0]?.auth).toBe('Basic ' + Buffer.from('ACabc123def:secret-token-value').toString('base64'));
  });

  it('errors never carry the token, the account id or the URL', async () => {
    const rest = createTwilioRest({ accountSid: 'ACabc123def', authToken: 'secret-token-value', fetcher: async () => ({ status: 500 }) });
    const err = await rest.redirectCall('CA12345678', 'https://x.example/a').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RestError);
    const text = String((err as Error).message) + JSON.stringify(err);
    expect(text).not.toContain('secret-token-value');
    expect(text).not.toContain('ACabc123def');
    expect(text).not.toContain('x.example');
    const boom = createTwilioRest({ accountSid: 'ACabc123def', authToken: 't', fetcher: async () => Promise.reject(new Error('https://secret.example')) });
    expect(String(await boom.redirectCall('CA1', 'u').catch((e: unknown) => (e as Error).message))).not.toContain('secret.example');
  });

  it('refuses ids with characters that could change the URL path', async () => {
    expect(() => createTwilioRest({ accountSid: 'AC/../x', authToken: 't' })).toThrow();
    const rest = createTwilioRest({ accountSid: 'ACabc123def', authToken: 't', fetcher });
    await expect(rest.redirectCall('CA1/../../x', 'u')).rejects.toBeInstanceOf(RestError);
  });
});
