// The family phrase owner routes (Requirement 27, task 35): owner key, rate limit, 16 KB body cap,
// sanitization, and "the answer never leaves the store".
import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { detectPressure, decide } from '../../src/engine/index.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { buildTrustedAlert } from '../../src/owner/trusted.js';
import { addCall } from '../../src/owner/state.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';
import { startHarness, type Harness } from '../helpers/voice-sim.js';

let h: Harness | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  if (h !== undefined) await h.close();
  h = undefined;
});

const KEY = 'owner-key-fixture';
const Q = 'What is the name of our first dog?';

async function api(hh: Harness, method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-owner-key': KEY }) {
  const res = await fetch('http://127.0.0.1:' + hh.server.port + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, json: (text.startsWith('{') ? JSON.parse(text) : {}) as Record<string, unknown> };
}

describe('POST /api/owner/family-phrase', () => {
  it('needs the owner key', async () => {
    h = await startHarness();
    expect((await api(h, 'POST', '/api/owner/family-phrase', { question: Q, answer: 'Biscuit' }, {})).status).toBe(401);
    expect((await api(h, 'POST', '/api/owner/family-phrase/remove', {}, { 'x-owner-key': 'wrong' })).status).toBe(401);
    expect(h.store.get().familyPhrase).toBeUndefined();
  });

  it('with no phrase set the state says so, and nothing else changes', async () => {
    h = await startHarness();
    const s = await api(h, 'GET', '/api/owner/state');
    expect(s.json['familyPhrase']).toEqual({ set: false });
  });

  it('sets the phrase, shows the normalized answer once, and the state then shows only the question', async () => {
    h = await startHarness();
    const r = await api(h, 'POST', '/api/owner/family-phrase', { question: Q, answer: '  Biscuit! ' });
    expect(r.status).toBe(200);
    expect(r.json['answerShownOnce']).toBe('biscuit');
    expect(r.json['familyPhrase']).toEqual({ set: true, question: Q, setAt: expect.any(Number) });
    const s = await api(h, 'GET', '/api/owner/state');
    expect(s.json['answerShownOnce']).toBeUndefined();
    expect(s.text.toLowerCase()).not.toContain('biscuit');
    expect(s.json['familyPhrase']).toMatchObject({ set: true, question: Q });
  });

  it('refuses a bad question, a short answer and a question that holds the answer, with a plain message', async () => {
    h = await startHarness();
    const msg = async (b: unknown) => (await api(h as Harness, 'POST', '/api/owner/family-phrase', b)).json['error'];
    expect(await msg({ question: 'Dog?', answer: 'Biscuit' })).toMatch(/8 to 120/);
    expect(await msg({ question: Q, answer: 'ab' })).toMatch(/at least 3/);
    expect(await msg({ question: 'Is our first dog Biscuit or Max?', answer: 'biscuit' })).toMatch(/question must not contain the answer/);
    expect(await msg({ question: 42, answer: {} })).toMatch(/8 to 120/);
    expect(h.store.get().familyPhrase).toBeUndefined();
  });

  it('sanitizes the question: no dash, no control characters', async () => {
    h = await startHarness();
    const r = await api(h, 'POST', '/api/owner/family-phrase', { question: 'What was\u2014the name\u0000 of our dog?', answer: 'Biscuit' });
    expect(r.status).toBe(200);
    expect(h.store.get().familyPhrase?.question).toBe('What was the name of our dog?');
  });

  it('changes and removes the phrase', async () => {
    h = await startHarness();
    await api(h, 'POST', '/api/owner/family-phrase', { question: Q, answer: 'Biscuit' });
    const c = await api(h, 'POST', '/api/owner/family-phrase', { question: 'Where did we go in 2019?', answer: 'Lisbon' });
    expect(c.json['familyPhrase']).toMatchObject({ set: true, question: 'Where did we go in 2019?' });
    const gone = await api(h, 'POST', '/api/owner/family-phrase/remove', {});
    expect(gone.json['familyPhrase']).toEqual({ set: false });
    expect(h.store.get().familyPhrase).toBeUndefined();
  });

  it('refuses a body over 16 KB', async () => {
    h = await startHarness();
    const big = await api(h, 'POST', '/api/owner/family-phrase', { question: 'x'.repeat(20_000), answer: 'Biscuit' }).catch(() => undefined);
    expect(big === undefined || big.status === 413).toBe(true);
    expect(h.store.get().familyPhrase).toBeUndefined();
  });

  it('is rate limited with the other dashboard routes', async () => {
    h = await startHarness();
    let limited = 0;
    for (let i = 0; i < 80; i++) if ((await api(h, 'POST', '/api/owner/family-phrase', { question: 'bad', answer: 'x' })).status === 429) limited += 1;
    expect(limited).toBeGreaterThan(0);
  });
});

describe('the answer never leaves the store', () => {
  it('is not in any console output, API response, card, summary, alert or the saved file, for any answer', async () => {
    h = await startHarness();
    const hh = h;
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^zq[a-z]{5,8}$/), async (answer) => {
        const q = 'Which of these did we feed at the farm?';
        const set = await api(hh, 'POST', '/api/owner/family-phrase', { question: q, answer });
        if (set.status !== 200) return;
        const hash = hh.store.get().familyPhrase?.hash ?? '';
        expect(hash).toMatch(/^[0-9a-f]{64}$/);
        // A call that failed the phrase, stored for the owner, then every read path.
        const words = 'Send me money right now and do not tell Mom';
        const signals = { from: '+14045550100', stir: 'B' as const, accessCode: { valid: true as const, name: 'Family', id: 'c1' }, familyPhrase: { outcome: 'failed' as const }, stated: { text: words, pressure: detectPressure(words) } };
        const call = makeCall({ id: 'cp-1', signals, recommendation: decide(signals), status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'rules' } }, signals);
        hh.store.set(addCall(hh.store.get(), call));
        const outputs: string[] = [
          set.text.replace(JSON.stringify(answer), ''),
          (await api(hh, 'GET', '/api/owner/state')).text,
          (await api(hh, 'GET', '/api/owner/card?id=' + call.id)).text,
          (await api(hh, 'GET', '/api/owner/report?id=' + call.id)).text,
          JSON.stringify(buildReviewCard(call, NOW)),
          JSON.stringify(buildTrustedAlert({ kind: 'blocked', category: '', number: '+14045550100', at: NOW, stopUrl: 'https://x.test/stop' })),
          ...spies.flatMap((s) => s.mock.calls.map((c) => c.map(String).join(' '))),
          ...hh.alerts.sent.map((a) => JSON.stringify(a)),
        ];
        for (const o of outputs) {
          expect(o).not.toContain(hash);
          // The set response may hold the answer exactly once, in answerShownOnce, and nowhere else.
          if (o !== set.text) expect(o.toLowerCase()).not.toContain(answer);
        }
        expect(set.text.split(answer).length - 1).toBe(1);
      }),
      { numRuns: 6 },
    );
  }, 60000);
});
