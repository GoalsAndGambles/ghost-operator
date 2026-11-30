import { afterEach, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { createServer as createNetServer, connect, type AddressInfo } from 'node:net';
import { Agent } from 'node:https';
import { createECDH, randomBytes } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { buildAlerterFromEnv } from '../../src/server/alert-providers.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addSubscription } from '../../src/owner/push.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import type { Alert } from '../../src/owner/alerts.js';

// Local servers stand in for the push service and the Resend API. No real network.
const servers: Server[] = [];
const children: ChildProcess[] = [];

afterEach(async () => {
  for (const c of children.splice(0)) c.kill();
  for (const s of servers.splice(0)) await new Promise<void>((r) => s.close(() => r()));
});

async function listen(handler: (path: string, headers: IncomingHttpHeaders) => number): Promise<{ port: number; hits: string[] }> {
  const hits: string[] = [];
  const s = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      hits.push(req.url ?? '');
      res.writeHead(handler(req.url ?? '', req.headers));
      res.end('{}');
    });
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return { port: (s.address() as AddressInfo).port, hits };
}

const ALERT: Alert = { title: 'A caller is on hold', body: 'Waiting.', url: 'https://ghost.example.test/owner.html#review=abc.def' };
const EMAIL_ENV = { ALERT_EMAIL_TO: 'owner@example.test', ALERT_EMAIL_API_KEY: 'test-email-key-not-real', ALERT_EMAIL_FROM: 'alerts@ghost.example.test' };

function pushEnv() {
  const k = generateVAPIDKeys();
  return { VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey, VAPID_SUBJECT: 'mailto:owner@example.test' };
}

function plainAgent(port: number): Agent {
  const agent = new Agent();
  (agent as unknown as { createConnection: unknown }).createConnection = () => connect({ host: '127.0.0.1', port });
  return agent;
}

function storeWithBrowser() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const store = createOwnerStore();
  store.set(addSubscription(emptyOwnerState, { endpoint: 'https://push.test.invalid/send/one', keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } }, 1));
  return store;
}

describe('alerter built from the environment', () => {
  it('has no alerter when no keys are set, or only half of a pair is set', () => {
    const store = createOwnerStore();
    expect(buildAlerterFromEnv({}, store)).toBeUndefined();
    expect(buildAlerterFromEnv({ VAPID_PUBLIC_KEY: 'x' }, store)).toBeUndefined();
    expect(buildAlerterFromEnv({ ALERT_EMAIL_TO: 'owner@example.test' }, store)).toBeUndefined();
    expect(buildAlerterFromEnv({ VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', ALERT_EMAIL_TO: '', ALERT_EMAIL_API_KEY: '' }, store)).toBeUndefined();
  });

  it('with both sets of keys, tries push first and falls back to email when push fails', async () => {
    const email = await listen(() => 200);
    const push = await listen(() => 201);
    // No browser is saved, so push fails and email must take over.
    const empty = buildAlerterFromEnv({ ...pushEnv(), ...EMAIL_ENV }, createOwnerStore(), { agent: plainAgent(push.port), emailApiUrl: 'http://127.0.0.1:' + String(email.port) + '/emails' });
    const result = await empty?.alert(ALERT);
    expect(result?.attempts.map((a) => a.channel + ':' + String(a.ok))).toEqual(['push:false', 'email:true']);
    expect(result?.channel).toBe('email');
    expect(push.hits).toHaveLength(0);
    expect(email.hits).toHaveLength(1);
  });

  it('with a saved browser, push delivers and email is not used', async () => {
    const email = await listen(() => 200);
    const push = await listen(() => 201);
    const alerter = buildAlerterFromEnv({ ...pushEnv(), ...EMAIL_ENV }, storeWithBrowser(), { agent: plainAgent(push.port), emailApiUrl: 'http://127.0.0.1:' + String(email.port) + '/emails' });
    const result = await alerter?.alert(ALERT);
    expect(result?.attempts.map((a) => a.channel + ':' + String(a.ok))).toEqual(['push:true']);
    expect(push.hits).toEqual(['/send/one']);
    expect(email.hits).toHaveLength(0);
  });

  it('with push keys only, a failed push is reported and nothing else is tried', async () => {
    const push = await listen(() => 201);
    const alerter = buildAlerterFromEnv(pushEnv(), createOwnerStore(), { agent: plainAgent(push.port) });
    const result = await alerter?.alert(ALERT);
    expect(result?.delivered).toBe(false);
    expect(result?.attempts.map((a) => a.channel)).toEqual(['push']);
  });

  it('with email keys only, email delivers', async () => {
    const email = await listen(() => 200);
    const alerter = buildAlerterFromEnv(EMAIL_ENV, createOwnerStore(), { emailApiUrl: 'http://127.0.0.1:' + String(email.port) + '/emails' });
    expect((await alerter?.alert(ALERT))?.delivered).toBe(true);
    expect(email.hits).toHaveLength(1);
  });
});

async function freePort(): Promise<number> {
  const s = createNetServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

// Start the real server entry as a child process with only the variables given.
async function startEntry(extra: Record<string, string>): Promise<number> {
  const port = await freePort();
  const blank: Record<string, string> = {};
  for (const name of ['OWNER_KEY', 'OWNER_LINK_SECRET', 'OWNER_DATA_FILE', 'EXCHANGE_DATA_FILE', 'TWILIO_AUTH_TOKEN', 'TWILIO_ACCOUNT_SID', 'PUBLIC_BASE_URL', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'ALERT_EMAIL_TO', 'ALERT_EMAIL_API_KEY', 'ALERT_EMAIL_FROM']) blank[name] = '';
  const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/server/index.ts'], {
    env: { ...process.env, ...blank, PORT: String(port), ...extra },
    stdio: 'ignore',
  });
  children.push(child);
  for (let i = 0; i < 100; i += 1) {
    try {
      const r = await fetch('http://127.0.0.1:' + String(port) + '/health');
      if (r.ok) return port;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('the server did not start');
}

describe('the server entry', () => {
  it('starts with no alert keys and the owner page says push is off', async () => {
    const port = await startEntry({ OWNER_KEY: 'owner-key-for-tests-only' });
    const r = await fetch('http://127.0.0.1:' + String(port) + '/api/owner/push/config', { headers: { 'x-owner-key': 'owner-key-for-tests-only' } });
    expect(await r.json()).toMatchObject({ ok: true, enabled: false, publicKey: null });
    expect((await fetch('http://127.0.0.1:' + String(port) + '/api/sim/scenarios')).status).toBe(200);
  }, 30_000);

  it('starts with push and email keys set and hands the page only the public key', async () => {
    const keys = pushEnv();
    const port = await startEntry({ OWNER_KEY: 'owner-key-for-tests-only', ...keys, ...EMAIL_ENV, OWNER_DATA_FILE: '' });
    const r = await fetch('http://127.0.0.1:' + String(port) + '/api/owner/push/config', { headers: { 'x-owner-key': 'owner-key-for-tests-only' } });
    const text = await r.text();
    expect(JSON.parse(text)).toMatchObject({ ok: true, enabled: true, publicKey: keys.VAPID_PUBLIC_KEY });
    expect(text).not.toContain(keys.VAPID_PRIVATE_KEY);
    expect(text).not.toContain(EMAIL_ENV.ALERT_EMAIL_API_KEY);
  }, 30_000);

  it('still starts when the VAPID subject is missing (push then fails per send, email can take over)', async () => {
    const { VAPID_SUBJECT: _omit, ...noSubject } = pushEnv();
    void _omit;
    const port = await startEntry({ ...noSubject });
    expect((await fetch('http://127.0.0.1:' + String(port) + '/health')).status).toBe(200);
  }, 30_000);
});
