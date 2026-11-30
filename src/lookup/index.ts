// The lookup layer (task 4): one call that gathers every fact about a number,
// each behind its adapter, cache and 3 second guard (Requirements 2.1 to 2.4).
//
// With no keys set, nothing here touches the network: the Twilio, FTC and feed
// adapters are simply absent, those facts come back marked missing, and the
// engine decides on the signals it has (the rules-only fallback). The area code
// table is local and always available. The server and the simulator do not need
// this module to run.

import type { FtcComplaints, LineType, WatchListMatch } from '../engine/types.js';
import { type HttpFetcher, realFetcher } from './http.js';
import { guardedLookup } from './guard.js';
import { createTwilioLookup, type TwilioLookup } from './twilio-lookup.js';
import { createFtcLookup, type FtcLookup } from './ftc.js';
import { issuedIn, loadAreaTable, type AreaTable } from './area.js';
import { createScamWatchFeed, type ScamWatchFeed } from './scam-watch.js';

export interface LookupSet {
  readonly twilio?: TwilioLookup;
  readonly ftc?: FtcLookup;
  readonly area?: AreaTable;
  readonly feed?: ScamWatchFeed;
}

export interface NumberLookupFacts {
  readonly lineType?: LineType;
  readonly carrier?: string;
  readonly callerName?: string;
  readonly issuedIn?: string;
  readonly ftc?: FtcComplaints;
  readonly watchList?: WatchListMatch;
}

export interface NumberLookupResult {
  readonly facts: NumberLookupFacts;
  // Plain names of facts that could not be had, with the reason in `notes`.
  readonly missing: readonly string[];
  readonly notes: readonly string[];
}

export const MISSING = {
  line: 'line type and carrier',
  name: 'caller name',
  ftc: 'FTC complaints',
  area: 'number issued in',
  watch: 'Scam Watch watch list',
} as const;

const WHY: Readonly<Record<'cap' | 'timeout' | 'error', string>> = {
  cap: 'the daily lookup limit was reached',
  timeout: 'the lookup took longer than 3 seconds',
  error: 'the lookup failed',
};

export interface LookupOptions {
  // Called before a lookup that would use the network and is not already cached.
  // Return false to skip it (daily lookup cap).
  readonly allow?: () => boolean;
  readonly timeoutMs?: number;
}

export async function lookupNumber(
  set: LookupSet,
  number: string,
  now: number,
  options: LookupOptions = {},
): Promise<NumberLookupResult> {
  const missing: string[] = [];
  const notes: string[] = [];
  const facts: { -readonly [K in keyof NumberLookupFacts]: NumberLookupFacts[K] } = {};
  const guard = (cached: boolean) => ({
    timeoutMs: options.timeoutMs,
    allow: cached ? undefined : options.allow,
  });
  const fail = (names: readonly string[], why: 'cap' | 'timeout' | 'error' | 'none', label: string): void => {
    for (const n of names) missing.push(n);
    notes.push(label + ': ' + (why === 'none' ? 'not configured, so it was skipped' : WHY[why]) + '.');
  };

  // Area code table: local, no cap, no network.
  if (set.area !== undefined) {
    const where = issuedIn(number, set.area);
    if (where !== undefined) facts.issuedIn = where;
    else {
      missing.push(MISSING.area);
      notes.push('Number issued in: the area code is not in the area code table.');
    }
  } else {
    fail([MISSING.area], 'none', 'Number issued in');
  }

  const tasks: Promise<void>[] = [];

  if (set.twilio !== undefined) {
    const t = set.twilio;
    tasks.push(
      guardedLookup('Twilio Lookup', () => t.lookup(number, now), guard(t.has(number, now))).then((r) => {
        if (!r.ok) return fail([MISSING.line, MISSING.name], r.why, 'Twilio Lookup');
        const f = r.value.facts;
        facts.lineType = f.lineType;
        facts.carrier = f.carrier;
        facts.callerName = f.callerName;
        if (f.lineType === undefined && f.carrier === undefined) missing.push(MISSING.line);
        if (f.callerName === undefined) missing.push(MISSING.name);
      }),
    );
  } else {
    fail([MISSING.line, MISSING.name], 'none', 'Twilio Lookup');
  }

  if (set.ftc !== undefined) {
    const f = set.ftc;
    tasks.push(
      guardedLookup('FTC complaints', () => f.lookup(number, now), guard(f.has(number, now))).then((r) => {
        if (!r.ok) return fail([MISSING.ftc], r.why, 'FTC complaints');
        const res = r.value.result;
        facts.ftc = res.complaints;
        if (res.complaints === undefined && !res.complete) {
          notes.push(
            'FTC complaints: read ' + res.scannedRecords + ' recent unverified consumer reports for this area code and none matched. This is not a complete check.',
          );
        }
      }),
    );
  } else {
    fail([MISSING.ftc], 'none', 'FTC complaints');
  }

  if (set.feed !== undefined) {
    const feed = set.feed;
    tasks.push(
      guardedLookup('Scam Watch feed', () => feed.refreshIfStale(now), { timeoutMs: options.timeoutMs }).then((r) => {
        if (!r.ok) fail(feed.isLoaded() ? [] : [MISSING.watch], r.why, 'Scam Watch feed');
        else if (!r.value && !feed.isLoaded()) fail([MISSING.watch], 'error', 'Scam Watch feed');
        // A match comes from the last good list, even when this refresh failed.
        facts.watchList = feed.match(number);
      }),
    );
  } else {
    fail([MISSING.watch], 'none', 'Scam Watch feed');
  }

  await Promise.all(tasks);
  return { facts, missing, notes };
}

// Build the lookup set from environment variables. Anything without its keys is
// left out. Never throws and never reads a key into anything but an adapter.
//   TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN   Twilio Lookup v2
//   FTC_API_KEY                              api.data.gov key for the FTC API
//   SCAM_WATCH_FEED_URL or SCAM_WATCH_FEED_FILE   watch-list feed
//   AREA_CODE_FILE                           optional fuller area code table
export function createLookupsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  fetcher: HttpFetcher = realFetcher,
): LookupSet {
  const sid = env['TWILIO_ACCOUNT_SID']?.trim();
  const token = env['TWILIO_AUTH_TOKEN']?.trim();
  const ftcKey = env['FTC_API_KEY']?.trim();
  const feedUrl = env['SCAM_WATCH_FEED_URL']?.trim();
  const feedFile = env['SCAM_WATCH_FEED_FILE']?.trim();
  const area = loadAreaTable(env['AREA_CODE_FILE']?.trim() || undefined);
  return {
    twilio: sid && token ? createTwilioLookup({ fetcher, accountSid: sid, authToken: token }) : undefined,
    ftc: ftcKey ? createFtcLookup({ fetcher, apiKey: ftcKey }) : undefined,
    area: area.ok ? area.value : undefined,
    feed: feedUrl
      ? createScamWatchFeed({ kind: 'url', url: feedUrl, fetcher })
      : feedFile
        ? createScamWatchFeed({ kind: 'file', path: feedFile })
        : undefined,
  };
}
