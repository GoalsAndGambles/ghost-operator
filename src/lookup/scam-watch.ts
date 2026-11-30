// Scam Watch watch-list feed reader (task 4.4, Requirement 5.6). The Scam Watch
// Kiro Crew app publishes a JSON feed; the server reads it from a URL or from a
// saved file and refreshes it hourly. A match is one more signal: the engine
// raises risk and adds a reason, and never blocks on it alone (rule 5.6).
//
// Feed shape (this repo defines it; the Crew app must publish the same):
//   { "generatedAt": "2026-11-29T12:00:00Z",
//     "numbers": [ { "number": "+14155550100", "reason": "Medicare impostor pattern" } ] }
//
// A failed refresh keeps the last good list, so one bad hour does not clear it.
// An unreadable feed on the first try leaves the list empty and reports missing.

import { readFileSync } from 'node:fs';
import type { WatchListMatch } from '../engine/types.js';
import { normalizeDigits } from '../engine/spoof.js';
import { getJson, LookupError, type HttpFetcher } from './http.js';

export const FEED_REFRESH_MS = 60 * 60 * 1000;
export const FEED_RETRY_MS = 5 * 60 * 1000;
export const FEED_MAX_ENTRIES = 50_000;
const MAX_REASON_CHARS = 120;

export interface FeedSnapshot {
  readonly generatedAt?: string;
  readonly entries: ReadonlyMap<string, string>;
}

export function parseFeed(raw: unknown): FeedSnapshot {
  if (typeof raw !== 'object' || raw === null) throw new LookupError('bad_response');
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r['numbers'])) throw new LookupError('bad_response');
  const entries = new Map<string, string>();
  for (const item of r['numbers'].slice(0, FEED_MAX_ENTRIES)) {
    if (typeof item !== 'object' || item === null) continue;
    const e = item as Record<string, unknown>;
    if (typeof e['number'] !== 'string') continue;
    const n = normalizeDigits(e['number']);
    if (!/^\+1\d{10}$/.test(n)) continue;
    const reason = typeof e['reason'] === 'string' ? e['reason'] : 'on the Scam Watch list';
    entries.set(n, reason.replace(/[\u2014\u2013]/g, ' ').trim().slice(0, MAX_REASON_CHARS) || 'on the Scam Watch list');
  }
  return { generatedAt: typeof r['generatedAt'] === 'string' ? r['generatedAt'] : undefined, entries };
}

export type FeedSource =
  | { readonly kind: 'url'; readonly url: string; readonly fetcher: HttpFetcher; readonly timeoutMs?: number }
  | { readonly kind: 'file'; readonly path: string };

export interface ScamWatchFeed {
  // Refresh when the list is older than an hour (a failed try is retried after 5
  // minutes). Returns false when the refresh failed (the previous list, if any,
  // stays in use).
  refreshIfStale(now: number): Promise<boolean>;
  match(number: string): WatchListMatch | undefined;
  // True once a feed has loaded at least once.
  isLoaded(): boolean;
  size(): number;
}

export function createScamWatchFeed(source: FeedSource): ScamWatchFeed {
  let snapshot: FeedSnapshot | undefined;
  let lastTry = Number.NEGATIVE_INFINITY;
  let lastOk = false;

  return {
    async refreshIfStale(now) {
      if (now >= lastTry && now - lastTry < (lastOk ? FEED_REFRESH_MS : FEED_RETRY_MS)) return lastOk;
      lastTry = now;
      try {
        const raw: unknown =
          source.kind === 'url'
            ? await getJson(source.fetcher, source.url, { accept: 'application/json' }, source.timeoutMs)
            : (JSON.parse(readFileSync(source.path, 'utf8')) as unknown);
        snapshot = parseFeed(raw);
        lastOk = true;
      } catch {
        lastOk = false;
      }
      return lastOk;
    },
    match(number) {
      const n = normalizeDigits(number);
      const reason = snapshot?.entries.get(n);
      return reason === undefined ? undefined : { reason, source: 'scam-watch' };
    },
    isLoaded: () => snapshot !== undefined,
    size: () => snapshot?.entries.size ?? 0,
  };
}
