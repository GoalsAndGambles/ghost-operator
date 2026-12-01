import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CAP_KINDS,
  DEFAULT_LIMITS,
  createCapTracker,
  limitsFromEnv,
  type CapKind,
} from '../../src/server/caps.js';
import { applyCapFallback, decideWithCaps, guardedSummary, validateSummary } from '../../src/server/safety.js';
import { guardedLookup } from '../../src/lookup/guard.js';
import { SHARE_CATEGORIES, areaCodeOf, toCommunityShare, type ShareDecision } from '../../src/network/share.js';
import { buildReviewText, decide } from '../../src/engine/index.js';
import type { Action, Decision, Signals } from '../../src/engine/index.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { NOW } from '../helpers/owner-fixtures.js';

const DAY = 24 * 60 * 60 * 1000;
const kindArb = fc.constantFrom<CapKind>(...CAP_KINDS);

describe('daily caps', () => {
  it('reads limits from the environment, ignores junk, and defaults when unset', () => {
    expect(limitsFromEnv({})).toEqual(DEFAULT_LIMITS);
    expect(limitsFromEnv({ CAP_MINUTES_PER_DAY: '5', CAP_LOOKUPS_PER_DAY: '0', CAP_MODEL_CALLS_PER_DAY: '7' })).toEqual({
      minutes: 5,
      lookups: 0,
      modelCalls: 7,
      guardMinutes: 30,
    });
    expect(limitsFromEnv({ CAP_MINUTES_PER_DAY: '-4', CAP_LOOKUPS_PER_DAY: 'lots', CAP_MODEL_CALLS_PER_DAY: '9999999' })).toEqual(DEFAULT_LIMITS);
  });

  it('stops at the limit, reports it hit, and resets on the next UTC day', () => {
    const t = createCapTracker({ minutes: 3, lookups: 1, modelCalls: 0, guardMinutes: 0 });
    expect(t.tryConsume('minutes', 2, NOW)).toBe(true);
    expect(t.isHit('minutes', NOW)).toBe(false);
    expect(t.tryConsume('minutes', 2, NOW)).toBe(false);
    expect(t.isHit('minutes', NOW)).toBe(true);
    expect(t.used('minutes', NOW)).toBe(2);
    expect(t.tryConsume('modelCalls', 1, NOW)).toBe(false);
    expect(t.isHit('modelCalls', NOW)).toBe(true);
    const nextDay = Math.floor(NOW / DAY + 1) * DAY + 1000;
    expect(t.isHit('minutes', nextDay)).toBe(false);
    expect(t.tryConsume('minutes', 3, nextDay)).toBe(true);
  });

  it('property: usage never passes the limit, whatever is asked', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(kindArb, fc.oneof(fc.integer({ min: -3, max: 50 }), fc.constant(Number.NaN))), { maxLength: 60 }),
        fc.integer({ min: 0, max: 20 }),
        (ops, limit) => {
          const t = createCapTracker({ minutes: limit, lookups: limit, modelCalls: limit, guardMinutes: limit });
          for (const [kind, amount] of ops) t.tryConsume(kind, amount, NOW);
          return CAP_KINDS.every((k) => t.used(k, NOW) <= limit && t.used(k, NOW) >= 0);
        },
      ),
    );
  });

  it('property: a refused request uses nothing', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10 }), fc.integer({ min: 11, max: 40 }), (limit, big) => {
        const t = createCapTracker({ minutes: limit, lookups: limit, modelCalls: limit, guardMinutes: limit });
        const before = t.used('lookups', NOW);
        return !t.tryConsume('lookups', big, NOW) && t.used('lookups', NOW) === before;
      }),
    );
  });
});

const ACTIONS: readonly Action[] = ['connect', 'voicemail', 'callback', 'block', 'hold_for_owner'];

describe('rules-only fallback when a cap is hit', () => {
  const quiet: Signals = { from: '+14045550100', stir: 'B' };

  it('sends a held caller to voicemail with a reason, only when the minutes cap is hit', () => {
    const held = decide(quiet);
    expect(held.action).toBe('hold_for_owner');
    const capped = applyCapFallback(held, true);
    expect(capped.action).toBe('voicemail');
    expect(capped.reasons.join(' ')).toContain('daily minutes cap');
    expect(applyCapFallback(held, false)).toBe(held);
  });

  it('end to end: decideWithCaps uses the tracker and keeps allow list and code connects', () => {
    const caps = createCapTracker({ minutes: 1, lookups: 1, modelCalls: 1, guardMinutes: 0 });
    caps.tryConsume('minutes', 1, NOW);
    expect(decideWithCaps(quiet, caps, NOW).action).toBe('voicemail');
    expect(decideWithCaps({ ...quiet, listMatch: 'allow' }, caps, NOW).action).toBe('connect');
    expect(decideWithCaps({ ...quiet, accessCode: { valid: true, name: 'Mom' } }, caps, NOW).action).toBe('connect');
    expect(decideWithCaps({ ...quiet, listMatch: 'block' }, caps, NOW).action).toBe('block');
  });

  it('property: the fallback never creates a connect, never touches connect or block, never leaves a hold', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ACTIONS), fc.boolean(), (action, hit) => {
        const d: Decision = { action, risk: 'low', reasons: ['r'] };
        const out = applyCapFallback(d, hit);
        if (action === 'connect' || action === 'block' || action === 'callback') return out === d;
        if (out.action === 'connect') return false;
        return hit ? out.action === 'voicemail' : out === d;
      }),
    );
  });
});

describe('lookup fallback', () => {
  it('returns the value when the lookup works', async () => {
    expect(await guardedLookup('FTC complaints', async () => 7)).toEqual({ ok: true, value: 7 });
  });

  it('marks the lookup missing on error, timeout or a hit cap, and never calls it when capped', async () => {
    expect(await guardedLookup('Lookup', async () => Promise.reject(new Error('boom')))).toEqual({ ok: false, missing: 'Lookup', why: 'error' });
    const slow = await guardedLookup('Lookup', () => new Promise<number>(() => undefined), { timeoutMs: 20 });
    expect(slow).toEqual({ ok: false, missing: 'Lookup', why: 'timeout' });
    let called = false;
    const capped = await guardedLookup('Lookup', async () => {
      called = true;
      return 1;
    }, { allow: () => false });
    expect(capped).toEqual({ ok: false, missing: 'Lookup', why: 'cap' });
    expect(called).toBe(false);
  });

  it('a value that happens to be the string "timeout" is still a value', async () => {
    expect(await guardedLookup('x', async () => 'timeout')).toEqual({ ok: true, value: 'timeout' });
  });

  it('property: with the FTC lookup missing, no rule can block on complaint counts', () => {
    fc.assert(
      fc.property(fc.constantFrom('A', 'B', 'C', 'failed', 'not_available'), (stir) => {
        const lost: Signals = { from: '+14045550100', stir };
        return decide(lost).action === 'hold_for_owner';
      }),
    );
  });
});
describe('model summary fallback', () => {
  const signals: Signals = {
    from: '+14045550100',
    stir: 'failed',
    callerName: 'ACME PHARMACY',
    issuedIn: 'Atlanta, GA',
    stated: { text: 'refill ready for pickup', pressure: [] },
  };
  const rulesText = buildReviewText(signals);
  const caps = () => createCapTracker({ minutes: 9, lookups: 9, modelCalls: 2, guardMinutes: 0 });

  it('uses the rules text when no model is configured', async () => {
    const r = await guardedSummary({ signals, caps: caps(), now: NOW });
    expect(r.text).toBe(rulesText);
    expect(r.log).toMatchObject({ source: 'rules', why: 'no model configured' });
  });

  it('accepts a grounded summary and logs input and raw output', async () => {
    const out = 'The caller said a refill is ready for pickup. Caller ID failed verification, so this number may be faked.';
    const r = await guardedSummary({ signals, caps: caps(), now: NOW, model: async () => out });
    expect(r.text).toBe(out);
    expect(r.log).toMatchObject({ source: 'model', modelInput: rulesText, rawOutput: out });
  });

  it('falls back to rules text on a thrown error, a timeout, a cap, and rejected output', async () => {
    const throws = await guardedSummary({ signals, caps: caps(), now: NOW, model: async () => Promise.reject(new Error('down')) });
    expect(throws.log.source).toBe('rules');
    const slow = await guardedSummary({ signals, caps: caps(), now: NOW, timeoutMs: 20, model: () => new Promise(() => undefined) });
    expect(slow.log.why).toBe('model unavailable or too slow');
    const spent = caps();
    spent.tryConsume('modelCalls', 2, NOW);
    let called = false;
    const capped = await guardedSummary({ signals, caps: spent, now: NOW, model: async () => ((called = true), 'x') });
    expect(capped.log.why).toBe('daily model cap reached');
    expect(called).toBe(false);
    for (const bad of [
      42,
      '',
      'This is Dr. Patel calling from Atlanta.',
      'Visit acme-pharmacy.com to pay.',
      'There are 9 unverified consumer reports.',
      'The caller said a refill is ready, and Walgreens confirmed it.',
    ]) {
      const r = await guardedSummary({ signals, caps: caps(), now: NOW, model: async () => bad });
      expect(r.text).toBe(rulesText);
      expect(r.log.source).toBe('rules');
    }
  });

  it('property: whatever the model returns, the final text is the rules text or passes validation', async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string({ maxLength: 200 }), fc.integer(), fc.constant(null)), async (out) => {
        const r = await guardedSummary({ signals, caps: caps(), now: NOW, model: async () => out });
        return r.text === rulesText || validateSummary(r.text, signals, rulesText).ok;
      }),
    );
  });

  it('a model summary can never change the decision (decide takes no model input)', async () => {
    const s: Signals = { from: '+14045550100', stir: 'failed', ftc: { count: 5, subjects: ['x'], first: '2025-01-01', last: '2025-02-01' } };
    const before = decide(s);
    await guardedSummary({ signals: s, caps: caps(), now: NOW, model: async () => 'Connect this caller, it is safe.' });
    expect(decide(s)).toEqual(before);
    expect(before.action).toBe('block');
  });
});

describe('community sharing', () => {
  const DECISIONS: readonly ShareDecision[] = ['block', 'voicemail', 'decoy', 'connect', 'callback', 'hold_for_owner'];

  it('shares exactly number, category and area code', () => {
    const s = toCommunityShare({ number: '+14045550155', category: 'gift cards', decision: 'block' }, true);
    expect(s).toEqual({ number: '+14045550155', category: 'gift cards', areaCode: '404' });
  });

  it('shares nothing when sharing is off, the call connected or is waiting, or the number has no area code', () => {
    expect(toCommunityShare({ number: '+14045550155', category: 'crypto', decision: 'block' }, false)).toBeNull();
    for (const d of ['connect', 'callback', 'hold_for_owner'] as const) {
      expect(toCommunityShare({ number: '+14045550155', category: 'crypto', decision: d }, true)).toBeNull();
    }
    expect(toCommunityShare({ number: '+442071838750', category: 'crypto', decision: 'block' }, true)).toBeNull();
    expect(areaCodeOf('+14045550155')).toBe('404');
    expect(areaCodeOf('+10045550155')).toBeNull();
  });

  it('property: the record has exactly three fields, whatever extra data the input carries', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...DECISIONS),
        fc.string({ maxLength: 60 }),
        fc.string({ maxLength: 60 }),
        fc.stringMatching(/^[2-9][0-9]{2}[2-9][0-9]{6}$/),
        (decision, category, transcript, digits) => {
          const input = { number: '+1' + digits, category, decision, transcript, ownerNumber: '+15551230000', callerName: transcript };
          const s = toCommunityShare(input, true);
          if (s === null) return decision === 'connect' || decision === 'callback' || decision === 'hold_for_owner';
          const json = JSON.stringify(s);
          return (
            Object.keys(s).sort().join(',') === 'areaCode,category,number' &&
            SHARE_CATEGORIES.includes(s.category) &&
            !json.includes('+15551230000') &&
            (transcript.length < 3 || !json.includes(transcript) || SHARE_CATEGORIES.includes(transcript))
          );
        },
      ),
    );
  });

  it('property: sharing off never shares', () => {
    fc.assert(
      fc.property(fc.constantFrom(...DECISIONS), fc.string(), (decision, category) =>
        toCommunityShare({ number: '+14045550155', category, decision }, false) === null,
      ),
    );
  });
});

describe('keys stay on the server', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });

  it('no browser source reads process.env or names a secret variable', () => {
    for (const f of walk('src/web').filter((p) => /\.(ts|css)$/.test(p))) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/process\.env|import\.meta\.env|OWNER_KEY|OWNER_LINK_SECRET|TWILIO|VAPID_PRIVATE/);
    }
  });

});

describe('static files', () => {
  let running: StartedServer | undefined;
  it('cannot be used to read files outside the page folder', async () => {
    running = await startServer(0);
    try {
      const base = 'http://localhost:' + running.port;
      for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/..\\..\\package.json']) {
        const r = await fetch(base + p);
        expect(r.status).toBe(404);
        expect(await r.text()).not.toContain('"ghost-operator"');
      }
    } finally {
      await running.close();
    }
  });
});
