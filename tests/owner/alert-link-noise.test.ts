// A random review token or short code can contain a short forbidden string such as "TX" by chance (a real Render deploy failed on this).
// Negative checks on alert text must ignore the link. This proves the check holds when the link holds the forbidden string.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildAlert } from '../../src/owner/alerts.js';
import { renderAlertEmail } from '../../src/owner/alert-email.js';
import { buildEmailText } from '../../src/server/alert-providers.js';
import { NOW } from '../helpers/owner-fixtures.js';
import { withoutLinks } from '../helpers/strip-links.js';

const base = { callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: 'x'.repeat(32), now: NOW };
const FORBIDDEN = ['TX', 'Dana', 'FORNEY', 'Mom', '+1404'];
const unluckyLinker = { shorten: (): string => 'TXDanaMm' };

describe('negative text checks ignore the random link', () => {
  const alert = buildAlert({ ...base, facts: { number: '+14045550142', risk: 'low' }, shortLinks: unluckyLinker });

  it('the link really holds the forbidden strings, so the raw check fails and the link-free check passes', () => {
    expect(alert.url).toBe('https://ghost.example.test/r/TXDanaMm');
    const raw = alert.title + ' ' + alert.body + ' ' + alert.url;
    expect(raw).toContain('TX');
    expect(raw).toContain('Dana');
    for (const bad of ['TX', 'Dana', 'FORNEY']) expect(withoutLinks(raw)).not.toContain(bad);
  });

  it('still catches a forbidden string that is in the words, not the link', () => {
    const leaky = alert.title + ' Dana from FORNEY, TX ' + alert.url;
    for (const bad of ['TX', 'Dana', 'FORNEY']) expect(withoutLinks(leaky)).toContain(bad);
  });

  it('removes links inside email html and text', () => {
    const e = renderAlertEmail(alert, { baseUrl: base.baseUrl });
    expect((e.html + e.text).includes('TXDanaMm')).toBe(true);
    expect(withoutLinks(buildEmailText(alert))).not.toContain('Dana');
    expect(withoutLinks(e.html + e.text)).not.toContain('TXDanaMm');
  });

  it('property: whatever the random code is, the words around the link decide the result', () => {
    fc.assert(
      fc.property(fc.constantFrom(...FORBIDDEN.filter((f) => f !== '+1404')), fc.stringMatching(/^[A-Za-z2-9]{0,6}$/), (bad, pad) => {
        const a = buildAlert({ ...base, facts: { number: '+14045550142', risk: 'low' }, shortLinks: { shorten: () => pad + bad + pad } });
        const words = a.title + ' ' + a.body;
        const text = words + ' ' + a.url;
        expect(a.url).toContain(bad);
        expect(withoutLinks(text).includes(bad)).toBe(words.includes(bad));
      }),
    );
  });
});
