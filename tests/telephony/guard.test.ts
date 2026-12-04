// Live call guard on the telephony side (Requirement 22.2 to 22.4, 22.7, 22.9). No real call: signed
// requests to a real server, the way Twilio sends them.
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLiveGuard } from '../../src/owner/settings.js';
import { createCapTracker, DEFAULT_LIMITS } from '../../src/server/caps.js';
import { guardToken } from '../../src/telephony/guard-link.js';
import { LINK_SECRET, Phone, find, ownerDecide, post, runInterview, startHarness, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';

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

interface Opts extends HarnessOptions {
  readonly setting?: boolean;
}

async function connected(opts: Opts = {}, env: string | undefined = 'true') {
  const { setting = true, ...rest } = opts;
  h = await startHarness({ liveGuardEnv: env, ...rest });
  const hh = h;
  if (setting) hh.store.set(setLiveGuard(hh.store.get(), true));
  const phone = new Phone(hh, CALLER);
  await runInterview(phone, NORMAL);
  await ownerDecide(hh, phone.callId, 'connect');
  await vi.waitFor(() => expect(hh.restCalls).toHaveLength(1));
  const accept = await post(hh.server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001', Digits: '1' });
  return { phone, accept: accept.text, hh };
}

const guardOf = (hh: Harness, id: string) => hh.store.get().calls[id]?.guard;
function callbackUrl(accept: string): string {
  const t = find(accept, 'Transcription')[0];
  const u = t?.attrs['statusCallbackUrl'] ?? '';
  return u.replace('https://ghost.example.test', '');
}
function content(text: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    TranscriptionEvent: 'transcription-content',
    Track: 'outbound_track',
    Final: 'true',
    TranscriptionData: JSON.stringify({ transcript: text, confidence: 0.9 }),
    CallSid: 'CAowner0001',
    ...extra,
  };
}

describe('starting the guard', () => {
  it('is off by default: no transcription in the TwiML and no guard record', async () => {
    const { accept, phone, hh } = await connected({ setting: false }, undefined);
    expect(find(accept, 'Transcription')).toHaveLength(0);
    expect(guardOf(hh, phone.callId)).toBeUndefined();
  });

  it('owner setting on but LIVE_GUARD not true: no transcription, and the record says why', async () => {
    const { accept, phone, hh } = await connected({}, 'on');
    expect(find(accept, 'Transcription')).toHaveLength(0);
    expect(guardOf(hh, phone.callId)).toMatchObject({ status: 'not_running', notRunningWhy: 'env_off' });
  });

  it('LIVE_GUARD true but the owner setting off: no transcription and no record', async () => {
    const { accept, phone, hh } = await connected({ setting: false }, 'true');
    expect(find(accept, 'Transcription')).toHaveLength(0);
    expect(guardOf(hh, phone.callId)).toBeUndefined();
  });

  it('on: starts transcription of the caller track only, with a signed callback, then still bridges', async () => {
    const { accept, phone, hh } = await connected();
    const t = find(accept, 'Transcription')[0];
    expect(t?.attrs['track']).toBe('outbound_track');
    expect(t?.attrs['partialResults']).toBe('false');
    expect(t?.attrs['statusCallbackUrl']).toContain('/voice/guard-transcript?callId=' + phone.callId + '&t=');
    expect(find(accept, 'Start')).toHaveLength(1);
    const dial = find(accept, 'Dial')[0];
    expect(dial?.children[0]?.name).toBe('Queue');
    expect(guardOf(hh, phone.callId)?.status).toBe('running');
  });

  it('the daily guard cap reached: the call continues, no transcription, and the record says so', async () => {
    const { accept, phone, hh } = await connected({ caps: createCapTracker({ ...DEFAULT_LIMITS, guardMinutes: 0 }) });
    expect(find(accept, 'Transcription')).toHaveLength(0);
    expect(find(accept, 'Dial')).toHaveLength(1);
    expect(guardOf(hh, phone.callId)).toMatchObject({ status: 'not_running', notRunningWhy: 'cap_reached' });
  });

  it('no transcription-started in time: marked timeout, the call is untouched', async () => {
    const { phone, hh } = await connected();
    await hh.timers.fire();
    expect(guardOf(hh, phone.callId)).toMatchObject({ status: 'not_running', notRunningWhy: 'timeout' });
    expect(hh.store.get().calls[phone.callId]?.decided?.action).toBe('connect');
  });

  it('a started event keeps the guard running past the timeout', async () => {
    const { accept, phone, hh } = await connected();
    const r = await post(hh.server.port, callbackUrl(accept), { TranscriptionEvent: 'transcription-started', Track: 'outbound_track', CallSid: 'CAowner0001' });
    expect(r.status).toBe(200);
    await hh.timers.fire();
    expect(guardOf(hh, phone.callId)?.status).toBe('running');
  });

  it('starts for a direct connect too (allow-listed caller)', async () => {
    h = await startHarness({ liveGuardEnv: 'true', allow: [CALLER] });
    h.store.set(setLiveGuard(h.store.get(), true));
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const w = await post(h.server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=direct', { CallSid: 'CAowner0002', Digits: '1' });
    expect(find(w.text, 'Transcription')).toHaveLength(1);
    expect(guardOf(h, phone.callId)?.status).toBe('running');
  });
});

describe('the transcription callback (Requirement 22.3, 22.4)', () => {
  it('an unsigned callback is refused and changes nothing', async () => {
    const { accept, phone, hh } = await connected();
    const r = await post(hh.server.port, callbackUrl(accept), content('buy gift cards'), { signature: null });
    expect(r.status).toBe(403);
    const bad = await post(hh.server.port, callbackUrl(accept), content('buy gift cards'), { signature: 'AAAA' });
    expect(bad.status).toBe(403);
    expect(guardOf(hh, phone.callId)?.lines).toHaveLength(0);
  });

  it('a callback with a token for another call is ignored', async () => {
    const { phone, hh } = await connected();
    const other = '/voice/guard-transcript?callId=' + phone.callId + '&t=' + guardToken('cdeadbeefdeadbeef', LINK_SECRET);
    await post(hh.server.port, other, content('buy gift cards'));
    expect(guardOf(hh, phone.callId)?.lines).toHaveLength(0);
  });

  it('ignores the owner track, partial results and bad data', async () => {
    const { accept, phone, hh } = await connected();
    const url = callbackUrl(accept);
    await post(hh.server.port, url, content('buy gift cards', { Track: 'inbound_track' }));
    await post(hh.server.port, url, content('buy gift cards', { Final: 'false' }));
    await post(hh.server.port, url, content('x', { TranscriptionData: '{not json' }));
    await post(hh.server.port, url, content('x', { TranscriptionData: JSON.stringify({ transcript: 42 }) }));
    await post(hh.server.port, url, content('x', { TranscriptionEvent: 'something-else' }));
    expect(guardOf(hh, phone.callId)?.lines).toHaveLength(0);
    expect(guardOf(hh, phone.callId)?.hits).toHaveLength(0);
  });

  it('a final caller utterance with a scam ask warns the owner, and ends nothing', async () => {
    const { accept, phone, hh } = await connected();
    const before = hh.restCalls.length;
    const r = await post(hh.server.port, callbackUrl(accept), content('I need you to go buy gift cards and keep this between us'));
    expect(r.status).toBe(200);
    const g = guardOf(hh, phone.callId);
    expect(g?.hits).toHaveLength(1);
    expect(g?.hits[0]?.category).toBe('gift cards');
    // The owner is alerted with no words from the caller in the alert.
    await vi.waitFor(() => expect(hh.alerts.sent.some((a) => a.title === 'Scam warning on your call')).toBe(true));
    const alert = hh.alerts.sent.find((a) => a.title === 'Scam warning on your call');
    expect(alert?.body).not.toMatch(/gift|cards/i);
    expect(alert?.url).toMatch(/\/r\/[A-Za-z2-9]{8}$/);
    // Nothing was ended, blocked or redirected by the guard.
    expect(hh.restCalls.length).toBe(before);
    expect(hh.store.get().calls[phone.callId]?.decided?.action).toBe('connect');
    expect(hh.store.get().calls[phone.callId]?.status).toBe('decided');
  });

  it('an ordinary friendly utterance warns nobody', async () => {
    const { accept, phone, hh } = await connected();
    await post(hh.server.port, callbackUrl(accept), content('Hi, it is Dan from the branch, how are you today'));
    expect(guardOf(hh, phone.callId)?.hits).toHaveLength(0);
    expect(guardOf(hh, phone.callId)?.lines).toHaveLength(1);
    expect(hh.alerts.sent.filter((a) => a.title === 'Scam warning on your call')).toHaveLength(0);
  });

  it('a transcription error marks the guard not running and the call carries on', async () => {
    const { accept, phone, hh } = await connected();
    await post(hh.server.port, callbackUrl(accept), { TranscriptionEvent: 'transcription-error', Track: 'outbound_track', CallSid: 'CAowner0001' });
    expect(guardOf(hh, phone.callId)).toMatchObject({ status: 'not_running', notRunningWhy: 'error' });
    expect(hh.store.get().calls[phone.callId]?.decided?.action).toBe('connect');
    // Later lines are not read.
    await post(hh.server.port, callbackUrl(accept), content('buy gift cards'));
    expect(guardOf(hh, phone.callId)?.hits).toHaveLength(0);
  });

  it('the cap running out in the middle of a call stops the guard and the call carries on', async () => {
    const caps = createCapTracker({ ...DEFAULT_LIMITS, guardMinutes: 1 });
    const { accept, phone, hh } = await connected({ caps });
    await post(hh.server.port, callbackUrl(accept), content('hello there'));
    hh.clock.now += 61_000;
    await post(hh.server.port, callbackUrl(accept), content('buy gift cards'));
    expect(guardOf(hh, phone.callId)).toMatchObject({ status: 'not_running', notRunningWhy: 'cap_reached' });
    expect(guardOf(hh, phone.callId)?.hits).toHaveLength(0);
  });

  it('when the owner call ends, the guard is finished and later callbacks are ignored', async () => {
    const { accept, phone, hh } = await connected();
    await post(hh.server.port, '/voice/owner-status?callId=' + phone.callId, { CallSid: 'CAowner0001', CallStatus: 'completed' });
    expect(guardOf(hh, phone.callId)?.status).toBe('finished');
    await post(hh.server.port, callbackUrl(accept), content('buy gift cards'));
    expect(guardOf(hh, phone.callId)?.hits).toHaveLength(0);
  });

  it('property: whatever the callbacks say, the guard never changes the call or places a REST call', async () => {
    const { accept, phone, hh } = await connected();
    const url = callbackUrl(accept);
    const baseline = hh.restCalls.length;
    const event = fc.record({
      TranscriptionEvent: fc.constantFrom('transcription-content', 'transcription-started', 'transcription-stopped', 'other'),
      Track: fc.constantFrom('outbound_track', 'inbound_track', 'both_tracks'),
      Final: fc.constantFrom('true', 'false'),
      TranscriptionData: fc.oneof(
        fc.constantFrom('buy gift cards', 'wire the money now', 'hello', 'Cash App me, do not tell anyone').map((t) => JSON.stringify({ transcript: t })),
        fc.string({ maxLength: 40 }),
      ),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(event, { minLength: 1, maxLength: 4 }), async (events) => {
        for (const e of events) await post(hh.server.port, url, { ...e, CallSid: 'CAowner0001' });
        const call = hh.store.get().calls[phone.callId];
        expect(call?.decided?.action).toBe('connect');
        expect(call?.status).toBe('decided');
        expect(hh.restCalls.length).toBe(baseline);
      }),
      { numRuns: 12 },
    );
  });
});
