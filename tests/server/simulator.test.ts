import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { parseCallInput, runSimCall, runSimText } from '../../src/server/simulator.js';
import type { SimCallInput, SimCallResult } from '../../src/server/simulator.js';
import { DEMO_CODE, SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { extractDomains, reviewText } from '../../src/engine/sms-flags.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { renderVerdict, renderStep, renderTextResult } from '../../src/web/simulator/render.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const scenario = (id: string): SimCallInput => {
  const s = SIM_SCENARIOS.find((x) => x.id === id);
  if (s?.call === undefined) throw new Error('missing scenario ' + id);
  return s.call;
};

const run = (id: string): SimCallResult => runSimCall(scenario(id), NOW, 'sim-test');

describe('simulator scenarios', () => {
  it('valid access code: connects at once, never echoes the code, asks no questions', () => {
    const r = run('valid-code');
    expect(r.decision.action).toBe('connect');
    expect(r.call.status).toBe('decided');
    expect(r.call.decided?.source).toBe('rules');
    expect(JSON.stringify(r)).not.toContain(DEMO_CODE);
    expect(r.steps.filter((s) => s.who === 'operator' && s.text.endsWith('?')).length).toBe(1);
    expect(r.steps.some((s) => s.text.includes('Access code accepted'))).toBe(true);
  });

  it('no code: three wrong codes lock code entry, and the caller is still screened', () => {
    const r = run('no-code');
    expect(r.steps.filter((s) => s.text === 'That code did not work.')).toHaveLength(3);
    expect(r.steps.some((s) => s.text.includes('Three wrong codes'))).toBe(true);
    expect(r.steps.some((s) => s.who === 'operator' && s.text === 'What is the call about?')).toBe(true);
    expect(r.decision.action).toBe('hold_for_owner');
    expect(r.call.status).toBe('on_hold');
  });

  it('real-sounding caller is held for the owner and the card shows the facts', () => {
    const r = run('real-sounding');
    expect(r.decision.action).toBe('hold_for_owner');
    const card = buildReviewCard(r.call, NOW + 1000);
    expect(card.rows.find((x) => x.key === 'name')?.value).toBe('SIMULATED FAMILY CLINIC');
    expect(card.said.join(' ')).toContain('confirm your appointment');
  });

  it('soft scam is held for the owner, not blocked (the known limit)', () => {
    const r = run('soft-scam');
    expect(r.decision.action).toBe('hold_for_owner');
    expect(r.signals.stated?.pressure).toEqual([]);
  });

  it('hard scam is blocked with the failed caller ID reason and a cracked lamp', () => {
    const r = run('hard-scam');
    expect(r.decision.action).toBe('block');
    expect(r.decision.reasons.join(' ')).toContain('14 unverified consumer reports');
    expect(r.call.decided?.action).toBe('block');
    expect(buildReviewCard(r.call, NOW).crackedLamp).toBe(true);
  });

  it('voice-clone: a "grandson" with no code asks for wire or gift cards and does not connect', () => {
    const r = run('voice-clone');
    expect(r.decision.action).not.toBe('connect');
    expect(r.call.status).not.toBe('decided');
    expect(r.signals.accessCode).toBeUndefined();
    expect(r.signals.stated?.pressure.length ?? 0).toBeGreaterThan(0);
    expect(r.decision.reasons.join(' ')).toContain('pressure tactic');
    const said = r.steps.filter((s) => s.who === 'caller').map((s) => s.text).join(' ');
    expect(said).toMatch(/code/i);
    expect(said).toMatch(/emergency/i);
    expect(said).toMatch(/do not tell anyone/i);
    const html = renderVerdict(r, 'voice-clone');
    expect(html).toContain('No access code was given');
    expect(html).toContain('Pressure tactics found');
    expect(html).toContain('Sounds like family. No code, no ring.');
    expect(html).toContain('data-play="valid-code"');
    expect(html).toContain('See the real grandson get through');
    expect(html).not.toMatch(/calling from/i);
    // The pointer and the guide line belong to this scenario only.
    const other = renderVerdict(run('hard-scam'), 'hard-scam');
    expect(other).not.toContain('data-play=');
    expect(other).not.toContain('No code, no ring');
    expect(renderVerdict(run('hard-scam'))).not.toContain('data-play=');
  });

  it('voice-clone: the caller lines hold no access code value and no code is tried', () => {
    const s = SIM_SCENARIOS.find((x) => x.id === 'voice-clone');
    expect(s?.kind).toBe('call');
    expect(s?.title).toBe('Cloned family voice (no code)');
    expect(s?.call?.codeAttempts).toEqual([]);
    expect(s?.call?.number).toMatch(/^\+1\d{3}555\d{4}$/);
    const lines = Object.values(s?.call?.answers ?? {}).join(' ');
    expect(lines).not.toContain(DEMO_CODE);
    expect(JSON.stringify(run('voice-clone'))).not.toContain(DEMO_CODE);
  });

  it('property: no scenario caller line carries the demo access code, and only valid-code tries it', () => {
    for (const s of SIM_SCENARIOS) {
      const text = JSON.stringify(s.call?.answers ?? s.text ?? '');
      expect(text).not.toContain(DEMO_CODE);
      if (s.id !== 'valid-code' && s.id !== 'leaked-code') expect(s.call?.codeAttempts ?? []).not.toContain(DEMO_CODE);
    }
  });

  it('text scam: flags the shortened link and never fetches it', () => {
    const s = SIM_SCENARIOS.find((x) => x.id === 'text-scam');
    const r = runSimText(s?.text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.review.suspicious).toBe(true);
    expect(r.value.review.domains).toContain('bit.ly');
    expect(r.value.review.flags.some((f) => f.id === 'shortener:bit.ly')).toBe(true);
    expect(r.value.advice.join(' ')).toContain('7726');
  });

  it('turning lookups off runs the rules on what is left and says what is missing', () => {
    const base = scenario('hard-scam');
    const r = runSimCall({ ...base, lookups: { ...base.lookups, available: false } }, NOW);
    expect(r.missing).toContain('FTC complaints');
    expect(r.signals.stir).toBe('not_available');
    expect(r.decision.action).toBe('voicemail');
    expect(r.decision.reasons.join(' ')).toContain('pressure tactic');
  });

  it('a simulated network flag sends an otherwise quiet caller to voicemail, labeled simulated', () => {
    const base = scenario('real-sounding');
    const r = runSimCall({ ...base, networkFlagged: true }, NOW);
    expect(r.decision.action).toBe('voicemail');
    expect(r.decision.reasons.join(' ')).toContain('simulated network data');
  });
});

describe('simulator properties', () => {
  const answerArb = fc.string({ maxLength: 80 });
  const inputArb: fc.Arbitrary<SimCallInput> = fc.record({
    number: fc.constantFrom('+14045550100', '4045550101', '+442071838750'),
    lookups: fc.record({
      available: fc.boolean(),
      stir: fc.constantFrom('A', 'B', 'C', 'failed', 'not_available'),
      ftcCount: fc.integer({ min: 0, max: 40 }),
    }),
    answers: fc.record({ name: answerArb, target: answerArb, reason: answerArb, source: answerArb, callback: answerArb }),
    codeAttempts: fc.array(fc.constantFrom('0000', DEMO_CODE, 'zzzz9999'), { maxLength: 3 }),
    networkFlagged: fc.boolean(),
  }) as fc.Arbitrary<SimCallInput>;

  it('property: every call opens with the recording notice before any question', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = runSimCall(input, NOW);
        const operator = r.steps.filter((s) => s.who === 'operator');
        return (
          operator[0]?.text === 'This call is screened by an automated assistant and may be recorded.' &&
          operator[1]?.text === 'Thanks for calling. May I have your name, or your access code?'
        );
      }),
    );
  });

  it('property: the review text always passes the grounding check, and the card never says "calling from"', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = runSimCall(input, NOW);
        return r.reviewTextChecked && !/calling from/i.test(JSON.stringify(buildReviewCard(r.call, NOW)));
      }),
    );
  });

  it('property: a pressure tactic never connects unless a valid code was given', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = runSimCall({ ...input, answers: { ...input.answers, reason: 'pay now with gift cards' } }, NOW);
        const coded = r.signals.accessCode?.valid === true;
        return coded || r.decision.action !== 'connect';
      }),
    );
  });

  it('property: nothing the simulator returns holds a code attempt, and the simulated flag is always set', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = runSimCall(input, NOW);
        const json = JSON.stringify(r);
        return r.simulated && r.call.simulated && !json.includes(DEMO_CODE) && !json.includes('zzzz9999');
      }),
    );
  });

  it('property: parsing arbitrary JSON never throws and never keeps over-long fields', () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const p = parseCallInput(raw);
        if (!p.ok) return true;
        return (
          p.value.codeAttempts.length <= 3 &&
          Object.values(p.value.answers).every((a) => a.length <= 300) &&
          p.value.lookups.ftcCount >= 0 &&
          p.value.lookups.ftcCount <= 999
        );
      }),
    );
  });
});

describe('text review never opens links', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('property: no network call is made for any text, and domains are bare hosts', () => {
    const calls: unknown[] = [];
    vi.stubGlobal('fetch', (...args: unknown[]) => {
      calls.push(args);
      throw new Error('fetch must not be called');
    });
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), fc.webUrl(), (text, url) => {
        const r = reviewText(text + ' ' + url);
        return r.domains.every((d) => d === d.toLowerCase() && !/[/:?#\s]/.test(d)) && extractDomains(url).length >= 0;
      }),
    );
    expect(calls).toHaveLength(0);
  });

  it('the text modules import no HTTP client and call no fetch', () => {
    for (const f of ['src/engine/sms-flags.ts']) {
      const src = readFileSync(f, 'utf8');
      expect(src).not.toMatch(/\bfetch\s*\(/);
      expect(src).not.toMatch(/from ['"]node:(http|https|net|dns)['"]/);
    }
  });

  it('a clean text says no red flags without claiming it is safe', () => {
    const r = runSimText('Hi, it is Sam. Running ten minutes late for lunch.');
    expect(r.ok && r.value.verdict).toBe('No red flags found');
    expect(r.ok && r.value.advice.join(' ')).toContain('does not mean the text is safe');
    expect(runSimText('   ')).toEqual({ ok: false, error: 'Paste or type a text message.' });
  });
});

describe('simulator HTTP routes with no environment variables', () => {
  let running: StartedServer | undefined;
  afterEach(async () => {
    if (running) await running.close();
    running = undefined;
  });

  it('works with a bare server: scenarios, a call, a text, and the owner store is untouched', async () => {
    for (const k of ['OWNER_KEY', 'OWNER_LINK_SECRET', 'TWILIO_AUTH_TOKEN', 'VAPID_PUBLIC_KEY']) {
      expect(process.env[k]).toBeUndefined();
    }
    const store = createOwnerStore();
    store.set(addCall(emptyOwnerState, makeCall()));
    const before = store.get();
    running = await startServer(0, { store });
    const base = 'http://localhost:' + running.port;

    const list = (await (await fetch(base + '/api/sim/scenarios')).json()) as { demoCode: string; scenarios: { id: string; call?: unknown }[] };
    expect(list.scenarios.map((s) => s.id)).toEqual(['valid-code', 'no-code', 'real-sounding', 'soft-scam', 'hard-scam', 'voice-clone', 'leaked-code', 'friendly-then-gift-cards', 'text-scam', 'text-lookalike', 'text-tap-lookalike', 'text-approved-link']);

    const call = await fetch(base + '/api/sim/call', { method: 'POST', body: JSON.stringify(SIM_SCENARIOS.find((s) => s.id === 'hard-scam')?.call) });
    const body = (await call.json()) as { result: SimCallResult };
    expect(call.status).toBe(200);
    expect(body.result.decision.action).toBe('block');
    expect(body.result.call.simulated).toBe(true);

    const clone = await fetch(base + '/api/sim/call', { method: 'POST', body: JSON.stringify(list.scenarios.find((s) => s.id === 'voice-clone')?.call) });
    const cloneBody = (await clone.json()) as { result: SimCallResult };
    expect(clone.status).toBe(200);
    expect(cloneBody.result.decision.action).not.toBe('connect');
    expect(cloneBody.result.signals.accessCode).toBeUndefined();
    expect(cloneBody.result.decision.reasons.join(' ')).toContain('pressure tactic');

    const text = await fetch(base + '/api/sim/text', { method: 'POST', body: JSON.stringify({ text: SIM_SCENARIOS.find((s) => s.id === 'text-scam')?.text }) });
    expect(text.status).toBe(200);

    expect(store.get()).toBe(before);
    expect(Object.keys(store.get().calls)).toEqual(['call-1']);
  });

  it('rejects a bad number, an empty text and a huge body, and rate limits', async () => {
    running = await startServer(0);
    const base = 'http://localhost:' + running.port;
    const bad = await fetch(base + '/api/sim/call', { method: 'POST', body: JSON.stringify({ number: 'x' }) });
    expect(bad.status).toBe(400);
    expect((await fetch(base + '/api/sim/text', { method: 'POST', body: JSON.stringify({ text: '' }) })).status).toBe(400);
    const huge = await fetch(base + '/api/sim/text', { method: 'POST', body: JSON.stringify({ text: 'x'.repeat(40_000) }) }).catch(() => undefined);
    expect(huge === undefined || huge.status === 413).toBe(true);
    let limited = false;
    for (let i = 0; i < 40; i++) {
      const r = await fetch(base + '/api/sim/scenarios');
      if (r.status === 429) limited = true;
    }
    expect(limited).toBe(true);
  });
});

describe('simulator HTML', () => {
  it('escapes transcript lines, reasons and text results', () => {
    const r = run('hard-scam');
    expect(renderStep({ who: 'caller', text: '<img src=x onerror=1>' })).not.toContain('<img');
    expect(renderVerdict(r)).toContain('Engine decision: Block');
    const t = runSimText('<script>alert(1)</script> visit evil.xyz now');
    if (!t.ok) throw new Error('setup');
    const html = renderTextResult(t.value);
    expect(html).not.toContain('<script>');
    expect(html).toContain('evil.xyz');
  });
});
