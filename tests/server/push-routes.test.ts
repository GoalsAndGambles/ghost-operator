import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { existsSync, readFileSync } from 'node:fs';

const KEY = 'owner-key-for-tests-only';
const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: KEYS };
let running: StartedServer | undefined;

async function boot(vapidPublicKey?: string) {
  const store = createOwnerStore();
  running = await startServer(0, { store, linkSecret: 'test-secret-not-a-real-one-0001', ownerKey: KEY, vapidPublicKey });
  return { base: 'http://localhost:' + running.port, store };
}

afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

const headers = (key = KEY) => ({ 'x-owner-key': key, 'content-type': 'application/json' });

describe('call alert routes (owner key)', () => {
  it('reports whether push is set up, with the public key only', async () => {
    const off = await boot();
    expect(await (await fetch(off.base + '/api/owner/push/config', { headers: headers() })).json()).toMatchObject({ enabled: false, publicKey: null });
    await running?.close();
    const on = await boot('PUBLIC-KEY-VALUE');
    expect(await (await fetch(on.base + '/api/owner/push/config', { headers: headers() })).json()).toMatchObject({ enabled: true, publicKey: 'PUBLIC-KEY-VALUE' });
  });

  it('saves a subscription behind the owner key, once per endpoint', async () => {
    const { base, store } = await boot('PUBLIC-KEY-VALUE');
    const send = (key = KEY, subscription: unknown = SUB) =>
      fetch(base + '/api/owner/push/subscribe', { method: 'POST', headers: headers(key), body: JSON.stringify({ subscription }) });
    expect((await send('wrong')).status).toBe(401);
    expect(store.get().pushSubscriptions).toHaveLength(0);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect(store.get().pushSubscriptions).toHaveLength(1);
    expect(store.get().pushSubscriptions[0]?.endpoint).toBe(SUB.endpoint);
  });

  it('refuses an unusable subscription, and every save when push is off', async () => {
    const on = await boot('PUBLIC-KEY-VALUE');
    const bad = await fetch(on.base + '/api/owner/push/subscribe', { method: 'POST', headers: headers(), body: JSON.stringify({ subscription: { endpoint: 'http://127.0.0.1/x', keys: KEYS } }) });
    expect(bad.status).toBe(400);
    await running?.close();
    const off = await boot();
    const r = await fetch(off.base + '/api/owner/push/subscribe', { method: 'POST', headers: headers(), body: JSON.stringify({ subscription: SUB }) });
    expect(r.status).toBe(503);
  });
});

describe('service worker', () => {
  it('is a file the build copies to the site root, and it opens only same-site links', () => {
    const src = readFileSync('public/sw.js', 'utf8');
    expect(src).toContain("addEventListener('push'");
    expect(src).toContain("addEventListener('notificationclick'");
    expect(src).toContain('candidate.origin === self.location.origin');
    if (existsSync('dist/sw.js')) expect(readFileSync('dist/sw.js', 'utf8')).toContain('showNotification');
  });
});
