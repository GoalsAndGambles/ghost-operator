// FTC Do Not Call Reported Calls adapter (task 4.2, Requirements 2.2 and 2.3).
// API docs: https://www.ftc.gov/developer/api/v0/endpoints/do-not-call-dnc-reported-calls-data-api
//
// The endpoint has NO phone number filter. It filters by dates, state, city,
// area code and robocall flag only. So this adapter asks for the number's area
// code over a recent window (newest first, 50 per page) and keeps the records
// whose company-phone-number matches. It reads at most `maxPages` pages. If the
// last page it read was full, more records may exist, so the count is marked
// "at least" and never presented as complete.
//
// All of this is "unverified consumer reports" (grounding rule 5). Cached 24
// hours. The api.data.gov key goes in the X-Api-Key header, never in the URL.
// A 429 pauses the adapter for an hour, and a request budget per hour keeps it
// under the key's limit.

import type { FtcComplaints } from '../engine/types.js';
import { FTC_TTL_MS, createTtlCache, type TtlCache } from './cache.js';
import { getJson, LookupError, type HttpFetcher } from './http.js';

export const FTC_ENDPOINT = 'https://api.ftc.gov/v0/dnc-complaints';
export const FTC_PAGE_SIZE = 50;
const HOUR_MS = 60 * 60 * 1000;

export interface FtcResult {
  // Present when at least one matching report was found.
  readonly complaints?: FtcComplaints;
  readonly scannedRecords: number;
  // False when the scan stopped at the page limit with more data possible.
  readonly complete: boolean;
}

export interface FtcLookup {
  has(number: string, now: number): boolean;
  lookup(number: string, now: number): Promise<{ readonly result: FtcResult; readonly cached: boolean }>;
}

export interface FtcLookupOptions {
  readonly fetcher: HttpFetcher;
  readonly apiKey: string;
  readonly windowDays?: number;
  readonly maxPages?: number;
  readonly maxRequestsPerHour?: number;
  readonly timeoutMs?: number;
  readonly cache?: TtlCache<FtcResult>;
}

function ymd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function tenDigits(number: string): string | undefined {
  const d = number.replace(/\D/g, '');
  const n = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  return /^[2-9]\d{9}$/.test(n) ? n : undefined;
}

export function buildFtcUrl(areaCode: string, fromMs: number, toMs: number, offset: number): string {
  const q = new URLSearchParams();
  q.set('area_code', areaCode);
  // The API wants date values in double quotes.
  q.set('created_date_from', '"' + ymd(fromMs) + '"');
  q.set('created_date_to', '"' + ymd(toMs) + '"');
  q.set('items_per_page', String(FTC_PAGE_SIZE));
  q.set('offset', String(offset));
  return FTC_ENDPOINT + '?' + q.toString();
}

interface Attr {
  readonly phone: string;
  readonly created: string;
  readonly subject: string;
}

export function parseFtcPage(body: unknown): { readonly records: readonly Attr[]; readonly rawCount: number } {
  if (typeof body !== 'object' || body === null) throw new LookupError('bad_response');
  const data = (body as Record<string, unknown>)['data'];
  if (!Array.isArray(data)) throw new LookupError('bad_response');
  const records: Attr[] = [];
  for (const item of data) {
    const attrs = typeof item === 'object' && item !== null ? (item as Record<string, unknown>)['attributes'] : undefined;
    if (typeof attrs !== 'object' || attrs === null) continue;
    const a = attrs as Record<string, unknown>;
    const phone = a['company-phone-number'];
    const created = a['created-date'];
    const subject = a['subject'];
    records.push({
      phone: typeof phone === 'string' ? phone.replace(/\D/g, '') : '',
      created: typeof created === 'string' ? created.slice(0, 10) : '',
      subject: typeof subject === 'string' ? subject.trim().replace(/[\u2014\u2013]/g, ' ') : '',
    });
  }
  return { records, rawCount: data.length };
}

export function createFtcLookup(options: FtcLookupOptions): FtcLookup {
  const cache = options.cache ?? createTtlCache<FtcResult>(FTC_TTL_MS);
  const windowDays = options.windowDays ?? 30;
  const maxPages = options.maxPages ?? 3;
  const maxPerHour = options.maxRequestsPerHour ?? 500;
  let pausedUntil = 0;
  let hourStart = 0;
  let requestsThisHour = 0;

  const takeRequest = (now: number): void => {
    if (now < pausedUntil) throw new LookupError('rate_limited');
    if (now - hourStart >= HOUR_MS || now < hourStart) {
      hourStart = now;
      requestsThisHour = 0;
    }
    if (requestsThisHour >= maxPerHour) throw new LookupError('rate_limited');
    requestsThisHour += 1;
  };

  return {
    has: (number, now) => cache.has(number, now),
    async lookup(number, now) {
      const hit = cache.get(number, now);
      if (hit !== undefined) return { result: hit, cached: true };
      const national = tenDigits(number);
      if (national === undefined) throw new LookupError('bad_response');
      const areaCode = national.slice(0, 3);
      const from = now - windowDays * 24 * 60 * 60 * 1000;

      const matches: Attr[] = [];
      let scanned = 0;
      let complete = false;
      for (let page = 0; page < maxPages; page++) {
        takeRequest(now);
        let body: unknown;
        try {
          body = await getJson(
            options.fetcher,
            buildFtcUrl(areaCode, from, now, page * FTC_PAGE_SIZE),
            { 'x-api-key': options.apiKey, accept: 'application/json' },
            options.timeoutMs,
          );
        } catch (e) {
          // Only the server's own 429 starts a pause (our own pause does not extend itself).
          if (e instanceof LookupError && e.kind === 'rate_limited') pausedUntil = now + HOUR_MS;
          throw e;
        }
        const { records, rawCount } = parseFtcPage(body);
        scanned += rawCount;
        for (const r of records) if (r.phone === national) matches.push(r);
        if (rawCount < FTC_PAGE_SIZE) {
          complete = true;
          break;
        }
      }

      let complaints: FtcComplaints | undefined;
      if (matches.length > 0) {
        const dates = matches.map((m) => m.created).filter((d) => d !== '').sort();
        const subjects = [...new Set(matches.map((m) => m.subject).filter((s) => s !== ''))].slice(0, 5);
        complaints = {
          count: matches.length,
          subjects,
          first: dates[0] ?? '',
          last: dates[dates.length - 1] ?? '',
          ...(complete ? {} : { atLeast: true }),
        };
      }
      const result: FtcResult = { complaints, scannedRecords: scanned, complete };
      cache.set(number, result, now);
      return { result, cached: false };
    },
  };
}
