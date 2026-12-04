// The alert emails (Requirement 39.1 to 39.6, 39.13), laid out as docs/ALERT-COPY.md says. Real builders and renderer.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildAlert, buildCodesPausedAlert, buildGuardAlert, buildPhraseAlert, type Alert } from '../../src/owner/alerts.js';
import { EMAIL_COLOR_PAIRS, TAG_COLOR_PAIRS, contrastRatio, escapeHtml, renderAlertEmail, type EmailLayout } from '../../src/owner/alert-email.js';
import type { AlertFacts } from '../../src/owner/alert-facts.js';
import { withoutLinks } from '../helpers/strip-links.js';

const base = { callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: 'x'.repeat(32), now: 1_800_000_000_000 };
const linker = { shorten: (): string => 'Abcd2345' };
const SHORT = 'https://ghost.example.test/r/Abcd2345';
const layout: EmailLayout = { baseUrl: 'https://ghost.example.test', supportEmail: 'help@example.test', supportPhone: '(555) 010-0199' };

const full: AlertFacts = {
  number: '+14045550142',
  name: 'JANE DOE',
  city: 'ATLANTA',
  state: 'GA',
  callerId: 'passed',
  ftcCount: 3,
  reason: 'I am calling about your car',
  accessCode: 'none',
  risk: 'medium',
  tactic: 'Scammers say you must act right now.',
};

const hold = (facts?: AlertFacts): Alert => buildAlert({ ...base, ...(facts === undefined ? {} : { facts }), shortLinks: linker });
const guard = (facts?: AlertFacts): Alert => buildGuardAlert({ ...base, ...(facts === undefined ? {} : { facts }), shortLinks: linker });
const phrase = (facts?: AlertFacts, leak = false, why: 'failed' | 'error' = 'failed'): Alert =>
  buildPhraseAlert({ ...base, why, codeMayHaveLeaked: leak, ...(facts === undefined ? {} : { facts }), shortLinks: linker });
const codes = (): Alert => buildCodesPausedAlert({ baseUrl: 'https://ghost.example.test', pauseMs: 4 * 3_600_000 });

describe('held caller email', () => {
  const e = renderAlertEmail(hold(full), layout);

  it('has the approved subject and preheader', () => {
    expect(e.subject).toBe('A caller is on hold for you: (404) 555-0142');
    expect(e.preheader).toBe('Let them ring through, send them to voicemail, or block them. Voicemail in 45 seconds if you do nothing.');
    expect(e.html).toContain(e.preheader);
  });

  it('html: header, status, tag, details box, button, short link, notes, stamp and footer in order', () => {
    const order = [
      'alt="Ghost Operator"',
      'What happened',
      'Someone called you. We answered and put them on hold.',
      'Not sure',
      'What we found',
      'Phone number',
      '(404) 555-0142',
      'What they said',
      '&quot;I am calling about your car&quot;',
      'Place the phone company lists for this number',
      'ATLANTA, GA',
      'Name the phone company shows',
      'JANE DOE (this can be wrong)',
      'Caller ID check',
      'Passed',
      'FTC complaints about this number',
      '3 (people filed these; the FTC has not confirmed them)',
      'Access code',
      'No code',
      'Our screener thinks',
      'Not sure. Risk: Medium.',
      'Where the number is listed',
      'The phone company lists this number in ATLANTA, GA. The caller may be somewhere else.',
      'See it on a map',
      'What you can do',
      'Let it ring through',
      'Send to voicemail',
      'Block this number',
      'Choose now',
      'Or copy this link: ' + SHORT,
      'If you do nothing, the caller goes to voicemail in 45 seconds.',
      'This link works for 15 minutes.',
      'How to know this is really us',
      'Ghost Operator never asks for a password, a code, money or gift cards. If you are not sure, skip the link and open your owner desk from your own bookmark or app.',
      'Questions? Email <a href="mailto:help@example.test"',
      'You got this email because email alerts are on for your Ghost Operator line.',
      'To stop email alerts, open your owner desk and turn off Email alerts in Safety settings.',
      'Ghost Operator by Goals and Gambles LLC',
    ];
    let at = -1;
    for (const part of order) {
      const i = e.html.indexOf(part, at + 1);
      expect(i, 'missing or out of order: ' + part).toBeGreaterThan(at);
      at = i;
    }
  });

  it('text: headed GHOST OPERATOR, same content in the same order', () => {
    expect(e.text.startsWith('GHOST OPERATOR\n')).toBe(true);
    const order = [
      'WHAT HAPPENED',
      'Someone called you. We answered and put them on hold.',
      'Not sure',
      'WHAT WE FOUND',
      'Phone number: (404) 555-0142',
      'What they said: "I am calling about your car"',
      'Place the phone company lists for this number: ATLANTA, GA',
      'Name the phone company shows: JANE DOE (this can be wrong)',
      'Caller ID check: Passed',
      'FTC complaints about this number: 3 (people filed these; the FTC has not confirmed them)',
      'Access code: No code',
      'Our screener thinks: Not sure. Risk: Medium.',
      'WHERE THE NUMBER IS LISTED',
      'See it on a map:\nhttps://www.google.com/maps/search/?api=1&query=ATLANTA,GA',
      'WHAT YOU CAN DO',
      'Choose now:\n' + SHORT,
      'If you do nothing, the caller goes to voicemail in 45 seconds.',
      'This link works for 15 minutes.',
      'HOW TO KNOW THIS IS REALLY US',
      'Ghost Operator never asks for a password, a code, money or gift cards.',
      'Questions? Email help@example.test or call (555) 010-0199.',
      'To stop email alerts, open your owner desk and turn off Email alerts in Safety settings.',
      'Ghost Operator by Goals and Gambles LLC',
    ];
    let at = -1;
    for (const part of order) {
      const i = e.text.indexOf(part, at + 1);
      expect(i, 'missing or out of order: ' + part).toBeGreaterThan(at);
      at = i;
    }
  });

  it('never shows the engine word, the long link, "calling from" or a dash', () => {
    for (const out of [e.subject, e.html, e.text]) {
      expect(out).not.toMatch(/hold_for_owner|#review=|calling from|Recommendation/i);
      expect(out).not.toMatch(/[\u2014\u2013]/);
    }
    // The only dash allowed is in the phone number, which is a hyphen.
  });
});

describe('verdict tag and words come from the stored risk', () => {
  const cases = [
    ['low', 'Looks safe', 'Low', '#14532d'],
    ['medium', 'Not sure', 'Medium', '#78350f'],
    ['high', 'Likely a scam', 'High', '#7f1d1d'],
  ] as const;
  for (const [risk, words, riskWord, color] of cases) {
    it(risk + ' reads ' + words, () => {
      const e = renderAlertEmail(hold({ ...full, risk }), layout);
      expect(e.html).toContain(words);
      expect(e.html).toContain(color);
      expect(e.text).toContain('Our screener thinks: ' + words + '. Risk: ' + riskWord + '.');
    });
  }
});

describe('fallback words and left out lines', () => {
  it('says Not listed, They did not say, None found, Did not pass and Not checked', () => {
    const e = renderAlertEmail(hold({ number: '+14045550142', callerId: 'failed', ftcCount: 0, accessCode: 'given', risk: 'high' }), layout);
    expect(e.text).toContain('Name the phone company shows: Not listed');
    expect(e.text).toContain('Place the phone company lists for this number: Not listed');
    expect(e.text).toContain('FTC complaints about this number: None found');
    expect(e.text).toContain('What they said: They did not say');
    expect(e.text).toContain('Caller ID check: Did not pass');
    expect(e.text).toContain('Access code: Gave a code');
    expect(renderAlertEmail(hold({ ...full, callerId: 'not_checked' }), layout).text).toContain('Caller ID check: Not checked');
  });

  it('shows only the part of the place that is set', () => {
    expect(renderAlertEmail(hold({ ...full, state: undefined }), layout).text).toContain('lists for this number: ATLANTA\n');
    expect(renderAlertEmail(hold({ ...full, city: undefined }), layout).text).toContain('lists for this number: GA\n');
  });

  it('leaves out the FTC line when the lookup gave no count, and every line that has no value', () => {
    const e = renderAlertEmail(hold({ number: '+14045550142' }), layout);
    expect(e.text).not.toContain('FTC complaints');
    expect(e.html).not.toContain('FTC complaints');
    expect(e.text).not.toContain('Our screener thinks');
    expect(e.text).not.toContain('Caller ID check');
    expect(e.text).not.toContain('Access code:');
    expect(e.html).not.toMatch(/<td[^>]*>\s*<\/td>/);
    expect(e.text).not.toMatch(/: +$/m);
  });

  it('with no facts at all, still sends a valid email with the button and the link', () => {
    const e = renderAlertEmail(hold(), layout);
    expect(e.subject).toBe('A caller is on hold for you');
    expect(e.text).toContain(SHORT);
    expect(e.html).toContain('href="' + SHORT + '"');
  });
});

describe('escaping', () => {
  const evil = '<script>alert(1)</script>"><img src=x onerror=alert(2)>&';
  it('escapes the name, reason, place and tactic in every kind', () => {
    const facts: AlertFacts = { ...full, name: evil, reason: evil, city: evil, state: evil, tactic: evil };
    for (const alert of [hold(facts), guard(facts), phrase(facts)]) {
      const e = renderAlertEmail(alert, layout);
      expect(e.html).not.toContain('<script');
      expect(e.html).not.toContain('<img src=x');
      expect(e.html).toContain('&quot;&gt;&lt;img src=x');
      expect(e.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    }
  });

  it('escapes the support lines', () => {
    const e = renderAlertEmail(hold(full), { ...layout, supportEmail: 'a<b>@x.test', supportPhone: '<i>1</i>' });
    expect(e.html).not.toContain('<b>@x');
    expect(e.html).not.toContain('<i>1</i>');
  });

  it('property: no value ever puts a tag into the html', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (v) => {
        const e = renderAlertEmail(hold({ ...full, name: v, reason: v, city: v, state: v }), layout);
        const body = e.html.split('<body')[1] ?? '';
        const tags = body.match(/<[a-zA-Z/!][^>]*>/g) ?? [];
        const allowed = /^<\/?(table|tbody|tr|td|div|span|a|img|p|h1|h2|strong|br|body|html|head|title|meta)(\s[^>]*)?\/?>$/i;
        return tags.every((t) => allowed.test(t)) && !/<script/i.test(e.html);
      }),
    );
    expect(escapeHtml('<>&"\'')).toBe('&lt;&gt;&amp;&quot;&#39;');
  });
});

describe('html layout rules', () => {
  const e = renderAlertEmail(hold(full), layout);

  it('inline styles only, one column at most 600 px, no script, no style block, no SVG', () => {
    expect(e.html).not.toMatch(/<style|<script|<svg|<link|@import|url\(/i);
    expect(e.html).toMatch(/max-width:\s*600px/);
    expect(e.html).toContain('style="');
    expect(e.html).toContain('<meta name="viewport"');
    expect(e.html).toContain('lang="en"');
  });

  it('the logo is the ghost mascot PNG (96 by 96 file, shown at 48 by 48) with the alt text, not the app icon', () => {
    expect(e.html).toContain('src="https://ghost.example.test/icons/ghost-mascot-96.png"');
    expect(e.html).not.toContain('icon-192');
    expect(e.html).toMatch(/<img[^>]*width="48" height="48" alt="Ghost Operator"/);
    const png = readFileSync('public/icons/ghost-mascot-96.png');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBe(96);
    expect(png.readUInt32BE(20)).toBe(96);
  });

  it('the logo is an absolute https PNG from public/icons with the alt text, and the page reads with images off', () => {
    expect(e.html).toContain('src="https://ghost.example.test/icons/ghost-mascot-96.png"');
    expect(e.html).toContain('alt="Ghost Operator"');
    // The words Ghost Operator are also real text next to the image.
    expect(e.html.replace(/<img[^>]*>/g, '')).toContain('Ghost Operator');
  });

  it('leaves the image out (and keeps the words) with no base address', () => {
    const noBase = renderAlertEmail(hold(full), { baseUrl: '' });
    expect(noBase.html).not.toContain('<img');
    expect(noBase.html).toContain('Ghost Operator');
  });

  it('every text and background pair has contrast of at least 4.5 to 1, and the html uses those colors', () => {
    for (const [fg, bg, name] of [...EMAIL_COLOR_PAIRS, ...TAG_COLOR_PAIRS]) {
      expect(contrastRatio(fg, bg), name).toBeGreaterThanOrEqual(4.5);
    }
    for (const [fg, , name] of EMAIL_COLOR_PAIRS) {
      expect(e.html.toLowerCase(), name).toContain(fg.toLowerCase());
    }
  });

  it('the stamp is a box with a shield, and the button is a link to the short link', () => {
    expect(e.html).toContain('&#128737;');
    expect(e.html).toMatch(/<a href="https:\/\/ghost\.example\.test\/r\/Abcd2345"[^>]*>\s*Choose now\s*<\/a>/);
  });
});

describe('live call guard email', () => {
  const e = renderAlertEmail(guard(full), layout);
  it('has the approved subject, preheader, status, tag, rows, advice and button', () => {
    expect(e.subject).toBe('Scam warning on your call with (404) 555-0142');
    expect(e.preheader).toBe('Our call guard heard something scammers often say. It will not hang up for you.');
    expect(e.text).toContain('Our call guard heard a scam trick on a call you took.');
    expect(e.text).toContain('Scam warning');
    expect(e.text).toContain('Phone number: (404) 555-0142');
    expect(e.text).toContain('Name the phone company shows: JANE DOE (this can be wrong)');
    expect(e.text).toContain('Place the phone company lists for this number: ATLANTA, GA');
    expect(e.text).toContain('What the guard heard: Scammers say you must act right now.');
    for (const line of ['The guard never hangs up for you.', 'If something feels wrong, hang up.', 'Never send money, gift cards or codes to a caller.', 'Call family on a number you already know.']) {
      expect(e.text).toContain(line);
      expect(e.html).toContain(line);
    }
    expect(e.text).toContain('See this call:\n' + SHORT);
    expect(e.html).toMatch(/>\s*See this call\s*<\/a>/);
    expect(e.html).toContain('#7f1d1d');
  });
  it('has no 45 second or 15 minute line, and no FTC or caller ID rows', () => {
    expect(e.text).not.toMatch(/45 seconds|15 minutes|FTC complaints|Caller ID check|What they said/);
  });
  it('leaves out the heard line when there is no tactic', () => {
    expect(renderAlertEmail(guard({ number: full.number }), layout).text).not.toContain('What the guard heard');
  });
});

describe('family phrase email', () => {
  it('has the approved subject, preheader, status, tag, rows, advice and button', () => {
    const e = renderAlertEmail(phrase(full), layout);
    expect(e.subject).toBe('A caller had your code but not the family phrase');
    expect(e.preheader).toBe('Someone may know your access code. Please check.');
    expect(e.text).toContain('A caller gave a correct access code but missed the family phrase.');
    expect(e.text).toContain('Please check');
    expect(e.text).toContain('Phone number: (404) 555-0142');
    expect(e.text).toContain('What they said: "I am calling about your car"');
    expect(e.text).toContain('Someone may know your access code. You may want to change it in your owner desk.');
    expect(e.text).toContain('See this call:\n' + SHORT);
    expect(e.html).toContain('#78350f');
  });
  it('keeps the leaked code line when this was the 5th failure of the day', () => {
    const e = renderAlertEmail(phrase(full, true), layout);
    expect(e.text).toContain('This code has now had 5 failed family phrase tries today, so it may have leaked. Open the review card and tap Revoke this code.');
    expect(renderAlertEmail(phrase(full, false), layout).text).not.toContain('may have leaked');
  });
  it('carries no access code, code name or family phrase', () => {
    const e = renderAlertEmail(phrase({ ...full, accessCode: 'given' }), layout);
    expect(withoutLinks(e.html + e.text)).not.toMatch(/maple|Mom|answer/i);
  });
  it('a check that could not run says so instead of "missed"', () => {
    const e = renderAlertEmail(phrase(full, false, 'error'), layout);
    expect(e.subject).toBe('A caller had your code, but we could not check the family phrase');
    expect(e.preheader).toBe('The family phrase check did not run on this call. Please look.');
    expect(e.text).toContain('A caller gave a correct access code, but the family phrase check did not run.');
    expect(e.text).toContain('Please check');
    expect(e.html).toContain('Please check');
    expect(e.text).not.toContain('missed the family phrase');
    expect(e.subject + e.preheader + e.text).not.toMatch(/wrong family phrase|not the family phrase|Someone may know/i);
  });
});

describe('code entry paused email', () => {
  const e = renderAlertEmail(codes(), layout);
  it('has the approved subject, preheader, status, tag, row, advice and button', () => {
    expect(e.subject).toBe('Code entry is paused on your line');
    expect(e.preheader).toBe('Too many wrong codes were tried. Entry is paused for 4 hours.');
    expect(e.text).toContain('Too many wrong access codes were tried, so we paused code entry.');
    expect(e.text).toContain('Paused');
    expect(e.text).toContain('Paused for: 4 hours');
    expect(e.text).toContain('This can mean someone is guessing your code. If you did not expect this, change your code in your owner desk.');
    expect(e.text).toContain('Open my owner desk:\nhttps://ghost.example.test/owner.html');
    expect(e.html).toMatch(/>\s*Open my owner desk\s*<\/a>/);
  });
  it('carries no phone number and no code', () => {
    expect(withoutLinks(e.html + e.text + e.subject)).not.toMatch(/\d{7,}|Phone number/);
  });
});

describe('footer support links (Requirement 39.13)', () => {
  const both: EmailLayout = { baseUrl: layout.baseUrl, supportEmail: 'help@example.com', supportPhone: '+1 (555) 010-0199' };
  const html = (l: EmailLayout): string => renderAlertEmail(hold(full), l).html;
  const text = (l: EmailLayout): string => renderAlertEmail(hold(full), l).text;

  it('the email is a mailto link with the address as the link text, and the phone is a tel link with digits and a leading plus', () => {
    const h = html(both);
    expect(h).toContain('<a href="mailto:help@example.com"');
    expect(h).toMatch(/<a href="mailto:help@example\.com"[^>]*>help@example\.com<\/a>/);
    expect(h).toContain('<a href="tel:+15550100199"');
    expect(h).toMatch(/<a href="tel:\+15550100199"[^>]*>\+1 \(555\) 010-0199<\/a>/);
    expect(h).toContain('Questions? Email ');
  });

  it('the email link alone when no phone is set, and no tel link', () => {
    const h = html({ baseUrl: layout.baseUrl, supportEmail: 'help@example.com' });
    expect(h).toContain('href="mailto:help@example.com"');
    expect(h).not.toContain('tel:');
  });

  it('the text part stays plain text, with no mailto or tel and no markup', () => {
    const t = text(both);
    expect(t).toContain('Questions? Email help@example.com or call +1 (555) 010-0199.');
    expect(t).not.toContain('mailto:');
    expect(t).not.toContain('tel:');
    expect(t).not.toContain('<a ');
  });

  const bad = [
    'help@example.com?cc=x@example.com',
    'help@example.com&bcc=x@example.com',
    'help@example.com\nBcc: x@example.com',
    'help@example.com\r\nCc: x@example.com',
    'help@example.com" onclick="x',
    "help@example.com' onclick='x",
    '<help@example.com>',
    'help@example.com, x@example.com',
    'a@b@example.com',
    'help @example.com',
    'help',
    '@example.com',
    'help@',
  ];
  for (const b of bad) {
    it('rejects the email ' + JSON.stringify(b) + ' and leaves the line out of both parts', () => {
      const l: EmailLayout = { baseUrl: layout.baseUrl, supportEmail: b, supportPhone: '(555) 010-0199' };
      expect(html(l)).not.toContain('Questions?');
      expect(html(l)).not.toContain('mailto:');
      expect(html(l)).not.toContain('tel:');
      expect(text(l)).not.toContain('Questions?');
    });
  }

  for (const b of ['555?x=1', '555&1', '+1 555 010 0199\nBcc: x', '(555) 010-0199"', '<i>1</i>', '+', 'call me', '555+0100199', '++15550100199']) {
    it('rejects the phone ' + JSON.stringify(b) + ' and keeps the email line without it', () => {
      const l: EmailLayout = { baseUrl: layout.baseUrl, supportEmail: 'help@example.com', supportPhone: b };
      expect(html(l)).not.toContain('tel:');
      expect(html(l)).toContain('href="mailto:help@example.com"');
      expect(text(l)).toContain('Questions? Email help@example.com.');
      expect(text(l)).not.toContain(' or call ');
    });
  }

  it('property: any email or phone string leaves no tel or mailto href except a plain one', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (email, phone) => {
        const h = html({ baseUrl: layout.baseUrl, supportEmail: email, supportPhone: phone });
        for (const m of h.matchAll(/href="mailto:([^"]*)"/g)) expect(m[1]).toMatch(/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/);
        for (const m of h.matchAll(/href="tel:([^"]*)"/g)) expect(m[1]).toMatch(/^\+?[0-9]+$/);
        expect((h.match(/href="mailto:/g) ?? []).length).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe('footer support lines', () => {
  const lines = (l: EmailLayout): string => renderAlertEmail(hold(full), l).text;
  it('email and phone', () => {
    expect(lines({ ...layout })).toContain('Questions? Email help@example.test or call (555) 010-0199.');
  });
  it('email only', () => {
    const t = lines({ baseUrl: layout.baseUrl, supportEmail: 'help@example.test' });
    expect(t).toContain('Questions? Email help@example.test.');
    expect(t).not.toContain('call (');
  });
  it('neither, or a phone with no email, leaves the line out', () => {
    expect(lines({ baseUrl: layout.baseUrl })).not.toContain('Questions?');
    expect(lines({ baseUrl: layout.baseUrl, supportPhone: '(555) 010-0199' })).not.toContain('Questions?');
    expect(renderAlertEmail(hold(full), { baseUrl: layout.baseUrl }).html).not.toContain('Questions?');
  });
  it('the rest of the footer is the same whatever is set', () => {
    for (const l of [layout, { baseUrl: layout.baseUrl }]) {
      const t = lines(l);
      expect(t).toContain('You got this email because email alerts are on for your Ghost Operator line.');
      expect(t).toContain('Ghost Operator by Goals and Gambles LLC');
    }
  });
});

describe('simple cards (Requirement 39.15 to 39.21)', () => {
  const headings = ['What happened', 'What we found', 'Where the number is listed', 'What you can do', 'How to know this is really us'];
  const upper = headings.map((h) => h.toUpperCase());

  function inOrder(haystack: string, parts: readonly string[]): void {
    let at = -1;
    for (const part of parts) {
      const i = haystack.indexOf(part, at + 1);
      expect(i, 'missing or out of order: ' + part).toBeGreaterThan(at);
      at = i;
    }
  }

  const kinds: readonly (readonly [string, Alert, readonly string[]])[] = [
    ['held caller', hold(full), headings],
    ['live call guard', guard(full), headings],
    ['family phrase', phrase(full), headings],
    ['family phrase not checked', phrase(full, false, 'error'), headings],
    ['codes paused', codes(), ['What happened', 'What we found', 'What you can do', 'How to know this is really us']],
  ];
  for (const [name, alert, expected] of kinds) {
    it(name + ': the cards come in order, with their headings, in html and text', () => {
      const e = renderAlertEmail(alert, layout);
      inOrder(e.html, expected.map((h) => '>' + h + '<'));
      inOrder(e.text, expected.map((h) => h.toUpperCase()));
      for (const h of headings.filter((x) => !expected.includes(x))) {
        expect(e.html).not.toContain('>' + h + '<');
        expect(e.text).not.toContain(h.toUpperCase());
      }
    });
  }

  it('the header holds the mascot and the name and nothing else', () => {
    const e = renderAlertEmail(hold(full), layout);
    const headerEnd = e.html.indexOf('data-card=');
    const header = e.html.slice(e.html.indexOf('<body'), headerEnd);
    const words = header.replace(/<div style="display:none[^>]*>.*?<\/div>/s, '').replace(/<[^>]*>/g, ' ').replace(/<[^>]*$/, ' ').replace(/\s+/g, ' ').trim();
    expect(words).toBe('Ghost Operator');
    expect(header).toContain('ghost-mascot-96.png');
  });

  it('the held caller card 1 is one big sentence and the tag; the other kinds keep their status line', () => {
    const e = renderAlertEmail(hold({ ...full, risk: 'low' }), layout);
    expect(e.html).toContain('Someone called you. We answered and put them on hold.');
    expect(e.html).toContain('Looks safe');
    expect(e.html).not.toContain('A caller is on hold. You choose what happens next.');
    expect(renderAlertEmail(hold({ ...full, risk: 'high' }), layout).html).toContain('Likely a scam');
    expect(renderAlertEmail(guard(full), layout).html).toContain('Our call guard heard a scam trick on a call you took.');
  });

  it('card 2 rows are in the approved order, one fact per row, label grey and value bold', () => {
    const e = renderAlertEmail(hold(full), layout);
    const labels = [
      'Phone number',
      'What they said',
      'Place the phone company lists for this number',
      'Name the phone company shows',
      'Caller ID check',
      'FTC complaints about this number',
      'Access code',
      'Our screener thinks',
    ];
    inOrder(e.text, labels);
    inOrder(e.html, labels);
    expect(e.html).toMatch(/color:#4b5563;[^>]*>Phone number<br><strong[^>]*>\(404\) 555-0142<\/strong>/);
  });

  it('text sizes: body 18 px or more, headings 24 px, nothing in the cards smaller than 18 px', () => {
    const e = renderAlertEmail(hold(full), layout);
    expect(e.html).toMatch(/<h2[^>]*font-size:24px/);
    const body = e.html.slice(e.html.indexOf('>What happened<'), e.html.indexOf('<tr><td style="padding:4px 4px 8px 4px;">'));
    for (const m of body.matchAll(/font-size:(\d+)px/g)) expect(Number(m[1]), m[0]).toBeGreaterThanOrEqual(18);
  });

  describe('card 3, where the number is listed', () => {
    const mapHref = (html: string): string | undefined => /href="(https:\/\/www\.google\.com\/maps[^"]*)"/.exec(html)?.[1];

    it('shows with a place, with the sentence and a link to city and state only, never the number or name', () => {
      for (const alert of [hold(full), guard(full), phrase(full)]) {
        const e = renderAlertEmail(alert, layout);
        expect(e.html).toContain('The phone company lists this number in ATLANTA, GA. The caller may be somewhere else.');
        expect(e.html).toMatch(/>\s*See it on a map\s*<\/a>/);
        expect(mapHref(e.html)).toBe('https://www.google.com/maps/search/?api=1&amp;query=ATLANTA,GA');
        expect(e.text).toContain('See it on a map:\nhttps://www.google.com/maps/search/?api=1&query=ATLANTA,GA');
        const link = mapHref(e.html) ?? '';
        expect(link).not.toMatch(/4045550142|404|JANE|DOE/);
      }
    });

    it('URL-encodes and escapes the place, so it cannot break out of the link', () => {
      const evil = 'ST. LOUIS "<b>&x=1';
      const e = renderAlertEmail(hold({ ...full, city: evil, state: 'MO' }), layout);
      const href = mapHref(e.html) ?? '';
      expect(href).toContain('query=' + encodeURIComponent(evil) + ',MO');
      expect(href).not.toMatch(/[<>"' ]/);
      expect(href.replace(/&amp;/g, '')).not.toContain('&');
      expect(e.html).not.toContain('<b>&x');
      expect(e.html).toContain('ST. LOUIS &quot;&lt;b&gt;&amp;x=1, MO');
    });

    it('with only a city or only a state, the link holds only that part', () => {
      expect(mapHref(renderAlertEmail(hold({ ...full, state: undefined }), layout).html)).toBe('https://www.google.com/maps/search/?api=1&amp;query=ATLANTA');
      expect(mapHref(renderAlertEmail(hold({ ...full, city: undefined }), layout).html)).toBe('https://www.google.com/maps/search/?api=1&amp;query=GA');
    });

    it('is left out with no place, no facts, and for the codes paused alert', () => {
      for (const alert of [hold({ number: full.number, risk: 'low' }), hold(), guard({ number: full.number }), codes()]) {
        const e = renderAlertEmail(alert, layout);
        expect(e.html).not.toContain('Where the number is listed');
        expect(e.html).not.toContain('google.com/maps');
        expect(e.text).not.toContain('WHERE THE NUMBER IS LISTED');
        expect(e.text).not.toContain('google.com/maps');
      }
    });
  });

  describe('card 4, what you can do', () => {
    it('held caller: three check lines, one big button, then the 45 second and 15 minute lines', () => {
      const e = renderAlertEmail(hold(full), layout);
      inOrder(e.html, ['>What you can do<', '&#10003;', 'Let it ring through', 'Send to voicemail', 'Block this number', '>Choose now<', 'If you do nothing, the caller goes to voicemail in 45 seconds.', 'This link works for 15 minutes.']);
      expect((e.html.match(/&#10003;/g) ?? []).length).toBe(3);
      expect(e.text).toContain('Let it ring through\nSend to voicemail\nBlock this number');
      expect(e.html).not.toContain('Choose what happens');
    });

    it('has no link that performs an action: only the short link, the map link and the owner desk link', () => {
      const alerts = [hold(full), guard(full), phrase(full), codes()];
      for (const alert of alerts) {
        const e = renderAlertEmail(alert, layout);
        for (const m of e.html.matchAll(/href="([^"]*)"/g)) {
          const url = m[1] ?? '';
          const ok = url === alert.url || url.startsWith('https://www.google.com/maps/search/?api=1&amp;query=') || url.startsWith('mailto:') || url.startsWith('tel:');
          expect(ok, url).toBe(true);
        }
        expect(e.html + e.text).not.toMatch(/(?:action|decision|decide|connect|voicemail|block|ring)=/i);
        expect(e.html + e.text).not.toMatch(/\/(?:api\/)?(?:connect|block|voicemail|decision)\b/i);
      }
      // The button, the map button, and the two support links (mailto and tel).
      expect((renderAlertEmail(hold(full), layout).html.match(/<a /g) ?? []).length).toBe(4);
      expect((renderAlertEmail(hold(full), { baseUrl: layout.baseUrl }).html.match(/<a /g) ?? []).length).toBe(2);
    });

    it('the other kinds keep their advice lines and button', () => {
      const e = renderAlertEmail(guard(full), layout);
      expect(e.html).toContain('The guard never hangs up for you.');
      expect(e.html).not.toContain('&#10003;');
      expect(renderAlertEmail(codes(), layout).html).toMatch(/>\s*Open my owner desk\s*<\/a>/);
    });
  });

  it('every card is a rounded white box on the light page, in one column', () => {
    const e = renderAlertEmail(hold(full), layout);
    const cards = e.html.match(/data-card="/g) ?? [];
    expect(cards.length).toBe(5);
    expect(e.html).toContain('background:#ffffff;border:1px solid');
    expect(e.html).toContain('border-radius:12px');
    expect(e.html).toContain('background:#f3f4f6');
  });

  it('a caller name with a script tag shows as text in every card kind', () => {
    const evil = '<script>alert(1)</script>';
    for (const alert of [hold({ ...full, name: evil, city: evil }), guard({ ...full, name: evil, city: evil }), phrase({ ...full, name: evil, city: evil })]) {
      const e = renderAlertEmail(alert, layout);
      expect(e.html).not.toMatch(/<script/i);
      expect(e.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    }
  });

  it('no alert carries a family phrase or a code, and the paused alert carries no number', () => {
    const e = renderAlertEmail(phrase({ ...full, accessCode: 'given' }), layout);
    expect(withoutLinks(e.html + e.text)).not.toMatch(/maple|Mom|answer/i);
    expect(withoutLinks(renderAlertEmail(codes(), layout).html)).not.toMatch(/\d{7,}|Phone number/);
    expect(upper.length).toBe(5);
  });
});