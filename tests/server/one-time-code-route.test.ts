// Requirements 35.7 and 35.10 to 35.13 through the owner API. Real server, real store.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addAccessCode } from '../../src/owner/lists.js';
import { emptyOwnerState } from '../../src/owner/state.js';

const KEY = 'owner-key-for-tests-only';
const NOW = Date.parse('2026-12-02T15:00:00Z');
const HOUR = 60 * 60 * 1000;
let running: StartedServer | undefined;

async function boot(seed?: (s: typeof emptyOwnerState) => typeof emptyOwnerState) {
  const store = createOwnerStore();
  if (seed !== undefined) store.set(seed(emptyOwnerState));
  running = await startServer(0, {
    store,
    linkSecret: 'test-secret-not-a-real-one-0001',
    ownerKey: KEY,
    now: () => NOW,
    ghostNumber: '+14045550199',
  });
  return { base: 'http://localhost:' + running.port, store };
}
afterEach(async () => {
  vi.restoreAllMocks();
  if (running) await running.close();
  running = undefined;
});

const headers = (key = KEY) => ({ 'x-owner-key': key, 'content-type': 'application/json' });
const post = (base: string, path: string, body: unknown, key = KEY) =>
  fetch(base + path, { method: 'POST', headers: headers(key), body: JSON.stringify(body) });

interface TempReply {
  ok: boolean;
  oneTimeCode?: { id: string; name: string; value: string; shareLine: string; expiresAt: number };
  codes: { id: string; name: string; temporary?: boolean; used?: boolean; status: string; expiresAt?: number }[];
  codeNote?: string;
  error?: string;
}

describe('POST /api/owner/codes/temporary', () => {
  it('needs the owner key', async () => {
    const { base } = await boot();
    expect((await post(base, '/api/owner/codes/temporary', { name: 'Sam' }, 'wrong')).status).toBe(401);
    const bare = await fetch(base + '/api/owner/codes/temporary', { method: 'POST', body: '{}' });
    expect(bare.status).toBe(401);
  });

  it('makes a 6 digit code, shows it once with a share line, and expires in 24 hours by default', async () => {
    const { base } = await boot();
    const r = await post(base, '/api/owner/codes/temporary', { name: 'Plumber' });
    expect(r.status).toBe(200);
    const body = (await r.json()) as TempReply;
    const code = body.oneTimeCode;
    expect(code?.value).toMatch(/^\d{6}$/);
    expect(code?.shareLine).toBe('Call +14045550199 and type ' + code?.value + ' when asked.');
    expect(code?.expiresAt).toBe(NOW + 24 * HOUR);
    expect(code?.shareLine).not.toMatch(/[\u2013\u2014]/);
    expect(body.codes[0]).toMatchObject({ name: 'Plumber', temporary: true, used: false, status: 'active' });
  });

  it('accepts 1 hour, 24 hours and 7 days and nothing else', async () => {
    const { base } = await boot();
    for (const [k, ms] of [['1h', HOUR], ['24h', 24 * HOUR], ['7d', 7 * 24 * HOUR]] as const) {
      const body = (await (await post(base, '/api/owner/codes/temporary', { name: 'A', expiresIn: k })).json()) as TempReply;
      expect(body.oneTimeCode?.expiresAt).toBe(NOW + ms);
    }
    const bad = await post(base, '/api/owner/codes/temporary', { name: 'A', expiresIn: '30d' });
    expect(bad.status).toBe(400);
    expect((await post(base, '/api/owner/codes/temporary', { name: '' })).status).toBe(400);
  });

  it('never stores, returns again or logs the value', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const writes: string[] = [];
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(((c: unknown) => (writes.push(String(c)), true)) as never);
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(((c: unknown) => (writes.push(String(c)), true)) as never);
    const { base, store } = await boot();
    const made = (await (await post(base, '/api/owner/codes/temporary', { name: 'Courier' })).json()) as TempReply;
    const value = made.oneTimeCode?.value ?? 'missing';
    const state = await (await fetch(base + '/api/owner/state', { headers: headers() })).text();
    out.mockRestore();
    err.mockRestore();
    expect(value).toMatch(/^\d{6}$/);
    expect(state).not.toContain(value);
    expect(JSON.stringify(store.get())).not.toContain(value);
    for (const s of spies) for (const call of s.mock.calls) expect(JSON.stringify(call)).not.toContain(value);
    expect(writes.join('')).not.toContain(value);
  });

  it('lists the code with expiry and used, and the owner can revoke it', async () => {
    const { base } = await boot();
    const made = (await (await post(base, '/api/owner/codes/temporary', { name: 'Dog walker', expiresIn: '1h' })).json()) as TempReply;
    const id = made.oneTimeCode?.id;
    const state = (await (await fetch(base + '/api/owner/state', { headers: headers() })).json()) as TempReply;
    expect(state.codes.find((c) => c.id === id)).toMatchObject({ name: 'Dog walker', temporary: true, used: false, expiresAt: NOW + HOUR });
    const revoked = (await (await post(base, '/api/owner/codes/revoke', { id })).json()) as TempReply;
    expect(revoked.codes.find((c) => c.id === id)?.status).toBe('revoked');
  });
});

describe('new codes are 6 digits (Requirement 35.7)', () => {
  it('the code form refuses 4 digits, letters and 12 digit values, and accepts 6 digits', async () => {
    const { base } = await boot();
    for (const value of ['4821', 'maple1947', '12345678', '12345a', '']) {
      const r = await post(base, '/api/owner/codes', { name: 'Mom', value });
      expect(r.status).toBe(400);
      expect(((await r.json()) as TempReply).error).toContain('6 digit');
    }
    expect((await post(base, '/api/owner/codes', { name: 'Mom', value: '482913' })).status).toBe(200);
  });

  it('an old 4 digit code stays live and the desk shows a plain note suggesting 6 digits', async () => {
    const { base } = await boot((s) => {
      const r = addAccessCode(s, { name: 'Old', value: '4821' }, NOW);
      return r.ok ? r.state : s;
    });
    const state = (await (await fetch(base + '/api/owner/state', { headers: headers() })).json()) as TempReply;
    expect(state.codes[0]?.status).toBe('active');
    expect(state.codeNote).toContain('6 digit');
    expect(state.codeNote).not.toMatch(/[\u2013\u2014]/);
  });

  it('shows no note when every live code is 6 digits, and one time codes are not counted', async () => {
    const { base } = await boot();
    await post(base, '/api/owner/codes', { name: 'Mom', value: '482913' });
    await post(base, '/api/owner/codes/temporary', { name: 'Sam' });
    const state = (await (await fetch(base + '/api/owner/state', { headers: headers() })).json()) as TempReply;
    expect(state.codeNote).toBeUndefined();
  });
});
