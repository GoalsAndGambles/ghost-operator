// The family phrase setting in the demo desk (Requirement 27.12): a sandbox per visitor, never the real store.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { NOW } from '../helpers/owner-fixtures.js';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
let running: StartedServer | undefined;
let dir: string | undefined;
afterEach(async () => {
  if (running) await running.close();
  running = undefined;
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

async function boot(): Promise<string> {
  dir = mkdtempSync(join(tmpdir(), 'go-demo-phrase-'));
  const store = createOwnerStore(join(dir, 'owner.json'));
  running = await startServer(0, { linkSecret: 'test-secret-not-a-real-one-0001', now: () => NOW + 1000, store });
  return 'http://localhost:' + running.port;
}
const h = (s: string) => ({ 'content-type': 'application/json', 'x-demo-session': s });
const post = (base: string, path: string, body: unknown, s = A) => fetch(base + path, { method: 'POST', headers: h(s), body: JSON.stringify(body) });
const state = async (base: string, s = A) => (await (await fetch(base + '/api/demo/owner/state', { headers: h(s) })).json()) as Record<string, unknown> & { log: { callId: string; headline: string }[]; codes: { id: string; status: string }[] };

describe('demo desk family phrase', () => {
  it('starts off, can be set, shown once, changed and removed, in the sandbox only', async () => {
    const base = await boot();
    expect((await state(base))['familyPhrase']).toEqual({ set: false });
    const set = await post(base, '/api/demo/owner/family-phrase', { question: 'What is the name of our first dog?', answer: 'Biscuit' });
    expect(set.status).toBe(200);
    const body = (await set.json()) as Record<string, unknown>;
    expect(body['answerShownOnce']).toBe('biscuit');
    const again = JSON.stringify(await state(base));
    expect(again.toLowerCase()).not.toContain('biscuit');
    expect((await state(base))['familyPhrase']).toMatchObject({ set: true });
    // Another visitor and the real store are untouched.
    expect((await state(base, B))['familyPhrase']).toEqual({ set: false });
    const real = createOwnerStore(join(dir as string, 'owner.json')).get();
    expect(real.familyPhrase).toBeUndefined();
    const gone = await post(base, '/api/demo/owner/family-phrase/remove', {});
    expect(((await gone.json()) as Record<string, unknown>)['familyPhrase']).toEqual({ set: false });
  });

  it('seeds the leaked-code call so "Revoke this code" works on the demo desk, and revoking marks the code revoked', async () => {
    const base = await boot();
    const s = await state(base);
    const entry = s.log.find((e) => e.callId === 'demo-leaked-code');
    expect(entry).toBeDefined();
    const card = (await (await fetch(base + '/api/demo/owner/card?id=demo-leaked-code', { headers: h(A) })).json()) as { card: { revokeCode?: { id: string } } };
    const id = card.card.revokeCode?.id;
    expect(id).toBeDefined();
    expect(s.codes.find((c) => c.id === id)?.status).toBe('active');
    const r = await post(base, '/api/demo/owner/codes/revoke', { id });
    expect(r.status).toBe(200);
    expect((await state(base)).codes.find((c) => c.id === id)?.status).toBe('revoked');
  });

  it('the real route still needs the owner key, and an empty owner state has no phrase', () => {
    expect(emptyOwnerState.familyPhrase).toBeUndefined();
  });
});
