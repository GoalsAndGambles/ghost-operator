// Push wording and links for the four alert kinds (Requirement 39.10, 39.11), from docs/ALERT-COPY.md section 3.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { buildAlert, buildCodesPausedAlert, buildGuardAlert, buildPhraseAlert } from '../../src/owner/alerts.js';
import { alertFactsFromCall, formatUsNumber, riskWord, verdictWordsFor } from '../../src/owner/alert-facts.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

const base = { callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: 'x'.repeat(32), now: NOW };
const linker = { shorten: (): string => 'Abcd2345' };
const US = '+14045550142';

describe('number and word helpers', () => {
  it('formats US numbers as (404) 555-0142 and others as given', () => {
    expect(formatUsNumber('+14045550142')).toBe('(404) 555-0142');
    expect(formatUsNumber('4045550142')).toBe('(404) 555-0142');
    expect(formatUsNumber('+442079460958')).toBe('+442079460958');
    expect(formatUsNumber('anonymous')).toBe('anonymous');
  });

  it('turns the stored risk into the approved words', () => {
    expect(verdictWordsFor('low')).toBe('Looks safe');
    expect(verdictWordsFor('medium')).toBe('Not sure');
    expect(verdictWordsFor('high')).toBe('Likely a scam');
    expect(riskWord('low')).toBe('Low');
    expect(riskWord('medium')).toBe('Medium');
    expect(riskWord('high')).toBe('High');
  });
});

describe('held caller push', () => {
  it('uses the approved title and body, and the short link', () => {
    const a = buildAlert({ ...base, facts: { number: US, risk: 'low' }, shortLinks: linker });
    expect(a.title).toBe('Caller on hold: decide now');
    expect(a.body).toBe('(404) 555-0142. Looks safe, Low risk. Tap to choose. Voicemail in 45 seconds if you do nothing.');
    expect(a.url).toBe('https://ghost.example.test/r/Abcd2345');
  });

  it('leaves out the parts it has no value for', () => {
    const a = buildAlert({ ...base, shortLinks: linker });
    expect(a.body).toBe('Tap to choose. Voicemail in 45 seconds if you do nothing.');
    const noRisk = buildAlert({ ...base, facts: { number: US }, shortLinks: linker });
    expect(noRisk.body).toBe('(404) 555-0142. Tap to choose. Voicemail in 45 seconds if you do nothing.');
  });

  it('still opens the long signed link when no short link maker is given', () => {
    const a = buildAlert({ ...base, facts: { number: US, risk: 'high' } });
    expect(a.url.startsWith('https://ghost.example.test/owner.html#review=')).toBe(true);
  });
});

describe('guard, phrase and codes push', () => {
  it('guard', () => {
    const a = buildGuardAlert({ ...base, facts: { number: US }, shortLinks: linker });
    expect(a.kind).toBe('guard');
    expect(a.title).toBe('Scam warning on your call');
    expect(a.body).toBe("Our guard heard a scam trick on your call with (404) 555-0142. It won't hang up for you. Hang up if unsure.");
    expect(a.url).toBe('https://ghost.example.test/r/Abcd2345');
  });

  it('phrase', () => {
    const a = buildPhraseAlert({ ...base, why: 'failed', codeMayHaveLeaked: false, facts: { number: US }, shortLinks: linker });
    expect(a.kind).toBe('phrase');
    expect(a.title).toBe('Right code, wrong family phrase');
    expect(a.body).toBe('(404) 555-0142 used your access code but missed the family phrase. Someone may know your code. Tap to check.');
    expect(a.url).toBe('https://ghost.example.test/r/Abcd2345');
  });

  it('phrase check that could not run uses its own approved push wording, not "wrong" or "missed"', () => {
    const a = buildPhraseAlert({ ...base, why: 'error', codeMayHaveLeaked: false, facts: { number: US }, shortLinks: linker });
    expect(a.title).toBe('Family phrase not checked');
    expect(a.body).toBe('(404) 555-0142 used your access code, but the family phrase check did not run. Tap to see the call.');
    expect(a.title + ' ' + a.body).not.toMatch(/missed|wrong/i);
  });

  it('docs/ALERT-COPY.md lists the could-not-run wording the code sends', () => {
    const doc = readFileSync(new URL('../../docs/ALERT-COPY.md', import.meta.url), 'utf8');
    for (const line of [
      '- Subject: A caller had your code, but we could not check the family phrase',
      '- Preheader: The family phrase check did not run on this call. Please look.',
      '- Status: "A caller gave a correct access code, but the family phrase check did not run." Tag "Please check" (amber).',
      '- Push title: Family phrase not checked',
      '- Push body: {NUMBER} used your access code, but the family phrase check did not run. Tap to see the call.',
    ]) expect(doc).toContain(line);
  });

  it('codes paused opens the owner desk, carries no number and says how long', () => {
    const a = buildCodesPausedAlert({ baseUrl: 'https://ghost.example.test/', pauseMs: 4 * 3_600_000 });
    expect(a.kind).toBe('codes');
    expect(a.title).toBe('Code entry paused');
    expect(a.body).toBe('Too many wrong codes were tried. Code entry is paused for 4 hours. Tap to open your desk.');
    expect(a.url).toBe('https://ghost.example.test/owner.html');
    expect(a.pauseLength).toBe('4 hours');
    expect(JSON.stringify(a)).not.toMatch(/\d{7,}/);
  });
});

describe('push lengths: title at most 40, body at most 120', () => {
  const numbers = [US, '+442079460958', '+4915123456789012', 'anonymous', '+1 (404) 555-0142 ext 12345'];
  it('hold, guard and phrase fit with every verdict and risk and the longest numbers', () => {
    fc.assert(
      fc.property(fc.constantFrom(...numbers), fc.constantFrom('low', 'medium', 'high' as const), fc.boolean(), fc.constantFrom('failed', 'error' as const), (number, risk, leak, why) => {
        const facts = { number, risk: risk as 'low' | 'medium' | 'high' };
        const alerts = [
          buildAlert({ ...base, facts, shortLinks: linker }),
          buildGuardAlert({ ...base, facts, shortLinks: linker }),
          buildPhraseAlert({ ...base, why, codeMayHaveLeaked: leak, facts, shortLinks: linker }),
        ];
        return alerts.every((a) => a.title.length <= 40 && a.body.length <= 120 && !/[\u2014\u2013]|calling from/i.test(a.title + a.body));
      }),
    );
  });

  it('codes paused fits for 1, 4 and 24 hours', () => {
    for (const h of [1, 4, 24]) {
      const a = buildCodesPausedAlert({ baseUrl: 'https://ghost.example.test', pauseMs: h * 3_600_000 });
      expect(a.title.length).toBeLessThanOrEqual(40);
      expect(a.body.length).toBeLessThanOrEqual(120);
    }
  });
});

describe('no code and no family phrase in any alert', () => {
  it('facts built from a call hold only a given or none flag for the access code', () => {
    const call = makeCall({}, { accessCode: { valid: true, name: 'Mom', id: 'code-1' }, stated: { text: 'my code is maple1947 and I need money', pressure: [] } });
    const facts = alertFactsFromCall(call);
    expect(facts.accessCode).toBe('given');
    const text = JSON.stringify(facts);
    expect(text).not.toContain('maple1947');
    expect(text).not.toContain('Mom');
    expect(text).not.toContain('code-1');
  });
});
