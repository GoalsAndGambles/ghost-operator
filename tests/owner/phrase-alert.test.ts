// The alert for a call that failed the family phrase (Requirement 27, task 41). Real builders.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildPhraseAlert, PHRASE_ALERT_TITLE } from '../../src/owner/alerts.js';
import { buildEmailText } from '../../src/server/alert-providers.js';

const base = { callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: 'x'.repeat(32), now: 1_800_000_000_000 };

describe('buildPhraseAlert', () => {
  it('says the plain reason, links to the card, and carries no number, words, answer or code', () => {
    const a = buildPhraseAlert({ ...base, why: 'failed', codeMayHaveLeaked: false });
    expect(a.kind).toBe('phrase');
    expect(a.title).toBe(PHRASE_ALERT_TITLE);
    expect(a.body).toContain('did not know the family phrase');
    expect(a.body).toContain('The code is not revoked');
    expect(a.url).toMatch(/^https:\/\/ghost\.example\.test\/owner\.html#review=/);
    expect(a.detail).toBeUndefined();
  });

  it('when the 5 tries are used up it says the code may have leaked and offers Revoke this code', () => {
    const a = buildPhraseAlert({ ...base, why: 'failed', codeMayHaveLeaked: true });
    expect(a.body).toContain('may have leaked');
    expect(a.body).toContain('Revoke this code');
  });

  it('when the phrase could not be checked it says so, and never claims the caller asked for money', () => {
    const a = buildPhraseAlert({ ...base, why: 'error', codeMayHaveLeaked: false });
    expect(a.body).toContain('could not check the family phrase');
    expect(a.body).not.toContain('asked for money');
  });

  it('property: no dash, no "calling from", and the email text holds the link and the plain reason', () => {
    fc.assert(
      fc.property(fc.constantFrom('failed', 'error'), fc.boolean(), (why, leak) => {
        const a = buildPhraseAlert({ ...base, why, codeMayHaveLeaked: leak, detail: { caller: '+14155550142', recommendation: 'voicemail, risk high' } });
        for (const t of [a.title, a.body, buildEmailText(a)]) expect(t).not.toMatch(/[\u2014\u2013]|calling from/i);
        const email = buildEmailText(a);
        expect(email).toContain(a.url);
        expect(email).toContain(a.body);
        // The number is for the email only. Push (title, body, url) never has it.
        expect(JSON.stringify([a.title, a.body, a.url])).not.toContain('4155550142');
      }),
    );
  });
});
