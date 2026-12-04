// Owner text commands through the real /sms/incoming route (Requirement 41.1, 41.4, 41.8, 41.9, 41.11, 41.14).
// The server, store, signature check and runner are real. Only the mail channel and the text sender are recorders.
import { request } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { computeTwilioSignature } from '../../src/server/twilio-signature.js';
import { createLookupsFromEnv } from '../../src/lookup/index.js';
import { makeCommandRef } from '../../src/owner/command-refs.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { createRecordingSmsSender } from '../../src/owner/sms-reply.js';
import { applySetting } from '../../src/owner/settings.js';
import type { MailSender } from '../../src/server/alert-providers.js';
import { holdsValue } from '../helpers/holds-value.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

const TOKEN = 'fixture-auth-token';
const BASE = 'https://ghost.example.test';
const OWNER = '+12125550177';
const OTHER = '+14155550123';
const TTL = 15 * 60 * 1000;
const REF = 'AAAAA';
const OWNER_KEY = 'owner-key-fixture';

function post(port: number, form: Record<string, string>, sign = true): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = new URLSearchParams(form).toString();
    const sig = sign ? { 'x-twilio-signature': computeTwilioSignature(TOKEN, BASE + '/sms/incoming', form) } : {};
    const req = request(
      { host: '127.0.0.1', port, method: 'POST', path: '/sms/incoming', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data), ...sig } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

describe('owner text commands at /sms/incoming', () => {
  let server: StartedServer | undefined;
  afterEach(async () => {
    vi.unstubAllGlobals();
    await server?.close();
    server = undefined;
  });

  let counter = 0;
  const msg = (from: string, body: string): Record<string, string> => ({
    MessageSid: 'SM' + String((counter += 1)).padStart(30, '0'), From: from, To: '+14045550100', Body: body,
  });

  const start = async (opts: { ownerNumber?: string | null; refExpired?: boolean; emailOff?: boolean } = {}) => {
    const store = createOwnerStore();
    let state = makeCommandRef(addCall(emptyOwnerState, makeCall()), 'call-1', opts.refExpired === true ? NOW - 1000 : NOW + TTL, NOW - 2000, () => 0).state;
    if (opts.emailOff === true) {
      const r = applySetting(state, 'emailAlerts', false);
      if (r.ok) state = r.state;
    }
    store.set(state);
    const mails: { to: string; subject: string; text: string }[] = [];
    const mailSender: MailSender = { async send(to, email) { mails.push({ to, ...email }); } };
    const sender = createRecordingSmsSender();
    server = await startServer(0, {
      store, ownerKey: OWNER_KEY, now: () => NOW, staticDir: 'none', twilioAuthToken: TOKEN, publicBaseUrl: BASE,
      lookups: createLookupsFromEnv({}), mailSender, ownerEmail: 'owner@example.test', smsSender: sender,
      ghostNumber: '+14045550100',
      telephony: opts.ownerNumber === null ? {} : { ownerNumber: opts.ownerNumber ?? OWNER },
    });
    return { store, port: server.port, mails, sender };
  };

  it('the owner number with a live reference blocks the number, is not screened, and the result goes by email', async () => {
    const { store, port, mails, sender } = await start();
    const form = msg(OWNER, 'BLOCK ' + REF);
    const r = await post(port, form);
    expect(r.status).toBe(200);
    expect(r.text).toBe('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    expect(store.get().block).toContain('+14045550100');
    expect(store.get().calls['call-1']?.decided).toMatchObject({ action: 'block', viaText: true });
    expect(Object.keys(store.get().texts)).toHaveLength(0);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toBe('owner@example.test');
    expect(mails[0]?.subject).toBe('Done: blocked (404) 555-0100');
    expect(sender.sent).toEqual([]);
  });

  it('a signed text from any other number is screened and never runs a command, even with a valid reference', async () => {
    const { store, port, mails } = await start();
    const form = msg(OTHER, 'BLOCK ' + REF);
    const r = await post(port, form);
    expect(r.status).toBe(200);
    expect(store.get().block).toEqual([]);
    expect(store.get().calls['call-1']?.status).toBe('on_hold');
    expect(store.get().texts[form['MessageSid'] ?? '']).toBeDefined();
    expect(mails).toEqual([]);
  });

  it('a missing, wrong or expired reference does nothing', async () => {
    const live = await start();
    for (const body of ['BLOCK', 'BLOCK BBBBB', 'ALLOW', 'CONNECT 12345']) await post(live.port, msg(OWNER, body));
    expect(live.store.get().block).toEqual([]);
    expect(live.store.get().allow).toEqual([]);
    expect(live.store.get().calls['call-1']?.status).toBe('on_hold');
    await server?.close();
    const old = await start({ refExpired: true });
    await post(old.port, msg(OWNER, 'BLOCK ' + REF));
    expect(old.store.get().block).toEqual([]);
    expect(old.store.get().calls['call-1']?.status).toBe('on_hold');
  });

  it('an unsigned or wrongly signed text from the owner number is refused and does nothing', async () => {
    const { store, port, mails } = await start();
    expect((await post(port, msg(OWNER, 'BLOCK ' + REF), false)).status).toBe(403);
    expect(store.get().block).toEqual([]);
    expect(mails).toEqual([]);
  });

  it('with no owner number set no text is a command', async () => {
    const { store, port } = await start({ ownerNumber: null });
    const form = msg(OWNER, 'BLOCK ' + REF);
    await post(port, form);
    expect(store.get().block).toEqual([]);
    expect(store.get().texts[form['MessageSid'] ?? '']).toBeDefined();
  });

  it('the 11th command in an hour does nothing', async () => {
    const { store, port } = await start();
    for (let i = 0; i < 10; i += 1) await post(port, msg(OWNER, 'BLOCK BBBBB'));
    await post(port, msg(OWNER, 'BLOCK ' + REF));
    expect(store.get().block).toEqual([]);
  });

  it('CODE emails the value to the owner and nowhere else', async () => {
    const { store, port, mails, sender } = await start();
    await post(port, msg(OWNER, 'CODE ' + REF + ' 1h once'));
    const value = /\b(\d{6})\b/.exec(mails.map((m) => m.text).join('\n'))?.[1];
    expect(value).toBeDefined();
    expect(holdsValue(store.get(), value ?? 'x')).toBe(false);
    expect(holdsValue(sender.sent, value ?? 'x')).toBe(false);
    expect(store.get().codes.filter((c) => c.temporary === true && c.revokedAt === undefined)).toHaveLength(1);
  });

  it('with the owner Email alerts switch off no code is made', async () => {
    const { store, port, mails } = await start({ emailOff: true });
    await post(port, msg(OWNER, 'CODE ' + REF));
    expect(store.get().codes).toEqual([]);
    expect(mails).toEqual([]);
  });
});
