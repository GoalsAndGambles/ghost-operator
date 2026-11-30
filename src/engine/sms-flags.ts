// Plain-text red flags for a text message (Requirement 9.2, 9.3 and grounding
// rule 7). The text is only ever read as a string. Links are reduced to their
// domain by pattern matching; nothing is fetched, opened, previewed or
// unfurled, and this module imports no network code.
//
// Task 8.1 will grow this into the full text review. The judge simulator uses
// it today.

import { detectPressure } from './pressure.js';

export interface SmsFlag {
  readonly id: string;
  readonly text: string;
}

export interface SmsReview {
  readonly domains: readonly string[];
  readonly phones: readonly string[];
  readonly pressure: readonly string[];
  readonly flags: readonly SmsFlag[];
  // True when at least one red flag was found. False never means the text is safe.
  readonly suspicious: boolean;
}

const SHORTENERS: ReadonlySet<string> = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at', 'tiny.cc',
]);

const RISKY_TLDS: ReadonlySet<string> = new Set(['top', 'xyz', 'icu', 'click', 'cfd', 'sbs', 'vip', 'buzz', 'cyou']);

const URGENCY = /\b(urgent|immediately|act now|within \d+ (hours?|minutes?)|final notice|last chance|expires? (today|soon)|suspended|locked)\b/i;
const CREDENTIALS = /\b(verify your (account|identity|info)|confirm your (account|identity|password|details)|update your (payment|billing|account)|log ?in to (your|the) account)\b/i;
const PACKAGE = /\b(package|parcel|delivery)\b.*\b(fee|redeliver|reschedul|address|failed|held)\b/i;

// Match bare domains and URLs in text. Only the host is kept.
const HOST_RE = /\b(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?::\d+)?(?:[/?#][^\s]*)?/gi;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/g;

export function extractDomains(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(HOST_RE)) {
    const host = m[1];
    if (host === undefined) continue;
    const lower = host.toLowerCase();
    // Skip things like "e.g" or file-like words with no real suffix.
    if (/^\d+(\.\d+)+$/.test(lower)) continue;
    found.add(lower);
  }
  return [...found];
}

export function extractPhones(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(PHONE_RE)) {
    found.add('+1' + m[1] + m[2] + m[3]);
  }
  return [...found];
}

export function reviewText(text: string): SmsReview {
  const domains = extractDomains(text);
  const phones = extractPhones(text);
  const pressure = detectPressure(text);
  const flags: SmsFlag[] = [];

  if (pressure.length > 0) {
    flags.push({ id: 'pressure', text: 'The text uses a pressure tactic (' + pressure.join(', ') + ').' });
  }
  if (URGENCY.test(text)) {
    flags.push({ id: 'urgency', text: 'The text pushes you to act fast.' });
  }
  if (CREDENTIALS.test(text)) {
    flags.push({ id: 'credentials', text: 'The text asks you to verify or update account details.' });
  }
  if (PACKAGE.test(text) && domains.length > 0) {
    flags.push({ id: 'package', text: 'A package or delivery notice with a link is a common scam pattern.' });
  }
  for (const d of domains) {
    if (SHORTENERS.has(d)) {
      flags.push({ id: 'shortener:' + d, text: d + ' is a link shortener, so the real destination is hidden.' });
    }
    const tld = d.slice(d.lastIndexOf('.') + 1);
    if (RISKY_TLDS.has(tld)) {
      flags.push({ id: 'tld:' + d, text: d + ' ends in .' + tld + ', a suffix often used in scam links.' });
    }
    if (/xn--/.test(d)) {
      flags.push({ id: 'idn:' + d, text: d + ' uses encoded characters that can imitate a real site.' });
    }
  }

  return { domains, phones, pressure, flags, suspicious: flags.length > 0 };
}
