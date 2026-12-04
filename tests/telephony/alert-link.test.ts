import { afterEach, describe, expect, it } from 'vitest';
import { verifyReviewToken } from '../../src/owner/links.js';
import { WAITING_MAX_AGE_MS } from '../../src/server/owner-dashboard.js';
import { BASE, LINK_SECRET, Phone, find, runInterview, startHarness, type Harness } from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14045550142';
const OWNER_KEY = 'owner-key-fixture';
const NORMAL = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};

async function toHold(): Promise<Phone> {
  if (h === undefined) throw new Error('no harness');
  const phone = new Phone(h, CALLER);
  const run = await runInterview(phone, NORMAL);
  expect(find(run.final, 'Enqueue')).toHaveLength(1);
  await new Promise((r) => setTimeout(r, 30));
  return phone;
}

const ownerGet = (path: string) => fetch('http://127.0.0.1:' + String(h?.server.port) + path, { headers: { 'x-owner-key': OWNER_KEY } });

describe('a signed call that waits on hold', () => {
  it('produces exactly one alert, and its link opens that call', async () => {
    h = await startHarness();
    const phone = await toHold();
    expect(h.alerts.sent).toHaveLength(1);
    const alert = h.alerts.sent[0];
    // The alert carries the short link; following it gives the signed review link for this call (Requirement 39.10).
    expect(alert?.url).toMatch(new RegExp('^' + BASE.replace(/\./g, '\\.') + '/r/[A-Za-z2-9]{8}$'));
    expect(alert?.facts).toMatchObject({ number: CALLER });
    const hop = await fetch('http://127.0.0.1:' + String(h.server.port) + '/r/' + (alert?.url.split('/r/')[1] ?? ''), { redirect: 'manual' });
    expect(hop.status).toBe(302);
    const token = (hop.headers.get('location') ?? '').split('/owner.html#review=')[1] ?? '';
    expect(verifyReviewToken(token, LINK_SECRET, h.clock.now)).toMatchObject({ ok: true, callId: phone.callId });
    const card = await fetch('http://127.0.0.1:' + String(h.server.port) + '/api/review/card', { headers: { authorization: 'Bearer ' + token } });
    expect(card.status).toBe(200);
    // Later webhooks for the same call (the hold loop) do not alert again.
    await phone.step('hold-wait');
    await phone.step('hold-wait');
    await new Promise((r) => setTimeout(r, 30));
    expect(h.alerts.sent).toHaveLength(1);
  });

  it('alerts nothing for a call that is connected or sent to voicemail at once', async () => {
    h = await startHarness({ allow: [CALLER] });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    await new Promise((r) => setTimeout(r, 30));
    expect(h.alerts.sent).toHaveLength(0);
  });
});

describe('waiting calls on the owner page API', () => {
  it('lists the held call, takes the owner decision, then lists nothing', async () => {
    h = await startHarness();
    const phone = await toHold();
    const before = (await (await ownerGet('/api/owner/state')).json()) as { waiting: { id: string }[] };
    expect(before.waiting.map((w) => w.id)).toEqual([phone.callId]);

    const decided = await fetch('http://127.0.0.1:' + String(h.server.port) + '/api/owner/decision', {
      method: 'POST',
      headers: { 'x-owner-key': OWNER_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ id: phone.callId, action: 'voicemail' }),
    });
    expect(decided.status).toBe(200);
    expect(h.store.get().calls[phone.callId]?.decided?.action).toBe('voicemail');
    const again = await fetch('http://127.0.0.1:' + String(h.server.port) + '/api/owner/decision', {
      method: 'POST',
      headers: { 'x-owner-key': OWNER_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ id: phone.callId, action: 'block' }),
    });
    expect(again.status).toBe(409);
    const after = (await (await ownerGet('/api/owner/state')).json()) as { waiting: unknown[] };
    expect(after.waiting).toEqual([]);
  });

  it('refuses a decision without the owner key and for an unknown call', async () => {
    h = await startHarness();
    const phone = await toHold();
    const url = 'http://127.0.0.1:' + String(h.server.port) + '/api/owner/decision';
    const noKey = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: phone.callId, action: 'block' }) });
    expect(noKey.status).toBe(401);
    expect(h.store.get().calls[phone.callId]?.decided).toBeUndefined();
    const unknown = await fetch(url, { method: 'POST', headers: { 'x-owner-key': OWNER_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'c0000000000000000', action: 'block' }) });
    expect(unknown.status).toBe(404);
    const badAction = await fetch(url, { method: 'POST', headers: { 'x-owner-key': OWNER_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ id: phone.callId, action: 'hug' }) });
    expect(badAction.status).toBe(400);
  });

  it('stops listing a call that has been undecided for longer than the hold limit allows', async () => {
    h = await startHarness();
    await toHold();
    h.clock.now += WAITING_MAX_AGE_MS + 1;
    const state = (await (await ownerGet('/api/owner/state')).json()) as { waiting: unknown[] };
    expect(state.waiting).toEqual([]);
  });
});
