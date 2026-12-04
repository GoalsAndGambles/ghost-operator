// GET /r/<code> (Requirement 39.7 to 39.9). Real server, real owner store, real signed links.
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { createShortLinker } from '../../src/owner/short-links.js';
import { REVIEW_LINK_TTL_MS, signReviewToken, verifyReviewToken } from '../../src/owner/links.js';

const SECRET = 'short-link-secret-0123456789abcdef';
const NOW = 1_800_000_000_000;
const clock = { now: NOW };
const servers: StartedServer[] = [];
const dirs: string[] = [];

afterEach(async () => {
  clock.now = NOW;
  for (const s of servers.splice(0)) await s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function boot(store = createOwnerStore()): Promise<{ port: number; store: ReturnType<typeof createOwnerStore> }> {
  const server = await startServer(0, { store, linkSecret: SECRET, now: () => clock.now, publicBaseUrl: 'https://ghost.example.test' });
  servers.push(server);
  return { port: server.port, store };
}

const get = (port: number, path: string, headers: Record<string, string> = {}): Promise<Response> =>
  fetch('http://127.0.0.1:' + String(port) + path, { redirect: 'manual', headers });

function makeCode(store: ReturnType<typeof createOwnerStore>, callId = 'c0123456789abcdef'): string {
  return createShortLinker(store, () => clock.now).shorten(callId, clock.now + REVIEW_LINK_TTL_MS);
}

describe('GET /r/<code>', () => {
  it('redirects with 302 to the signed review link for the same call, ending at the same time', async () => {
    const { port, store } = await boot();
    const code = makeCode(store);
    clock.now += 60_000;
    const res = await get(port, '/r/' + code);
    expect(res.status).toBe(302);
    const location = res.headers.get('location') ?? '';
    expect(location.startsWith('/owner.html#review=')).toBe(true);
    const verified = verifyReviewToken(location.split('#review=')[1] ?? '', SECRET, clock.now);
    expect(verified).toEqual({ ok: true, callId: 'c0123456789abcdef', expiresAt: NOW + REVIEW_LINK_TTL_MS });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('stops working when the 15 minutes are over, with the same page as an unknown code', async () => {
    const { port, store } = await boot();
    const code = makeCode(store);
    clock.now = NOW + REVIEW_LINK_TTL_MS - 1;
    expect((await get(port, '/r/' + code)).status).toBe(302);
    clock.now = NOW + REVIEW_LINK_TTL_MS;
    const expired = await get(port, '/r/' + code);
    const unknown = await get(port, '/r/AAAAAAAA');
    const badShape = await get(port, '/r/not-a-code');
    for (const r of [expired, unknown, badShape]) {
      expect(r.status).toBe(404);
      expect(r.headers.get('content-type')).toContain('text/html');
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('location')).toBeNull();
    }
    const [a, b, c] = [await expired.text(), await unknown.text(), await badShape.text()];
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(a).toContain('This link has expired.');
    expect(a).toContain('Open your owner desk from your bookmark.');
    expect(a).not.toMatch(/unknown|invalid|never|not found|no such|c0123456789abcdef|review=/i);
    expect(a).not.toMatch(/[\u2014\u2013]/);
  });

  it('a short link made for one call never opens another call', async () => {
    const { port, store } = await boot();
    const one = makeCode(store, 'call-one');
    const two = makeCode(store, 'call-two');
    for (const [code, id] of [[one, 'call-one'], [two, 'call-two']] as const) {
      const res = await get(port, '/r/' + code);
      const v = verifyReviewToken((res.headers.get('location') ?? '').split('#review=')[1] ?? '', SECRET, clock.now);
      expect(v.ok && v.callId).toBe(id);
    }
  });

  it('the redirect opens the review card, and the long link still works', async () => {
    const { port, store } = await boot();
    const code = makeCode(store);
    const res = await get(port, '/r/' + code);
    const token = (res.headers.get('location') ?? '').split('#review=')[1] ?? '';
    // The call is not stored, so the card says so, but the token itself is accepted (not 401).
    const card = await get(port, '/api/review/card', { authorization: 'Bearer ' + token });
    expect(card.status).not.toBe(401);
    const longToken = signReviewToken('c0123456789abcdef', SECRET, clock.now);
    expect((await get(port, '/api/review/card', { authorization: 'Bearer ' + longToken })).status).not.toBe(401);
  });

  it('is rate limited: the 31st request in a minute gets 429', async () => {
    const { port } = await boot();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await get(port, '/r/AAAAAAAA')).status);
    expect(statuses.slice(0, 30).every((s) => s === 404)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it('only answers GET', async () => {
    const { port, store } = await boot();
    const code = makeCode(store);
    const res = await fetch('http://127.0.0.1:' + String(port) + '/r/' + code, { method: 'POST', redirect: 'manual' });
    expect(res.status).not.toBe(302);
  });

  it('survives a restart when the owner file survives', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'short-link-'));
    dirs.push(dir);
    const file = join(dir, 'owner.json');
    const first = await boot(createOwnerStore(file));
    const code = makeCode(first.store);
    await servers.pop()?.close();
    const second = await boot(createOwnerStore(file));
    clock.now += 5 * 60_000;
    expect((await get(second.port, '/r/' + code)).status).toBe(302);
  });
});
