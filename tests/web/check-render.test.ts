import { describe, expect, it } from 'vitest';
import { renderCheckPage, type CheckData, type CheckPageView } from '../../src/web/check/render.js';
import { ENGINE_TERMS } from '../../src/web/shared/labels.js';

const base: CheckData = {
  url: 'https://shop.example.com/a?b=1&c=<script>',
  host: 'shop.example.com',
  registrable: 'example.com',
  rest: 'shop.',
  displayHost: 'shop.example.com',
  displayRegistrable: 'example.com',
  displayRest: 'shop.',
  decoded: false,
  mixedScript: false,
  verdict: 'safe',
  verdictWords: 'Looks safe so far',
  flags: [],
  canApprove: true,
  approved: false,
};

const scam: CheckData = {
  ...base,
  url: 'https://amazon-secure-login.com/verify',
  host: 'amazon-secure-login.com',
  registrable: 'amazon-secure-login.com',
  rest: '',
  displayHost: 'amazon-secure-login.com',
  displayRegistrable: 'amazon-secure-login.com',
  displayRest: '',
  verdict: 'scam',
  verdictWords: 'Likely a scam',
  flags: ['amazon-secure-login.com mentions amazon but is not amazon.com.'],
  canApprove: false,
  whyNot: 'This name imitates a real company. A name that copies a real site can never be approved.',
};

const view = (data: CheckData, over: Partial<CheckPageView> = {}): CheckPageView => ({ data, step: 'check', demo: false, signedIn: true, size: 0, ...over });
const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const buttons = (html: string): string[] => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1] ?? '');

describe('the check page', () => {
  it('says the ghost is checking first, shows the domain, the verdict and "We did not open this link."', () => {
    const html = renderCheckPage(view(base));
    expect(html).toContain('The ghost is checking this link first');
    expect(html).toContain('<strong class="ck-reg">example.com</strong>');
    expect(html).toContain('class="ck-rest">shop.<');
    expect(text(html)).toContain('Looks safe so far');
    expect(text(html)).toContain('We did not open this link.');
  });

  it('offers Open the link and Approve this site from now on for a safe or unsure link', () => {
    expect(buttons(renderCheckPage(view(base)))).toEqual(['Open the link', 'Approve this site from now on']);
    const unsure = renderCheckPage(view({ ...base, verdict: 'unsure', verdictWords: 'Not sure', flags: ['x'] }));
    expect(text(unsure)).toContain('Not sure');
    expect(buttons(unsure)).toEqual(['Open the link', 'Approve this site from now on']);
  });

  it('for a likely scam shows Do not open as the largest button first and a smaller I still want to open it', () => {
    const html = renderCheckPage(view(scam));
    expect(buttons(html)).toEqual(['Do not open', 'I still want to open it']);
    expect(html).toMatch(/class="cs-btn cs-btn-main cs-btn-xl"[^>]*data-ck="leave"/);
    expect(html).toMatch(/class="cs-btn cs-btn-quiet ck-small"[^>]*data-ck="still"/);
    expect(text(html)).toContain('Likely a scam');
    expect(text(html)).toContain('imitates a real company');
    expect(text(html)).toContain('amazon-secure-login.com mentions amazon');
    expect(buttons(html)).not.toContain('Approve this site from now on');
  });

  it('asks once more before opening a likely scam', () => {
    const html = renderCheckPage(view(scam, { step: 'confirm' }));
    expect(text(html)).toContain('Are you sure?');
    expect(buttons(html)).toEqual(['No, go back', 'Yes, open it']);
  });

  it('never offers approval for a link that cannot be approved, and says why', () => {
    const unsure = renderCheckPage(view({ ...base, verdict: 'unsure', verdictWords: 'Not sure', canApprove: false, whyNot: 'A short link hides where it really goes, so it cannot be approved.' }));
    expect(buttons(unsure)).toEqual(['Open the link']);
    expect(text(unsure)).toContain('cannot be approved');
  });

  it('shows an encoded name decoded, with a warning when it mixes alphabets', () => {
    const html = renderCheckPage(view({ ...scam, decoded: true, mixedScript: true, displayHost: 'p\u0430ypal.com', displayRegistrable: 'p\u0430ypal.com', displayRest: '', flags: ['The name mixes alphabets (p\u0430ypal.com), which is used to imitate a real site.'] }));
    expect(text(html)).toContain('encoded');
    expect(text(html)).toContain('mixes alphabets');
    expect(html).toContain('<strong class="ck-reg">p\u0430ypal.com</strong>');
  });

  it('never makes the address a live link: no anchor to it, no href with it, and the address is not on the page at all', () => {
    for (const d of [base, scam]) {
      const html = renderCheckPage(view(d));
      expect(html).not.toMatch(/<a[^>]*href="https?:/i);
      expect(html).not.toContain('href="' + d.url);
      expect(html).not.toContain(d.url);
    }
    const html = renderCheckPage(view(base));
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('b=1');
  });

  it('says what the guard cannot do, in words', () => {
    const t = text(renderCheckPage(view(base)));
    expect(t).toContain('cannot catch a tap in another app');
  });

  it('after approving says so and keeps Open the link', () => {
    const html = renderCheckPage(view(base, { step: 'approved' }));
    expect(text(html)).toContain('This site is approved');
    expect(buttons(html)).toEqual(['Open the link']);
  });

  it('asks to sign in on the owner page when there is no owner key, and still shows Open the link', () => {
    const html = renderCheckPage(view(base, { signedIn: false }));
    expect(text(html)).toContain('sign in on the owner page');
    expect(html).toContain('href="/owner.html"');
    expect(buttons(html)).toEqual(['Open the link']);
  });

  it('labels the demo as simulated', () => {
    expect(text(renderCheckPage(view(base, { demo: true })))).toContain('Simulated');
  });

  it('shows a message after Do not open and no buttons that open anything', () => {
    const html = renderCheckPage(view(scam, { step: 'left' }));
    expect(text(html)).toContain('We did not open it');
    expect(buttons(html)).toEqual([]);
  });

  it('uses no engine terms, no em dash and escapes every value', () => {
    const evil = { ...scam, flags: ['<img src=x onerror=alert(1)>'], whyNot: '"><b>', displayRegistrable: '<i>x</i>' };
    const html = renderCheckPage(view(evil));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<i>');
    for (const d of [base, scam]) {
      const t = text(renderCheckPage(view(d)));
      for (const re of ENGINE_TERMS) expect(t).not.toMatch(re);
      expect(t).not.toContain('\u2014');
    }
  });
});
