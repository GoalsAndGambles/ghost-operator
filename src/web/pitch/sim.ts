// Gets calls and texts for scenes 3 to 7 from the real simulator API (Requirement 26.8, 26.9, 26.17).
// This is the only file in the pitch page that makes a network request. It holds no scenario input,
// decision, reason or line of its own: it asks for the scripted inputs, plays them, and checks the
// answer has the real shape. On any failure it says so with { ok: false } and nothing else.

import type { SimCallResult, SimTextResult } from '../../server/simulator.js';
import type { SimScenario } from '../../server/sim-scenarios.js';

export type SimEntry =
  | { readonly ok: true; readonly kind: 'call'; readonly result: SimCallResult }
  | { readonly ok: true; readonly kind: 'text'; readonly result: SimTextResult; readonly scenarioText: string }
  | { readonly ok: false };

export interface SimLoader {
  // Resolves with the result, or { ok: false }. A failure is not cached, so a later visit tries again.
  get(scenarioId: string): Promise<SimEntry>;
  // The answer already received for a scenario, if any.
  peek(scenarioId: string): SimEntry | undefined;
  requestCount(): number;
}

const FAILED: SimEntry = { ok: false };

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
function strings(x: unknown): boolean {
  return Array.isArray(x) && x.every((v) => typeof v === 'string');
}
function summaryOk(x: unknown): boolean {
  return isObject(x) && Array.isArray(x['found']) && Array.isArray(x['did']) && Array.isArray(x['should']) && Array.isArray(x['next']);
}

export function isCallResult(x: unknown): x is SimCallResult {
  if (!isObject(x) || x['simulated'] !== true || !Array.isArray(x['steps'])) return false;
  const d = x['decision'];
  if (!isObject(d) || typeof d['action'] !== 'string' || typeof d['risk'] !== 'string' || !strings(d['reasons'])) return false;
  const call = x['call'];
  if (!isObject(call) || typeof call['id'] !== 'string' || !isObject(call['signals']) || !isObject(call['recommendation'])) return false;
  return isObject(x['signals']) && summaryOk(x['plainSummary']) && isObject(x['decoy']) && typeof x['summary'] === 'string' && strings(x['missing']);
}

export function isTextResult(x: unknown): x is SimTextResult {
  if (!isObject(x) || x['simulated'] !== true) return false;
  const r = x['review'];
  if (!isObject(r) || !Array.isArray(r['flags']) || !strings(r['domains']) || typeof r['suspicious'] !== 'boolean') return false;
  return strings(x['advice']) && typeof x['verdict'] === 'string' && summaryOk(x['plainSummary']);
}

function isScenario(x: unknown): x is SimScenario {
  return isObject(x) && typeof x['id'] === 'string' && (x['kind'] === 'call' || x['kind'] === 'text');
}

export function createSimLoader(fetchFn: typeof fetch): SimLoader {
  let requests = 0;
  let scenarios: Promise<readonly SimScenario[] | null> | undefined;
  const pending = new Map<string, Promise<SimEntry>>();
  const done = new Map<string, SimEntry>();

  async function ask(path: string, init?: RequestInit): Promise<Record<string, unknown> | null> {
    requests += 1;
    try {
      const res = await fetchFn(path, init);
      if (!res.ok) return null;
      const json: unknown = await res.json();
      return isObject(json) && json['ok'] === true ? json : null;
    } catch {
      return null;
    }
  }

  async function loadScenarios(): Promise<readonly SimScenario[] | null> {
    const json = await ask('/api/sim/scenarios');
    const list = json?.['scenarios'];
    if (!Array.isArray(list) || !list.every(isScenario)) return null;
    return list;
  }

  async function play(id: string): Promise<SimEntry> {
    scenarios ??= loadScenarios();
    const list = await scenarios;
    if (list === null) {
      scenarios = undefined;
      return FAILED;
    }
    const s = list.find((x) => x.id === id);
    if (s === undefined) return FAILED;
    const post = (path: string, body: unknown): Promise<Record<string, unknown> | null> =>
      ask(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (s.kind === 'text' && typeof s.text === 'string') {
      const json = await post('/api/sim/text', { text: s.text });
      return json !== null && isTextResult(json['result']) ? { ok: true, kind: 'text', result: json['result'], scenarioText: s.text } : FAILED;
    }
    if (s.call !== undefined) {
      const json = await post('/api/sim/call', s.call);
      return json !== null && isCallResult(json['result']) ? { ok: true, kind: 'call', result: json['result'] } : FAILED;
    }
    return FAILED;
  }

  return {
    get(id) {
      const have = done.get(id);
      if (have !== undefined) return Promise.resolve(have);
      let p = pending.get(id);
      if (p === undefined) {
        p = play(id).then((entry) => {
          pending.delete(id);
          if (entry.ok) done.set(id, entry);
          return entry;
        });
        pending.set(id, p);
      }
      return p;
    },
    peek: (id) => done.get(id),
    requestCount: () => requests,
  };
}
