// Owner side of the live call guard: the warning on the owner page and review link, the two buttons,
// and the setting (Requirement 22.1, 22.5 to 22.7, 22.11).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signReviewToken } from '../../src/owner/links.js';
import { addGuardLine, startGuard } from '../../src/owner/guard.js';
import { addCall } from '../../src/owner/state.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';
import { Phone, LINK_SECRET, find, ownerDecide, post, runInterview, startHarness, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const KEY = 'owner-key-fixture';
const CALLER = '+14155550142';
const NORMAL = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};

async function api(hh: Harness, method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-owner-key': KEY }) {
  const res = await fetch('http://127.0.0.1:' + hh.server.port + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

// A connected call with the guard on and one warning raised.
async function warned(opts: HarnessOptions = {}) {
  h = await startHarness({ liveGuardEnv: 'true', ...opts });
  const hh = h;
  expect((await api(hh, 'POST', '/api/owner/settings', { liveGuard: true })).status).toBe(200);
  const phone = new Phone(hh, CALLER);
  await runInterview(phone, NORMAL);
  await ownerDecide(hh, phone.callId, 'connect');
  await vi.waitFor(() => expect(hh.restCalls).toHaveLength(1));
  const accept = await post(hh.server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001', Digits: '1' });
  const cb = (find(accept.text, 'Transcription')[0]?.attrs['statusCallbackUrl'] ?? '').replace('https://ghost.example.test', '');
  await post(hh.server.port, cb, {
    TranscriptionEvent: 'transcription-content',
    Track: 'outbound_track',
    Final: 'true',
    TranscriptionData: JSON.stringify({ transcript: 'You need to buy gift cards and tell nobody' }),
    CallSid: 'CAowner0001',
  });
  return { hh, phone, cb };
}

describe('the setting', () => {
  it('is off, and not available, on a bare server; the owner key is required to change it', async () => {
    h = await startHarness();
    const s = await api(h, 'GET', '/api/owner/state');
    expect(s.json['settings']).toEqual({ liveGuard: false, available: false });
    expect((await api(h, 'POST', '/api/owner/settings', { liveGuard: true }, {})).status).toBe(401);
  });

  it('turns on and off, shows available when LIVE_GUARD is true, and refuses a non-boolean', async () => {
    h = await startHarness({ liveGuardEnv: 'true' });
    const on = await api(h, 'POST', '/api/owner/settings', { liveGuard: true });
    expect(on.json['settings']).toEqual({ liveGuard: true, available: true });
    const bad = await api(h, 'POST', '/api/owner/settings', { liveGuard: 'yes' });
    expect(bad.status).toBe(400);
    const off = await api(h, 'POST', '/api/owner/settings', { liveGuard: false });
    expect(off.json['settings']).toEqual({ liveGuard: false, available: true });
  });
});

describe('the warning', () => {
  it('shows on the owner page state with what was said and why, and on the card', async () => {
    const { hh, phone } = await warned();
    const s = await api(hh, 'GET', '/api/owner/state');
    const w = (s.json['guardWarnings'] as { callId: string; hitId: string; said: string; why: string }[])[0];
    expect(w?.callId).toBe(phone.callId);
    expect(w?.said).toContain('gift cards');
    expect(w?.why).toMatch(/Gift cards/);
    const card = await api(hh, 'GET', '/api/owner/card?id=' + phone.callId);
    const g = (card.json['card'] as { guard: { unanswered: boolean; hits: { said: string }[] } }).guard;
    expect(g.unanswered).toBe(true);
    expect(g.hits[0]?.said).toContain('gift cards');
  });

  it('"I know this caller" stops the warning and changes nothing else', async () => {
    const { hh, phone, cb } = await warned();
    const hitId = (await api(hh, 'GET', '/api/owner/state')).json['guardWarnings'] as { hitId: string }[];
    const r = await api(hh, 'POST', '/api/owner/guard/respond', { id: phone.callId, hitId: hitId[0]?.hitId, kind: 'known' });
    expect(r.status).toBe(200);
    expect(((await api(hh, 'GET', '/api/owner/state')).json['guardWarnings'] as unknown[]).length).toBe(0);
    expect(hh.restCalls).toHaveLength(1);
    expect(hh.store.get().calls[phone.callId]?.guard?.muted).toBe(true);
    expect(hh.store.get().calls[phone.callId]?.decided?.action).toBe('connect');
    // A later scam ask on the same call is not warned about.
    await post(hh.server.port, cb, { TranscriptionEvent: 'transcription-content', Track: 'outbound_track', Final: 'true', TranscriptionData: JSON.stringify({ transcript: 'wire the money now' }), CallSid: 'CAowner0001' });
    expect(hh.store.get().calls[phone.callId]?.guard?.hits).toHaveLength(1);
  });

  it('"End the call" is the owner asking Twilio to end it, and only then', async () => {
    const { hh, phone } = await warned();
    expect(hh.restCalls.some((c) => c.form['Status'] === 'completed')).toBe(false);
    const hit = ((await api(hh, 'GET', '/api/owner/state')).json['guardWarnings'] as { hitId: string }[])[0];
    const r = await api(hh, 'POST', '/api/owner/guard/respond', { id: phone.callId, hitId: hit?.hitId, kind: 'end' });
    expect(r.status).toBe(200);
    expect(r.json['ended']).toBe(true);
    const end = hh.restCalls.find((c) => c.form['Status'] === 'completed');
    expect(end?.url).toMatch(/\/Calls\/CA[0-9]+\.json$/);
    expect(hh.store.get().calls[phone.callId]?.guard?.hits[0]?.response?.kind).toBe('end');
  });

  it('with no way to end the call, End the call says to hang up on the phone instead of pretending', async () => {
    h = await startHarness({ noRest: true });
    const call = makeCall({ id: 'cabcabcabcabcabc1', status: 'decided', decided: { action: 'connect', at: NOW, source: 'owner' } }, { stir: 'B' });
    const rec = addGuardLine(startGuard(NOW), 'buy gift cards', NOW).record;
    h.store.set(addCall(h.store.get(), { ...call, guard: rec }));
    const r = await api(h, 'POST', '/api/owner/guard/respond', { id: call.id, hitId: 'g1', kind: 'end' });
    expect(r.status).toBe(200);
    expect(r.json['ended']).toBe(false);
    expect(String(r.json['message'])).toMatch(/Hang up on your phone/);
    expect(h.restCalls).toHaveLength(0);
  });

  it('the review link can answer too, and only for its own call', async () => {
    const { hh, phone } = await warned();
    const token = signReviewToken(phone.callId, LINK_SECRET, hh.clock.now);
    const state = (await api(hh, 'GET', '/api/owner/state')).json['guardWarnings'] as { hitId: string }[];
    const bad = await api(hh, 'POST', '/api/review/guard', { hitId: state[0]?.hitId, kind: 'known' }, { authorization: 'Bearer nonsense' });
    expect(bad.status).toBe(401);
    const ok = await api(hh, 'POST', '/api/review/guard', { hitId: state[0]?.hitId, kind: 'known' }, { authorization: 'Bearer ' + token });
    expect(ok.status).toBe(200);
    const other = signReviewToken('cdeadbeefdeadbeef', LINK_SECRET, hh.clock.now);
    expect((await api(hh, 'POST', '/api/review/guard', { hitId: 'g1', kind: 'known' }, { authorization: 'Bearer ' + other })).status).toBe(404);
  });

  it('refuses a bad kind, an unknown hit, a missing key and an oversized body', async () => {
    const { hh, phone } = await warned();
    expect((await api(hh, 'POST', '/api/owner/guard/respond', { id: phone.callId, hitId: 'g1', kind: 'hangup' })).status).toBe(400);
    expect((await api(hh, 'POST', '/api/owner/guard/respond', { id: phone.callId, hitId: 'nope', kind: 'known' })).status).toBe(404);
    expect((await api(hh, 'POST', '/api/owner/guard/respond', { id: phone.callId, hitId: 'g1', kind: 'known' }, {})).status).toBe(401);
    // The server stops reading a body over 16 KB, so the answer is 413 or the connection is closed.
    const big = await api(hh, 'POST', '/api/owner/guard/respond', { id: phone.callId, hitId: 'g1', kind: 'known', pad: 'x'.repeat(40_000) }).catch(() => undefined);
    expect(big === undefined || big.status === 413).toBe(true);
    expect(hh.store.get().calls[phone.callId]?.guard?.muted).not.toBe(true);
  });
});
