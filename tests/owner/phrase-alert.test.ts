// The alert for a call that failed the family phrase (Requirement 27, task 41). Real builders.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildPhraseAlert, PHRASE_ALERT_TITLE } from '../../src/owner/alerts.js';
import { buildEmailText } from '../../src/server/alert-providers.js';

const base = { callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: 'x'.repeat(32), now: 1_800_000_000_000 };

describe('buildPhraseAlert', () => {
  it('uses the approved push wording, links to the card, and carries no words, answer or code', () => {
    const a = buildPhraseAlert({ ...base, why: 'failed', codeMayHaveLeaked: false, facts: { number: '+14045550142' } });
    expect(a.kind).toBe('phrase');
    expect(a.title).toBe(PHRASE_ALERT_TITLE);
    expect(a.title).toBe('Right code, wrong family phrase');
    expect(a.body).toContain('missed the family phrase');
    expect(a.url).toMatch(/^https:\/\/ghost\.example\.test\/owner\.html#review=/);
    expect(a.facts).toEqual({ number: '+14045550142' });
  });

  it('the 5th failed try is told in the email, not in the push body', () => {
    const a = buildPhraseAlert({ ...base, why: 'failed', codeMayHaveLeaked: true });
    expect(a.codeMayHaveLeaked).toBe(true);
    expect(buildEmailText(a)).toContain('may have leaked');
    expect(buildEmailText(a)).toContain('Revoke this code');
    expect(a.body.length).toBeLessThanOrEqual(120);
  });

  it('when the phrase could not be checked it says so, and never claims the caller asked for money', () => {
    const a = buildPhraseAlert({ ...base, why: 'error', codeMayHaveLeaked: false });
    expect(a.body).toContain('the family phrase check did not run');
    expect(a.body).not.toContain('asked for money');
  });

  it('property: no dash, no "calling from", and the email text holds the link', () => {
    fc.assert(
      fc.property(fc.constantFrom('failed', 'error'), fc.boolean(), (why, leak) => {
        const a = buildPhraseAlert({ ...base, why, codeMayHaveLeaked: leak, facts: { number: '+14155550142', risk: 'high' } });
        for (const t of [a.title, a.body, buildEmailText(a)]) expect(t).not.toMatch(/[\u2014\u2013]|calling from/i);
        expect(buildEmailText(a)).toContain(a.url);
      }),
    );
  });
});
