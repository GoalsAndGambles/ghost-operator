import { request } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { startServer, type StartedServer } from '../../src/server/index.js';
import {
  createExchange,
  createExchangeStore,
  parseInstallKeys,
  seedSimulated,
  signReport,
  MAX_SIGNALS_PER_INSTALL_PER_DAY,
  type Exchange,
  type ExchangeStore,
  type ReportBody,
} from '../../src/server/exchange.js';
import { buildSignal, type SignalInput } from '../../src/network/signal.js';
import { createScamWatchFeed } from '../../src/lookup/scam-watch.js';
import { httpNetworkSource, lookupNetwork, NETWORK_TIMEOUT_MS, type NetworkSource } from '../../src/lookup/network.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const OWNER_KEY = 'owner-key-fixture';
const PUBLISH_KEY = 'publish-key-fixture';
const KEYS = parseInstallKeys('inst-a:key-aaaaaaaa,inst-b:key-bbbbbbbb,inst-c:key-cccccccc,inst-d:key-dddddddd');
const NUM = '+14045550401';

function http(
  port: number,
  method: string,
  path: string,
  opts: { json?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const data = opts.json !== undefined ? JSON.stringify(opts.json) : undefined;
    const req = request(
      {
        host: '127.0.0.1', port, method, path,
        headers: { ...(data === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }), ...opts.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, unknown> = {};
          try { json = JSON.parse(text) as Record<string, unknown>; } catch { /* not json */ }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

let started: StartedServer | undefined;
afterEach(async () => {
  if (started !== undefined) await started.close();
  started = undefined;
});

interface Rig { port: number; store: ExchangeStore; exchange: Exchange }

async function rig(over: { seed?: boolean; publishKey?: string; ownerKey?: string } = {}): Promise<Rig> {
  const store = createExchangeStore();
  if (over.seed === true) seedSimulated(store, NOW);
  const exchange = createExchange({
    store,
    now: () => NOW,
    installKeys: KEYS,
    publishKey: 'publishKey' in over ? over.publishKey : PUBLISH_KEY,
    ownerKey: 'ownerKey' in over ? over.ownerKey : OWNER_KEY,
  });
  started = await startServer(0, { exchange, now: () => NOW });
  return { port: started.port, store, exchange };
}

let n = 0;
function signedBody(installId: string, over: Partial<SignalInput> = {}): { signal: unknown; signature: string } {
  n += 1;
  const key = KEYS.get(installId) ?? 'unknown-key-xx';
  const s = buildSignal(
    {
      number: NUM, category: 'gift cards', decision: 'block', callerIdRating: 'failed', issuedAreaCode: '404',
      carrier: 'Simulated VoIP', lineType: 'voip', hourBucket: 10, installId, timestamp: NOW, nonce: 'nonce-' + String(n) + '-xxxx', ...over,
    },
    key,
  );
  return { signal: s.signal, signature: s.signature };
}

describe('Exchange signals (15.1, 15.8)', () => {
  it('accepts a signed signal and rejects a replay, a bad signature and an unknown install', async () => {
    const { port } = await rig();
    const body = signedBody('inst-a');
    expect((await http(port, 'POST', '/exchange/signals', { json: body })).status).toBe(200);
    expect((await http(port, 'POST', '/exchange/signals', { json: body })).status).toBe(409);
    const forged = signedBody('inst-b');
    expect((await http(port, 'POST', '/exchange/signals', { json: { ...forged, signature: 'ab'.repeat(32) } })).status).toBe(401);
    expect((await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-zzz') })).status).toBe(401);
  });

  it('refuses a signal that carries an owner number or transcript field', async () => {
    const { port } = await rig();
    const b = signedBody('inst-a') as { signal: Record<string, unknown>; signature: string };
    for (const field of ['ownerNumber', 'transcript', 'audio']) {
      const r = await http(port, 'POST', '/exchange/signals', { json: { ...b, signal: { ...b.signal, [field]: 'x' } } });
      expect(r.status).toBe(400);
    }
  });

  it('refuses a category that is not on the shared list', async () => {
    const { port } = await rig();
    const r = await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-a', { category: 'my neighbor Bob' }) });
    expect(r.status).toBe(400);
  });

  it('caps signals per install per day', async () => {
    const { exchange } = await rig();
    let last = 200;
    for (let i = 0; i < MAX_SIGNALS_PER_INSTALL_PER_DAY + 1; i += 1) {
      const num = '+1404555' + String(1000 + i);
      const b = signedBody('inst-a', { number: num });
      const r = exchange.acceptSignal({ signal: b.signal as never, signature: b.signature });
      last = r.ok ? 200 : r.status;
    }
    expect(last).toBe(429);
  });

  it('writes nothing when no install keys are set', async () => {
    const store = createExchangeStore();
    const exchange = createExchange({ store, now: () => NOW });
    const b = signedBody('inst-a');
    expect(exchange.acceptSignal({ signal: b.signal as never, signature: b.signature }).ok).toBe(false);
    expect(store.get().signals).toHaveLength(0);
  });
});

describe('Exchange reads (15.3, 15.5, sharing limits)', () => {
  it('flags a number after 3 different installs and not after one install repeating', async () => {
    const { port } = await rig();
    for (let i = 0; i < 3; i += 1) await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-a') });
    let r = await http(port, 'GET', '/exchange/numbers/' + encodeURIComponent(NUM));
    expect(r.status).toBe(200);
    expect(r.json['flagged']).toBe(false);
    expect(r.json['installs']).toBe(1);
    await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-b') });
    await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-c') });
    r = await http(port, 'GET', '/exchange/numbers/' + encodeURIComponent(NUM));
    expect(r.json['flagged']).toBe(true);
    expect(r.json['installs']).toBe(3);
    expect(r.json['categories']).toEqual(['gift cards']);
    expect(r.json['areaCode']).toBe('404');
    expect(r.json['simulated']).toBe(false);
  });

  it('rejects a bad number path', async () => {
    const { port } = await rig();
    expect((await http(port, 'GET', '/exchange/numbers/12345')).status).toBe(400);
  });

  it('recent signals show only number, category, area code and the simulated label', async () => {
    const { port } = await rig();
    await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-a') });
    const r = await http(port, 'GET', '/exchange/signals/recent');
    const list = r.json['signals'] as Record<string, unknown>[];
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0] ?? {}).sort()).toEqual(['areaCode', 'category', 'number', 'simulated']);
  });

  it('a counter-signal is not shown in recent signals', async () => {
    const { port } = await rig();
    await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-a', { decision: 'connect-real', counter: true }) });
    const r = await http(port, 'GET', '/exchange/signals/recent');
    expect(r.json['signals']).toEqual([]);
  });

  it('property: public reads never contain install ids, nonces, timestamps, carriers or hours per number', async () => {
    const { port } = await rig({ seed: true });
    const bodies = [
      await http(port, 'GET', '/exchange/signals/recent?limit=200'),
      await http(port, 'GET', '/exchange/numbers/' + encodeURIComponent('+14045550301')),
    ];
    const text = JSON.stringify(bodies.map((b) => b.json));
    expect(text).not.toMatch(/sim-\d|installId|nonce|timestamp|hourBucket|Simulated VoIP/);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: -5, max: 1000 }), async (limit) => {
        const r = await http(port, 'GET', '/exchange/signals/recent?limit=' + String(limit));
        const list = r.json['signals'] as Record<string, unknown>[];
        expect(list.length).toBeLessThanOrEqual(200);
        for (const s of list) expect(Object.keys(s).sort()).toEqual(['areaCode', 'category', 'number', 'simulated']);
      }),
      { numRuns: 15 },
    );
  });

  it('labels demo data simulated', async () => {
    const { port } = await rig({ seed: true });
    const v = await http(port, 'GET', '/exchange/numbers/' + encodeURIComponent('+14045550301'));
    expect(v.json['flagged']).toBe(true);
    expect(v.json['simulated']).toBe(true);
    const h = await http(port, 'GET', '/exchange/hotspots');
    expect(h.json['simulated']).toBe(true);
    expect((h.json['tables'] as unknown[]).length).toBe(2);
  });

  it('does not seed a store that already has data', () => {
    const store = createExchangeStore();
    expect(seedSimulated(store, NOW)).toBe(true);
    const count = store.get().signals.length;
    expect(seedSimulated(store, NOW)).toBe(false);
    expect(store.get().signals).toHaveLength(count);
  });
});

describe('Evidence and reports (17.4)', () => {
  function report(installId: string, number: string, nonce: string): { report: ReportBody; signature: string } {
    const r: ReportBody = { installId, number, filedAt: NOW, askedFor: ['gift card numbers'], nonce };
    return { report: r, signature: signReport(r, KEYS.get(installId) ?? 'x') };
  }

  it('builds a pack only after 2 signed reports, and only for the owner key', async () => {
    const { port } = await rig();
    await http(port, 'POST', '/exchange/signals', { json: signedBody('inst-a') });
    expect((await http(port, 'POST', '/exchange/reports', { json: report('inst-a', NUM, 'rep-nonce-1') })).status).toBe(200);
    const path = '/exchange/evidence/' + encodeURIComponent(NUM);
    expect((await http(port, 'GET', path, { headers: { 'x-owner-key': OWNER_KEY } })).status).toBe(404);
    expect((await http(port, 'POST', '/exchange/reports', { json: report('inst-b', NUM, 'rep-nonce-2') })).status).toBe(200);
    expect((await http(port, 'GET', path)).status).toBe(401);
    const ok = await http(port, 'GET', path, { headers: { 'x-owner-key': OWNER_KEY } });
    expect(ok.status).toBe(200);
    const pack = ok.json['pack'] as { text: string; filedReports: number };
    expect(pack.filedReports).toBe(2);
    expect(pack.text).toContain('unverified consumer reports');
    expect(pack.text).not.toMatch(/inst-a|inst-b/);
  });

  it('rejects an unsigned or replayed report', async () => {
    const { port } = await rig();
    const good = report('inst-a', NUM, 'rep-nonce-9');
    expect((await http(port, 'POST', '/exchange/reports', { json: { ...good, signature: 'ab'.repeat(32) } })).status).toBe(401);
    expect((await http(port, 'POST', '/exchange/reports', { json: good })).status).toBe(200);
    expect((await http(port, 'POST', '/exchange/reports', { json: good })).status).toBe(409);
  });

  it('evidence is off with no owner key', async () => {
    const { port } = await rig({ ownerKey: undefined });
    expect((await http(port, 'GET', '/exchange/evidence/' + encodeURIComponent(NUM))).status).toBe(503);
  });
});

describe('Watch list publishing is key-limited (17.5)', () => {
  const entries = { numbers: [{ number: '+14155550100', reason: 'Medicare impostor pattern' }] };

  it('needs the publish key, and the list reads back in the feed shape', async () => {
    const { port, store } = await rig();
    expect((await http(port, 'POST', '/exchange/watchlist', { json: entries })).status).toBe(401);
    expect((await http(port, 'POST', '/exchange/watchlist', { json: entries, headers: { authorization: 'Bearer wrong-key' } })).status).toBe(401);
    expect(store.get().watch).toBeNull();
    const ok = await http(port, 'POST', '/exchange/watchlist', { json: entries, headers: { authorization: 'Bearer ' + PUBLISH_KEY } });
    expect(ok.status).toBe(200);
    const feed = await http(port, 'GET', '/exchange/watchlist');
    expect((feed.json['numbers'] as unknown[]).length).toBe(1);
  });

  it('is off when no publish key is set', async () => {
    const { port } = await rig({ publishKey: undefined });
    const r = await http(port, 'POST', '/exchange/watchlist', { json: entries, headers: { authorization: 'Bearer anything' } });
    expect(r.status).toBe(503);
  });

  it('the published list is readable by the Scam Watch feed reader', async () => {
    const { port } = await rig();
    await http(port, 'POST', '/exchange/watchlist', { json: entries, headers: { authorization: 'Bearer ' + PUBLISH_KEY } });
    const raw = (await http(port, 'GET', '/exchange/watchlist')).json;
    const dir = mkdtempSync(join(tmpdir(), 'ghost-feed-'));
    try {
      const { writeFileSync } = await import('node:fs');
      const file = join(dir, 'feed.json');
      writeFileSync(file, JSON.stringify(raw));
      const feed = createScamWatchFeed({ kind: 'file', path: file });
      await feed.refreshIfStale(NOW);
      expect(feed.match('+14155550100')).toBeDefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('property: any other bearer value never changes the list', async () => {
    const { port, store } = await rig();
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[A-Za-z0-9._-]{1,40}$/), async (token) => {
        fc.pre(token !== PUBLISH_KEY);
        const r = await http(port, 'POST', '/exchange/watchlist', { json: entries, headers: { authorization: 'Bearer ' + token } });
        expect(r.status).toBe(401);
        expect(store.get().watch).toBeNull();
      }),
      { numRuns: 20 },
    );
  });
});

describe('Bounded lookup for the call flow (15.3)', () => {
  it('asks a running Exchange over http and returns the flag', async () => {
    const { port } = await rig({ seed: true });
    const source = httpNetworkSource('http://127.0.0.1:' + String(port));
    const r = await lookupNetwork(source, '+14045550301');
    expect(r.network?.flagged).toBe(true);
    expect(r.network?.installs).toBe(5);
    expect(r.network?.simulated).toBe(true);
  });

  it('gives up after 1 second and continues without network data', async () => {
    const slow: NetworkSource = () => new Promise(() => undefined);
    const t0 = Date.now();
    const r = await lookupNetwork(slow, NUM);
    const took = Date.now() - t0;
    expect(r.network).toBeUndefined();
    expect(r.why).toBe('timeout');
    expect(took).toBeGreaterThanOrEqual(NETWORK_TIMEOUT_MS - 50);
    expect(took).toBeLessThan(NETWORK_TIMEOUT_MS + 500);
  });

  it('continues without data on an error, a bad answer, a spent cap and no source', async () => {
    const boom: NetworkSource = () => Promise.reject(new Error('down'));
    expect((await lookupNetwork(boom, NUM)).why).toBe('error');
    const { port } = await rig();
    const bad = httpNetworkSource('http://127.0.0.1:' + String(port));
    expect((await lookupNetwork(bad, 'not-a-number')).network).toBeUndefined();
    expect((await lookupNetwork(bad, NUM, { allow: () => false })).why).toBe('cap');
    expect((await lookupNetwork(undefined, NUM)).network).toBeUndefined();
  });

  it('refuses a plain http Exchange URL that is not localhost', () => {
    expect(() => httpNetworkSource('http://exchange.example.test')).toThrow();
  });

  it('property: the lookup never throws and never returns a flag when the source fails', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string(), async (msg) => {
        const r = await lookupNetwork(() => Promise.reject(new Error(msg)), NUM);
        expect(r.network).toBeUndefined();
        expect(r.missing).toBe('scam network');
      }),
      { numRuns: 25 },
    );
  });
});
