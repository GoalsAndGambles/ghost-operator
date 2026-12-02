import { describe, expect, it } from 'vitest';
import { assessLink } from '../../src/owner/link-check.js';
import {
  MAX_APPROVED_SITES,
  MAX_LINK_CHECKS,
  approveSite,
  approvedSites,
  isApproved,
  recordLinkCheck,
  removeApproved,
} from '../../src/owner/approved-sites.js';
import { emptyOwnerState } from '../../src/owner/state.js';

const NOW = 1_800_000_000_000;

function assess(url: string) {
  const a = assessLink(url);
  if (!a.ok) throw new Error('bad test url');
  return a;
}

describe('approved sites', () => {
  it('approves a registrable domain and matches any host under it', () => {
    const r = approveSite(emptyOwnerState, assess('https://shop.example.com/a'), NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(approvedSites(r.state)).toEqual([{ domain: 'example.com', at: NOW }]);
    expect(isApproved(r.state, 'www.example.com')).toBe(true);
    expect(isApproved(r.state, 'example.com')).toBe(true);
    expect(isApproved(r.state, 'example.org')).toBe(false);
    expect(isApproved(r.state, 'notexample.com')).toBe(false);
  });

  it('approving twice keeps one entry', () => {
    const a = approveSite(emptyOwnerState, assess('https://example.com/'), NOW);
    if (!a.ok) throw new Error('x');
    const b = approveSite(a.state, assess('https://example.com/other'), NOW + 5);
    expect(b.ok && approvedSites(b.state)).toHaveLength(1);
  });

  it('refuses a lookalike, a shortener, an IP, a mixed alphabet name and a known bad domain', () => {
    for (const u of ['https://amazon-secure-login.com/', 'https://bit.ly/abc', 'http://10.0.0.5/', 'https://xn--pypal-4ve.com/', 'https://someone.github.io/']) {
      const r = approveSite(emptyOwnerState, assess(u), NOW);
      expect(r).toMatchObject({ ok: false, reason: 'not_approvable' });
    }
    const bad = assessLink('https://scam-site.net/x', { badDomains: new Set(['scam-site.net']) });
    if (!bad.ok) throw new Error('x');
    expect(approveSite(emptyOwnerState, bad, NOW)).toMatchObject({ ok: false });
  });

  it('removes a site and counts', () => {
    let s = emptyOwnerState;
    for (const u of ['https://a-site.com/', 'https://b-site.com/']) {
      const r = approveSite(s, assess(u), NOW);
      if (!r.ok) throw new Error('x');
      s = r.state;
    }
    expect(approvedSites(s)).toHaveLength(2);
    const removed = removeApproved(s, 'a-site.com');
    expect(approvedSites(removed).map((x) => x.domain)).toEqual(['b-site.com']);
    expect(isApproved(removed, 'a-site.com')).toBe(false);
  });

  it('stops at the cap with a plain reason', () => {
    let s = emptyOwnerState;
    for (let i = 0; i < MAX_APPROVED_SITES; i++) {
      const r = approveSite(s, assess('https://site' + i + '-ok.com/'), NOW);
      if (!r.ok) throw new Error('x ' + i);
      s = r.state;
    }
    expect(approveSite(s, assess('https://one-more.com/'), NOW)).toMatchObject({ ok: false, reason: 'full' });
  });

  it('reads an owner file with no approved sites as an empty list', () => {
    expect(approvedSites(emptyOwnerState)).toEqual([]);
    expect(isApproved(emptyOwnerState, 'example.com')).toBe(false);
  });
});

describe('link check records', () => {
  it('records a check, skips the same domain and verdict within a minute and caps the list', () => {
    const a = assess('https://example.com/');
    let s = recordLinkCheck(emptyOwnerState, a, NOW);
    expect(s.linkChecks).toHaveLength(1);
    s = recordLinkCheck(s, a, NOW + 30_000);
    expect(s.linkChecks).toHaveLength(1);
    s = recordLinkCheck(s, a, NOW + 61_000);
    expect(s.linkChecks).toHaveLength(2);
    for (let i = 0; i < MAX_LINK_CHECKS + 5; i++) s = recordLinkCheck(s, assess('https://s' + i + '-x.com/'), NOW + 200_000 + i);
    expect(s.linkChecks?.length).toBe(MAX_LINK_CHECKS);
  });

  it('keeps only the domain, the verdict, flag kinds and the time, never the URL', () => {
    const s = recordLinkCheck(emptyOwnerState, assess('https://amazon-secure-login.com/verify?token=abc'), NOW);
    const rec = s.linkChecks?.[0];
    expect(rec).toMatchObject({ domain: 'amazon-secure-login.com', verdict: 'scam', at: NOW });
    expect(rec?.kinds).toContain('lookalike');
    expect(JSON.stringify(s.linkChecks)).not.toContain('token=abc');
  });
});

// Requirement 29.17 and 29.18. registrableDomain used to turn shop.example.co.za into co.za, so approving one
// link approved every .co.za site.
describe('approving a site never approves a whole country ending', () => {
  it('approving a link on shop.example.co.za approves example.co.za and not evil.co.za', () => {
    const r = approveSite(emptyOwnerState, assess('https://shop.example.co.za/a'), NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(approvedSites(r.state)).toEqual([{ domain: 'example.co.za', at: NOW }]);
    expect(isApproved(r.state, 'evil.co.za')).toBe(false);
    expect(isApproved(r.state, 'www.evil.co.za')).toBe(false);
    expect(isApproved(r.state, 'co.za')).toBe(false);
    expect(isApproved(r.state, 'other.example.co.za')).toBe(true);
    expect(isApproved(r.state, 'example.co.za')).toBe(true);
  });

  it('the same holds for the other common two-part endings', () => {
    for (const ending of ['co.uk', 'com.au', 'co.jp', 'com.br', 'co.nz', 'co.in', 'org.uk']) {
      const r = approveSite(emptyOwnerState, assess('https://shop.example.' + ending + '/a'), NOW);
      expect(r.ok, ending).toBe(true);
      if (!r.ok) continue;
      expect(approvedSites(r.state).map((s) => s.domain), ending).toEqual(['example.' + ending]);
      expect(isApproved(r.state, 'evil.' + ending), ending).toBe(false);
    }
  });

  it('refuses a registrable domain that is itself a public ending, even from a crafted assessment', () => {
    for (const reg of ['co.za', 'co.uk', 'com.au', 'com.br']) {
      const crafted = { registrable: reg, canApprove: true, verdict: 'safe' as const, kinds: [] };
      expect(approveSite(emptyOwnerState, crafted, NOW), reg).toMatchObject({ ok: false, reason: 'not_approvable' });
    }
  });

  it('the check says a bare ending cannot be approved, in plain words', () => {
    const a = assess('https://co.za/');
    expect(a.canApprove).toBe(false);
    expect(a.whyNot).toMatch(/ending/i);
  });

  it('an entry a past version stored for a whole ending approves nothing', () => {
    const stale = { ...emptyOwnerState, approvedSites: [{ domain: 'co.za', at: NOW }] };
    expect(isApproved(stale, 'evil.co.za')).toBe(false);
    expect(isApproved(stale, 'co.za')).toBe(false);
  });
});
