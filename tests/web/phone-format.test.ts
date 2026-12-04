// Requirement 45.13: numbers are formatted for reading only. The raw E.164 number stays in the data.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { formatPhone, formatPhonesInText, phoneHtml } from '../../src/web/shared/phone.js';

describe('formatPhone', () => {
  it('shows a US number as (404) 555-0155', () => {
    expect(formatPhone('+14045550155')).toBe('(404) 555-0155');
    expect(formatPhone('+17275550166')).toBe('(727) 555-0166');
  });

  it('groups other numbers by country code', () => {
    expect(formatPhone('+442079460958')).toBe('+44 207 946 0958');
    expect(formatPhone('+61291234567')).toBe('+61 291 234 567');
    expect(formatPhone('+5215512345678')).toBe('+52 155 123 45678');
  });

  it('returns short, odd or non-number input unchanged', () => {
    for (const odd of ['', '+1404', '4045550155', '+1 404 555 0155', 'Unknown', 'anonymous', '+', '+14045550155x', '+0123456789', '+1234567890123456', '(404) 555-0155']) {
      expect(formatPhone(odd), odd).toBe(odd);
    }
  });

  it('never changes a digit: the formatted number has the same digits as the raw one', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^\+[1-9][0-9]{7,14}$/), (raw) => {
        const digits = raw.replace(/\D/g, '');
        const us = /^\+1\d{10}$/.test(raw);
        expect(formatPhone(raw).replace(/\D/g, '')).toBe(us ? digits.slice(1) : digits);
      }),
    );
  });

  it('is idempotent: a formatted number is not changed again', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^\+[1-9][0-9]{7,14}$/), (raw) => {
        const once = formatPhone(raw);
        expect(formatPhone(once)).toBe(once);
      }),
    );
  });
});

describe('phoneHtml', () => {
  it('keeps the raw number in a data attribute and never lets the number wrap', () => {
    const html = phoneHtml('+14045550155');
    expect(html).toContain('class="phone-num"');
    expect(html).toContain('data-e164="+14045550155"');
    expect(html).toContain('>(404) 555-0155<');
    expect(html).not.toMatch(/>\+1\d{10}</);
  });

  it('escapes anything that is not a number and does not tag it', () => {
    expect(phoneHtml('<b>x</b>')).toBe('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('formatPhonesInText', () => {
  it('formats the +1 numbers in a sentence and leaves the rest alone', () => {
    expect(formatPhonesInText('Simulated call from +14045550100. Ring +442079460958 or 4045550155.')).toBe(
      'Simulated call from (404) 555-0100. Ring +442079460958 or 4045550155.',
    );
  });
});


