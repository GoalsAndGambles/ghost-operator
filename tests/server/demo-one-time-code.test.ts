// Requirement 35.10 in the judge demo desk: a one-time code is made in the visitor's own sandbox and never in the real store.
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { NOW } from '../helpers/owner-fixtures.js';

const SESSION = 'a'.repeat(32);
let running: StartedServer | undefined;
afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

describe('one-time codes in the demo desk', () => {
  it('works with no key, shows the value once, and leaves the real store alone', async () => {
    const store = createOwnerStore();
    running = await startServer(0, { store, linkSecret: 'test-secret-not-a-real-one-0001', now: () => NOW + 1000 });
    const base = 'http://localhost:' + running.port;
    const headers = { 'content-type': 'application/json', 'x-demo-session': SESSION };
    const made = await fetch(base + '/api/demo/owner/codes/temporary', { method: 'POST', headers, body: JSON.stringify({ name: 'Demo plumber' }) });
    expect(made.status).toBe(200);
    const body = (await made.json()) as { oneTimeCode?: { value: string; shareLine: string }; codes: { name: string; temporary?: boolean }[] };
    expect(body.oneTimeCode?.value).toMatch(/^\d{6}$/);
    expect(body.codes.find((c) => c.name === 'Demo plumber')?.temporary).toBe(true);
    const again = await (await fetch(base + '/api/demo/owner/state', { headers })).text();
    expect(again).not.toContain(body.oneTimeCode?.value ?? 'missing');
    expect(JSON.stringify(store.get())).not.toContain(body.oneTimeCode?.value ?? 'missing');
    expect(store.get().codes).toHaveLength(0);
  });
});