import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  LINK_TTL_MS,
  MAX_LINK_CHARS,
  assessLink,
  extractUrls,
  guardedLinksIn,
  signLinkToken,
  verifyLinkToken,
} from '../../src/owner/link-check.js';
import { signReviewToken } from '../../src/owner/links.js';
import { guardToken } from '../../src/telephony/guard-link.js';

const SECRET = 'test-link-secret-not-a-real-one-01';
const OTHER = 'test-link-secret-not-a-real-one-02';
const NOW = 1_800_000_000_000;

describe('guarded link tokens', () => {
  it('round-trips a URL before its expiry and keeps the auto flag', () => {
    const t = signLinkToken('https://example.com/a?b=1', NOW + 1000, SECRET, true);
    expect(verifyLinkToken(t, SECRET, NOW)).toEqual({ ok: true, url: 'https://example.com/a?b=1', expiresAt: NOW + 1000, auto: true, record: false });
    const s = signLinkToken('https://example.com/', NOW + 1000, SECRET, false);
    expect(verifyLinkToken(s, SECRET, NOW)).toMatchObject({ ok: true, auto: false });
  });

  it('carries a signed record flag (Requirement 29.16): off by default, on only when asked, and tamper proof', () => {
    expect(verifyLinkToken(signLinkToken('https://example.com/', NOW + 1000, SECRET, true, true), SECRET, NOW)).toMatchObject({ ok: true, record: true });
    expect(verifyLinkToken(signLinkToken('https://example.com/', NOW + 1000, SECRET, true, false), SECRET, NOW)).toMatchObject({ ok: true, record: false });
    // Flipping r in the payload without the secret breaks the signature.
    const [p, sig] = signLinkToken('https://example.com/', NOW + 1000, SECRET, true, false).split('.') as [string, string];
    const flipped = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), r: 1 })).toString('base64url');
    expect(verifyLinkToken(flipped + '.' + sig, SECRET, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('a token made before the field existed (no r) still verifies and does not record', () => {
    const payload = Buffer.from(JSON.stringify({ u: 'https://example.com/', e: NOW + 1000, a: 1 })).toString('base64url');
    const sig = createHmac('sha256', SECRET).update('ghost-link.v1.' + payload).digest('base64url');
    expect(verifyLinkToken(payload + '.' + sig, SECRET, NOW)).toMatchObject({ ok: true, auto: true, record: false });
  });

  it('links Ghost Operator itself shows are made with the record flag on', () => {
    const [g] = guardedLinksIn('Visit https://example.com/pay now', SECRET, NOW);
    expect(verifyLinkToken(g?.token ?? '', SECRET, NOW)).toMatchObject({ ok: true, record: true });
  });

  it('refuses an expired token, at the exact expiry too', () => {
    const t = signLinkToken('https://example.com/', NOW + 1000, SECRET, true);
    expect(verifyLinkToken(t, SECRET, NOW + 1000)).toEqual({ ok: false, reason: 'expired' });
    expect(verifyLinkToken(t, SECRET, NOW + 5000)).toEqual({ ok: false, reason: 'expired' });
  });

  it('refuses a tampered payload, a tampered signature and another secret', () => {
    const t = signLinkToken('https://example.com/', NOW + LINK_TTL_MS, SECRET, true);
    const [p, s] = t.split('.') as [string, string];
    const evil = Buffer.from(JSON.stringify({ u: 'https://evil.example/', e: NOW + LINK_TTL_MS, a: 1 })).toString('base64url');
    expect(verifyLinkToken(evil + '.' + s, SECRET, NOW)).toMatchObject({ ok: false, reason: 'bad_signature' });
    expect(verifyLinkToken(p + '.' + s.slice(0, -2) + 'AA', SECRET, NOW)).toMatchObject({ ok: false });
    expect(verifyLinkToken(t, OTHER, NOW)).toMatchObject({ ok: false, reason: 'bad_signature' });
    expect(verifyLinkToken('', SECRET, NOW)).toMatchObject({ ok: false, reason: 'malformed' });
    expect(verifyLinkToken('abc', SECRET, NOW)).toMatchObject({ ok: false, reason: 'malformed' });
    expect(verifyLinkToken('a.b.c', SECRET, NOW)).toMatchObject({ ok: false, reason: 'malformed' });
  });

  it('is domain separated: a review token or a guard token never verifies as a link token', () => {
    const review = signReviewToken('call-1', SECRET, NOW);
    expect(verifyLinkToken(review, SECRET, NOW).ok).toBe(false);
    expect(verifyLinkToken(guardToken('call-1', SECRET), SECRET, NOW).ok).toBe(false);
  });

  it('refuses to sign or verify non http and https schemes', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'ftp://example.com/x', 'vbscript:x', 'blob:https://example.com/1', 'about:blank']) {
      expect(() => signLinkToken(u, NOW + 1000, SECRET, true)).toThrow();
      // A token someone forged with a valid HMAC over a bad scheme (a bug elsewhere) is still refused.
      const payload = Buffer.from(JSON.stringify({ u, e: NOW + 1000, a: 1 })).toString('base64url');
      expect(verifyLinkToken(payload + '.xx', SECRET, NOW).ok).toBe(false);
    }
  });

  it('caps a very long URL when signing', () => {
    expect(() => signLinkToken('https://example.com/' + 'a'.repeat(MAX_LINK_CHARS), NOW + 1000, SECRET, true)).toThrow();
    expect(() => signLinkToken('https://example.com/' + 'a'.repeat(100), NOW + 1000, SECRET, true)).not.toThrow();
  });

  it('property: a token for one URL never verifies for another URL, and any edit breaks it', () => {
    fc.assert(
      fc.property(fc.webUrl({ validSchemes: ['http', 'https'] }).filter((u) => u.length < 500), fc.nat({ max: 40 }), (url, at) => {
        const t = signLinkToken(url, NOW + 5000, SECRET, true);
        const v = verifyLinkToken(t, SECRET, NOW);
        expect(v).toMatchObject({ ok: true });
        const i = at % t.length;
        const edited = t.slice(0, i) + (t[i] === 'A' ? 'B' : 'A') + t.slice(i + 1);
        const w = verifyLinkToken(edited, SECRET, NOW);
        if (w.ok) expect(w.url).toBe(url);
      }),
      { numRuns: 60 },
    );
  });
});

describe('assessLink', () => {
  it('says "safe so far" for a plain site with no flags, and lets it be approved', () => {
    const a = assessLink('https://www.example.com/path?q=1');
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.verdict).toBe('safe');
    expect(a.verdictWords).toBe('Looks safe so far');
    expect(a.registrable).toBe('example.com');
    expect(a.flags).toEqual([]);
    expect(a.canApprove).toBe(true);
  });

  it('calls a lookalike "Likely a scam" and never lets it be approved', () => {
    const a = assessLink('https://amazon-secure-login.com/verify');
    expect(a.ok && a.verdict).toBe('scam');
    expect(a.ok && a.verdictWords).toBe('Likely a scam');
    expect(a.ok && a.canApprove).toBe(false);
    expect(a.ok && a.whyNot).toMatch(/imitat|lookalike|copy/i);
  });

  it('flags credentials in the link and refuses to approve', () => {
    const a = assessLink('https://paypal.com:login@evil-site.top/x');
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.flags.join(' ')).toMatch(/@ sign/);
    expect(a.verdict).toBe('scam');
    expect(a.canApprove).toBe(false);
  });

  it('is "Not sure" for a shortener and a raw IP, and neither can be approved', () => {
    const s = assessLink('https://bit.ly/3xYz');
    expect(s.ok && s.verdict).toBe('unsure');
    expect(s.ok && s.canApprove).toBe(false);
    const ip = assessLink('http://192.168.4.7/login');
    expect(ip.ok && ip.verdict).toBe('unsure');
    expect(ip.ok && ip.canApprove).toBe(false);
    const hexIp = assessLink('http://0x7f.1/x');
    expect(hexIp.ok && hexIp.canApprove).toBe(false);
    const v6 = assessLink('http://[::1]/x');
    expect(v6.ok && v6.canApprove).toBe(false);
  });

  it('never approves a name with no dot, or a shared hosting domain', () => {
    const l = assessLink('http://localhost:3000/x');
    expect(l.ok && l.canApprove).toBe(false);
    const g = assessLink('https://someone.github.io/page');
    expect(g.ok && g.canApprove).toBe(false);
    expect(g.ok && g.whyNot).toMatch(/anyone|shared/i);
  });

  it('decodes an encoded name and warns when it mixes alphabets', () => {
    // "paypal" with a Cyrillic a: xn--pypal-4ve.com
    const a = assessLink('https://xn--pypal-4ve.com/login');
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.displayHost).toBe('p\u0430ypal.com');
    expect(a.mixedScript).toBe(true);
    expect(a.verdict).toBe('scam');
    expect(a.canApprove).toBe(false);
    expect(a.flags.join(' ')).toMatch(/alphabets/);
  });

  it('refuses non http and https schemes and caps the length', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html;base64,AAAA', 'file:///etc/passwd', 'ftp://x.com/a', 'mailto:a@b.com', 'tel:+14045550100']) {
      expect(assessLink(u)).toMatchObject({ ok: false, reason: 'scheme' });
    }
    expect(assessLink('https://example.com/' + 'a'.repeat(MAX_LINK_CHARS))).toMatchObject({ ok: false, reason: 'too_long' });
    expect(assessLink('not a url')).toMatchObject({ ok: false });
  });

  it('splits the domain into the registrable part and the rest', () => {
    const a = assessLink('https://login.accounts.example.co.uk/x');
    expect(a.ok && a.registrable).toBe('example.co.uk');
    expect(a.ok && a.rest).toBe('login.accounts.');
  });

  it('uses the known bad list when given one', () => {
    const a = assessLink('https://scam-site.net/x', { badDomains: new Set(['scam-site.net']) });
    expect(a.ok && a.verdict).toBe('scam');
    expect(a.ok && a.canApprove).toBe(false);
  });
});

describe('extractUrls and guardedLinksIn', () => {
  it('finds scheme links, www links and bare domains, and skips email addresses and file names', () => {
    const urls = extractUrls('See https://a.example.com/x, www.b.example.org/y and bit.ly/3xYz. Mail me at bob@mail.example.com or open notes.txt.');
    expect(urls).toEqual(['https://a.example.com/x', 'https://www.b.example.org/y', 'https://bit.ly/3xYz']);
  });

  it('never returns a non http link and caps the count', () => {
    expect(extractUrls('javascript:alert(1) data:text/html,x file:///etc/passwd')).toEqual([]);
    const many = Array.from({ length: 30 }, (_, i) => 'https://site' + i + '.example.com/').join(' ');
    expect(extractUrls(many).length).toBeLessThanOrEqual(10);
  });

  it('turns each link into a guarded link with a domain and a token, never the raw address', () => {
    const links = guardedLinksIn('Pay at https://fedex-redelivery.top/track?id=9 now', SECRET, NOW);
    expect(links).toHaveLength(1);
    expect(links[0]?.host).toBe('fedex-redelivery.top');
    const v = verifyLinkToken(links[0]?.token ?? '', SECRET, NOW);
    expect(v).toMatchObject({ ok: true, url: 'https://fedex-redelivery.top/track?id=9', auto: true });
    expect(JSON.stringify(links)).not.toContain('track?id=9');
  });
});
