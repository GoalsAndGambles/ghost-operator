import { request } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createLookupsFromEnv } from '../../src/lookup/index.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';

// With no lookup keys set, the server and the judge simulator keep working on
// the rules-only fallback, and nothing reaches a real API. The global fetch is
// replaced by a spy that fails the test for the whole run; local requests use node:http.
function call(port: number, method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      { host: '127.0.0.1', port, method, path, headers: data === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }));
      },
    );
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

describe('no lookup keys: rules-only fallback', () => {
  let server: StartedServer | undefined;
  afterEach(async () => {
    vi.unstubAllGlobals();
    await server?.close();
    server = undefined;
  });

  it('serves health and plays every simulator scenario without calling fetch', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('real fetch was called');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const set = createLookupsFromEnv({});
    expect(set.twilio === undefined && set.ftc === undefined && set.feed === undefined).toBe(true);

    server = await startServer(0, { staticDir: 'does-not-exist' });
    const health = await call(server.port, 'GET', '/health');
    expect(health.status).toBe(200);
    const calls = SIM_SCENARIOS.filter((x) => x.kind === 'call');
    expect(calls.length).toBeGreaterThan(0);
    for (const s of calls) {
      const res = await call(server.port, 'POST', '/api/sim/call', s.call);
      expect(res.status).toBe(200);
      const body = res.json as { ok: boolean; result: { decision: { action: string } } };
      expect(body.ok).toBe(true);
      expect(['connect', 'hold_for_owner', 'voicemail', 'block']).toContain(body.result.decision.action);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
