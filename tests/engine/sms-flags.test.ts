import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
  analyzeLinks,
  extractDomains,
  isStopKeyword,
  isPublicEnding,
  registrableDomain,
  reviewText,
} from '../../src/engine/sms-flags.js';
import { parseBadDomains, loadBadDomains } from '../../src/lookup/domain-list.js';

const realFetchSpy = vi.fn(() => {
  throw new Error('fetch was called');
});
beforeEach(() => {
  vi.stubGlobal('fetch', realFetchSpy);
});
afterEach(() => {
  expect(realFetchSpy).not.toHaveBeenCalled();
  realFetchSpy.mockClear();
  vi.unstubAllGlobals();
});

describe('link domains are read as plain text (9.1, 9.2)', () => {
  it('finds hosts in URLs and bare domains, in order, without www and without paths', () => {
    expect(extractDomains('Pay at https://www.Example-Pay.top/a/b?c=1 or bit.ly/3xYz, thanks')).toEqual(['example-pay.top', 'bit.ly']);
    expect(extractDomains('go to www.usps.com now')).toEqual(['usps.com']);
    expect(extractDomains('nothing here, e.g. just words.')).toEqual([]);
  });

  it('does not treat email addresses or file names as links', () => {
    expect(extractDomains('write bob@example.com about report.pdf and notes.txt')).toEqual([]);
  });

  it('flags a name before the @ sign and keeps the real host', () => {
    const links = analyzeLinks('Log in at https://usps.com@evil-login.top/verify');
    expect(links).toEqual([{ host: 'evil-login.top', userinfo: true, ip: false }]);
    const r = reviewText('Log in at https://usps.com@evil-login.top/verify');
    expect(r.flags.some((f) => f.id.startsWith('userinfo:'))).toBe(true);
    expect(r.domains).toEqual(['evil-login.top']);
  });

  it('flags a raw IP address link', () => {
    const r = reviewText('Open http://203.0.113.9/pay');
    expect(r.domains).toEqual(['203.0.113.9']);
    expect(r.flags.some((f) => f.id === 'ip:203.0.113.9')).toBe(true);
  });

  it('keeps the existing flags: shortener, risky suffix, urgency, credentials, package', () => {
    const r = reviewText('USPS: your package is held. Pay a redelivery fee within 24 hours or it will be returned: https://bit.ly/3xYz-redeliver');
    const ids = r.flags.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(['shortener:bit.ly', 'urgency', 'package']));
    expect(reviewText('Verify your account at secure-login.top').flags.some((f) => f.id === 'credentials')).toBe(true);
    expect(reviewText('see you at 5, bring the keys').suspicious).toBe(false);
  });
});

describe('lookalike and known-bad domains', () => {
  it('flags a domain that names a brand but is not the brand, by whole label', () => {
    const f = (t: string) => reviewText(t).flags.filter((x) => x.id.startsWith('lookalike:'));
    expect(f('track at https://usps-redelivery.top/x')).toHaveLength(1);
    expect(f('track at https://usps.com.evil-site.top/x')).toHaveLength(1);
    expect(f('see https://secure-paypal-login.com')).toHaveLength(1);
    expect(f('track at https://tools.usps.com/go')).toHaveLength(0);
    expect(f('see https://purchase.com and https://groups.example.org and https://pineapple.net')).toHaveLength(0);
  });

  it('uses the registrable domain, including two-part suffixes', () => {
    expect(registrableDomain('a.b.usps.com')).toBe('usps.com');
    expect(registrableDomain('login.bank.co.uk')).toBe('bank.co.uk');
    expect(registrableDomain('usps.com')).toBe('usps.com');
  });

  it('keeps the third label under the common two-part country endings (Requirement 29.17)', () => {
    expect(registrableDomain('shop.example.co.za')).toBe('example.co.za');
    for (const ending of ['co.uk', 'org.uk', 'com.au', 'co.nz', 'co.jp', 'com.br', 'co.in', 'co.za', 'com.mx', 'co.kr', 'com.sg', 'com.tr']) {
      expect(registrableDomain('a.b.shop.' + ending), ending).toBe('shop.' + ending);
      expect(registrableDomain('shop.' + ending), ending).toBe('shop.' + ending);
      expect(isPublicEnding(ending), ending).toBe(true);
    }
    expect(isPublicEnding('example.co.za')).toBe(false);
    expect(isPublicEnding('example.com')).toBe(false);
  });

  it('property: with a name in front of a known two-part ending, the registrable domain is never the ending itself', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('co.uk', 'co.za', 'com.au', 'co.jp', 'com.br', 'co.nz', 'co.in', 'org.uk'),
        fc.array(fc.stringMatching(/^[a-z][a-z0-9]{0,8}$/), { minLength: 1, maxLength: 4 }),
        (ending, labels) => {
          const host = labels.join('.') + '.' + ending;
          const reg = registrableDomain(host);
          expect(isPublicEnding(reg)).toBe(false);
          expect(reg).toBe((labels[labels.length - 1] as string) + '.' + ending);
        },
      ),
    );
  });

  it('flags a domain on the bad list, exactly or by its registrable domain, and the list loads from a file', () => {
    const bad = new Set(['scam-site.example']);
    expect(reviewText('see https://scam-site.example/x', { badDomains: bad }).flags.some((x) => x.id.startsWith('bad-domain:'))).toBe(true);
    expect(reviewText('see https://pay.scam-site.example/x', { badDomains: bad }).flags.some((x) => x.id.startsWith('bad-domain:'))).toBe(true);
    expect(reviewText('see https://fine.example/x', { badDomains: bad }).flags.some((x) => x.id.startsWith('bad-domain:'))).toBe(false);
    const loaded = loadBadDomains();
    expect(loaded.ok && loaded.value.has('redelivery-fixture.example')).toBe(true);
    expect(parseBadDomains({ domains: ['not a domain'] }).ok).toBe(false);
    expect(parseBadDomains({}).ok).toBe(false);
  });
});

describe('STOP words (9.7)', () => {
  it('only a whole message that is a STOP word counts', () => {
    for (const w of ['STOP', 'stop', ' Stop. ', 'UNSUBSCRIBE', 'cancel', 'End', 'QUIT', 'stopall']) expect(isStopKeyword(w)).toBe(true);
    for (const w of ['please stop calling', 'stop it now', 'start', 'help', '']) expect(isStopKeyword(w)).toBe(false);
  });
});

describe('links are never opened (grounding rule 7)', () => {
  it('property: any text is reviewed without a request and without throwing, and hosts are plain host characters', () => {
    const urlish = fc.constantFrom(
      'https://a-b.example/x?y=1', 'http://203.0.113.9/p', 'www.test.top/path', 'bit.ly/abc', 'https://usps.com@evil.top/', 'ftp://x.example', 'javascript:alert(1)',
      'http://[::1]/', 'https://bücher.example/', 'a@b.co',
    );
    fc.assert(
      fc.property(fc.array(fc.oneof(urlish, fc.string({ maxLength: 20 })), { maxLength: 8 }), (parts) => {
        const r = reviewText(parts.join(' '));
        for (const d of r.domains) expect(d).toMatch(/^[a-z0-9.:\[\]-]+$/);
        expect(realFetchSpy).not.toHaveBeenCalled();
      }),
      { numRuns: 300 },
    );
  });

  it('the text screening source files contain no network call', () => {
    const files = ['../../src/engine/sms-flags.ts', '../../src/owner/texts.ts', '../../src/owner/sms-reply.ts', '../../src/server/sms-route.ts'];
    for (const f of files) {
      // Type-only imports (for example node:http types) are erased and cannot make requests.
      const src = readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')
        .split(/\r?\n/)
        .filter((line) => !line.startsWith('import type'))
        .join('\n');
      expect(src, f).not.toMatch(/\bfetch\s*\(/);
      expect(src, f).not.toMatch(/node:https?['"]|node:net['"]|XMLHttpRequest|axios|undici/);
      expect(src, f).not.toMatch(/api\.twilio\.com/);
    }
  });
});
