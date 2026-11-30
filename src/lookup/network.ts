// Scam Exchange lookup for the call flow (Requirement 15.3). It asks the
// Exchange about one caller number and gives up after 1 second. On a timeout,
// an error, a bad answer or a spent cap the call continues with no network data
// and the engine treats the number as not flagged. Nothing here ever throws.
//
// The Exchange answers with only the sharing limits (number, category, area
// code) plus the flag and install count, so that is all this module can pass on.

import type { NetworkFlag } from '../engine/types.js';
import { guardedLookup } from './guard.js';
import { type HttpFetcher, realFetcher } from './http.js';

export const NETWORK_TIMEOUT_MS = 1000;
export const NETWORK_MISSING = 'scam network';

export interface NumberView {
  readonly number: string;
  readonly flagged: boolean;
  readonly installs: number;
  readonly categories: readonly string[];
  readonly areaCode: string | null;
  // True when every report behind the answer came from simulated installs.
  readonly simulated: boolean;
}

export type NetworkSource = (number: string, signal: AbortSignal) => Promise<NumberView>;

export interface NetworkLookupResult {
  readonly network?: NetworkFlag;
  readonly missing?: typeof NETWORK_MISSING;
  readonly why?: 'cap' | 'timeout' | 'error';
}

export interface NetworkLookupOptions {
  readonly timeoutMs?: number;
  readonly allow?: () => boolean;
}

export function toNetworkFlag(view: NumberView): NetworkFlag {
  return {
    flagged: view.flagged,
    installs: view.installs,
    categories: view.categories,
    ...(view.simulated ? { simulated: true } : {}),
  };
}

export async function lookupNetwork(
  source: NetworkSource | undefined,
  number: string,
  options: NetworkLookupOptions = {},
): Promise<NetworkLookupResult> {
  if (source === undefined) return { missing: NETWORK_MISSING, why: 'error' };
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? NETWORK_TIMEOUT_MS;
  const out = await guardedLookup(NETWORK_MISSING, () => source(number, controller.signal), {
    timeoutMs,
    allow: options.allow,
  });
  if (!out.ok) {
    controller.abort();
    return { missing: NETWORK_MISSING, why: out.why };
  }
  return { network: toNetworkFlag(out.value) };
}

export function isNumberView(v: unknown): v is NumberView {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r['number'] === 'string' &&
    typeof r['flagged'] === 'boolean' &&
    typeof r['installs'] === 'number' &&
    Array.isArray(r['categories']) &&
    r['categories'].every((c) => typeof c === 'string') &&
    typeof r['simulated'] === 'boolean'
  );
}

function isLocalHost(url: URL): boolean {
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
}

// A source that asks a running Exchange over HTTP. The base URL must be https,
// except for localhost, which lets a local run and the tests use plain http.
export function httpNetworkSource(baseUrl: string, fetcher: HttpFetcher = realFetcher): NetworkSource {
  const base = new URL(baseUrl);
  if (base.protocol !== 'https:' && !isLocalHost(base)) throw new Error('The Exchange URL must be https.');
  const root = base.origin;
  return async (number, signal) => {
    const res = await fetcher(root + '/exchange/numbers/' + encodeURIComponent(number), {
      headers: { accept: 'application/json' },
      signal,
    });
    if (res.status !== 200) throw new Error('exchange answered ' + String(res.status));
    const body = await res.json();
    if (!isNumberView(body)) throw new Error('bad exchange answer');
    return body;
  };
}
