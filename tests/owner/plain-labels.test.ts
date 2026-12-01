import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { plainAction } from '../../src/web/shared/labels.js';
import { renderLog } from '../../src/web/owner/render-dashboard.js';
import { renderReviewCard } from '../../src/web/owner/render.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';
import type { LogEntry } from '../../src/owner/lists.js';

const ACTIONS = ['connect', 'voicemail', 'callback', 'block', 'hold_for_owner', 'decoy'];

describe('plain decision words', () => {
  it('says "hold for you" and never an internal name', () => {
    expect(plainAction('hold_for_owner')).toBe('hold for you');
    fc.assert(fc.property(fc.constantFrom(...ACTIONS), (a) => !plainAction(a).includes('_')));
    fc.assert(fc.property(fc.stringMatching(/^[a-z]+(_[a-z]+)+$/), (a) => !plainAction(a).includes('_')));
  });

  it('the decision log shows no underscore in its text', () => {
    for (const rec of ACTIONS) {
      const entry = {
        callId: 'c1', number: '+14045550100', action: 'voicemail', decidedBy: 'rules', decidedAt: NOW,
        recommended: rec, risk: 'low', reasons: ['A reason.'], reportReady: false, filed: {}, headline: 'You chose to put the call through.',
      } as unknown as LogEntry;
      const text = renderLog([entry]).replace(/<[^>]*>/g, ' ');
      expect(text).not.toContain('_');
      expect(text).toContain('Suggested: ' + plainAction(rec));
    }
  });

  it('the review card suggestion shows no underscore in its text', () => {
    const html = renderReviewCard(buildReviewCard(makeCall(), NOW));
    expect(html.replace(/<[^>]*>/g, ' ')).not.toContain('_');
  });
});
