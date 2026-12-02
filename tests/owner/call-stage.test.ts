// Which stage of the call screen for which call state (Requirement 28.2). Pure, real modules.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildReviewCard } from '../../src/owner/card.js';
import { respondToHit, startGuard, addGuardLine, finishGuard } from '../../src/owner/guard.js';
import { CONNECTED_WINDOW_MS, callStage, choiceOrder, isConnectedNow, needsConfirm, pendingWarning, PHRASE_WARNING_ID, type CallView } from '../../src/owner/call-stage.js';
import { decide, detectPressure } from '../../src/engine/index.js';
import type { Signals } from '../../src/engine/index.js';
import type { CallRecord } from '../../src/owner/calls.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const GIFT = 'You need to buy gift cards and read me the numbers right now';

function view(call: CallRecord, extra: Partial<CallView> = {}, now = NOW + 1000): CallView {
  return { card: buildReviewCard(call, now), screening: false, over: false, answered: [], ...extra };
}
function connected(extra: Partial<CallRecord> = {}): CallRecord {
  return makeCall({ status: 'decided', decided: { action: 'connect', at: NOW, source: 'owner' }, ...extra });
}
function withHit(known = false): CallRecord {
  const g = addGuardLine(startGuard(NOW), GIFT, NOW + 5000, known);
  expect(g.hit).toBeDefined();
  return connected({ guard: g.record });
}
function phraseFailed(): CallRecord {
  const words = 'Send me money right now and do not tell Mom';
  const s: Signals = { from: '+14045550100', stir: 'B', accessCode: { valid: true, name: 'Family', id: 'code-1' }, stated: { text: words, pressure: detectPressure(words) }, familyPhrase: { outcome: 'failed' } };
  return makeCall({ signals: s, recommendation: decide(s), status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'rules' } }, s);
}

describe('callStage', () => {
  it('is the ghost while the screening lines are still arriving', () => {
    expect(callStage(view(makeCall(), { screening: true }))).toBe('ghost');
  });

  it('is your turn for a call on hold with no decision', () => {
    expect(callStage(view(makeCall()))).toBe('your_turn');
  });

  it('is talking after Connect while the call is still connected', () => {
    expect(callStage(view(connected()))).toBe('talking');
  });

  it('is after the call once the owner says it is over, or for any other decision', () => {
    expect(callStage(view(connected(), { over: true }))).toBe('after');
    for (const action of ['voicemail', 'callback', 'block'] as const) {
      expect(callStage(view(makeCall({ status: 'decided', decided: { action, at: NOW, source: 'owner' } })))).toBe('after');
    }
  });

  it('is after the call when the connected window has passed', () => {
    expect(callStage(view(connected(), {}, NOW + CONNECTED_WINDOW_MS + 1000))).toBe('after');
  });

  it('is the warning for an unanswered live guard hit, in any other state', () => {
    const call = withHit();
    expect(callStage(view(call))).toBe('warning');
    expect(callStage(view(call, { over: true }))).toBe('warning');
    expect(callStage(view(call, { screening: true }))).toBe('warning');
  });

  it('is the warning for a valid code that failed the family phrase', () => {
    const v = view(phraseFailed());
    expect(callStage(v)).toBe('warning');
    expect(pendingWarning(v)?.kind).toBe('phrase');
  });

  it('stops being the warning once the owner answered it, on the page or on the server', () => {
    const call = withHit();
    const hitId = call.guard?.hits[0]?.id ?? '';
    expect(callStage(view(call, { answered: [hitId] }))).toBe('talking');
    const serverSide = { ...call, guard: respondToHit(call.guard!, hitId, 'end', NOW + 6000) };
    expect(pendingWarning(view(serverSide))).toBeUndefined();
    expect(callStage(view(phraseFailed(), { answered: [PHRASE_WARNING_ID] }))).toBe('after');
  });

  it('carries the words heard, the why and the call-back advice only when the stored why has it', () => {
    const plainHit = pendingWarning(view(withHit(false)));
    const knownHit = pendingWarning(view(withHit(true)));
    expect(plainHit?.kind).toBe('guard');
    expect(plainHit?.said.length).toBeGreaterThan(0);
    expect(plainHit?.callBack).toBe(false);
    expect(knownHit?.callBack).toBe(true);
  });

  it('never gives a warning for a call with no hit and no phrase failure (property)', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.constantFrom('connect', 'voicemail', 'callback', 'block'), (screening, over, action) => {
        const call = makeCall({ status: 'decided', decided: { action, at: NOW, source: 'owner' }, guard: finishGuard(startGuard(NOW)) });
        return callStage(view(call, { screening, over })) !== 'warning';
      }),
    );
  });

  it('always answers one of the five stages (property)', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.constantFrom(0, 1, 2), (screening, over, which) => {
        const call = [makeCall(), connected(), withHit()][which] as CallRecord;
        return ['ghost', 'your_turn', 'talking', 'warning', 'after'].includes(callStage(view(call, { screening, over })));
      }),
    );
  });
});

describe('isConnectedNow', () => {
  it('is true for an owner or rules connect inside the window', () => {
    expect(isConnectedNow(connected(), NOW + 1000)).toBe(true);
    expect(isConnectedNow(connected({ decided: { action: 'connect', at: NOW, source: 'rules' } }), NOW + 1000)).toBe(true);
  });
  it('is false for a call on hold, another decision, a finished guard or an old connect', () => {
    expect(isConnectedNow(makeCall(), NOW + 1000)).toBe(false);
    expect(isConnectedNow(makeCall({ status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'owner' } }), NOW + 1000)).toBe(false);
    expect(isConnectedNow(connected({ guard: finishGuard(startGuard(NOW)) }), NOW + 1000)).toBe(false);
    expect(isConnectedNow(connected(), NOW + CONNECTED_WINDOW_MS + 1)).toBe(false);
  });
  it('is true while the guard is running, inside the window', () => {
    expect(isConnectedNow(connected({ guard: startGuard(NOW) }), NOW + 1000)).toBe(true);
  });
});

describe('choiceOrder', () => {
  it('puts the likely choice first for each risk', () => {
    expect(choiceOrder('low', 'connect')).toEqual(['connect', 'voicemail', 'block']);
    expect(choiceOrder('medium', 'hold_for_owner')).toEqual(['voicemail', 'connect', 'block']);
    expect(choiceOrder('high', 'voicemail')).toEqual(['voicemail', 'block', 'connect']);
    expect(choiceOrder('high', 'block')).toEqual(['block', 'voicemail', 'connect']);
  });
  it('always gives the same three unique choices (property)', () => {
    fc.assert(
      fc.property(fc.constantFrom('low', 'medium', 'high', 'odd'), fc.constantFrom('connect', 'voicemail', 'callback', 'block', 'hold_for_owner', 'decoy'), (risk, action) => {
        const o = choiceOrder(risk, action);
        return o.length === 3 && new Set(o).size === 3 && ['connect', 'voicemail', 'block'].every((c) => (o as string[]).includes(c));
      }),
    );
  });
});

describe('needsConfirm', () => {
  it('asks once for block and never for anything else, End the call included (property)', () => {
    expect(needsConfirm('block')).toBe(true);
    fc.assert(fc.property(fc.constantFrom('connect', 'voicemail', 'callback', 'end'), (c) => needsConfirm(c) === false));
  });
});
