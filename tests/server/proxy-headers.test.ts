import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { resolveClientAddress, trustProxyFromEnv } from '../../src/server/http-util.js';
import { securityHeaders } from '../../src/server/security-headers.js';
import { NOW } from '../helpers/owner-fixtures.js';
import type { IncomingMessage } from 'node:http';

const KEY = 'owner-key-for-tests-only';
let running: StartedServer | undefined;

async function boot(trustProxy: boolean | undefined, publicBaseUrl?: string): Promise<string> {
  running = await startServer(0, {
    linkSecret: 'test-secret-not-a-real-one-0001',
    ownerKey: KEY,
    now: () => NOW,
    trustProxy,
    publicBaseUrl,
  });
  return 'http://localhost:' + running.port;
}

afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

const sim = (base: string, xff?: string) =>
  fetch(base + '/api/sim/scenarios', { headers: xff === undefined ? {} : { 'x-forwarded-for': xff } });
const dash = (base: string, xff?: string) =>
  fetch(base + '/api/owner/state', { headers: { 'x-owner-key': KEY, ...(xff === undefined ? {} : { 'x-forwarded-for': xff }) } });

async function flood(base: string, xff?: string): Promise<number> {
  let limited = 0;
  for (let i = 0; i < 40; i++) if ((await sim(base, xff)).status === 429) limited += 1;
  return limited;
}

function fakeReq(remote: string | undefined, xff?: string | string[]): IncomingMessage {
  return { socket: { remoteAddress: remote }, headers: xff === undefined ? {} : { 'x-forwarded-for': xff } } as unknown as IncomingMessage;
}

describe('trust proxy', () => {
  it('reads TRUST_PROXY as off unless it is on or true', () => {
    expect(trustProxyFromEnv(undefined)).toBe(false);
    expect(trustProxyFromEnv('')).toBe(false);
    expect(trustProxyFromEnv('off')).toBe(false);
    expect(trustProxyFromEnv('on')).toBe(true);
    expect(trustProxyFromEnv(' TRUE ')).toBe(true);
  });

  it('ignores X-Forwarded-For when off, so a spoofed header cannot dodge the limit', async () => {
    expect(resolveClientAddress(fakeReq('10.0.0.1', '1.2.3.4'), false)).toBe('10.0.0.1');
    const base = await boot(undefined);
    let limited = 0;
    for (let i = 0; i < 40; i++) if ((await sim(base, '9.9.9.' + i)).status === 429) limited += 1;
    expect(limited).toBeGreaterThan(0);
  });

  it('uses the last hop, and falls back to the socket for a bad or missing header, when on', () => {
    expect(resolveClientAddress(fakeReq('10.0.0.1', '6.6.6.6, 203.0.113.7'), true)).toBe('203.0.113.7');
    expect(resolveClientAddress(fakeReq('10.0.0.1', ['6.6.6.6', '203.0.113.8']), true)).toBe('203.0.113.8');
    expect(resolveClientAddress(fakeReq('10.0.0.1', 'garbage'), true)).toBe('10.0.0.1');
    expect(resolveClientAddress(fakeReq('10.0.0.1'), true)).toBe('10.0.0.1');
  });

  it('gives two clients behind the proxy separate limits when on', async () => {
    const base = await boot(true);
    expect(await flood(base, '203.0.113.1')).toBeGreaterThan(0);
    expect((await sim(base, '203.0.113.1')).status).toBe(429);
    expect((await sim(base, '203.0.113.2')).status).toBe(200);
  });

  it('keeps the owner routes free while the simulator is flooded', async () => {
    const base = await boot(undefined);
    expect(await flood(base)).toBeGreaterThan(0);
    expect((await sim(base)).status).toBe(429);
    expect((await dash(base)).status).toBe(200);
  });

  it('keeps the owner dashboard free while review links are flooded', async () => {
    const base = await boot(undefined);
    let limited = 0;
    for (let i = 0; i < 70; i++) {
      const r = await fetch(base + '/api/review/card', { headers: { authorization: 'Bearer bad' } });
      if (r.status === 429) limited += 1;
    }
    expect(limited).toBeGreaterThan(0);
    expect((await dash(base)).status).toBe(200);
  });
});

describe('security headers', () => {
  const expected = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'microphone=(self), camera=(), geolocation=()',
  };

  it('are on JSON, health, 404 and static responses', async () => {
    const base = await boot(undefined);
    for (const path of ['/health', '/api/sim/scenarios', '/api/nope', '/nope', '/index.html']) {
      const r = await fetch(base + path);
      for (const [k, v] of Object.entries(expected)) expect(r.headers.get(k), path + ' ' + k).toBe(v);
      const csp = r.headers.get('content-security-policy') ?? '';
      expect(csp, path).toContain("base-uri 'none'; form-action 'self'; object-src 'none'");
      expect(csp, path).toContain("frame-ancestors 'none'");
    }
  });

  it('send Strict-Transport-Security only when PUBLIC_BASE_URL is https', async () => {
    expect(securityHeaders('http://example.test')['strict-transport-security']).toBeUndefined();
    expect(securityHeaders(undefined)['strict-transport-security']).toBeUndefined();
    expect(securityHeaders('https://example.test')['strict-transport-security']).toContain('max-age=');
    const plain = await boot(undefined, 'http://example.test');
    expect((await fetch(plain + '/health')).headers.get('strict-transport-security')).toBeNull();
    await running?.close();
    const secure = await boot(undefined, 'https://example.test');
    expect((await fetch(secure + '/health')).headers.get('strict-transport-security')).not.toBeNull();
    expect((await fetch(secure + '/api/nope')).headers.get('strict-transport-security')).not.toBeNull();
  });

  it('still let the owner page use the microphone and the service worker', async () => {
    const base = await boot(undefined);
    const r = await fetch(base + '/health');
    expect(r.headers.get('permissions-policy')).toContain('microphone=(self)');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'");
  });
});
