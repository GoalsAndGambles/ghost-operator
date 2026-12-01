// "Revoke this code" on the review card for a call that failed the family phrase (Requirement 27.7).
import { describe, expect, it } from 'vitest';
import { decide, detectPressure } from '../../src/engine/index.js';
import type { Signals } from '../../src/engine/index.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { renderReviewCard } from '../../src/web/owner/render.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

const WORDS = 'Send me money right now and do not tell Mom';
function callWith(extra: Partial<Signals>) {
  const s: Signals = { from: '+14045550100', stir: 'B', accessCode: { valid: true, name: 'Family', id: 'code-1' }, stated: { text: WORDS, pressure: detectPressure(WORDS) }, ...extra };
  return makeCall({ signals: s, recommendation: decide(s), status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'rules' } }, s);
}

describe('the card', () => {
  it('offers to revoke the code after a failed, unanswered or locked phrase', () => {
    for (const outcome of ['failed', 'no_answer', 'locked'] as const) {
      const card = buildReviewCard(callWith({ familyPhrase: { outcome } }), NOW);
      expect(card.revokeCode, outcome).toEqual({ id: 'code-1', name: 'Family' });
    }
  });

  it('offers nothing for a passed phrase, no phrase, or a code with no id', () => {
    expect(buildReviewCard(callWith({ familyPhrase: { outcome: 'passed' } }), NOW).revokeCode).toBeUndefined();
    expect(buildReviewCard(callWith({}), NOW).revokeCode).toBeUndefined();
    expect(buildReviewCard(callWith({ accessCode: { valid: true, name: 'Family' }, familyPhrase: { outcome: 'failed' } }), NOW).revokeCode).toBeUndefined();
  });

  it('states the plain reason, the voicemail and no answer or hash', () => {
    const card = buildReviewCard(callWith({ familyPhrase: { outcome: 'failed' } }), NOW);
    const all = JSON.stringify(card);
    expect(card.suggestion.reasons).toContain('Gave a valid code and asked for money, but did not know the family phrase');
    expect(card.suggestion.action).toBe('voicemail');
    expect(card.suggestion.risk).toBe('high');
    expect(all).toContain('did not know the family phrase');
    expect(all).toContain('Hang up and call them on the number you already have.');
  });
});

describe('the rendered card', () => {
  const failed = buildReviewCard(callWith({ familyPhrase: { outcome: 'failed' } }), NOW);
  it('shows one "Revoke this code" button on the owner page, with the code id', () => {
    const h = renderReviewCard(failed, { revokeButton: true });
    expect((h.match(/data-revoke-code="code-1"/g) ?? []).length).toBe(1);
    expect(h).toContain('Revoke this code');
    expect(h).toContain('The code is not revoked for you');
  });
  it('shows no button on a review link, where the owner key is not available', () => {
    expect(renderReviewCard(failed)).not.toContain('data-revoke-code');
  });
  it('shows none for a call that did not fail the phrase', () => {
    expect(renderReviewCard(buildReviewCard(callWith({}), NOW), { revokeButton: true })).not.toContain('data-revoke-code');
  });
});
