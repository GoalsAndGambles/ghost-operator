// Trusted contact on the server (Requirement 23): the owner routes, the public confirm and stop pages,
// the mail sender, the two triggers and the demo desk. A local server stands in for the email service.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createMailSender, type MailSender } from '../../src/server/alert-providers.js';
import { signTrustedToken } from '../../src/owner/trusted.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { createTrustedService } from '../../src/server/trusted-routes.js';
import { addCall } from '../../src/owner/state.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';
import { LINK_SECRET, Phone, find, ownerDecide, post, runInterview, startHarness, type Harness } from '../helpers/voice-sim.js';
import { setLiveGuard } from '../../src/owner/settings.js';

const KEY = 'owner-key-fixture';

interface Sent {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

function recordingMail(): MailSender & { sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    async send(to, email) {
      sent.push({ to, subject: email.subject, text: email.text });
    },
  };
}

let running: StartedServer | undefined;
let h: Harness | undefined;
let fake: Server | undefined;
afterEach(async () => {
  if (running) await running.close();
  if (h) await h.close();
  running = undefined;
  h = undefined;
  const s = fake;
  fake = undefined;
  if (s) await new Promise<void>((r) => s.close(() => r()));
});

async function boot(mail?: MailSender) {
  const store = createOwnerStore();
  running = await startServer(0, { store, ownerKey: KEY, linkSecret: LINK_SECRET, now: () => NOW, publicBaseUrl: 'https://ghost.example.test', mailSender: mail });
  return { base: 'http://127.0.0.1:' + running.port, store };
}

async function api(base: string, method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-owner-key': KEY }) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const tokenFrom = (text: string, kind: 'confirm' | 'stop'): string => {
  const m = new RegExp('/trusted/' + kind + '\\?t=([A-Za-z0-9._-]+)').exec(text);
  if (m?.[1] === undefined) throw new Error('no ' + kind + ' link');
  return m[1];
};

describe('mail sender', () => {
  it('is not built without the key and from address', () => {
    expect(createMailSender({})).toBeUndefined();
    expect(createMailSender({ ALERT_EMAIL_API_KEY: 'k' })).toBeUndefined();
    expect(createMailSender({ ALERT_EMAIL_API_KEY: 'k', ALERT_EMAIL_FROM: 'go@example.test' })).toBeDefined();
  });

  it('posts one plain text email to one address through the alert email channel', async () => {
    const hits: Record<string, unknown>[] = [];
    fake = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        hits.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
        res.writeHead(200);
        res.end('{}');
      });
    });
    await new Promise<void>((r) => fake?.listen(0, '127.0.0.1', r));
    const url = 'http://127.0.0.1:' + String((fake.address() as AddressInfo).port) + '/emails';
    const m = createMailSender({ ALERT_EMAIL_API_KEY: 'k', ALERT_EMAIL_FROM: 'go@example.test' }, { apiUrl: url });
    await m?.send('maria@example.test', { subject: 'S', text: 'T' });
    expect(hits).toEqual([{ from: 'go@example.test', to: ['maria@example.test'], subject: 'S', text: 'T' }]);
  });
});

describe('owner routes', () => {
  it('adding sends only a confirmation email; state shows pending; a second contact is refused', async () => {
    const mail = recordingMail();
    const { base } = await boot(mail);
    const r = await api(base, 'POST', '/api/owner/trusted', { name: 'Maria', email: 'maria@example.test' });
    expect(r.status).toBe(200);
    expect(r.json['trusted']).toMatchObject({ name: 'Maria', email: 'maria@example.test', status: 'pending', emailReady: true });
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]?.subject).toMatch(/confirm/i);
    expect(mail.sent[0]?.text).toContain('https://ghost.example.test/trusted/confirm?t=');
    expect((await api(base, 'POST', '/api/owner/trusted', { name: 'B', email: 'b@example.test' })).status).toBe(400);
  });

  it('with no email channel, says so and sends nothing, and the contact stays pending', async () => {
    const { base } = await boot(undefined);
    const s = await api(base, 'GET', '/api/owner/state');
    expect(s.json['trusted']).toMatchObject({ emailReady: false });
    const r = await api(base, 'POST', '/api/owner/trusted', { name: 'Maria', email: 'maria@example.test' });
    expect(r.json['trusted']).toMatchObject({ status: 'pending', emailReady: false, confirmSendError: 'email_not_configured' });
  });

  it('needs the owner key, refuses bad input and oversized bodies', async () => {
    const { base } = await boot(recordingMail());
    expect((await api(base, 'POST', '/api/owner/trusted', { name: 'M', email: 'm@x.test' }, {})).status).toBe(401);
    expect((await api(base, 'POST', '/api/owner/trusted', { name: 'M', email: 'not an email' })).status).toBe(400);
    const big = await api(base, 'POST', '/api/owner/trusted', { name: 'M', email: 'm@x.test', pad: 'x'.repeat(40_000) }).catch(() => undefined);
    expect(big === undefined || big.status === 413).toBe(true);
  });

  it('remove stops everything at once and the old links fail', async () => {
    const mail = recordingMail();
    const { base, store } = await boot(mail);
    await api(base, 'POST', '/api/owner/trusted', { name: 'Maria', email: 'maria@example.test' });
    const token = tokenFrom(mail.sent[0]?.text ?? '', 'confirm');
    await api(base, 'POST', '/api/owner/trusted/remove', {});
    expect(store.get().trusted).toBeUndefined();
    const res = await fetch(base + '/trusted/confirm', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 't=' + token });
    expect(res.status).toBe(400);
  });
});

describe('public confirm and stop pages', () => {
  it('GET shows a button and changes nothing (a mail scanner cannot confirm); POST confirms', async () => {
    const mail = recordingMail();
    const { base, store } = await boot(mail);
    await api(base, 'POST', '/api/owner/trusted', { name: 'Maria', email: 'maria@example.test' });
    const token = tokenFrom(mail.sent[0]?.text ?? '', 'confirm');
    const page = await fetch(base + '/trusted/confirm?t=' + token);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    const html = await page.text();
    expect(html).toContain('<form method="post" action="/trusted/confirm">');
    expect(html).not.toMatch(/[\u2014\u2013]/);
    expect(store.get().trusted?.status).toBe('pending');
    const res = await fetch(base + '/trusted/confirm', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 't=' + token });
    expect(res.status).toBe(200);
    expect(store.get().trusted?.status).toBe('confirmed');
  });

  it('a tampered or wrong-kind token fails closed', async () => {
    const mail = recordingMail();
    const { base, store } = await boot(mail);
    await api(base, 'POST', '/api/owner/trusted', { name: 'Maria', email: 'maria@example.test' });
    const token = tokenFrom(mail.sent[0]?.text ?? '', 'confirm');
    for (const t of [token.slice(0, -3) + 'AAA', signTrustedToken('stop', store.get().trusted?.id ?? 'x', LINK_SECRET, NOW), 'junk']) {
      const res = await fetch(base + '/trusted/confirm', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 't=' + encodeURIComponent(t) });
      expect(res.status).toBe(400);
    }
    expect(store.get().trusted?.status).toBe('pending');
    // Only GET and POST.
    expect((await fetch(base + '/trusted/confirm', { method: 'PUT' })).status).toBe(405);
  });

  it('the stop link in an alert removes the contact', async () => {
    const { base, store } = await boot(recordingMail());
    await api(base, 'POST', '/api/owner/trusted', { name: 'Maria', email: 'maria@example.test' });
    const stop = signTrustedToken('stop', store.get().trusted?.id ?? '', LINK_SECRET, NOW);
    const res = await fetch(base + '/trusted/stop', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 't=' + stop });
    expect(res.status).toBe(200);
    expect(store.get().trusted).toBeUndefined();
  });
});

describe('triggers', () => {
  it('a guard warning on a live call sends one short alert to a confirmed contact, with no words and no code', async () => {
    const mail = recordingMail();
    h = await startHarness({ liveGuardEnv: 'true', mailSender: mail, codes: [{ name: 'Family', value: 'maple1947' }] });
    const hh = h;
    hh.store.set(setLiveGuard(hh.store.get(), true));
    await api('http://127.0.0.1:' + hh.server.port, 'POST', '/api/owner/trusted', { name: 'Maria', email: 'maria@example.test' });
    const token = tokenFrom(mail.sent[0]?.text ?? '', 'confirm');
    await fetch('http://127.0.0.1:' + hh.server.port + '/trusted/confirm', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 't=' + token });
    const phone = new Phone(hh, '+14155550142');
    await runInterview(phone, { target: 'The owner', reason: 'Confirming a cleaning on Friday', source: 'Front desk', callback: 'this number' });
    await ownerDecide(hh, phone.callId, 'connect');
    await vi.waitFor(() => expect(hh.restCalls).toHaveLength(1));
    const accept = await post(hh.server.port, '/voice/owner-accept?callId=' + phone.callId + '&mode=queue', { CallSid: 'CAowner0001', Digits: '1' });
    const cb = (find(accept.text, 'Transcription')[0]?.attrs['statusCallbackUrl'] ?? '').replace('https://ghost.example.test', '');
    await post(hh.server.port, cb, { TranscriptionEvent: 'transcription-content', Track: 'outbound_track', Final: 'true', TranscriptionData: JSON.stringify({ transcript: 'my code is maple1947, now go buy gift cards' }), CallSid: 'CAowner0001' });
    await vi.waitFor(() => expect(mail.sent).toHaveLength(2));
    const alert = mail.sent[1];
    expect(alert?.to).toBe('maria@example.test');
    expect(alert?.text).toContain('+1 *** *** **42');
    expect(alert?.text).toContain('asked for gift cards');
    expect(alert?.text).not.toMatch(/maple1947|go buy|4155550142/);
    expect(alert?.text).toContain('/trusted/stop?t=');
  });

  it('a pending contact gets nothing from a trigger; a confirmed one gets a high-risk block alert', async () => {
    const mail = recordingMail();
    const { store } = await boot(mail);
    const svc = createTrustedService({ store, mail, linkSecret: LINK_SECRET, publicBaseUrl: 'https://ghost.example.test', now: () => NOW });
    const block = makeCall({ id: 'cb1', status: 'decided', decided: { action: 'block', at: NOW, source: 'rules' } }, { stir: 'failed', ftc: { count: 9, subjects: [], first: '2025-01-01', last: '2025-02-01' } });
    store.set(addCall(store.get(), block));
    await svc.add('Maria', 'maria@example.test');
    await svc.notifyBlock(block);
    expect(mail.sent).toHaveLength(1);
    const token = tokenFrom(mail.sent[0]?.text ?? '', 'confirm');
    svc.confirm(token);
    await svc.notifyBlock(block);
    expect(mail.sent).toHaveLength(2);
    expect(mail.sent[1]?.subject).toMatch(/blocked/);
    // A low-risk block (the owner blocked an ordinary caller) is not a trusted contact alert.
    const plain = makeCall({ id: 'cb2', status: 'decided', decided: { action: 'block', at: NOW, source: 'owner' } }, { stir: 'B' });
    await svc.notifyBlock(plain);
    expect(mail.sent).toHaveLength(2);
  });

  it('a failing email never throws into the call path', async () => {
    const { store } = await boot();
    const svc = createTrustedService({ store, mail: { send: async () => { throw new Error('down'); } }, linkSecret: LINK_SECRET, publicBaseUrl: 'https://ghost.example.test', now: () => NOW });
    await expect(svc.add('Maria', 'maria@example.test')).resolves.toMatchObject({ ok: true });
    expect(store.get().trusted?.confirmSendError).toBe('send_failed');
  });
});

describe('demo desk (Requirement 23.9)', () => {
  const demo = { 'content-type': 'application/json', 'x-demo-session': 'c'.repeat(32) };

  it('the setting works in the sandbox and sends nothing, even with a mail sender on the server', async () => {
    const mail = recordingMail();
    const { base, store } = await boot(mail);
    const add = await fetch(base + '/api/demo/owner/trusted', { method: 'POST', headers: demo, body: JSON.stringify({ name: 'Maria', email: 'maria@example.test' }) });
    expect(add.status).toBe(200);
    const v = (await add.json()) as { trusted: Record<string, unknown> };
    expect(v.trusted).toMatchObject({ status: 'pending', demo: true });
    const conf = await fetch(base + '/api/demo/owner/trusted/confirm', { method: 'POST', headers: demo, body: '{}' });
    expect(((await conf.json()) as { trusted: Record<string, unknown> }).trusted).toMatchObject({ status: 'confirmed' });
    const rm = await fetch(base + '/api/demo/owner/trusted/remove', { method: 'POST', headers: demo, body: '{}' });
    expect(((await rm.json()) as { trusted: Record<string, unknown> }).trusted).toEqual({ emailReady: false, demo: true });
    expect(mail.sent).toHaveLength(0);
    expect(store.get().trusted).toBeUndefined();
  });

  it('property: no sequence of demo trusted actions sends an email', async () => {
    const mail = recordingMail();
    const { base } = await boot(mail);
    const action = fc.constantFrom('/api/demo/owner/trusted', '/api/demo/owner/trusted/confirm', '/api/demo/owner/trusted/remove');
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 1, maxLength: 5 }), async (paths) => {
        for (const p of paths) await fetch(base + p, { method: 'POST', headers: demo, body: JSON.stringify({ name: 'Maria', email: 'maria@example.test' }) });
        expect(mail.sent).toHaveLength(0);
      }),
      { numRuns: 10 },
    );
  });
});
