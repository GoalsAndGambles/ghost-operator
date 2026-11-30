import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  HOLD_LIMIT_MS,
  OWNER_ACTIONS,
  applyDecision,
  lampState,
  timeoutAction,
} from '../../src/owner/calls.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { addCall, decideCall, emptyOwnerState } from '../../src/owner/state.js';
import { renderReviewCard } from '../../src/web/owner/render.js';
import type { Action } from '../../src/engine/types.js';
import { NOW, makeCall, signalsArb } from '../helpers/owner-fixtures.js';

const ACTIONS: readonly Action[] = ['connect', 'voicemail', 'callback', 'block', 'hold_for_owner'];

describe('decisions', () => {
  it('the first decision wins and a second is refused', () => {
    const call = makeCall();
    const a = applyDecision(call, 'connect', NOW + 1000);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.call.status).toBe('decided');
    expect(a.call.decided).toEqual({ action: 'connect', at: NOW + 1000, source: 'owner' });
    expect(applyDecision(a.call, 'block', NOW + 2000)).toEqual({ ok: false, reason: 'already_decided' });
  });

  it('property: the 45 second rule never connects, and keeps block and callback', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ACTIONS), (a) => {
        const t = timeoutAction(a);
        if (t === 'connect') return false;
        if (a === 'block') return t === 'block';
        if (a === 'callback') return t === 'callback';
        return t === 'voicemail';
      }),
    );
  });

  it('a callback decision adds the caller to the callback list, a connect does not', () => {
    const base = addCall(emptyOwnerState, makeCall({ callbackNumber: '+14045550177' }));
    const r = decideCall(base, 'call-1', 'callback', NOW + 5);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.callbacks).toEqual([
      { id: 'cb-call-1', callId: 'call-1', number: '+14045550177', requestedAt: NOW + 5 },
    ]);
    const c = decideCall(base, 'call-1', 'connect', NOW + 5);
    expect(c.ok && c.state.callbacks.length).toBe(0);
  });

  it('simulated calls never enter the owner state and cannot be decided there', () => {
    const sim = makeCall({ simulated: true });
    const s = addCall(emptyOwnerState, sim);
    expect(Object.keys(s.calls)).toHaveLength(0);
    expect(decideCall(s, 'call-1', 'connect', NOW)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('property: any sequence of decisions on one call changes it once', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...OWNER_ACTIONS), { minLength: 1, maxLength: 6 }), (seq) => {
        let state = addCall(emptyOwnerState, makeCall());
        let accepted = 0;
        for (const a of seq) {
          const r = decideCall(state, 'call-1', a, NOW + 1);
          if (r.ok) {
            accepted += 1;
            state = r.state;
          }
        }
        return accepted === 1 && state.calls['call-1']?.decided?.action === seq[0];
      }),
    );
  });
});

describe('lamp', () => {
  it('lights while on hold, blinks faster near 45 seconds, goes dark when decided', () => {
    const call = makeCall();
    expect(lampState(call, NOW + 1000)).toBe('steady');
    expect(lampState(call, NOW + 30_000)).toBe('blink_slow');
    expect(lampState(call, NOW + 40_000)).toBe('blink_fast');
    expect(lampState(call, NOW + HOLD_LIMIT_MS)).toBe('dark');
    const done = applyDecision(call, 'block', NOW + 100);
    expect(done.ok && lampState(done.call, NOW + 200)).toBe('dark');
  });
});

describe('review card', () => {
  it('reads top to bottom in the steering order', () => {
    const call = makeCall(
      {},
      {
        stir: 'B',
        lineType: 'voip',
        carrier: 'Bandwidth',
        callerName: 'ACME PHARMACY',
        issuedIn: 'Atlanta, GA',
        ftc: { count: 2, subjects: ['Charities'], first: '2025-09-01', last: '2025-11-20' },
      },
    );
    const card = buildReviewCard(call, NOW + 1000);
    expect(card.rows.map((r) => r.key)).toEqual(['caller_id', 'line', 'name', 'issued', 'ftc']);
    expect(card.rows[0]?.value).toBe('rated B');
    expect(card.rows[3]?.value).toBe('Atlanta, GA');
    expect(card.rows[4]?.value).toBe(
      '2 unverified consumer reports from 2025-09-01 to 2025-11-20. Subjects: Charities',
    );
    expect(card.said).toEqual(['This is Dana from the pharmacy']);
    expect(card.buttons.map((b) => b.action)).toEqual(['connect', 'voicemail', 'callback', 'block']);
    expect(card.buttons.every((b) => b.enabled)).toBe(true);
  });

  it('warns that a failed caller ID may be faked and shows a cracked lamp', () => {
    const card = buildReviewCard(makeCall({}, { stir: 'failed' }), NOW);
    expect(card.rows[0]?.warning).toMatch(/may be faked/);
    expect(card.crackedLamp).toBe(true);
    const html = renderReviewCard(card);
    expect(html).toContain('lamp-cracked');
    expect(html).toContain('Cracked lamp');
  });

  it('says not available for missing lookups and disables buttons once decided', () => {
    const decided = applyDecision(makeCall(), 'voicemail', NOW + 1);
    if (!decided.ok) throw new Error('setup failed');
    const card = buildReviewCard(decided.call, NOW + 2);
    expect(card.rows.find((r) => r.key === 'name')?.value).toBe('not available');
    expect(card.buttons.every((b) => !b.enabled)).toBe(true);
    expect(card.outcome).toBe('You chose Voicemail.');
  });

  it('labels simulated calls', () => {
    const html = renderReviewCard(buildReviewCard(makeCall({ simulated: true }), NOW));
    expect(html).toContain('Simulated call.');
  });

  it('property: facts only come from the signals, FTC is always labeled, wording rules hold', () => {
    fc.assert(
      fc.property(signalsArb, (signals) => {
        const card = buildReviewCard(makeCall({}, signals), NOW);
        const json = JSON.stringify(card);
        const ftc = card.rows.find((r) => r.key === 'ftc');
        const ftcOk =
          signals.ftc === undefined
            ? ftc?.value === 'not available'
            : (ftc?.value ?? '').includes(signals.ftc.count + ' unverified consumer reports from 2025-01-01 to 2025-06-01');
        const nameRow = card.rows.find((r) => r.key === 'name')?.value;
        const nameOk = signals.callerName === undefined || signals.callerName === '' ? nameRow === 'not available' : nameRow === signals.callerName;
        return ftcOk && nameOk && !/calling from/i.test(json) && !/[\u2014\u2013]/.test(json) && card.rows[0]?.key === 'caller_id';
      }),
    );
  });

  it('property: rendering escapes anything the caller said or a lookup returned', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (text) => {
        const call = makeCall(
          { transcript: [{ speaker: 'caller', text: '<img src=x onerror=1>' + text }] },
          { callerName: '<script>x</script>' },
        );
        const html = renderReviewCard(buildReviewCard(call, NOW));
        return !html.includes('<script>') && !html.includes('<img');
      }),
    );
  });

  it('every button is at least labeled with its action', () => {
    const html = renderReviewCard(buildReviewCard(makeCall(), NOW));
    for (const a of OWNER_ACTIONS) expect(html).toContain('data-decision="' + a + '"');
  });
});
