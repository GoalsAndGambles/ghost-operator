// Requirement 43.8, 43.9, 43.12 and 43.13: the caps that sit in the server (texts from one sender, routes with no limit of
// their own, lookups) and the counters the owner desk shows.
import { afterEach, describe, expect, it } from 'vitest';
import { request } from 'node:http';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { computeTwilioSignature } from '../../src/server/twilio-signature.js';
import { createCapTracker, DEFAULT_LIMITS } from '../../src/server/caps.js';
import { DEFAULT_ABUSE_LIMITS, createSafetyMeters, type AbuseLimits } from '../../src/server/abuse-limits.js';
import { FTC_TTL_MS, TWILIO_TTL_MS, DAY_MS } from '../../src/lookup/cache.js';
import { lookupNumber } from '../../src/lookup/index.js';
import { createTwilioLookup } from '../../src/lookup/twilio-lookup.js';
import { fixture, fixtureFetcher } from '../helpers/lookup-fixtures.js';

const TOKEN = 'fixture-auth-token';
const BASE = 'https://ghost.example.test';
const KEY = 'owner-key-fixture';
const NOW = Date.parse('2026-12-07T12:00:00Z');

let server: StartedServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

function send(port: number, method: string, path: string, opts: { form?: Record<string, string>; headers?: Record<string, string> } = {}): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = opts.form === undefined ? undefined : new URLSearchParams(opts.form).toString();
    const req = request(
      { host: '127.0.0.1', port, method, path, headers: { ...(data === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) }), ...opts.headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

const lim = (change: Partial<AbuseLimits>): AbuseLimits => ({ ...DEFAULT_ABUSE_LIMITS, ...change });

describe('texts from one sender an hour (43.9)', () => {
  const text = (sid: number, from = '+14155550123') => ({ MessageSid: 'SM' + String(sid).padStart(30, '0'), From: from, To: '+14155550000', Body: 'hello there ' + sid });
  const post = (port: number, form: Record<string, string>) => send(port, 'POST', '/sms/incoming', { form, headers: { 'x-twilio-signature': computeTwilioSignature(TOKEN, BASE + '/sms/incoming', form) } });

  it('stores texts below the cap, ignores the next ones with an empty answer and no lookup, and resets with the hour', async () => {
    const clock = { now: NOW };
    const store = createOwnerStore();
    let lookups = 0;
    const twilio = { has: () => false, lookup: async () => { lookups += 1; return { facts: {}, cached: false }; } };
    server = await startServer(0, { store, ownerKey: KEY, now: () => clock.now, staticDir: 'none', twilioAuthToken: TOKEN, publicBaseUrl: BASE, lookups: { twilio }, limits: lim({ textsPerNumberPerHour: 2 }) });
    for (let i = 1; i <= 2; i += 1) expect((await post(server.port, text(i))).status).toBe(200);
    expect(Object.keys(store.get().texts)).toHaveLength(2);
    expect(lookups).toBe(2);
    const refused = await post(server.port, text(3));
    expect(refused.status).toBe(200);
    expect(refused.text).toContain('<Response></Response>');
    expect(Object.keys(store.get().texts)).toHaveLength(2);
    expect(lookups).toBe(2);
    // Another sender is not affected.
    expect((await post(server.port, text(4, '+14155550188'))).status).toBe(200);
    expect(Object.keys(store.get().texts)).toHaveLength(3);
    clock.now += 3_600_000;
    await post(server.port, text(5));
    expect(Object.keys(store.get().texts)).toHaveLength(4);
  });
});

describe('routes with no limit of their own (43.12)', () => {
  it('/health, the pages and the 404 answer share a per-address limit, and the default is 1200 a minute', async () => {
    expect(DEFAULT_ABUSE_LIMITS.publicRequestsPerMinute).toBe(1200);
    const clock = { now: NOW };
    server = await startServer(0, { now: () => clock.now, staticDir: 'none', limits: lim({ publicRequestsPerMinute: 5 }) });
    const codes: number[] = [];
    for (let i = 0; i < 7; i += 1) codes.push((await send(server.port, 'GET', i % 2 === 0 ? '/health' : '/nothing-here')).status);
    expect(codes).toEqual([200, 404, 200, 404, 200, 429, 429]);
    clock.now += 60_000;
    expect((await send(server.port, 'GET', '/health')).status).toBe(200);
    expect((await send(server.port, 'GET', '/api/setup/guide')).status).toBe(200);
  });

  it('the setup wizard route and an unknown api route are limited too', async () => {
    server = await startServer(0, { now: () => NOW, staticDir: 'none', limits: lim({ publicRequestsPerMinute: 2 }) });
    expect((await send(server.port, 'GET', '/api/setup/guide')).status).toBe(200);
    expect((await send(server.port, 'GET', '/api/setup/guide')).status).toBe(200);
    expect((await send(server.port, 'GET', '/api/setup/guide')).status).toBe(429);
    expect((await send(server.port, 'GET', '/api/nothing')).status).toBe(429);
  });
});

describe('lookups: cache and daily cap (43.8)', () => {
  it('every cache lasts at least 24 hours', () => {
    expect(TWILIO_TTL_MS).toBeGreaterThanOrEqual(DAY_MS);
    expect(FTC_TTL_MS).toBeGreaterThanOrEqual(DAY_MS);
  });

  it('the default cap is 200 a day; a cached number does not use it; the cap resets the next UTC day', async () => {
    expect(DEFAULT_LIMITS.lookups).toBe(200);
    const caps = createCapTracker({ ...DEFAULT_LIMITS, lookups: 2 });
    // A real Twilio adapter over a fixture fetcher, so the cache is the real one.
    const { fetcher, calls } = fixtureFetcher(() => ({ status: 200, body: fixture('twilio-mobile-named.json') }));
    const twilio = createTwilioLookup({ accountSid: 'ACtestaccount0000000000000000000000', authToken: 'x', fetcher });
    const set = { twilio };
    const allow = () => caps.tryConsume('lookups', 1, NOW);
    await lookupNumber(set, '+14155550123', NOW, { allow });
    await lookupNumber(set, '+14155550123', NOW + 3_600_000, { allow });
    expect(calls).toHaveLength(1);
    expect(caps.used('lookups', NOW)).toBe(1);
    // A second number uses the second of the 2 lookups the cap allows.
    await lookupNumber(set, '+14155550124', NOW, { allow });
    expect(caps.used('lookups', NOW)).toBe(2);
    const over = await lookupNumber(set, '+14155550125', NOW, { allow });
    expect(over.missing.join(' ')).toContain('caller name');
    expect(over.notes.join(' ')).toContain('daily lookup limit');
    expect(calls).toHaveLength(2);
    expect(caps.used('lookups', NOW + DAY_MS)).toBe(0);
  });
});

describe('the counters on the owner desk (43.13)', () => {
  it('GET /api/owner/state carries every cap as plain words with the count and the limit', async () => {
    const meters = createSafetyMeters(lim({}));
    meters.lineHour.take('line', NOW);
    meters.lineHour.take('line', NOW);
    server = await startServer(0, { store: createOwnerStore(), ownerKey: KEY, now: () => NOW, staticDir: 'none', meters });
    const r = await send(server.port, 'GET', '/api/owner/state', { headers: { 'x-owner-key': KEY } });
    const body = JSON.parse(r.text) as { safety?: { id: string; words: string; used: number | null; limit: number | null }[] };
    const rows = body.safety ?? [];
    expect(rows.find((x) => x.id === 'line-hour')).toMatchObject({ used: 2, limit: 60 });
    expect(rows.find((x) => x.id === 'number-day')?.limit).toBe(20);
    expect(rows.find((x) => x.id === 'email-hour')?.limit).toBe(20);
    expect(rows.find((x) => x.id === 'lookups')?.limit).toBe(200);
    expect(rows.find((x) => x.id === 'call-length')?.words).toContain('5 minutes');
    expect(rows.find((x) => x.id === 'call-length')?.words).toContain('3 minutes');
    for (const row of rows) expect(row.words).toMatch(/[.]$/);
  });
});
