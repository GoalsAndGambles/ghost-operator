// Twilio Lookup v2 adapter (task 4.1, Requirements 2.1 and 2.3): line type,
// carrier and caller name, cached 7 days. The response shape follows
// https://www.twilio.com/docs/lookup/v2-api/line-type-intelligence and
// .../caller-name. Caller name is US only and may be null.
//
// The account SID and auth token reach this adapter only as arguments (the
// factory reads them from the environment). They go in a Basic auth header and
// are never put in a URL, a log line or an error.

import type { LineType } from '../engine/types.js';
import { createTtlCache, TWILIO_TTL_MS, type TtlCache } from './cache.js';
import { getJson, LookupError, type HttpFetcher } from './http.js';

export interface NumberFacts {
  readonly lineType?: LineType;
  readonly carrier?: string;
  readonly callerName?: string;
  // Twilio's own type word (for example nonFixedVoip), kept for the log.
  readonly rawType?: string;
}

export interface TwilioLookup {
  has(number: string, now: number): boolean;
  lookup(number: string, now: number): Promise<{ readonly facts: NumberFacts; readonly cached: boolean }>;
}

export interface TwilioLookupOptions {
  readonly fetcher: HttpFetcher;
  readonly accountSid: string;
  readonly authToken: string;
  readonly timeoutMs?: number;
  readonly cache?: TtlCache<NumberFacts>;
}

const BASE = 'https://lookups.twilio.com/v2/PhoneNumbers/';

// Only non-fixed VoIP counts as 'voip' (Requirement 18.5 is about non-fixed VoIP).
// Fixed VoIP and the special types are 'other'.
export function mapLineType(type: unknown): LineType | undefined {
  switch (type) {
    case 'mobile':
      return 'mobile';
    case 'landline':
      return 'landline';
    case 'nonFixedVoip':
      return 'voip';
    case 'fixedVoip':
    case 'personal':
    case 'tollFree':
    case 'premium':
    case 'sharedCost':
    case 'uan':
    case 'voicemail':
    case 'pager':
      return 'other';
    default:
      return undefined;
  }
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim().replace(/[\u2014\u2013]/g, ' ') : undefined;
}

export function parseTwilioResponse(body: unknown): NumberFacts {
  if (typeof body !== 'object' || body === null) throw new LookupError('bad_response');
  const b = body as Record<string, unknown>;
  if (b['valid'] === false) return {};
  const lti = typeof b['line_type_intelligence'] === 'object' && b['line_type_intelligence'] !== null
    ? (b['line_type_intelligence'] as Record<string, unknown>)
    : undefined;
  const cn = typeof b['caller_name'] === 'object' && b['caller_name'] !== null
    ? (b['caller_name'] as Record<string, unknown>)
    : undefined;
  const rawType = lti !== undefined ? str(lti['type']) : undefined;
  return {
    lineType: mapLineType(rawType),
    carrier: lti !== undefined ? str(lti['carrier_name']) : undefined,
    callerName: cn !== undefined ? str(cn['caller_name']) : undefined,
    rawType,
  };
}

export function createTwilioLookup(options: TwilioLookupOptions): TwilioLookup {
  const cache = options.cache ?? createTtlCache<NumberFacts>(TWILIO_TTL_MS);
  const auth = 'Basic ' + Buffer.from(options.accountSid + ':' + options.authToken).toString('base64');
  return {
    has: (number, now) => cache.has(number, now),
    async lookup(number, now) {
      const hit = cache.get(number, now);
      if (hit !== undefined) return { facts: hit, cached: true };
      if (!/^\+\d{8,15}$/.test(number)) throw new LookupError('bad_response');
      const url = BASE + encodeURIComponent(number) + '?Fields=line_type_intelligence,caller_name';
      const body = await getJson(options.fetcher, url, { authorization: auth, accept: 'application/json' }, options.timeoutMs);
      const facts = parseTwilioResponse(body);
      cache.set(number, facts, now);
      return { facts, cached: false };
    },
  };
}
