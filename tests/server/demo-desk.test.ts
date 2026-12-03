// The judge demo desk: the owner dashboard with fictional data, in a per-visitor in-memory
// sandbox on the server. It must never read or write the real owner store, never need
// OWNER_KEY, and never use a paid service. The real /api/owner routes keep their key check.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type AppOptions, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addToList } from '../../src/owner/lists.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { parseStallBank } from '../../src/decoy/stall.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const KEY = 'owner-key-for-tests-only';
const SESSION_A = 'a'.repeat(32);
const SESSION_B = 'b'.repeat(32);

let running: StartedServer | undefined;
let dir: string | undefined;

afterEach(async () => {
  if (running) await running.close();
  running = undefined;
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

async function boot(options: AppOptions = {}): Promise<string> {
  running = await startServer(0, { linkSecret: 'test-secret-not-a-real-one-0001', now: () => NOW + 1000, ...options });
  return 'http://localhost:' + running.port;
}

const demo = (session: string | null = SESSION_A) => ({
  'content-type': 'application/json',
  ...(session === null ? {} : { 'x-demo-session': session }),
});
const get = (base: string, path: string, session: string | null = SESSION_A) => fetch(base + path, { headers: demo(session) });
const post = (base: string, path: string, body: unknown, session: string | null = SESSION_A) =>
  fetch(base + path, { method: 'POST', headers: demo(session), body: JSON.stringify(body) });

interface View {
  ok: boolean;
  demo?: boolean;
  log: { callId: string; number: string; action: string; reportReady: boolean; filed: Record<string, number> }[];
  allow: string[];
  block: string[];
  callbacks: { id: string }[];
  codes: { id: string; name: string; status: string }[];
}

describe('demo desk, no key and no setup', () => {
  it('opens on a bare server (no OWNER_KEY, no store file) with fictional data in every list', async () => {
    const base = await boot();
    const r = await get(base, '/api/demo/owner/state');
    expect(r.status).toBe(200);
    const v = (await r.json()) as View;
    expect(v.log.length).toBeGreaterThanOrEqual(3);
    expect(v.log.some((e) => e.reportReady)).toBe(true);
    expect(v.allow.length).toBeGreaterThanOrEqual(1);
    expect(v.block.length).toBeGreaterThanOrEqual(1);
    expect(v.callbacks.length).toBeGreaterThanOrEqual(1);
    expect(v.codes.length).toBeGreaterThanOrEqual(1);
    // Every number is a fictional 555 number.
    for (const n of [...v.allow, ...v.block, ...v.log.map((e) => e.number)]) expect(n).toMatch(/^\+1\d{3}5550\d{3}$/);
  });

  it('needs a demo session id and refuses a malformed one', async () => {
    const base = await boot();
    expect((await get(base, '/api/demo/owner/state', null)).status).toBe(400);
    expect((await get(base, '/api/demo/owner/state', 'not a session id!')).status).toBe(400);
  });

  it('keeps each visitor in a sandbox of their own', async () => {
    const base = await boot();
    await post(base, '/api/demo/owner/lists', { list: 'allow', op: 'add', number: '404 555 0177' });
    const mine = (await (await get(base, '/api/demo/owner/state')).json()) as View;
    const theirs = (await (await get(base, '/api/demo/owner/state', SESSION_B)).json()) as View;
    expect(mine.allow).toContain('+14045550177');
    expect(theirs.allow).not.toContain('+14045550177');
  });

  it('allow list, block list, callbacks and reports change inside the sandbox', async () => {
    const base = await boot();
    const added = (await (await post(base, '/api/demo/owner/lists', { list: 'block', op: 'add', number: '+14045550188' })).json()) as View;
    expect(added.block).toContain('+14045550188');
    const removed = (await (await post(base, '/api/demo/owner/lists', { list: 'block', op: 'remove', number: '+14045550188' })).json()) as View;
    expect(removed.block).not.toContain('+14045550188');
    expect((await post(base, '/api/demo/owner/lists', { list: 'allow', op: 'add', number: 'nope' })).status).toBe(400);

    const before = (await (await get(base, '/api/demo/owner/state')).json()) as View;
    const cb = before.callbacks[0] as { id: string };
    const afterCb = (await (await post(base, '/api/demo/owner/callbacks/remove', { id: cb.id })).json()) as View;
    expect(afterCb.callbacks.find((c) => c.id === cb.id)).toBeUndefined();

    const reportCall = before.log.find((e) => e.reportReady) as View['log'][number];
    const rep = await get(base, '/api/demo/owner/report?id=' + encodeURIComponent(reportCall.callId) + '&tz=UTC');
    expect(rep.status).toBe(200);
    const draft = (await rep.json()) as { draft: { simulated: boolean; ftc: { text: string } } };
    expect(draft.draft.simulated).toBe(true);
    const marked = (await (await post(base, '/api/demo/owner/report/filed', { id: reportCall.callId, kind: 'ftc' })).json()) as View;
    expect(marked.log.find((e) => e.callId === reportCall.callId)?.filed['ftc']).toBeTypeOf('number');
  });

  it('the card of a demo call is labeled simulated', async () => {
    const base = await boot();
    const v = (await (await get(base, '/api/demo/owner/state')).json()) as View;
    const r = await get(base, '/api/demo/owner/card?id=' + encodeURIComponent((v.log[0] as View['log'][number]).callId));
    expect(r.status).toBe(200);
    expect(((await r.json()) as { card: { simulated: boolean } }).card.simulated).toBe(true);
  });

  it('access codes follow the real rules: the value is never sent back, a duplicate and a bad value are refused, revoke works', async () => {
    const base = await boot();
    const made = await post(base, '/api/demo/owner/codes', { name: 'Neighbor', value: '482913' });
    expect(made.status).toBe(200);
    const text = await made.text();
    expect(text).not.toContain('482913');
    const v = JSON.parse(text) as View;
    const mine = v.codes.find((c) => c.name === 'Neighbor') as { id: string; status: string };
    expect(mine.status).toBe('active');
    expect((await post(base, '/api/demo/owner/codes', { name: 'Again', value: '482913' })).status).toBe(400);
    expect((await post(base, '/api/demo/owner/codes', { name: 'Short', value: 'ab' })).status).toBe(400);
    expect((await post(base, '/api/demo/owner/codes', { name: 'Past', value: '135790', expiresAt: 1 })).status).toBe(400);
    const revoked = (await (await post(base, '/api/demo/owner/codes/revoke', { id: mine.id })).json()) as View;
    expect(revoked.codes.find((c) => c.id === mine.id)?.status).toBe('revoked');
    // No route returns a stored code value or hash.
    const all = JSON.stringify(await (await get(base, '/api/demo/owner/state')).json());
    expect(all).not.toMatch(/482913|"hash"|"salt"/);
  });

  it('caps the sandbox: lists, codes, and the number of visitors', async () => {
    const base = await boot({ demoDesk: { maxSessions: 2, maxListEntries: 12, maxCodes: 4 } });
    let last = 200;
    for (let i = 0; i < 20; i++) last = (await post(base, '/api/demo/owner/lists', { list: 'allow', op: 'add', number: '+1404555' + String(1000 + i).padStart(4, '0') })).status;
    expect(last).toBe(400);
    for (let i = 0; i < 10; i++) last = (await post(base, '/api/demo/owner/codes', { name: 'C' + String(i), value: String(100000 + i) })).status;
    expect(last).toBe(400);
    expect((await get(base, '/api/demo/owner/state', SESSION_B)).status).toBe(200);
    expect((await get(base, '/api/demo/owner/state', 'c'.repeat(32))).status).toBe(503);
    // A visitor already in the sandbox is not turned away.
    expect((await get(base, '/api/demo/owner/state', SESSION_A)).status).toBe(200);
  });

  it('a sandbox expires, and a new visit starts from the fictional data again', async () => {
    let clock = NOW;
    const base = await boot({ now: () => clock, demoDesk: { ttlMs: 60_000 } });
    await post(base, '/api/demo/owner/lists', { list: 'allow', op: 'add', number: '+14045550166' });
    clock += 30_000;
    expect(((await (await get(base, '/api/demo/owner/state')).json()) as View).allow).toContain('+14045550166');
    clock += 61_000;
    expect(((await (await get(base, '/api/demo/owner/state')).json()) as View).allow).not.toContain('+14045550166');
  });

  it('is rate limited per client', async () => {
    const base = await boot({ demoDesk: { requestsPerMinute: 10 } });
    const statuses: number[] = [];
    for (let i = 0; i < 14; i++) statuses.push((await get(base, '/api/demo/owner/state')).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses.slice(10).every((s) => s === 429)).toBe(true);
  });

  it('only the dashboard routes a visitor needs exist: no decision, push or unknown route', async () => {
    const base = await boot();
    expect((await post(base, '/api/demo/owner/decision', { id: 'x', action: 'connect' })).status).toBe(404);
    expect((await post(base, '/api/demo/owner/push/subscribe', { subscription: {} })).status).toBe(404);
    expect((await get(base, '/api/demo/owner/push/config')).status).toBe(404);
    expect((await get(base, '/api/demo/nothing')).status).toBe(404);
  });
});

describe('demo desk, own voice', () => {
  const stallBank = (() => {
    const loaded = parseStallBank(JSON.parse(readFileSync('config/stall-bank.json', 'utf8')) as unknown);
    if (!loaded.ok) throw new Error('stall bank fixture is invalid');
    return loaded.bank;
  })();

  it('shows the phrase list with nothing recorded, and refuses every write with "Recording is off in the demo"', async () => {
    const base = await boot({ stallBank });
    const r = await get(base, '/api/demo/owner/voice');
    expect(r.status).toBe(200);
    const v = (await r.json()) as { demo: boolean; consent: unknown; mimicMode: boolean; lines: { text: string; recorded: boolean }[] };
    expect(v.demo).toBe(true);
    expect(v.consent).toBeNull();
    expect(v.mimicMode).toBe(false);
    expect(v.lines.length).toBeGreaterThan(0);
    expect(v.lines.every((l) => !l.recorded)).toBe(true);
    for (const path of ['/api/demo/owner/voice/consent?name=Sam', '/api/demo/owner/voice/clip/hello?session=x&confirmed=yes', '/api/demo/owner/voice/delete-all']) {
      const w = await fetch(base + path, { method: 'POST', headers: { 'x-demo-session': SESSION_A, 'content-type': 'audio/wav' }, body: new Uint8Array(64) });
      expect(w.status, path).toBe(403);
      expect(((await w.json()) as { error: string }).error).toBe('Recording is off in the demo.');
    }
    // Still nothing recorded after the attempts.
    const after = (await (await get(base, '/api/demo/owner/voice')).json()) as { consent: unknown };
    expect(after.consent).toBeNull();
  });
});

describe('demo desk, scam network tab', () => {
  it('serves simulated hotspots, recent numbers and an evidence pack, with no key', async () => {
    const base = await boot();
    const h = await get(base, '/api/demo/exchange/hotspots');
    expect(h.status).toBe(200);
    expect(JSON.stringify(await h.json()).toLowerCase()).toContain('simulated');
    const recent = (await (await get(base, '/api/demo/exchange/signals/recent?limit=5')).json()) as { signals: unknown[] };
    expect(recent.signals.length).toBeGreaterThan(0);
    const pack = await get(base, '/api/demo/exchange/evidence/%2B14045550301');
    expect(pack.status).toBe(200);
    expect(((await pack.json()) as { simulated: boolean }).simulated).toBe(true);
  });

  it('cannot write signals, reports or a watch list through the demo path', async () => {
    const base = await boot();
    expect((await post(base, '/api/demo/exchange/signals', { signal: {}, signature: 'x' })).status).toBe(404);
    expect((await post(base, '/api/demo/exchange/reports', {})).status).toBe(404);
    expect((await post(base, '/api/demo/exchange/watchlist', {})).status).toBe(404);
  });
});

describe('demo desk leaves the real owner store alone', () => {
  it('byte for byte: every demo action leaves the owner file and the live store unchanged', async () => {
    dir = mkdtempSync(join(tmpdir(), 'ghost-demo-'));
    const file = join(dir, 'owner.json');
    const seeded = addToList(addCall(emptyOwnerState, makeCall({ id: 'real-1' })), 'allow', '+14045550100');
    if (!seeded.ok) throw new Error('fixture');
    writeFileSync(file, JSON.stringify(seeded.state), 'utf8');
    const store = createOwnerStore(file);
    const before = readFileSync(file);
    const beforeState = store.get();
    const base = await boot({ store, ownerKey: KEY, stallBank: undefined });

    await get(base, '/api/demo/owner/state');
    await post(base, '/api/demo/owner/lists', { list: 'allow', op: 'add', number: '+14045550177' });
    await post(base, '/api/demo/owner/lists', { list: 'block', op: 'add', number: '+14045550178' });
    await post(base, '/api/demo/owner/codes', { name: 'Demo friend', value: 'friend2026' });
    const v = (await (await get(base, '/api/demo/owner/state')).json()) as View;
    await post(base, '/api/demo/owner/codes/revoke', { id: (v.codes[0] as { id: string }).id });
    await post(base, '/api/demo/owner/callbacks/remove', { id: (v.callbacks[0] as { id: string }).id });
    await post(base, '/api/demo/owner/report/filed', { id: (v.log.find((e) => e.reportReady) as View['log'][number]).callId, kind: 'dnc' });
    await post(base, '/api/demo/owner/text/review', { text: 'Pay now at http://evil.example/pay or call +14045550199' });
    await post(base, '/api/demo/owner/lists', { list: 'allow', op: 'remove', number: '+14045550177' });
    await get(base, '/api/demo/owner/voice');
    await fetch(base + '/api/demo/owner/voice/delete-all', { method: 'POST', headers: { 'x-demo-session': SESSION_A } });
    await get(base, '/api/demo/exchange/hotspots');

    expect(readFileSync(file).equals(before)).toBe(true);
    expect(store.get()).toBe(beforeState);
    // The real owner desk does not show anything from the demo.
    const real = await fetch(base + '/api/owner/state', { headers: { 'x-owner-key': KEY } });
    const body = (await real.json()) as View;
    expect(body.allow).toEqual(['+14045550100']);
    expect(JSON.stringify(body)).not.toMatch(/friend2026|Demo friend|Simulated/);
  });

  it('demo requests never reach a lookup, even when lookups are configured', async () => {
    const calls: string[] = [];
    const spy = {
      has: () => false,
      lookup: () => {
        calls.push('lookup');
        return Promise.reject(new Error('paid lookup used in the demo'));
      },
    };
    const base = await boot({ ownerKey: KEY, lookups: { twilio: spy as never, ftc: spy as never }, allowLookup: () => true });
    await post(base, '/api/demo/owner/text/review', { text: 'Call +14045550199 or +14045550198 now' });
    await get(base, '/api/demo/owner/state');
    expect(calls).toEqual([]);
  });

  it('a demo number is not in the real allow list that screens real calls', async () => {
    const store = createOwnerStore();
    const base = await boot({ store, ownerKey: KEY });
    await post(base, '/api/demo/owner/lists', { list: 'block', op: 'add', number: '+14045550166' });
    expect(store.get().block).toEqual([]);
    expect(store.get().allow).toEqual([]);
    expect(store.get().codes).toEqual([]);
  });
});

describe('real /api/owner routes keep their key check', () => {
  const routes: readonly { method: 'GET' | 'POST'; path: string }[] = [
    { method: 'GET', path: '/api/owner/state' },
    { method: 'GET', path: '/api/owner/push/config' },
    { method: 'GET', path: '/api/owner/card?id=x' },
    { method: 'GET', path: '/api/owner/report?id=x' },
    { method: 'GET', path: '/api/owner/voice' },
    { method: 'POST', path: '/api/owner/decision' },
    { method: 'POST', path: '/api/owner/lists' },
    { method: 'POST', path: '/api/owner/codes' },
    { method: 'POST', path: '/api/owner/codes/revoke' },
    { method: 'POST', path: '/api/owner/text/review' },
    { method: 'POST', path: '/api/owner/callbacks/remove' },
    { method: 'POST', path: '/api/owner/report/filed' },
    { method: 'POST', path: '/api/owner/push/subscribe' },
    { method: 'POST', path: '/api/owner/voice/consent?name=Sam' },
    { method: 'POST', path: '/api/owner/voice/clip/hello?session=x&confirmed=yes' },
    { method: 'POST', path: '/api/owner/voice/delete-all' },
  ];

  it('returns 401 for every route without the key, even with a demo session header', async () => {
    const base = await boot({ ownerKey: KEY });
    for (const r of routes) {
      const attempts: Record<string, string>[] = [{}, { 'x-demo-session': SESSION_A }, { 'x-owner-key': 'wrong' }];
      for (const headers of attempts) {
        const res = await fetch(base + r.path, { method: r.method, headers: { 'content-type': 'application/json', ...headers }, body: r.method === 'POST' ? '{}' : undefined });
        expect(res.status, r.method + ' ' + r.path + ' ' + JSON.stringify(headers)).toBe(401);
      }
    }
  });

  it('stays off (503) when no OWNER_KEY is set, and the demo does not turn it on', async () => {
    const base = await boot();
    await get(base, '/api/demo/owner/state');
    for (const r of routes) {
      const res = await fetch(base + r.path, { method: r.method, headers: { 'x-demo-session': SESSION_A }, body: r.method === 'POST' ? '{}' : undefined });
      expect(res.status, r.method + ' ' + r.path).toBe(503);
    }
  });

  it('the owner key still opens the real routes', async () => {
    const base = await boot({ ownerKey: KEY });
    expect((await fetch(base + '/api/owner/state', { headers: { 'x-owner-key': KEY } })).status).toBe(200);
  });
});

describe('demo desk text switches (Requirement 38)', () => {
  type Panel = Record<string, { on: boolean; available: boolean; reason?: string }>;
  const panelOf = async (r: Response): Promise<Panel> => ((await r.json()) as { settingsPanel: Panel }).settingsPanel;

  it('shows the owner text alert and the caller text check as off and unavailable, with the no-sender reason', async () => {
    const base = await boot();
    const panel = await panelOf(await get(base, '/api/demo/owner/state'));
    for (const key of ['ownerSmsAlerts', 'callerTextCheck']) {
      expect(panel[key]?.on, key).toBe(false);
      expect(panel[key]?.available, key).toBe(false);
      expect(panel[key]?.reason, key).toContain('No text sender is built into this server yet.');
    }
    expect(panel['codesOn']?.available).toBe(true);
    expect(panel['pushAlerts']?.available).toBe(true);
  });

  it('a request to turn either on changes nothing the desk shows', async () => {
    const base = await boot();
    for (const key of ['ownerSmsAlerts', 'callerTextCheck']) {
      const panel = await panelOf(await post(base, '/api/demo/owner/settings', { [key]: true }));
      expect(panel[key]?.on, key).toBe(false);
      expect(panel[key]?.available, key).toBe(false);
    }
  });

  it('the confirm-contact answer reads the same way', async () => {
    const base = await boot();
    const panel = await panelOf(await post(base, '/api/demo/owner/trusted/confirm', {}));
    expect(panel['ownerSmsAlerts']?.available).toBe(false);
    expect(panel['callerTextCheck']?.available).toBe(false);
  });
});