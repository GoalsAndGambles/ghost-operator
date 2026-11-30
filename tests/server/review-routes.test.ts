import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { signReviewToken } from '../../src/owner/links.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const SECRET = 'test-secret-not-a-real-one-0001';
let running: StartedServer | undefined;
let clock = NOW + 1000;

async function boot() {
  const store = createOwnerStore();
  store.set(addCall(emptyOwnerState, makeCall()));
  running = await startServer(0, { store, linkSecret: SECRET, now: () => clock });
  return { base: 'http://localhost:' + running.port, store };
}

afterEach(async () => {
  clock = NOW + 1000;
  if (running) await running.close();
  running = undefined;
});

const auth = (t: string) => ({ authorization: 'Bearer ' + t, 'content-type': 'application/json' });

describe('review routes', () => {
  it('shows the card for a valid link', async () => {
    const { base } = await boot();
    const t = signReviewToken('call-1', SECRET, NOW);
    const r = await fetch(base + '/api/review/card', { headers: auth(t) });
    expect(r.status).toBe(200);
    const body = (await r.json()) as { card: { callId: string; rows: unknown[] } };
    expect(body.card.callId).toBe('call-1');
    expect(body.card.rows.length).toBeGreaterThan(3);
  });

  it('refuses a missing, tampered, wrong-secret or expired link', async () => {
    const { base } = await boot();
    const good = signReviewToken('call-1', SECRET, NOW);
    const bad = [
      undefined,
      good.slice(0, -2) + (good.endsWith('AA') ? 'BB' : 'AA'),
      signReviewToken('call-1', 'another-secret-value-123456', NOW),
    ];
    for (const t of bad) {
      const r = await fetch(base + '/api/review/card', { headers: t === undefined ? {} : auth(t) });
      expect(r.status).toBe(401);
    }
    clock = NOW + 16 * 60 * 1000;
    const r = await fetch(base + '/api/review/card', { headers: auth(good) });
    expect(r.status).toBe(401);
    expect(((await r.json()) as { reason: string }).reason).toBe('expired');
  });

  it('records a decision once and refuses a second', async () => {
    const { base, store } = await boot();
    const t = signReviewToken('call-1', SECRET, NOW);
    const post = (action: unknown) =>
      fetch(base + '/api/review/decision', { method: 'POST', headers: auth(t), body: JSON.stringify({ action }) });
    expect((await post('nonsense')).status).toBe(400);
    const first = await post('block');
    expect(first.status).toBe(200);
    expect(store.get().calls['call-1']?.decided?.action).toBe('block');
    expect((await post('connect')).status).toBe(409);
    expect(store.get().calls['call-1']?.decided?.action).toBe('block');
  });

  it('a token for one call never opens another call', async () => {
    const { base } = await boot();
    const t = signReviewToken('other-call', SECRET, NOW);
    const r = await fetch(base + '/api/review/card', { headers: auth(t) });
    expect(r.status).toBe(404);
  });

  it('refuses a body that is too large', async () => {
    const { base } = await boot();
    const t = signReviewToken('call-1', SECRET, NOW);
    const r = await fetch(base + '/api/review/decision', {
      method: 'POST',
      headers: auth(t),
      body: JSON.stringify({ action: 'block', pad: 'x'.repeat(40_000) }),
    }).catch(() => undefined);
    expect(r === undefined || r.status === 413).toBe(true);
  });

  it('keeps dashboard paths closed without the owner key', async () => {
    const { base } = await boot();
    const r = await fetch(base + '/api/owner/state');
    expect([401, 404, 503]).toContain(r.status);
  });
});
