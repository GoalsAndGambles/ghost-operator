// The owner state lists real connected calls next to the waiting ones (Requirement 28.18).
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { connectedCalls, waitingCalls } from '../../src/server/owner-dashboard.js';
import { CONNECTED_WINDOW_MS } from '../../src/owner/call-stage.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const KEY = 'owner-key-for-tests-only';
let running: StartedServer | undefined;
afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

const connectedCall = (id: string, simulated = false, at = NOW) =>
  makeCall({ id, simulated, status: 'decided', decided: { action: 'connect', at, source: 'owner' } });

describe('connectedCalls', () => {
  it('lists real connected calls newest first and leaves out simulated, held, voicemail and old ones', () => {
    let s = addCall(emptyOwnerState, connectedCall('a', false, NOW));
    s = addCall(s, connectedCall('b', false, NOW + 5000));
    s = addCall(s, connectedCall('sim', true));
    s = addCall(s, makeCall({ id: 'held' }));
    s = addCall(s, makeCall({ id: 'vm', status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'owner' } }));
    s = addCall(s, connectedCall('old', false, NOW - CONNECTED_WINDOW_MS - 1));
    expect(connectedCalls(s, NOW + 6000).map((c) => c.id)).toEqual(['b', 'a']);
    expect(waitingCalls(s, NOW + 6000).map((c) => c.id)).toEqual(['held']);
  });
});

describe('GET /api/owner/state', () => {
  it('has the new connected list and keeps every old field', async () => {
    const store = createOwnerStore();
    store.set(addCall(addCall(emptyOwnerState, makeCall({ id: 'held' })), connectedCall('live')));
    running = await startServer(0, { store, linkSecret: 'test-secret-not-a-real-one-0001', ownerKey: KEY, now: () => NOW + 1000 });
    const r = await fetch('http://localhost:' + running.port + '/api/owner/state', { headers: { 'x-owner-key': KEY } });
    const body = (await r.json()) as Record<string, unknown>;
    expect((body['connected'] as { id: string }[]).map((c) => c.id)).toEqual(['live']);
    for (const k of ['log', 'waiting', 'allow', 'block', 'callbacks', 'codes', 'texts', 'settings', 'trusted', 'familyPhrase', 'guardWarnings', 'sms']) {
      expect(body, k).toHaveProperty(k);
    }
  });
});
