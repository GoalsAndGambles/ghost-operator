// Plain-text red flags for a text message (Requirement 9.2, 9.3 and grounding
// rule 7). The text is only ever read as a string. Links are reduced to their
// domain by pattern matching; nothing is fetched, opened, previewed or
// unfurled, and this module imports no network code.
//
// Task 8.1 grew this into the full text review: link parsing (the parser reads
// text and never connects anywhere), lookalike and known-bad domain flags, and
// STOP keyword detection. The judge simulator, the SMS webhook and the owner's
// paste-in review all use it.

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

export interface LinkInfo {
  readonly host: string;
  // The link had text before an @ sign, which can hide the real site.
  readonly userinfo: boolean;
  // The host is a raw IPv4 address.
  readonly ip: boolean;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const SCHEME_URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const FILE_EXTENSIONS: ReadonlySet<string> = new Set(['txt', 'pdf', 'jpg', 'jpeg', 'png', 'gif', 'doc', 'docx', 'zip', 'html', 'htm', 'js', 'css']);

// Read the hosts out of a text. This is string parsing only: URL objects are
// built to split a host from its path, and nothing is ever requested.
export function analyzeLinks(text: string): LinkInfo[] {
  const out: { at: number; info: LinkInfo }[] = [];
  const seen = new Set<string>();
  const push = (at: number, info: LinkInfo): void => {
    const key = info.host + (info.userinfo ? '|u' : '');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ at, info });
  };

  // Links with a scheme first, on the original text, so https://a.com@b.top is read as a link.
  for (const m of text.matchAll(SCHEME_URL_RE)) {
    const raw = m[0].replace(/[.,;:!?)]+$/, '');
    const withScheme = /^https?:\/\//i.test(raw) ? raw : 'http://' + raw;
    try {
      const u = new URL(withScheme);
      const host = u.hostname.toLowerCase().replace(/^www\./, '');
      if (host === '' || !host.includes('.')) continue;
      push(m.index ?? 0, { host, userinfo: u.username !== '' || u.password !== '', ip: /^\d{1,3}(\.\d{1,3}){3}$/.test(host) });
    } catch {
      // Not a parsable link; the bare-domain pass below may still see it.
    }
  }
  // Remove the URLs already handled so their hosts are not read twice, then blank
  // out email addresses (not links), keeping positions.
  const rest = text.replace(SCHEME_URL_RE, (s) => ' '.repeat(s.length)).replace(EMAIL_RE, (m) => ' '.repeat(m.length));

  for (const m of rest.matchAll(HOST_RE)) {
    const host = m[1];
    if (host === undefined) continue;
    const lower = host.toLowerCase();
    // Skip things like "e.g" or file names with no real suffix.
    if (/^\d+(\.\d+)+$/.test(lower)) continue;
    if (FILE_EXTENSIONS.has(lower.slice(lower.lastIndexOf('.') + 1))) continue;
    push(m.index ?? 0, { host: lower, userinfo: false, ip: false });
  }
  return out.sort((x, y) => x.at - y.at).map((x) => x.info);
}

export function extractDomains(text: string): string[] {
  return analyzeLinks(text).map((l) => l.host);
}
export function extractPhones(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(PHONE_RE)) {
    found.add('+1' + m[1] + m[2] + m[3]);
  }
  return [...found];
}

// --- Domain checks (read from lists; nothing is visited) ---

export interface Brand {
  readonly name: string;
  // The brand's own registrable domains.
  readonly domains: readonly string[];
}

// A small starter list of official domains. A domain that names a brand but is
// not one of its own is a classic lookalike. The owner or the Scam Watch app
// can supply a longer list.
export const DEFAULT_BRANDS: readonly Brand[] = [
  { name: 'usps', domains: ['usps.com'] },
  { name: 'ups', domains: ['ups.com'] },
  { name: 'fedex', domains: ['fedex.com'] },
  { name: 'dhl', domains: ['dhl.com'] },
  { name: 'irs', domains: ['irs.gov'] },
  { name: 'amazon', domains: ['amazon.com'] },
  { name: 'paypal', domains: ['paypal.com'] },
  { name: 'apple', domains: ['apple.com'] },
  { name: 'microsoft', domains: ['microsoft.com'] },
  { name: 'netflix', domains: ['netflix.com'] },
  { name: 'chase', domains: ['chase.com'] },
  { name: 'wellsfargo', domains: ['wellsfargo.com'] },
  { name: 'bankofamerica', domains: ['bankofamerica.com'] },
];

export interface ReviewOptions {
  // Domains known to be used in scams (a plain list; matching is by text).
  readonly badDomains?: ReadonlySet<string>;
  readonly brands?: readonly Brand[];
}

// A small fixed list of two-part country endings (Requirement 29.17), not the full public suffix list. Without a
// name in front of one of these, a host such as shop.example.co.za would read as co.za, and approving one link
// would approve every .co.za site.
const TWO_PART_SUFFIXES: ReadonlySet<string> = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'co.nz', 'org.nz', 'net.nz',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp',
  'com.br', 'net.br', 'org.br', 'gov.br',
  'co.in', 'net.in', 'org.in',
  'co.za', 'org.za', 'net.za', 'gov.za', 'ac.za',
  'com.mx', 'com.ar', 'com.co', 'com.cn', 'com.tw', 'com.hk', 'com.sg', 'com.my', 'com.ph', 'com.pk',
  'com.tr', 'com.sa', 'com.eg', 'com.ng', 'com.ua', 'com.vn',
  'co.kr', 'or.kr', 'co.il', 'co.id', 'co.th', 'co.ke',
]);

// True for a name that is itself an ending, not a site a person registered: a bare ending such as co.za or com.au.
export function isPublicEnding(domain: string): boolean {
  const d = domain.toLowerCase();
  return !d.includes('.') || TWO_PART_SUFFIXES.has(d);
}

// The domain a person could register: the last two labels, or three under a
// known two-part suffix. A small approximation, not the full public suffix list.
export function registrableDomain(host: string): string {
  const labels = host.split('.');
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join('.');
  return TWO_PART_SUFFIXES.has(lastTwo) ? labels.slice(-3).join('.') : lastTwo;
}

// Twilio's standard opt-out words. A text that is only one of these is a STOP
// (Requirement 9.7). Whole message, case and punctuation ignored.
const STOP_WORDS: ReadonlySet<string> = new Set(['stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit']);

export function isStopKeyword(text: string): boolean {
  return STOP_WORDS.has(text.trim().toLowerCase().replace(/[^a-z]/g, ''));
}

export function reviewText(text: string, options: ReviewOptions = {}): SmsReview {
  const links = analyzeLinks(text);
  const domains = links.map((l) => l.host);
  const phones = extractPhones(text);
  const pressure = detectPressure(text);
  const flags: SmsFlag[] = [];
  const brands = options.brands ?? DEFAULT_BRANDS;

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
  for (const l of links) {
    const d = l.host;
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
    if (l.userinfo) {
      flags.push({ id: 'userinfo:' + d, text: 'The link has text before an @ sign, which can disguise the real site (' + d + ').' });
    }
    if (l.ip) {
      flags.push({ id: 'ip:' + d, text: 'The link goes to a raw number address (' + d + '), not a website name.' });
    }
    if (options.badDomains !== undefined && (options.badDomains.has(d) || options.badDomains.has(registrableDomain(d)))) {
      flags.push({ id: 'bad-domain:' + d, text: d + ' is on the list of domains known to be used in scams.' });
    }
    const reg = registrableDomain(d);
    for (const b of brands) {
      // Whole labels only (split at dots and hyphens), so purchase.com is not chase.
      if (d.split(/[.-]/).includes(b.name) && !b.domains.includes(reg)) {
        flags.push({ id: 'lookalike:' + d + ':' + b.name, text: d + ' mentions ' + b.name + ' but is not ' + b.domains.join(' or ') + '.' });
        break;
      }
    }
  }

  return { domains, phones, pressure, flags, suspicious: flags.length > 0 };
}
