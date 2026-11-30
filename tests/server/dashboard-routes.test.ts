import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const KEY = 'owner-key-for-tests-only';
let running: StartedServer | undefined;

async function boot(ownerKey: string | null = KEY) {
  const store = createOwnerStore();
  store.set(addCall(emptyOwnerState, makeCall()));
  running = await startServer(0, { store, linkSecret: 'test-secret-not-a-real-one-0001', ownerKey: ownerKey ?? undefined, now: () => NOW + 1000 });
  return { base: 'http://localhost:' + running.port, store };
}

afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

const h = (key = KEY) => ({ 'x-owner-key': key, 'content-type': 'application/json' });
const post = (base: string, path: string, body: unknown, key = KEY) =>
  fetch(base + path, { method: 'POST', headers: h(key), body: JSON.stringify(body) });

describe('dashboard routes', () => {
  it('is off, and says so, when no owner key is set', async () => {
    const { base } = await boot(null);
    const r = await fetch(base + '/api/owner/state', { headers: h() });
    expect(r.status).toBe(503);
  });

  it('refuses a wrong or missing key', async () => {
    const { base } = await boot();
    expect((await fetch(base + '/api/owner/state')).status).toBe(401);
    expect((await fetch(base + '/api/owner/state', { headers: h('wrong') })).status).toBe(401);
    expect((await fetch(base + '/api/owner/state', { headers: h(KEY + 'x') })).status).toBe(401);
  });

  it('lists, codes and callbacks round trip, and a code value never comes back', async () => {
    const { base, store } = await boot();
    const added = await post(base, '/api/owner/lists', { list: 'allow', op: 'add', number: '404 555 0100' });
    expect(added.status).toBe(200);
    expect(((await added.json()) as { allow: string[] }).allow).toEqual(['+14045550100']);
    expect((await post(base, '/api/owner/lists', { list: 'allow', op: 'add', number: 'nope' })).status).toBe(400);

    const code = await post(base, '/api/owner/codes', { name: 'Mom', value: 'zebra2026' });
    expect(code.status).toBe(200);
    const text = await code.text();
    expect(text).not.toContain('zebra2026');
    const body = JSON.parse(text) as { codes: { id: string; status: string }[] };
    expect(body.codes[0]?.status).toBe('active');
    expect(JSON.stringify(store.get())).not.toContain('zebra2026');

    const revoked = await post(base, '/api/owner/codes/revoke', { id: body.codes[0]?.id });
    expect(((await revoked.json()) as { codes: { status: string }[] }).codes[0]?.status).toBe('revoked');
    expect((await post(base, '/api/owner/codes/revoke', { id: 'missing' })).status).toBe(404);
  });

  it('shows a decided call in the log and opens its card', async () => {
    const { base, store } = await boot();
    const { decideCall } = await import('../../src/owner/state.js');
    const r = decideCall(store.get(), 'call-1', 'voicemail', NOW + 500);
    if (!r.ok) throw new Error('setup');
    store.set(r.state);
    const state = (await (await fetch(base + '/api/owner/state', { headers: h() })).json()) as { log: { callId: string; action: string }[] };
    expect(state.log).toMatchObject([{ callId: 'call-1', action: 'voicemail' }]);
    const card = await fetch(base + '/api/owner/card?id=call-1', { headers: h() });
    expect(card.status).toBe(200);
    expect((await fetch(base + '/api/owner/card?id=zzz', { headers: h() })).status).toBe(404);
  });
});
