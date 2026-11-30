import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { createTtlCache, DAY_MS, TWILIO_TTL_MS } from '../../src/lookup/cache.js';
import { getJson, LookupError } from '../../src/lookup/http.js';
import { createTwilioLookup, mapLineType, parseTwilioResponse } from '../../src/lookup/twilio-lookup.js';
import { buildFtcUrl, createFtcLookup, FTC_PAGE_SIZE } from '../../src/lookup/ftc.js';
import { issuedIn, loadAreaTable, parseAreaTable } from '../../src/lookup/area.js';
import { createScamWatchFeed, FEED_REFRESH_MS, FEED_RETRY_MS, parseFeed } from '../../src/lookup/scam-watch.js';
import { createLookupsFromEnv, lookupNumber, MISSING } from '../../src/lookup/index.js';
import { decide } from '../../src/engine/rules.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { fixture, fixtureFetcher } from '../helpers/lookup-fixtures.js';
import { makeCall } from '../helpers/owner-fixtures.js';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const NUMBER = '+14155550123';

// No test in this file may reach a real API. Any call to the global fetch fails the test.
const realFetchSpy = vi.fn(() => {
  throw new Error('real fetch was called');
});
beforeEach(() => {
  vi.stubGlobal('fetch', realFetchSpy);
});
afterEach(() => {
  expect(realFetchSpy).not.toHaveBeenCalled();
  realFetchSpy.mockClear();
  vi.unstubAllGlobals();
});

describe('cache', () => {
  it('keeps a value until its time to live ends, then drops it', () => {
    const c = createTtlCache<number>(1000);
    c.set('a', 1, 0);
    expect(c.get('a', 999)).toBe(1);
    expect(c.has('a', 1000)).toBe(false);
    expect(c.get('a', 1000)).toBeUndefined();
    expect(c.size()).toBe(0);
  });

  it('never grows past its limit', () => {
    const c = createTtlCache<number>(1000, 3);
    for (let i = 0; i < 10; i++) c.set('k' + i, i, 0);
    expect(c.size()).toBe(3);
  });
});

describe('http wrapper', () => {
  it('refuses a URL that is not https and hides the url and keys in errors', async () => {
    const { fetcher, calls } = fixtureFetcher(() => ({ status: 200, body: {} }));
    await expect(getJson(fetcher, 'http://example.com/', {})).rejects.toMatchObject({ kind: 'http' });
    expect(calls).toHaveLength(0);
    const bad = fixtureFetcher(() => ({ status: 500 }));
    const err = await getJson(bad.fetcher, 'https://example.com/?api_key=SECRET', { authorization: 'SECRET' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LookupError);
    expect(String((err as Error).message)).not.toContain('SECRET');
    expect(String((err as Error).message)).not.toContain('example.com');
  });

  it('maps 429, 403 and a hang to their own kinds', async () => {
    for (const [status, kind] of [[429, 'rate_limited'], [403, 'auth'], [401, 'auth']] as const) {
      const f = fixtureFetcher(() => ({ status }));
      await expect(getJson(f.fetcher, 'https://example.com/', {})).rejects.toMatchObject({ kind });
    }
    const h = fixtureFetcher(() => 'hang');
    await expect(getJson(h.fetcher, 'https://example.com/', {}, 20)).rejects.toMatchObject({ kind: 'timeout' });
    const t = fixtureFetcher(() => 'throw');
    await expect(getJson(t.fetcher, 'https://example.com/', {}, 20)).rejects.toMatchObject({ kind: 'http' });
  });
});

describe('4.1 Twilio Lookup v2 adapter (recorded fixtures)', () => {
  const make = (reply: Parameters<typeof fixtureFetcher>[0]) => {
    const f = fixtureFetcher(reply);
    return { ...f, lookup: createTwilioLookup({ fetcher: f.fetcher, accountSid: 'ACfixture', authToken: 'TOKEN-SECRET-123', timeoutMs: 50 }) };
  };

  it('maps non-fixed VoIP to voip, keeps the carrier, and a null caller name stays missing', async () => {
    const t = make(() => ({ status: 200, body: fixture('twilio-nonfixedvoip.json') }));
    const r = await t.lookup.lookup(NUMBER, NOW);
    expect(r.cached).toBe(false);
    expect(r.facts).toEqual({ lineType: 'voip', carrier: 'Fixture Carrier - SMS/MMS-SVR', callerName: undefined, rawType: 'nonFixedVoip' });
  });

  it('reads a caller name from the lookup, and toll free has no carrier', async () => {
    const named = make(() => ({ status: 200, body: fixture('twilio-mobile-named.json') }));
    expect((await named.lookup.lookup('+12065550150', NOW)).facts).toMatchObject({ lineType: 'mobile', carrier: 'Fixture Mobile', callerName: 'Fixture Person' });
    const toll = make(() => ({ status: 200, body: fixture('twilio-tollfree.json') }));
    const f = (await toll.lookup.lookup('+18005550123', NOW)).facts;
    expect(f.lineType).toBe('other');
    expect(f.carrier).toBeUndefined();
  });

  it('maps every documented type, and only non-fixed VoIP is voip', () => {
    expect(mapLineType('nonFixedVoip')).toBe('voip');
    expect(mapLineType('fixedVoip')).toBe('other');
    expect(mapLineType('landline')).toBe('landline');
    expect(mapLineType('mobile')).toBe('mobile');
    expect(mapLineType('unknown')).toBeUndefined();
    expect(parseTwilioResponse({ valid: false })).toEqual({});
    expect(() => parseTwilioResponse('nope')).toThrow(LookupError);
  });

  it('sends one https GET with the fields, the number encoded, and the token only in the auth header', async () => {
    const t = make(() => ({ status: 200, body: fixture('twilio-nonfixedvoip.json') }));
    await t.lookup.lookup(NUMBER, NOW);
    expect(t.calls).toHaveLength(1);
    const call = t.calls[0];
    expect(call?.url).toBe('https://lookups.twilio.com/v2/PhoneNumbers/%2B14155550123?Fields=line_type_intelligence,caller_name');
    expect(call?.url).not.toContain('TOKEN-SECRET-123');
    expect(call?.headers['authorization']).toBe('Basic ' + Buffer.from('ACfixture:TOKEN-SECRET-123').toString('base64'));
  });

  it('caches 7 days: no second request inside the window, a new one after it, and failures are not cached', async () => {
    const t = make(() => ({ status: 200, body: fixture('twilio-nonfixedvoip.json') }));
    await t.lookup.lookup(NUMBER, NOW);
    const again = await t.lookup.lookup(NUMBER, NOW + TWILIO_TTL_MS - 1);
    expect(again.cached).toBe(true);
    expect(t.calls).toHaveLength(1);
    expect(t.lookup.has(NUMBER, NOW + TWILIO_TTL_MS - 1)).toBe(true);
    await t.lookup.lookup(NUMBER, NOW + TWILIO_TTL_MS);
    expect(t.calls).toHaveLength(2);

    let n = 0;
    const flaky = make(() => (++n === 1 ? { status: 500 } : { status: 200, body: fixture('twilio-nonfixedvoip.json') }));
    await expect(flaky.lookup.lookup(NUMBER, NOW)).rejects.toBeInstanceOf(LookupError);
    expect((await flaky.lookup.lookup(NUMBER, NOW)).cached).toBe(false);
  });

  it('times out on a hung request and never puts the token in the error', async () => {
    const t = make(() => 'hang');
    const err = await t.lookup.lookup(NUMBER, NOW).catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: 'timeout' });
    expect(String((err as Error).message)).not.toContain('TOKEN-SECRET-123');
  });

  it('rejects something that is not an E.164 number before any request', async () => {
    const t = make(() => ({ status: 200, body: {} }));
    for (const bad of ['', 'abc', '4155550123', '+1 415', 'https://evil.example/x']) {
      await expect(t.lookup.lookup(bad, NOW)).rejects.toBeInstanceOf(LookupError);
    }
    expect(t.calls).toHaveLength(0);
  });
});

describe('4.2 FTC complaints adapter (recorded fixtures)', () => {
  const make = (reply: Parameters<typeof fixtureFetcher>[0], extra: { maxPages?: number; maxRequestsPerHour?: number } = {}) => {
    const f = fixtureFetcher(reply);
    return { ...f, lookup: createFtcLookup({ fetcher: f.fetcher, apiKey: 'FTC-KEY-SECRET', timeoutMs: 50, ...extra }) };
  };
  const page = () => ({ status: 200, body: fixture('ftc-page.json') });

  it('keeps only matching records, with count, subjects and the date range, and the scan is complete on a short page', async () => {
    const f = make(page);
    const { result } = await f.lookup.lookup(NUMBER, NOW);
    expect(result.complete).toBe(true);
    expect(result.scannedRecords).toBe(5);
    expect(result.complaints).toEqual({
      count: 3,
      subjects: ['Computer & technical support', 'Lotteries, prizes & sweepstakes'],
      first: '2026-11-20',
      last: '2026-11-25',
    });
  });

  it('a number with no matching record returns no complaints', async () => {
    const f = make(page);
    const { result } = await f.lookup.lookup('+14155550111', NOW);
    expect(result.complaints).toBeUndefined();
    expect(result.complete).toBe(true);
  });

  it('asks for the area code and a quoted date window, over https, with the key only in a header', async () => {
    const f = make(page);
    await f.lookup.lookup(NUMBER, NOW);
    const url = new URL(f.calls[0]?.url ?? '');
    expect(url.origin + url.pathname).toBe('https://api.ftc.gov/v0/dnc-complaints');
    expect(url.searchParams.get('area_code')).toBe('415');
    expect(url.searchParams.get('created_date_from')).toBe('"2026-10-30"');
    expect(url.searchParams.get('created_date_to')).toBe('"2026-11-29"');
    expect(url.searchParams.get('items_per_page')).toBe('50');
    expect(f.calls[0]?.url).not.toContain('FTC-KEY-SECRET');
    expect(f.calls[0]?.url).not.toContain('api_key');
    expect(f.calls[0]?.headers['x-api-key']).toBe('FTC-KEY-SECRET');
  });

  it('pages 50 at a time, stops at the page limit, and then says "at least" (the API has no number filter)', async () => {
    const full = (n: number) => ({
      status: 200,
      body: {
        data: Array.from({ length: FTC_PAGE_SIZE }, (_, i) => ({
          attributes: { 'company-phone-number': i === 0 ? '4155550123' : '4155559' + String(100 + i), 'created-date': '2026-11-2' + (n % 10) + ' 01:00:00', subject: 'Test subject' },
        })),
      },
    });
    const f = make((_u, n) => full(n), { maxPages: 3 });
    const { result } = await f.lookup.lookup(NUMBER, NOW);
    expect(f.calls).toHaveLength(3);
    expect(f.calls.map((c) => new URL(c.url).searchParams.get('offset'))).toEqual(['0', '50', '100']);
    expect(result.complete).toBe(false);
    expect(result.scannedRecords).toBe(150);
    expect(result.complaints?.count).toBe(3);
    expect(result.complaints?.atLeast).toBe(true);
  });

  it('the review card says "at least" and "unverified consumer reports" for a partial count', async () => {
    const card = buildReviewCard(
      makeCall({}, { ftc: { count: 3, subjects: [], first: '2026-11-20', last: '2026-11-25', atLeast: true } }),
      0,
    );
    const row = card.rows.find((r) => r.key === 'ftc');
    expect(row?.value).toContain('at least 3 unverified consumer reports');
  });

  it('caches 24 hours', async () => {
    const f = make(page);
    await f.lookup.lookup(NUMBER, NOW);
    expect((await f.lookup.lookup(NUMBER, NOW + DAY_MS - 1)).cached).toBe(true);
    expect(f.calls).toHaveLength(1);
    await f.lookup.lookup(NUMBER, NOW + DAY_MS);
    expect(f.calls).toHaveLength(2);
  });

  it('a 429 pauses the adapter for an hour with no further requests, then it resumes', async () => {
    let first = true;
    const f = make(() => {
      if (first) {
        first = false;
        return { status: 429 };
      }
      return page();
    });
    await expect(f.lookup.lookup(NUMBER, NOW)).rejects.toMatchObject({ kind: 'rate_limited' });
    expect(f.calls).toHaveLength(1);
    await expect(f.lookup.lookup('+14155550188', NOW + 30 * 60_000)).rejects.toMatchObject({ kind: 'rate_limited' });
    expect(f.calls).toHaveLength(1);
    await f.lookup.lookup('+14155550188', NOW + 61 * 60_000);
    expect(f.calls).toHaveLength(2);
  });

  it('stays under its own hourly request budget', async () => {
    const f = make(page, { maxRequestsPerHour: 2 });
    await f.lookup.lookup('+14155550101', NOW);
    await f.lookup.lookup('+14155550102', NOW);
    await expect(f.lookup.lookup('+14155550103', NOW)).rejects.toMatchObject({ kind: 'rate_limited' });
    expect(f.calls).toHaveLength(2);
  });

  it('builds the URL from the area code only, never from caller text', () => {
    const u = buildFtcUrl('415', NOW, NOW, 0);
    expect(u.startsWith('https://api.ftc.gov/v0/dnc-complaints?')).toBe(true);
  });

  it('rejects a number it cannot read as a US number without a request', async () => {
    const f = make(page);
    await expect(f.lookup.lookup('+442071838750', NOW)).rejects.toBeInstanceOf(LookupError);
    expect(f.calls).toHaveLength(0);
  });
});

describe('4.3 area code table', () => {
  it('the shipped seed says "Seattle, WA" for 206 and nothing for an area code it does not have', () => {
    const t = loadAreaTable();
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    expect(issuedIn('+12065550100', t.value)).toBe('Seattle, WA');
    expect(issuedIn('(404) 555-0100', t.value)).toBe('Atlanta, GA');
    expect(issuedIn('+19075550100', t.value)).toBeUndefined();
    expect(issuedIn('911', t.value)).toBeUndefined();
  });

  it('rejects bad shapes, and a saved file path is honored', () => {
    expect(parseAreaTable({ areaCodes: { '20': { city: 'X', state: 'WA' } } }).ok).toBe(false);
    expect(parseAreaTable({ areaCodes: { '206': { city: 'X', state: 'Washington' } } }).ok).toBe(false);
    expect(parseAreaTable([]).ok).toBe(false);
    const dir = mkdtempSync(join(tmpdir(), 'area-'));
    try {
      const file = join(dir, 'a.json');
      writeFileSync(file, JSON.stringify({ areaCodes: { '907': { city: 'Anchorage', state: 'AK' } } }));
      const t = loadAreaTable(file);
      expect(t.ok && issuedIn('+19075550100', t.value)).toBe('Anchorage, AK');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(loadAreaTable(join(tmpdir(), 'no-such-area-file.json')).ok).toBe(false);
  });
});

describe('4.4 Scam Watch feed reader', () => {
  const url = 'https://scam-watch.example/feed.json';
  const feedBody = () => ({ status: 200, body: fixture('scam-watch-feed.json') });

  it('reads the feed, skips bad entries, strips dashes and matches by number in any format', async () => {
    const f = fixtureFetcher(feedBody);
    const feed = createScamWatchFeed({ kind: 'url', url, fetcher: f.fetcher });
    expect(await feed.refreshIfStale(NOW)).toBe(true);
    expect(feed.size()).toBe(3);
    expect(feed.match('+14155550123')).toEqual({ reason: 'Medicare impostor pattern', source: 'scam-watch' });
    const m = feed.match('206-555-0199');
    expect(m?.reason).not.toMatch(/[\u2014\u2013]/);
    expect(feed.match('+14155550000')).toBeUndefined();
  });

  it('refreshes hourly, not on every call', async () => {
    const f = fixtureFetcher(feedBody);
    const feed = createScamWatchFeed({ kind: 'url', url, fetcher: f.fetcher });
    await feed.refreshIfStale(NOW);
    await feed.refreshIfStale(NOW + FEED_REFRESH_MS - 1);
    expect(f.calls).toHaveLength(1);
    await feed.refreshIfStale(NOW + FEED_REFRESH_MS);
    expect(f.calls).toHaveLength(2);
  });

  it('keeps the last good list when a refresh fails, and retries after 5 minutes', async () => {
    let n = 0;
    const f = fixtureFetcher(() => (++n === 2 ? { status: 500 } : feedBody()));
    const feed = createScamWatchFeed({ kind: 'url', url, fetcher: f.fetcher });
    await feed.refreshIfStale(NOW);
    expect(await feed.refreshIfStale(NOW + FEED_REFRESH_MS)).toBe(false);
    expect(feed.match('+14155550123')?.source).toBe('scam-watch');
    expect(await feed.refreshIfStale(NOW + FEED_REFRESH_MS + 60_000)).toBe(false);
    expect(f.calls).toHaveLength(2);
    expect(await feed.refreshIfStale(NOW + FEED_REFRESH_MS + FEED_RETRY_MS)).toBe(true);
  });

  it('an unreadable first feed leaves an empty list and says so', async () => {
    const f = fixtureFetcher(() => ({ status: 200, body: { nope: true } }));
    const feed = createScamWatchFeed({ kind: 'url', url, fetcher: f.fetcher });
    expect(await feed.refreshIfStale(NOW)).toBe(false);
    expect(feed.isLoaded()).toBe(false);
    expect(feed.match('+14155550123')).toBeUndefined();
  });

  it('refuses a feed URL that is not https, and reads a saved file', async () => {
    const f = fixtureFetcher(feedBody);
    expect(await createScamWatchFeed({ kind: 'url', url: 'http://scam-watch.example/f.json', fetcher: f.fetcher }).refreshIfStale(NOW)).toBe(false);
    expect(f.calls).toHaveLength(0);
    const dir = mkdtempSync(join(tmpdir(), 'feed-'));
    try {
      const file = join(dir, 'feed.json');
      writeFileSync(file, JSON.stringify({ numbers: [{ number: '+12065550111', reason: 'saved file entry' }] }));
      const feed = createScamWatchFeed({ kind: 'file', path: file });
      expect(await feed.refreshIfStale(NOW)).toBe(true);
      expect(feed.match('+12065550111')?.reason).toBe('saved file entry');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parseFeed caps reason length', () => {
    const s = parseFeed({ numbers: [{ number: '+12065550111', reason: 'x'.repeat(500) }] });
    expect(s.entries.get('+12065550111')?.length).toBe(120);
    expect(() => parseFeed(null)).toThrow(LookupError);
  });

  it('a feed match raises risk through the engine but never blocks on its own (5.6)', async () => {
    const f = fixtureFetcher(feedBody);
    const feed = createScamWatchFeed({ kind: 'url', url, fetcher: f.fetcher });
    await feed.refreshIfStale(NOW);
    const d = decide({ from: NUMBER, stir: 'A', watchList: feed.match(NUMBER) });
    expect(d.action).toBe('hold_for_owner');
    expect(d.risk).toBe('medium');
  });
});

describe('lookupNumber: caches, timeouts and the rules-only fallback', () => {
  const allFixtures = () => {
    const tw = fixtureFetcher(() => ({ status: 200, body: fixture('twilio-nonfixedvoip.json') }));
    const ftc = fixtureFetcher(() => ({ status: 200, body: fixture('ftc-page.json') }));
    const feedF = fixtureFetcher(() => ({ status: 200, body: fixture('scam-watch-feed.json') }));
    const area = loadAreaTable();
    if (!area.ok) throw new Error(area.error);
    return {
      calls: { tw: tw.calls, ftc: ftc.calls, feed: feedF.calls },
      set: {
        twilio: createTwilioLookup({ fetcher: tw.fetcher, accountSid: 'AC', authToken: 'T', timeoutMs: 50 }),
        ftc: createFtcLookup({ fetcher: ftc.fetcher, apiKey: 'K', timeoutMs: 50 }),
        area: area.value,
        feed: createScamWatchFeed({ kind: 'url', url: 'https://scam-watch.example/f.json', fetcher: feedF.fetcher, timeoutMs: 50 }),
      },
    };
  };

  it('with no keys set: nothing touches the network, the facts are marked missing, and the rules still decide', async () => {
    const set = createLookupsFromEnv({});
    expect(set.twilio).toBeUndefined();
    expect(set.ftc).toBeUndefined();
    expect(set.feed).toBeUndefined();
    expect(set.area).toBeDefined();
    const r = await lookupNumber(set, '+12065550100', NOW);
    expect(r.facts).toEqual({ issuedIn: 'Seattle, WA' });
    expect(r.missing).toEqual(expect.arrayContaining([MISSING.line, MISSING.name, MISSING.ftc, MISSING.watch]));
    expect(r.missing).not.toContain(MISSING.area);
    expect(r.notes.join(' ')).toContain('not configured');
    const d = decide({ from: '+12065550100', stir: 'not_available', issuedIn: r.facts.issuedIn });
    expect(d.action).toBe('hold_for_owner');
    expect(realFetchSpy).not.toHaveBeenCalled();
  });

  it('keys set builds adapters without making any request', () => {
    const set = createLookupsFromEnv({ TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok', FTC_API_KEY: 'key', SCAM_WATCH_FEED_URL: 'https://x.example/f.json' });
    expect(set.twilio).toBeDefined();
    expect(set.ftc).toBeDefined();
    expect(set.feed).toBeDefined();
    expect(realFetchSpy).not.toHaveBeenCalled();
    const half = createLookupsFromEnv({ TWILIO_ACCOUNT_SID: 'AC1' });
    expect(half.twilio).toBeUndefined();
  });

  it('gathers every fact from the fixtures in one call', async () => {
    const { set } = allFixtures();
    const r = await lookupNumber(set, NUMBER, NOW);
    expect(r.facts.lineType).toBe('voip');
    expect(r.facts.carrier).toBe('Fixture Carrier - SMS/MMS-SVR');
    expect(r.facts.issuedIn).toBe('San Francisco, CA');
    expect(r.facts.ftc?.count).toBe(3);
    expect(r.facts.watchList?.reason).toBe('Medicare impostor pattern');
    expect(r.missing).toEqual([MISSING.name]);
  });

  it('a second lookup inside the cache windows makes no new requests', async () => {
    const { set, calls } = allFixtures();
    await lookupNumber(set, NUMBER, NOW);
    await lookupNumber(set, NUMBER, NOW + 60_000);
    expect(calls.tw).toHaveLength(1);
    expect(calls.ftc).toHaveLength(1);
    expect(calls.feed).toHaveLength(1);
  });

  it('the daily lookup cap skips network lookups but not cached ones', async () => {
    const { set, calls } = allFixtures();
    const none = await lookupNumber(set, NUMBER, NOW, { allow: () => false });
    expect(calls.tw).toHaveLength(0);
    expect(calls.ftc).toHaveLength(0);
    expect(none.missing).toEqual(expect.arrayContaining([MISSING.line, MISSING.ftc]));
    expect(none.notes.join(' ')).toContain('daily lookup limit');
    await lookupNumber(set, NUMBER, NOW);
    const cached = await lookupNumber(set, NUMBER, NOW + 1000, { allow: () => false });
    expect(cached.facts.lineType).toBe('voip');
    expect(cached.facts.ftc?.count).toBe(3);
  });

  it('a hung adapter times out and the others still answer', async () => {
    const hung = fixtureFetcher(() => 'hang');
    const ftc = fixtureFetcher(() => ({ status: 200, body: fixture('ftc-page.json') }));
    const set = {
      twilio: createTwilioLookup({ fetcher: hung.fetcher, accountSid: 'AC', authToken: 'T', timeoutMs: 5000 }),
      ftc: createFtcLookup({ fetcher: ftc.fetcher, apiKey: 'K' }),
    };
    const r = await lookupNumber(set, NUMBER, NOW, { timeoutMs: 30 });
    expect(r.missing).toEqual(expect.arrayContaining([MISSING.line, MISSING.name]));
    expect(r.notes.join(' ')).toContain('longer than 3 seconds');
    expect(r.facts.ftc?.count).toBe(3);
  });

  it('a failed adapter marks its facts missing and never throws or leaks a key', async () => {
    const bad = fixtureFetcher(() => ({ status: 500 }));
    const set = { twilio: createTwilioLookup({ fetcher: bad.fetcher, accountSid: 'AC', authToken: 'SECRET-TOKEN' }), ftc: createFtcLookup({ fetcher: bad.fetcher, apiKey: 'SECRET-KEY' }) };
    const r = await lookupNumber(set, NUMBER, NOW);
    expect(r.missing).toEqual(expect.arrayContaining([MISSING.line, MISSING.name, MISSING.ftc]));
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });

  it('a partial FTC scan with no match says it is not a complete check', async () => {
    const full = fixtureFetcher(() => ({
      status: 200,
      body: { data: Array.from({ length: 50 }, (_, i) => ({ attributes: { 'company-phone-number': '4155559' + String(100 + i), 'created-date': '2026-11-20 00:00:00', subject: 's' } })) },
    }));
    const r = await lookupNumber({ ftc: createFtcLookup({ fetcher: full.fetcher, apiKey: 'K', maxPages: 1 }) }, NUMBER, NOW);
    expect(r.facts.ftc).toBeUndefined();
    expect(r.notes.join(' ')).toContain('not a complete check');
  });

  it('property: lookupNumber never throws, whatever the adapters return, and keys never reach the result', async () => {
    const replies = fc.constantFrom<'hang' | 'throw' | { status: number; body?: unknown }>(
      { status: 200, body: fixture('twilio-nonfixedvoip.json') },
      { status: 200, body: 'garbage' },
      { status: 200, body: null },
      { status: 429 },
      { status: 500 },
      'throw',
      'hang',
    );
    await fc.assert(
      fc.asyncProperty(replies, replies, fc.constantFrom(NUMBER, '+12065550100', '+19075550100', '911', ''), async (a, b, number) => {
        const t = fixtureFetcher(() => a);
        const f = fixtureFetcher(() => b);
        const set = {
          twilio: createTwilioLookup({ fetcher: t.fetcher, accountSid: 'AC', authToken: 'SECRET-T', timeoutMs: 10 }),
          ftc: createFtcLookup({ fetcher: f.fetcher, apiKey: 'SECRET-K', timeoutMs: 10 }),
        };
        const r = await lookupNumber(set, number, NOW, { timeoutMs: 30 });
        expect(JSON.stringify(r)).not.toContain('SECRET');
        for (const m of r.missing) expect(typeof m).toBe('string');
      }),
      { numRuns: 40 },
    );
  });
});
