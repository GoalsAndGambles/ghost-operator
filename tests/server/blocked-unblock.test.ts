// Requirement 38.1: the Blocked calls page lists the block list, and Unblock goes through the owner key to the existing list
// route. Real server, real store; only the network port is local.
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addToList } from '../../src/owner/lists.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { NOW } from '../helpers/owner-fixtures.js';
import { renderBlocked } from '../../src/web/owner/render-simple.js';
import type { DashboardData } from '../../src/web/owner/render-dashboard.js';

const KEY = 'owner-key-for-tests-only';
const BLOCKED = '+14045550155';
let running: StartedServer | undefined;

async function boot() {
  const store = createOwnerStore();
  const added = addToList(emptyOwnerState, 'block', BLOCKED);
  if (!added.ok) throw new Error('setup');
  store.set(added.state);
  running = await startServer(0, { store, linkSecret: 'test-secret-not-a-real-one-0001', ownerKey: KEY, now: () => NOW + 1000 });
  return { base: 'http://localhost:' + running.port, store };
}

afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

const headers = (key: string) => ({ 'x-owner-key': key, 'content-type': 'application/json' });
const unblock = (base: string, key: string) =>
  fetch(base + '/api/owner/lists', { method: 'POST', headers: headers(key), body: JSON.stringify({ list: 'block', op: 'remove', number: BLOCKED }) });

describe('Blocked calls', () => {
  it('the page lists the stored block list with an Unblock button, then Unblock removes the number', async () => {
    const { base, store } = await boot();
    const state = (await (await fetch(base + '/api/owner/state', { headers: headers(KEY) })).json()) as DashboardData;
    expect(state.block).toEqual([BLOCKED]);
    expect(renderBlocked(state)).toContain('data-list="block" data-remove="' + BLOCKED + '"');

    const r = await unblock(base, KEY);
    expect(r.status).toBe(200);
    const after = (await r.json()) as DashboardData;
    expect(after.block).toEqual([]);
    expect(store.get().block).toEqual([]);
    expect(renderBlocked(after)).toContain('No numbers are blocked.');
  });

  it('Unblock without the owner key, or with a wrong one, changes nothing', async () => {
    const { base, store } = await boot();
    expect((await unblock(base, 'wrong-key')).status).toBe(401);
    expect((await fetch(base + '/api/owner/lists', { method: 'POST', body: JSON.stringify({ list: 'block', op: 'remove', number: BLOCKED }) })).status).toBe(401);
    expect(store.get().block).toEqual([BLOCKED]);
  });
});
