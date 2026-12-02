// Spot the scam practice (Requirement 30). The answer key is the eval label, the verdict is the real engine's, and a
// scam the engine does not flag must carry a note that says so.
import { afterEach, describe, expect, it } from 'vitest';
import { buildPracticeItems, MISSED_WORDS, PRACTICE_ROUNDS } from '../../src/server/practice.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { emptyOwnerState } from '../../src/owner/state.js';

const NOW = 1_800_000_000_000;
let server: StartedServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('practice items', () => {
  const items = buildPracticeItems(NOW);

  it('has enough items to build 8 rounds with both answers', () => {
    expect(PRACTICE_ROUNDS).toBe(8);
    expect(items.length).toBeGreaterThanOrEqual(12);
    expect(items.filter((i) => i.label === 'real').length).toBeGreaterThanOrEqual(4);
    expect(items.filter((i) => i.label === 'scam').length).toBeGreaterThanOrEqual(4);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('takes every label from the scenario or email label, never from a verdict made here', () => {
    for (const i of items) expect(['real', 'scam'], i.id).toContain(i.label);
  });

  it('fails when the engine and the label disagree and there is no note saying the engine misses it', () => {
    for (const i of items) {
      const agrees = i.engine.flagged === (i.label === 'scam');
      if (!agrees) {
        expect(i.missed, 'item ' + i.id + ' has label ' + i.label + ' but the engine says flagged=' + i.engine.flagged + '. Add a miss note or fix the label.').toBe(true);
      }
    }
  });

  it('has a miss note only on a scam the engine really does not flag', () => {
    for (const i of items) {
      if (i.missed) {
        expect(i.label, i.id).toBe('scam');
        expect(i.engine.flagged, i.id + ' is flagged now, so remove its miss note').toBe(false);
      }
    }
  });

  it('shows at least one honest miss, so the page can say the ghost missed it too', () => {
    expect(items.some((i) => i.missed)).toBe(true);
    expect(MISSED_WORDS).toBe('The ghost missed this one too.');
  });

  it('gives each item what the player sees, the real verdict words and plain flags, and nothing that gives the answer away', () => {
    for (const i of items) {
      expect(['call', 'text', 'email']).toContain(i.kind);
      expect(['Looks real', 'Not sure', 'Likely a scam', 'No warning signs found']).toContain(i.engine.verdictWords);
      expect(i.advice.length).toBeGreaterThan(10);
      const shown = JSON.stringify(i.shown);
      expect(shown, i.id).not.toMatch(/scenario|hard-scam|soft-scam|label|blurb|simulated call/i);
      expect(JSON.stringify(i)).not.toContain('\u2014');
    }
  });

  it('flags a scam the engine catches, in plain words', () => {
    const hard = items.find((i) => i.id === 'hard-scam');
    expect(hard?.engine.flagged).toBe(true);
    expect(hard?.engine.verdictWords).toBe('Likely a scam');
    expect((hard?.engine.flags.length ?? 0)).toBeGreaterThan(0);
  });
});

describe('GET /api/practice/items', () => {
  it('returns the items and stores nothing on the server', async () => {
    const store = createOwnerStore();
    server = await startServer(0, { store, now: () => NOW });
    const res = await fetch('http://127.0.0.1:' + server.port + '/api/practice/items');
    const json = (await res.json()) as { ok: boolean; simulated: boolean; items: unknown[]; rounds: number };
    expect(res.status).toBe(200);
    expect(json.simulated).toBe(true);
    expect(json.rounds).toBe(8);
    expect(json.items.length).toBeGreaterThanOrEqual(12);
    expect(store.get()).toEqual(emptyOwnerState);
  });

  it('is rate limited', async () => {
    server = await startServer(0, { now: () => NOW });
    let limited = 0;
    for (let i = 0; i < 40; i++) {
      const r = await fetch('http://127.0.0.1:' + server.port + '/api/practice/items');
      if (r.status === 429) limited += 1;
    }
    expect(limited).toBeGreaterThan(0);
  });
});
