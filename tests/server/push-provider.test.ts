import { afterEach, describe, expect, it } from 'vitest';
import { Agent } from 'node:https';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { generateVAPIDKeys } from 'web-push';
import { createPushFactory, isVapidSubject } from '../../src/server/alert-providers.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addSubscription } from '../../src/owner/push.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import type { Alert } from '../../src/owner/alerts.js';

// A local HTTP server stands in for the browser vendor's push service. The real
// web-push package encrypts and posts to it. Nothing leaves this machine.
interface Hit {
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

let server: Server | undefined;

async function pushService(statusFor: (path: string) => number): Promise<{ hits: Hit[]; agent: Agent }> {
  const hits: Hit[] = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const path = req.url ?? '';
      hits.push({ path, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(statusFor(path));
      res.end();
    });
  });
  await new Promise<void>((r) => server?.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  // web-push always uses https. This agent makes the connection plain, to the local server.
  const agent = new Agent();
  (agent as unknown as { createConnection: unknown }).createConnection = () => connect({ host: '127.0.0.1', port });
  return { hits, agent };
}

afterEach(async () => {
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((r) => s.close(() => r()));
});

function browserKeys(): { p256dh: string; auth: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') };
}

const ALERT: Alert = {
  title: 'A caller is on hold',
  body: 'An unknown caller is waiting. Open the review card within 15 minutes to decide.',
  url: 'https://ghost.example.test/owner.html#review=abc.def',
};

function envWith(subject: string | undefined) {
  const k = generateVAPIDKeys();
  return { VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey, VAPID_SUBJECT: subject };
}

function storeWith(...endpoints: string[]) {
  const store = createOwnerStore();
  let state = emptyOwnerState;
  for (const e of endpoints) state = addSubscription(state, { endpoint: e, keys: browserKeys() }, 1);
  store.set(state);
  return store;
}

describe('web push provider (local test server, no real network)', () => {
  it('sends an encrypted, VAPID-signed push to every saved browser', async () => {
    const { hits, agent } = await pushService(() => 201);
    const store = storeWith('https://push.test.invalid/send/one', 'https://push.test.invalid/send/two');
    const provider = createPushFactory({ store, agent })(envWith('mailto:owner@example.test'));
    expect(provider.channel).toBe('push');
    await provider.send(ALERT);
    expect(hits.map((h) => h.path).sort()).toEqual(['/send/one', '/send/two']);
    for (const h of hits) {
      expect(String(h.headers['authorization'])).toMatch(/^vapid /i);
      expect(h.headers['content-encoding']).toBe('aes128gcm');
      expect(h.body.length).toBeGreaterThan(0);
      // The body is encrypted: the link is not readable on the wire.
      expect(h.body.toString('latin1')).not.toContain('review=');
    }
    expect(store.get().pushSubscriptions).toHaveLength(2);
  });

  it.each([404, 410])('removes a subscription that answers %i and keeps the others', async (status) => {
    const { hits, agent } = await pushService((p) => (p.endsWith('/gone') ? status : 201));
    const store = storeWith('https://push.test.invalid/send/gone', 'https://push.test.invalid/send/live');
    const provider = createPushFactory({ store, agent })(envWith('https://ghost.example.test'));
    await provider.send(ALERT);
    expect(hits).toHaveLength(2);
    expect(store.get().pushSubscriptions.map((s) => s.endpoint)).toEqual(['https://push.test.invalid/send/live']);
  });

  it('fails the send when the only subscription expired, so email can take over, and still removes it', async () => {
    const { agent } = await pushService(() => 410);
    const store = storeWith('https://push.test.invalid/send/gone');
    const provider = createPushFactory({ store, agent })(envWith('mailto:owner@example.test'));
    await expect(provider.send(ALERT)).rejects.toThrow(/push/);
    expect(store.get().pushSubscriptions).toEqual([]);
  });

  it('keeps a subscription after a server error and fails the send', async () => {
    const { agent } = await pushService(() => 500);
    const store = storeWith('https://push.test.invalid/send/slow');
    const provider = createPushFactory({ store, agent })(envWith('mailto:owner@example.test'));
    await expect(provider.send(ALERT)).rejects.toThrow('push: service answered 500');
    expect(store.get().pushSubscriptions).toHaveLength(1);
  });

  it('fails with no browsers saved, and with no valid subject, without any request', async () => {
    const { hits, agent } = await pushService(() => 201);
    await expect(createPushFactory({ store: storeWith(), agent })(envWith('mailto:owner@example.test')).send(ALERT)).rejects.toThrow(/no browser/);
    const store = storeWith('https://push.test.invalid/send/one');
    await expect(createPushFactory({ store, agent })(envWith(undefined)).send(ALERT)).rejects.toThrow(/VAPID_SUBJECT/);
    await expect(createPushFactory({ store, agent })(envWith('owner@example.test')).send(ALERT)).rejects.toThrow(/VAPID_SUBJECT/);
    expect(hits).toHaveLength(0);
  });

  it('accepts only mailto: and https: subjects', () => {
    expect(isVapidSubject('mailto:owner@example.test')).toBe(true);
    expect(isVapidSubject('https://ghost.example.test')).toBe(true);
    expect(isVapidSubject('http://ghost.example.test')).toBe(false);
    expect(isVapidSubject('owner@example.test')).toBe(false);
    expect(isVapidSubject(undefined)).toBe(false);
  });
});
