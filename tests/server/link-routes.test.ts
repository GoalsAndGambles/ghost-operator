// The link guard routes (Requirement 29): the check page gate, the JSON check, approving, the share target
// and the paste in box. Real server on a local port, a fixture secret and owner key, no network beyond it.
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { LINK_TTL_MS, signLinkToken, verifyLinkToken } from '../../src/owner/link-check.js';
import { DEMO_APPROVED_DOMAIN } from '../../src/server/demo-seed.js';
import { DEMO_LINK_SECRET } from '../../src/server/demo-links.js';

const SECRET = 'link-routes-secret-not-real-0001';
const KEY = 'owner-key-fixture';
const NOW = 1_800_000_000_000;
const PAGE = '<!doctype html><title>CHECK PAGE FIXTURE</title>';

let dir = '';
let server: StartedServer | undefined;
let store = createOwnerStore();
let clock = NOW;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'go-link-'));
  writeFileSync(join(dir, 'check.html'), PAGE);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(async () => {
  await server?.close();
  server = undefined;
  vi.restoreAllMocks();
});

async function boot(extra: Record<string, unknown> = {}): Promise<string> {
  store = createOwnerStore();
  clock = NOW;
  server = await startServer(0, { store, linkSecret: SECRET, ownerKey: KEY, staticDir: dir, now: () => clock, ...extra });
  return 'http://127.0.0.1:' + server.port;
}

const tokenFor = (url: string, auto = true, record = true) => signLinkToken(url, NOW + LINK_TTL_MS, SECRET, auto, record);
const get = (base: string, path: string) => fetch(base + path, { redirect: 'manual' });
async function post(base: string, path: string, body: unknown, headers: Record<string, string> = { 'x-owner-key': KEY }) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

describe('GET /check.html', () => {
  it('answers a bad, tampered or expired token with a plain error page and never a redirect', async () => {
    const base = await boot();
    const good = tokenFor('https://example.com/a');
    const [p, s] = good.split('.') as [string, string];
    const evil = Buffer.from(JSON.stringify({ u: 'https://evil.example/', e: NOW + LINK_TTL_MS, a: 1 })).toString('base64url');
    clock = NOW + LINK_TTL_MS + 1;
    const cases = [good, evil + '.' + s, p + '.' + s.slice(0, -3) + 'AAA', '', 'x', 'a.b.c', signLinkToken('https://example.com/', NOW - 1, SECRET, true)];
    for (const t of cases) {
      const res = await get(base, '/check.html?t=' + encodeURIComponent(t));
      expect(res.status, t).toBe(400);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('content-type')).toContain('text/html');
      const body = await res.text();
      expect(body).not.toContain('example.com');
      expect(body).not.toContain('evil.example');
      expect(body).not.toContain('CHECK PAGE FIXTURE');
    }
    expect((await get(base, '/check.html')).status).toBe(400);
  });

  it('serves the check page for a good token that is not approved, with the security headers', async () => {
    const base = await boot();
    const res = await get(base, '/check.html?t=' + tokenFor('https://example.com/a'));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(PAGE);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('with link guard auto-open switched off, an approved site goes to the check page like any other (Requirement 37.15)', async () => {
    const base = await boot();
    const t = tokenFor('https://shop.example.com/a?b=1');
    expect((await post(base, '/api/owner/link/approve', { t })).status).toBe(200);
    expect((await get(base, '/check.html?t=' + t)).status).toBe(303);
    expect((await post(base, '/api/owner/settings', { linkAutoOpen: false })).status).toBe(200);
    const off = await get(base, '/check.html?t=' + t);
    expect(off.status).toBe(200);
    expect(off.headers.get('location')).toBeNull();
    expect((await post(base, '/api/owner/settings', { linkAutoOpen: true })).status).toBe(200);
    expect((await get(base, '/check.html?t=' + t)).status).toBe(303);
  });
  it('goes straight through with a plain 303 once the site is approved, and only for a token made by Ghost Operator', async () => {
    const base = await boot();
    const t = tokenFor('https://shop.example.com/a?b=1');
    const ok = await post(base, '/api/owner/link/approve', { t });
    expect(ok.status).toBe(200);
    expect(ok.json['approvedSites']).toEqual([{ domain: 'example.com', at: NOW }]);
    const res = await get(base, '/check.html?t=' + t);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://shop.example.com/a?b=1');
    // A token minted by the public share route never skips the page.
    const shared = await get(base, '/check.html?t=' + tokenFor('https://shop.example.com/a?b=1', false));
    expect(shared.status).toBe(200);
    // A tampered token for the approved site is still an error and never a redirect.
    const bad = await get(base, '/check.html?t=' + t.slice(0, -2) + 'zz');
    expect(bad.status).toBe(400);
    expect(bad.headers.get('location')).toBeNull();
  });

  it('shows the page, not a redirect, for an approved domain that is now flagged by the bad list', async () => {
    const base = await boot({ badDomains: new Set(['scam-later.net']) });
    store.set({ ...store.get(), approvedSites: [{ domain: 'scam-later.net', at: NOW }] });
    const res = await get(base, '/check.html?t=' + tokenFor('https://scam-later.net/x'));
    expect(res.status).toBe(200);
  });
});

describe('GET /api/link/check', () => {
  it('returns the plain check for a good token and records the domain, not the address', async () => {
    const base = await boot();
    const res = await fetch(base + '/api/link/check?t=' + tokenFor('https://amazon-secure-login.com/verify?token=abc'));
    const json = (await res.json()) as Record<string, any>;
    expect(res.status).toBe(200);
    expect(json['check']).toMatchObject({
      registrable: 'amazon-secure-login.com',
      verdict: 'scam',
      verdictWords: 'Likely a scam',
      canApprove: false,
      approved: false,
    });
    expect(json['check'].flags.length).toBeGreaterThan(0);
    expect(store.get().linkChecks).toEqual([{ domain: 'amazon-secure-login.com', verdict: 'scam', kinds: expect.arrayContaining(['lookalike']), at: NOW }]);
    expect(JSON.stringify(store.get().linkChecks)).not.toContain('token=abc');
  });

  it('returns an error for a tampered token and sets no Location', async () => {
    const base = await boot();
    const res = await get(base, '/api/link/check?t=' + tokenFor('https://example.com/').slice(0, -4) + 'AAAA');
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });

  it('marks an approved site as approved', async () => {
    const base = await boot();
    const t = tokenFor('https://example.com/');
    await post(base, '/api/owner/link/approve', { t });
    const json = (await (await fetch(base + '/api/link/check?t=' + t)).json()) as Record<string, any>;
    expect(json['check'].approved).toBe(true);
  });
});

describe('who can write to the link report (Requirement 29.16)', () => {
  const SCAM_LINK = 'https://amazon-secure-login.com/verify?token=abc';

  it('a stranger cannot add a record: a token from /share plus /api/link/check leaves linkChecks unchanged', async () => {
    const base = await boot();
    const share = await get(base, '/share?url=' + encodeURIComponent(SCAM_LINK));
    expect(share.status).toBe(303);
    const t = new URL(share.headers.get('location') ?? '', 'http://x').searchParams.get('t') ?? '';
    expect(t).not.toBe('');
    const res = await fetch(base + '/api/link/check?t=' + t);
    const json = (await res.json()) as Record<string, any>;
    // The check itself is unchanged for the visitor.
    expect(res.status).toBe(200);
    expect(json['check']).toMatchObject({ verdict: 'scam', registrable: 'amazon-secure-login.com' });
    // The owner's report is not touched, however many times it is asked.
    await fetch(base + '/api/link/check?t=' + t);
    expect(store.get().linkChecks ?? []).toEqual([]);
  });

  it('a link Ghost Operator itself showed (token with the record field) is recorded', async () => {
    const base = await boot();
    await fetch(base + '/api/link/check?t=' + tokenFor(SCAM_LINK, true, true));
    expect(store.get().linkChecks).toEqual([{ domain: 'amazon-secure-login.com', verdict: 'scam', kinds: expect.arrayContaining(['lookalike']), at: NOW }]);
  });

  it('a token made without the record field, or with it off, is not recorded', async () => {
    const base = await boot();
    const noRecord = signLinkToken(SCAM_LINK, NOW + LINK_TTL_MS, SECRET, true);
    await fetch(base + '/api/link/check?t=' + noRecord);
    await fetch(base + '/api/link/check?t=' + tokenFor(SCAM_LINK, true, false));
    expect(store.get().linkChecks ?? []).toEqual([]);
  });

  it('a request that carries the owner key is recorded, whatever the token; a wrong key is not', async () => {
    const base = await boot();
    const t = tokenFor(SCAM_LINK, false, false);
    await fetch(base + '/api/link/check?t=' + t, { headers: { 'x-owner-key': 'not-the-key' } });
    expect(store.get().linkChecks ?? []).toEqual([]);
    await fetch(base + '/api/link/check?t=' + t, { headers: { 'x-owner-key': KEY } });
    expect(store.get().linkChecks).toHaveLength(1);
  });

  it('with no owner key configured, a header cannot write', async () => {
    const base = await boot({ ownerKey: undefined });
    await fetch(base + '/api/link/check?t=' + tokenFor(SCAM_LINK, false, false), { headers: { 'x-owner-key': '' } });
    expect(store.get().linkChecks ?? []).toEqual([]);
  });
});

describe('approving and removing', () => {
  it('needs the owner key', async () => {
    const base = await boot();
    const t = tokenFor('https://example.com/');
    expect((await post(base, '/api/owner/link/approve', { t }, {})).status).toBe(401);
    expect((await post(base, '/api/owner/link/approve', { t }, { 'x-owner-key': 'wrong' })).status).toBe(401);
    expect((await post(base, '/api/owner/link/remove', { domain: 'example.com' }, {})).status).toBe(401);
    expect(store.get().approvedSites ?? []).toEqual([]);
  });

  it('refuses a lookalike, a shortener and a bad token, and stores nothing', async () => {
    const base = await boot();
    for (const u of ['https://amazon-secure-login.com/', 'https://bit.ly/abc', 'http://10.1.1.1/', 'https://someone.github.io/']) {
      const r = await post(base, '/api/owner/link/approve', { t: tokenFor(u) });
      expect(r.status, u).toBe(400);
      expect(String(r.json['error'])).toMatch(/cannot be approved/);
    }
    expect((await post(base, '/api/owner/link/approve', { t: 'nonsense' })).status).toBe(400);
    expect((await post(base, '/api/owner/link/approve', {})).status).toBe(400);
    expect(store.get().approvedSites ?? []).toEqual([]);
  });

  it('lists the approved sites in the owner state with a count, and removes one', async () => {
    const base = await boot();
    await post(base, '/api/owner/link/approve', { t: tokenFor('https://one-site.com/') });
    await post(base, '/api/owner/link/approve', { t: tokenFor('https://two-site.com/') });
    const state = await fetch(base + '/api/owner/state', { headers: { 'x-owner-key': KEY } });
    const json = (await state.json()) as Record<string, any>;
    expect(json['approvedSites'].map((s: { domain: string }) => s.domain)).toEqual(['one-site.com', 'two-site.com']);
    const after = await post(base, '/api/owner/link/remove', { domain: 'one-site.com' });
    expect(after.json['approvedSites'].map((s: { domain: string }) => s.domain)).toEqual(['two-site.com']);
    expect((await get(base, '/check.html?t=' + tokenFor('https://one-site.com/'))).status).toBe(200);
  });
});

describe('paste in: Check a link', () => {
  it('turns a pasted link into a guarded link and shows no raw address back', async () => {
    const base = await boot();
    const r = await post(base, '/api/owner/link/guard', { text: 'please look at https://amazon-secure-login.com/verify?x=1 thanks' });
    expect(r.status).toBe(200);
    expect(r.json['links']).toHaveLength(1);
    expect(r.json['links'][0].host).toBe('amazon-secure-login.com');
    expect(JSON.stringify(r.json)).not.toContain('verify?x=1');
    const v = verifyLinkToken(r.json['links'][0].token, SECRET, NOW);
    expect(v).toMatchObject({ ok: true, url: 'https://amazon-secure-login.com/verify?x=1', auto: true });
  });

  it('refuses text with no usable link, and non web schemes', async () => {
    const base = await boot();
    for (const text of ['', 'no link here', 'javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd']) {
      const r = await post(base, '/api/owner/link/guard', { text });
      expect(r.status, text).toBe(400);
    }
    expect((await post(base, '/api/owner/link/guard', { text: 'https://example.com/' }, {})).status).toBe(401);
  });
});

describe('the share target', () => {
  it('turns a shared link into a check page link that never skips the page', async () => {
    const base = await boot();
    store.set({ ...store.get(), approvedSites: [{ domain: 'example.com', at: NOW }] });
    const res = await get(base, '/share?title=Look&text=' + encodeURIComponent('see this') + '&url=' + encodeURIComponent('https://example.com/a'));
    expect(res.status).toBe(303);
    const loc = res.headers.get('location') ?? '';
    expect(loc.startsWith('/check.html?t=')).toBe(true);
    const t = decodeURIComponent(loc.slice('/check.html?t='.length));
    expect(verifyLinkToken(t, SECRET, NOW)).toMatchObject({ ok: true, url: 'https://example.com/a', auto: false });
    // Following it shows the page even though the site is approved.
    expect((await get(base, loc)).status).toBe(200);
  });

  it('finds a link inside shared text when no url field is given', async () => {
    const base = await boot();
    const res = await get(base, '/share?text=' + encodeURIComponent('Check https://bit.ly/3xYz now'));
    expect(res.status).toBe(303);
  });

  it('shows a plain page, no redirect, when there is no link or only a non web link', async () => {
    const base = await boot();
    for (const q of ['', '?text=hello', '?url=' + encodeURIComponent('javascript:alert(1)'), '?text=' + encodeURIComponent('data:text/html,x')]) {
      const res = await get(base, '/share' + q);
      expect(res.status, q).toBe(400);
      expect(res.headers.get('location')).toBeNull();
    }
  });
});

describe('manifest', () => {
  it('declares a Web Share Target that sends title, text and url to /share with GET', () => {
    const m = JSON.parse(readFileSync(join(__dirname, '..', '..', 'public', 'manifest.webmanifest'), 'utf8')) as Record<string, any>;
    expect(m['share_target']).toEqual({ action: '/share', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } });
  });
});

describe('limits and logs', () => {
  it('rate limits the check page, the JSON check and the share route', async () => {
    const base = await boot();
    for (const path of ['/check.html?t=x', '/api/link/check?t=x', '/share?text=x']) {
      let limited = 0;
      for (let i = 0; i < 90; i++) if ((await get(base, path)).status === 429) limited += 1;
      expect(limited, path).toBeGreaterThan(0);
    }
  });

  it('rate limits approving through the owner limiter', async () => {
    const base = await boot();
    let limited = 0;
    for (let i = 0; i < 90; i++) if ((await post(base, '/api/owner/link/approve', { t: 'x' })).status === 429) limited += 1;
    expect(limited).toBeGreaterThan(0);
  });

  it('writes no URL to any log line while handling good and bad links', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const stdout = vi.spyOn(process.stdout, 'write');
    const stderr = vi.spyOn(process.stderr, 'write');
    const base = await boot();
    const url = 'https://secret-looking-host.example.com/private/path?token=SECRETVALUE';
    const t = tokenFor(url);
    await get(base, '/check.html?t=' + t);
    await get(base, '/check.html?t=' + t.slice(0, -3) + 'zzz');
    await fetch(base + '/api/link/check?t=' + t);
    await post(base, '/api/owner/link/approve', { t });
    await post(base, '/api/owner/link/guard', { text: url });
    await get(base, '/share?url=' + encodeURIComponent(url));
    await get(base, '/share?url=' + encodeURIComponent('javascript:alert(1)'));
    const written = [
      ...spies.flatMap((s) => s.mock.calls.flat()),
      ...stdout.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('secret-looking')),
      ...stderr.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('secret-looking')),
    ].map(String).join('\n');
    expect(written).not.toContain('secret-looking-host');
    expect(written).not.toContain('SECRETVALUE');
  });
});

describe('the demo sandbox', () => {
  const SESSION = 'a'.repeat(32);
  const demoToken = (url: string, auto = true) => signLinkToken(url, NOW + LINK_TTL_MS, DEMO_LINK_SECRET, auto);
  const dpost = (base: string, path: string, body: unknown) => post(base, path, body, { 'x-demo-session': SESSION });

  it('goes straight through for the seeded approved site and shows the page for everything else', async () => {
    const base = await boot();
    const res = await get(base, '/check.html?t=' + demoToken('https://' + DEMO_APPROVED_DOMAIN + '/visit') + '&demo=' + SESSION);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://' + DEMO_APPROVED_DOMAIN + '/visit');
    const other = await get(base, '/check.html?t=' + demoToken('https://amazon-secure-login.com/x') + '&demo=' + SESSION);
    expect(other.status).toBe(200);
  });

  it('does not accept a real token in the demo, a demo token on the real side, or a bad session', async () => {
    const base = await boot();
    expect((await get(base, '/check.html?t=' + tokenFor('https://example.com/') + '&demo=' + SESSION)).status).toBe(400);
    expect((await get(base, '/check.html?t=' + demoToken('https://example.com/'))).status).toBe(400);
    expect((await get(base, '/check.html?t=' + demoToken('https://example.com/') + '&demo=nope')).status).toBe(400);
  });

  it('approves and removes in the sandbox only, never in the real store', async () => {
    const base = await boot();
    const t = demoToken('https://my-demo-site.com/a');
    const r = await dpost(base, '/api/demo/owner/link/approve', { t });
    expect(r.status).toBe(200);
    expect(r.json['approvedSites'].map((s: { domain: string }) => s.domain)).toContain('my-demo-site.com');
    expect((await get(base, '/check.html?t=' + t + '&demo=' + SESSION)).status).toBe(303);
    expect(store.get().approvedSites ?? []).toEqual([]);
    const gone = await dpost(base, '/api/demo/owner/link/remove', { domain: 'my-demo-site.com' });
    expect(gone.json['approvedSites'].map((s: { domain: string }) => s.domain)).not.toContain('my-demo-site.com');
  });

  it('turns a pasted link into a demo guarded link', async () => {
    const base = await boot();
    const r = await dpost(base, '/api/demo/owner/link/guard', { text: 'https://amazon-secure-login.com/x' });
    expect(r.status).toBe(200);
    expect(verifyLinkToken(r.json['links'][0].token, DEMO_LINK_SECRET, NOW)).toMatchObject({ ok: true });
  });
});
