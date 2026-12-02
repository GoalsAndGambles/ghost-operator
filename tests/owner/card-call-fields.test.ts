// The fields the call screen needs, read from the stored call (Requirement 28.18).
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildReviewCard } from '../../src/owner/card.js';
import { timeoutAction, type CallRecord, type OwnerAction } from '../../src/owner/calls.js';
import { CONNECTED_WINDOW_MS } from '../../src/owner/call-stage.js';
import { decide } from '../../src/engine/index.js';
import { NOW, makeCall, signalsArb } from '../helpers/owner-fixtures.js';

describe('card fields for the call screen', () => {
  it('timeoutAction is the timeout rule applied to the recorded recommendation (property)', () => {
    fc.assert(
      fc.property(signalsArb, (s) => {
        const call = makeCall({ signals: s, recommendation: decide(s) }, s);
        return buildReviewCard(call, NOW).timeoutAction === timeoutAction(call.recommendation.action);
      }),
    );
  });

  it('has no decision for a call on hold and the recorded decision for a decided call', () => {
    const held = buildReviewCard(makeCall(), NOW + 1000);
    expect(held.decision).toBeUndefined();
    expect(held.connectedNow).toBe(false);
    for (const source of ['owner', 'timeout', 'rules', 'caller'] as const) {
      const call: CallRecord = makeCall({ status: 'decided', decided: { action: 'connect', at: NOW, source } });
      expect(buildReviewCard(call, NOW + 1000).decision).toEqual({ action: 'connect', source });
    }
  });

  it('says connected only for a connect inside the window', () => {
    const call = makeCall({ status: 'decided', decided: { action: 'connect', at: NOW, source: 'owner' } });
    expect(buildReviewCard(call, NOW + 1000).connectedNow).toBe(true);
    expect(buildReviewCard(call, NOW + CONNECTED_WINDOW_MS + 1).connectedNow).toBe(false);
    const vm = makeCall({ status: 'decided', decided: { action: 'voicemail' as OwnerAction, at: NOW, source: 'owner' } });
    expect(buildReviewCard(vm, NOW + 1000).connectedNow).toBe(false);
  });
});
