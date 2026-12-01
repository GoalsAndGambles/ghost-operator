// The pitch page gets calls from the real simulator API and keeps nothing canned (Requirement 26.8, 26.9, 26.17).
// Only the network is replaced here: the fake fetch answers with what the real simulator code returns.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createSimLoader } from '../../src/web/pitch/sim.js';
import { SCENES, simulatorRequestBudget } from '../../src/web/pitch/scenes.js';
import { runSimCall, runSimText, parseCallInput } from '../../src/server/simulator.js';
import { DEMO_CODE, SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { NOW } from '../helpers/owner-fixtures.js';

interface Seen { method: string; path: string }

function fakeFetch(seen: Seen[], opts: { failPath?: string; status?: number; body?: unknown } = {}): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = String(input);
    const method = init?.method ?? 'GET';
    seen.push({ method, path });
    if (opts.failPath !== undefined && path === opts.failPath) throw new TypeError('network down');
    if (opts.body !== undefined) return new Response(JSON.stringify(opts.body), { status: opts.status ?? 200 });
    if (method === 'GET' && path === '/api/sim/scenarios') {
      return new Response(JSON.stringify({ ok: true, simulated: true, demoCode: DEMO_CODE, scenarios: SIM_SCENARIOS }), { status: 200 });
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as unknown;
    if (path === '/api/sim/call') {
      const parsed = parseCallInput(body);
      if (!parsed.ok) return new Response(JSON.stringify({ ok: false, error: parsed.error }), { status: 400 });
      return new Response(JSON.stringify({ ok: true, result: runSimCall(parsed.value, NOW, 'sim-pitch-test') }), { status: 200 });
    }
    if (path === '/api/sim/text') {
      const t = runSimText((body as { text?: unknown }).text);
      return new Response(JSON.stringify(t.ok ? { ok: true, result: t.value } : { ok: false, error: t.error }), { status: t.ok ? 200 : 400 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
}

const ALL_IDS = SCENES.flatMap((s) => s.simScenarios);

describe('pitch simulator loader', () => {
  it('one full play-through is 8 requests, all to /api/sim/, and a repeat visit makes none', async () => {
    const seen: Seen[] = [];
    const loader = createSimLoader(fakeFetch(seen));
    for (const id of ALL_IDS) {
      const e = await loader.get(id);
      expect(e.ok).toBe(true);
    }
    expect(seen).toHaveLength(simulatorRequestBudget());
    expect(seen).toHaveLength(8);
    expect(seen.every((s) => s.path.startsWith('/api/sim/'))).toBe(true);
    for (const id of ALL_IDS) await loader.get(id);
    expect(seen).toHaveLength(8);
    expect(loader.requestCount()).toBe(8);
  }, 60000);

  it('returns what the real simulator returns, for a call and for a text', async () => {
    const loader = createSimLoader(fakeFetch([]));
    const hard = await loader.get('hard-scam');
    const input = SIM_SCENARIOS.find((s) => s.id === 'hard-scam')?.call;
    if (!hard.ok || hard.kind !== 'call' || input === undefined) throw new Error('expected a call');
    const parsed = parseCallInput(JSON.parse(JSON.stringify(input)));
    if (!parsed.ok) throw new Error('input should parse');
    expect(hard.result).toEqual(JSON.parse(JSON.stringify(runSimCall(parsed.value, NOW, 'sim-pitch-test'))));
    expect(hard.result.decision.action).toBe('block');
    const text = await loader.get('text-scam');
    if (!text.ok || text.kind !== 'text') throw new Error('expected a text');
    expect(text.result.review.suspicious).toBe(true);
    expect(text.scenarioText).toContain('http');
  });

  it('a network failure gives ok: false, never canned output, and a later visit can try again', async () => {
    const seen: Seen[] = [];
    let down = true;
    const inner = fakeFetch(seen);
    const flaky = ((i: RequestInfo | URL, init?: RequestInit) => (down && String(i) === '/api/sim/call' ? Promise.reject(new TypeError('offline')) : inner(i, init))) as typeof fetch;
    const loader = createSimLoader(flaky);
    expect(await loader.get('hard-scam')).toEqual({ ok: false });
    down = false;
    const again = await loader.get('hard-scam');
    expect(again.ok).toBe(true);
  });

  it('the scenario list failing gives ok: false for every scene', async () => {
    const loader = createSimLoader(fakeFetch([], { failPath: '/api/sim/scenarios' }));
    for (const id of ALL_IDS) expect(await loader.get(id)).toEqual({ ok: false });
  });

  it('rate limit, server error, unknown id and bad shape all give ok: false', async () => {
    expect(await createSimLoader(fakeFetch([], { status: 429, body: { ok: false, error: 'Slow down' } })).get('hard-scam')).toEqual({ ok: false });
    expect(await createSimLoader(fakeFetch([], { status: 500, body: { ok: false } })).get('hard-scam')).toEqual({ ok: false });
    expect(await createSimLoader(fakeFetch([])).get('no-such-scenario')).toEqual({ ok: false });
    const loader = createSimLoader(fakeFetch([], { body: { ok: true, simulated: true, scenarios: SIM_SCENARIOS, result: { simulated: true } } }));
    expect(await loader.get('hard-scam')).toEqual({ ok: false });
  });

  it('property: any JSON answer from the server never throws and never gives a result without the real shape', async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), fc.constantFrom(200, 400, 429, 500), async (body, status) => {
        const loader = createSimLoader(fakeFetch([], { status, body }));
        for (const id of ['real-sounding', 'text-scam']) {
          const e = await loader.get(id);
          expect(e.ok).toBe(false);
        }
      }),
      { numRuns: 40 },
    );
  });
});
