import { describe, expect, it } from 'vitest';
import { renderApprovedSites, renderGuardedLinks, renderLinksTab } from '../../src/web/owner/render-links.js';
import { renderTextScreen } from '../../src/web/call/render.js';
import { renderTexts } from '../../src/web/owner/render-dashboard.js';
import { checkHref, toTextLinks } from '../../src/web/shared/link-href.js';

const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('guarded links on the owner page', () => {
  it('shows a count and a Remove button for each approved site', () => {
    const html = renderApprovedSites([{ domain: 'a-site.com', at: 1_800_000_000_000 }, { domain: 'b-site.com', at: 1_800_000_000_000 }]);
    expect(html).toContain('<span id="approved-count">2</span>');
    expect(html.match(/data-site-remove="/g)).toHaveLength(2);
    expect(html).toContain('data-site-remove="a-site.com"');
    expect(text(renderApprovedSites([]))).toContain('No approved sites yet');
    expect(renderApprovedSites([])).toContain('<span id="approved-count">0</span>');
  });

  it('has a Check a link box and says the honest limit', () => {
    const html = renderLinksTab([]);
    expect(html).toContain('id="link-form"');
    expect(text(html)).toContain('Check a link');
    expect(text(html)).toContain('cannot catch a tap in another app');
  });

  it('draws a guarded link as a same-origin check page address with the domain only', () => {
    const html = renderGuardedLinks([{ host: 'fedex-redelivery.top', token: 'abc.def' }]);
    expect(html).toContain('href="/check.html?t=abc.def"');
    expect(text(html)).toContain('fedex-redelivery.top');
    expect(renderGuardedLinks([{ host: 'x.com', token: 't.s' }], 'a'.repeat(32))).toContain('&amp;demo=' + 'a'.repeat(32));
    expect(renderGuardedLinks([])).toBe('');
    expect(renderGuardedLinks(undefined)).toBe('');
  });

  it('escapes the domain', () => {
    expect(renderGuardedLinks([{ host: '<b>x</b>', token: 'a.b' }])).not.toContain('<b>');
  });

  it('builds the href for the demo with the session', () => {
    expect(checkHref('t.s')).toBe('/check.html?t=t.s');
    expect(checkHref('t.s', 'abc')).toBe('/check.html?t=t.s&demo=abc');
    expect(toTextLinks([{ host: 'h.com', token: 'q.r' }])).toEqual([{ host: 'h.com', href: '/check.html?t=q.r' }]);
    expect(toTextLinks(undefined)).toEqual([]);
  });

  it('puts guarded links under a text in the Texts tab and never the raw address as a link', () => {
    const t = {
      id: 't1', receivedAt: 1_800_000_000_000, from: '+14045550100', body: 'Pay at https://fedex-redelivery.top/track',
      review: { domains: ['fedex-redelivery.top'], phones: [], pressure: [], flags: [], suspicious: true }, lookupFlags: [],
      numbersInText: [], blocked: false, stop: false, suspicious: true, reply: { status: 'not_sent' as const },
      guardedLinks: [{ host: 'fedex-redelivery.top', token: 'a.b' }],
    };
    const html = renderTexts({ log: [], allow: [], block: [], callbacks: [], codes: [], texts: [t], sms: { repliesPending: true } } as never);
    expect(html).toContain('href="/check.html?t=a.b"');
    expect(html).not.toMatch(/href="https?:/);
  });
});

describe('the call screen text view with guarded links', () => {
  const base = { suspicious: true, flags: ['x'], simulated: true, confirming: false, size: 0 as const };
  it('shows no link at all when none are given, as before', () => {
    const html = renderTextScreen(base);
    expect(html).not.toContain('<a');
    expect(html).not.toContain('href');
  });

  it('shows each link as a guarded link with the domain only', () => {
    const html = renderTextScreen({ ...base, links: [{ host: 'amazon-secure-login.com', href: '/check.html?t=a.b&demo=' + 'c'.repeat(32) }] });
    expect(html).toContain('href="/check.html?t=a.b&amp;demo=' + 'c'.repeat(32) + '"');
    expect(text(html)).toContain('Check first: amazon-secure-login.com');
    expect(html).not.toMatch(/href="https?:/);
  });

  it('draws an email with its own heading and buttons', () => {
    const html = renderTextScreen({ ...base, kind: 'email' });
    expect(text(html)).toContain('An email arrived');
    expect(html).toContain('>Delete it</button>');
    expect(html).toContain('>It is fine</button>');
    expect(html).not.toContain('Block this sender');
    const done = renderTextScreen({ ...base, kind: 'email', result: 'deleted' });
    expect(text(done)).toContain('does not touch your mailbox');
  });
});
