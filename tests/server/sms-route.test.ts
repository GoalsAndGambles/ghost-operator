import { request } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { computeTwilioSignature, isValidTwilioSignature } from '../../src/server/twilio-signature.js';
import { createLookupsFromEnv } from '../../src/lookup/index.js';
import { createAlerter, createRecorderProvider } from '../../src/owner/alerts.js';
import { addAccessCode, addToList } from '../../src/owner/lists.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { NO_REPLIES, SMS_SCREEN_QUESTION, createRecordingSmsSender } from '../../src/owner/sms-reply.js';

const TOKEN = 'fixture-auth-token';
const BASE = 'https://ghost.example.test';
const URL_SMS = BASE + '/sms/incoming';
const OWNER_KEY = 'owner-key-fixture';
const NOW = Date.parse('2026-11-29T12:00:00Z');

function call(
  port: number,
  method: string,
  path: string,
  opts: { form?: Record<string, string>; json?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; text: string; type: string }> {
  return new Promise((resolve, reject) => {
    const data = opts.form !== undefined ? new URLSearchParams(opts.form).toString() : opts.json !== undefined ? JSON.stringify(opts.json) : undefined;
    const ctype = opts.form !== undefined ? 'application/x-www-form-urlencoded' : 'application/json';
    const req = request(
      {
        host: '127.0.0.1', port, method, path,
        headers: { ...(data === undefined ? {} : { 'content-type': ctype, 'content-length': Buffer.byteLength(data) }), ...opts.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8'), type: String(res.headers['content-type'] ?? '') }));
      },
    );
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

const signed = (form: Record<string, string>, token = TOKEN) => ({ 'x-twilio-signature': computeTwilioSignature(token, URL_SMS, form) });

describe('Twilio signature check', () => {
  it('matches the example in the Twilio docs and rejects any change', () => {
    const params = { CallSid: 'CA1234567890ABCDE', Caller: '+14158675310', Digits: '1234', From: '+14158675310', To: '+18005551212' };
    const sig = computeTwilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', params);
    expect(sig).toBe('GvWf1cFY/Q7PnoempGyD5oXAezc=');
    expect(isValidTwilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', params, sig)).toBe(true);
    expect(isValidTwilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', { ...params, Digits: '9999' }, sig)).toBe(false);
    expect(isValidTwilioSignature('other', 'https://mycompany.com/myapp.php?foo=1&bar=2', params, sig)).toBe(false);
    expect(isValidTwilioSignature('12345', 'https://mycompany.com/myapp.php', params, sig)).toBe(false);
    expect(isValidTwilioSignature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', params, undefined)).toBe(false);
    expect(isValidTwilioSignature('', 'u', {}, 'x')).toBe(false);
  });
});

describe('POST /sms/incoming (8.1)', () => {
  let server: StartedServer | undefined;
  afterEach(async () => {
    vi.unstubAllGlobals();
    await server?.close();
    server = undefined;
  });

  const start = async (extra: Parameters<typeof startServer>[1] = {}) => {
    const store = createOwnerStore();
    server = await startServer(0, {
      store, ownerKey: OWNER_KEY, now: () => NOW, staticDir: 'none',
      twilioAuthToken: TOKEN, publicBaseUrl: BASE, lookups: createLookupsFromEnv({}), ...extra,
    });
    return { store, port: server.port };
  };
  const msg = (over: Record<string, string> = {}): Record<string, string> => ({
    MessageSid: 'SM00000000000000000000000000000001', From: '+14155550123', To: '+14155550000', Body: 'hello there', ...over,
  });

  it('is off until the token and public URL are set (503), and never runs unchecked', async () => {
    server = await startServer(0, { now: () => NOW, staticDir: 'none' });
    const r = await call(server.port, 'POST', '/sms/incoming', { form: msg() });
    expect(r.status).toBe(503);
    expect(r.text).toContain('TWILIO_AUTH_TOKEN');
  });

  it('refuses an unsigned, wrongly signed or tampered request and stores nothing (403)', async () => {
    const { store, port } = await start();
    const form = msg();
    expect((await call(port, 'POST', '/sms/incoming', { form })).status).toBe(403);
    expect((await call(port, 'POST', '/sms/incoming', { form, headers: signed(form, 'wrong-token') })).status).toBe(403);
    const sig = signed(form);
    expect((await call(port, 'POST', '/sms/incoming', { form: { ...form, Body: 'tampered' }, headers: sig })).status).toBe(403);
    expect(Object.keys(store.get().texts)).toHaveLength(0);
  });

  it('only POST is accepted', async () => {
    const { port } = await start();
    expect((await call(port, 'GET', '/sms/incoming')).status).toBe(405);
    expect((await call(port, 'GET', '/sms/other')).status).toBe(404);
  });

  it('a signed text is stored, answered with an empty TwiML document, and a link in it is never fetched', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('fetch was called');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const { store, port } = await start();
    const form = msg({ Body: 'USPS: package held, pay a fee within 24 hours https://bit.ly/3xYz-redeliver or call 206-555-0142' });
    const r = await call(port, 'POST', '/sms/incoming', { form, headers: signed(form) });
    expect(r.status).toBe(200);
    expect(r.type).toContain('text/xml');
    expect(r.text).toBe('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    const rec = store.get().texts[form['MessageSid'] ?? ''];
    expect(rec?.review.domains).toEqual(['bit.ly']);
    expect(rec?.suspicious).toBe(true);
    expect(rec?.reply.status).toBe('not_sent');
    // No keys set: the sender and the number in the text come back with their lookups marked missing.
    expect(rec?.sender?.missing).toEqual(expect.arrayContaining(['line type and carrier', 'FTC complaints']));
    expect(rec?.numbersInText.map((x) => x.number)).toEqual(['+12065550142']);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a repeated delivery of the same message id is stored once', async () => {
    const { store, port } = await start();
    const form = msg();
    await call(port, 'POST', '/sms/incoming', { form, headers: signed(form) });
    const again = await call(port, 'POST', '/sms/incoming', { form, headers: signed(form) });
    expect(again.status).toBe(200);
    expect(Object.keys(store.get().texts)).toHaveLength(1);
  });

  it('rejects a request with no sender or no message id (400)', async () => {
    const { port } = await start();
    const noFrom = msg({ From: '' });
    expect((await call(port, 'POST', '/sms/incoming', { form: noFrom, headers: signed(noFrom) })).status).toBe(400);
    const badSid = msg({ MessageSid: 'x' });
    expect((await call(port, 'POST', '/sms/incoming', { form: badSid, headers: signed(badSid) })).status).toBe(400);
  });

  it('a trusted sender alerts the owner with no number and no text in the alert', async () => {
    const store = createOwnerStore();
    const allowed = addToList(emptyOwnerState, 'allow', '+14155550123');
    if (!allowed.ok) throw new Error('setup');
    store.set(allowed.state);
    const push = createRecorderProvider('push');
    server = await startServer(0, {
      store, now: () => NOW, staticDir: 'none', twilioAuthToken: TOKEN, publicBaseUrl: BASE,
      alerter: createAlerter({ push }),
    });
    const form = msg({ Body: 'running late, see you soon' });
    await call(server.port, 'POST', '/sms/incoming', { form, headers: signed(form) });
    expect(push.sent).toHaveLength(1);
    const alert = JSON.stringify(push.sent[0]);
    expect(alert).not.toContain('4155550123');
    expect(alert).not.toContain('running late');
    expect(store.get().texts[form['MessageSid'] ?? '']?.trusted?.via).toBe('allow_list');
  });

  it('a valid access code in the text marks it trusted and the code is not stored', async () => {
    const store = createOwnerStore();
    const added = addAccessCode(emptyOwnerState, { name: 'Family', value: 'maple1947' }, NOW - 1000);
    if (!added.ok) throw new Error('setup');
    store.set(added.state);
    server = await startServer(0, { store, now: () => NOW, staticDir: 'none', twilioAuthToken: TOKEN, publicBaseUrl: BASE });
    const form = msg({ Body: 'it is Sam, code maple1947' });
    await call(server.port, 'POST', '/sms/incoming', { form, headers: signed(form) });
    expect(store.get().texts[form['MessageSid'] ?? '']?.trusted).toEqual({ via: 'access_code', name: 'Family' });
    expect(JSON.stringify(store.get().texts)).not.toContain('maple1947');
  });

  it('the dashboard lists texts and says "replies pending carrier approval"', async () => {
    const { port } = await start();
    const form = msg({ Body: 'Pay now https://prize-claim-fixture.example/x' });
    await call(port, 'POST', '/sms/incoming', { form, headers: signed(form) });
    const r = await call(port, 'GET', '/api/owner/state', { headers: { 'x-owner-key': OWNER_KEY } });
    const body = JSON.parse(r.text) as { texts: { from: string }[]; sms: { repliesPending: boolean; notice: string } };
    expect(body.texts).toHaveLength(1);
    expect(body.sms).toEqual({ repliesPending: true, notice: 'replies pending carrier approval' });
  });

  it('paste-in review: needs the owner key, reads links as text, and stores nothing', async () => {
    const { store, port } = await start({ badDomains: new Set(['prize-claim-fixture.example']) });
    const pasteBody = { text: 'You won! claim at https://prize-claim-fixture.example/x or call 206-555-0142' };
    expect((await call(port, 'POST', '/api/owner/text/review', { json: pasteBody })).status).toBe(401);
    expect((await call(port, 'POST', '/api/owner/text/review', { json: { text: '  ' }, headers: { 'x-owner-key': OWNER_KEY } })).status).toBe(400);
    const r = await call(port, 'POST', '/api/owner/text/review', { json: pasteBody, headers: { 'x-owner-key': OWNER_KEY } });
    expect(r.status).toBe(200);
    const out = JSON.parse(r.text) as { result: { suspicious: boolean; review: { domains: string[]; flags: { id: string }[] }; numbers: { number: string; lookup: { missing: string[] } }[] } };
    expect(out.result.suspicious).toBe(true);
    expect(out.result.review.domains).toEqual(['prize-claim-fixture.example']);
    expect(out.result.review.flags.some((f) => f.id.startsWith('bad-domain:'))).toBe(true);
    expect(out.result.numbers[0]?.number).toBe('+12065550142');
    expect(Object.keys(store.get().texts)).toHaveLength(0);
  });

  it('with replies off, nothing is sent even if a sender is configured', async () => {
    const sent: string[] = [];
    const { port } = await start({ smsSender: { send: async (to) => (sent.push(to), { ok: true }) }, smsConfig: NO_REPLIES });
    const form = msg();
    await call(port, 'POST', '/sms/incoming', { form, headers: signed(form) });
    expect(sent).toEqual([]);
  });
});

describe('reply path through the webhook (8.2)', () => {
  let server: StartedServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });
  const ON = { enabled: true, planIncludesReplies: true, carrierApproved: true };
  let clock = NOW;
  const msg = (sid: number, body: string, from = '+14155550123'): Record<string, string> => ({
    MessageSid: 'SM' + String(sid).padStart(32, '0'), From: from, To: '+14155550000', Body: body,
  });
  const post = (port: number, form: Record<string, string>) => call(port, 'POST', '/sms/incoming', { form, headers: signed(form) });
  const boot = async (config: typeof ON, sender?: { send: (to: string, body: string) => Promise<{ ok: boolean }> }) => {
    clock = NOW;
    const store = createOwnerStore();
    server = await startServer(0, {
      store, ownerKey: OWNER_KEY, now: () => clock, staticDir: 'none',
      twilioAuthToken: TOKEN, publicBaseUrl: BASE, smsConfig: config, smsSender: sender,
    });
    return { store, port: server.port };
  };

  it('with everything on: one question to an unknown clean sender, not twice in a day, again the next day', async () => {
    const sender = createRecordingSmsSender();
    const { store, port } = await boot(ON, sender);
    await post(port, msg(1, 'Hi, I am calling about the room you posted'));
    expect(sender.sent).toEqual([{ to: '+14155550123', body: SMS_SCREEN_QUESTION }]);
    expect(store.get().texts[msg(1, '')['MessageSid'] ?? '']?.reply.status).toBe('sent');
    await post(port, msg(2, 'Are you there?'));
    expect(sender.sent).toHaveLength(1);
    clock = NOW + 25 * 60 * 60 * 1000;
    await post(port, msg(3, 'Following up'));
    expect(sender.sent).toHaveLength(2);
  });

  it('a flagged text, a trusted sender and a STOP get no reply, and STOP is permanent', async () => {
    const sender = createRecordingSmsSender();
    const { store, port } = await boot(ON, sender);
    await post(port, msg(10, 'Pay now https://bit.ly/abc within 24 hours', '+14155550111'));
    await post(port, msg(11, 'STOP', '+14155550222'));
    await post(port, msg(12, 'hello again', '+14155550222'));
    clock = NOW + 90 * 24 * 60 * 60 * 1000;
    await post(port, msg(13, 'hello much later', '+14155550222'));
    expect(sender.sent).toEqual([]);
    expect(store.get().textState.optOuts).toEqual(['+14155550222']);
  });

  it('with replies on but no sender set up, nothing is sent and the card says so', async () => {
    const { store, port } = await boot(ON, undefined);
    await post(port, msg(20, 'Hello about the room'));
    const rec = store.get().texts[msg(20, '')['MessageSid'] ?? ''];
    expect(rec?.reply.status).toBe('no_sender');
    expect(rec?.reply.why).toContain('No text sender');
    expect(store.get().textState.lastReplyDay).toEqual({});
  });

  it('a sender that fails is recorded as failed and the webhook still answers 200', async () => {
    const { store, port } = await boot(ON, { send: async () => Promise.reject(new Error('down')) });
    const r = await post(port, msg(30, 'Hello about the room'));
    expect(r.status).toBe(200);
    expect(store.get().texts[msg(30, '')['MessageSid'] ?? '']?.reply.status).toBe('failed');
  });

  it('each missing condition means zero sends, and the dashboard shows "replies pending carrier approval"', async () => {
    const combos = [
      { ...ON, enabled: false },
      { ...ON, planIncludesReplies: false },
      { ...ON, carrierApproved: false },
      { enabled: false, planIncludesReplies: false, carrierApproved: false },
    ];
    let sid = 100;
    for (const config of combos) {
      const sender = createRecordingSmsSender();
      const { port } = await boot(config, sender);
      await post(port, msg(++sid, 'Hello about the room'));
      expect(sender.sent).toEqual([]);
      const state = JSON.parse((await call(port, 'GET', '/api/owner/state', { headers: { 'x-owner-key': OWNER_KEY } })).text) as { sms: { repliesPending: boolean; notice?: string } };
      expect(state.sms).toEqual({ repliesPending: true, notice: 'replies pending carrier approval' });
      await server?.close();
      server = undefined;
    }
  });

  it('with everything on the dashboard drops the pending notice', async () => {
    const { port } = await boot(ON, createRecordingSmsSender());
    const state = JSON.parse((await call(port, 'GET', '/api/owner/state', { headers: { 'x-owner-key': OWNER_KEY } })).text) as { sms: { repliesPending: boolean; notice?: string } };
    expect(state.sms).toEqual({ repliesPending: false });
  });
});