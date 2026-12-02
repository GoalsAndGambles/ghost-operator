// The link guard (Requirement 29): signed link tokens and the plain assessment of one link.
//
// Everything here is string work. A link is parsed with `new URL` (which never connects), the red
// flags come from analyzeLinks and reviewText, and the decoded name comes from domainToUnicode (a
// string function). Nothing is fetched, previewed, resolved or looked up, and a link is never
// written to a log. Server side only: it imports node:crypto and node:url.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { domainToUnicode } from 'node:url';
import { analyzeLinks, isPublicEnding, registrableDomain, reviewText, type ReviewOptions } from '../engine/sms-flags.js';
import { MIN_SECRET_LENGTH } from './links.js';

export const MAX_LINK_CHARS = 2000;
export const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_LINKS_PER_TEXT = 10;

// A different tag from the review link (ghost-review.v1.) and the guard token (ghost-guard.v1.), so one can
// never stand in for another.
const DOMAIN_TAG = 'ghost-link.v1.';
const TOKEN_PART = /^[A-Za-z0-9_-]+$/;

export type UrlShape =
  | { readonly ok: true; readonly url: URL }
  | { readonly ok: false; readonly reason: 'too_long' | 'scheme' | 'invalid' };

// http and https only, no control characters, at most MAX_LINK_CHARS. Never connects.
export function checkUrlShape(raw: string): UrlShape {
  const text = raw.trim();
  if (text.length > MAX_LINK_CHARS) return { ok: false, reason: 'too_long' };
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text);
  if (scheme !== null && !/^https?$/i.test(scheme[1] ?? '')) return { ok: false, reason: 'scheme' };
  if (!/^https?:\/\//i.test(text) || /[\u0000-\u0020\u007f]/.test(text)) return { ok: false, reason: 'invalid' };
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'scheme' };
    if (url.hostname === '') return { ok: false, reason: 'invalid' };
    return { ok: true, url };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

function sign(payload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(DOMAIN_TAG + payload).digest();
}

// `auto` says whether an approved site may skip the check page for this link. Links Ghost Operator makes itself
// carry true. Links made by the public share route carry false, so the share route is never an open redirect.
// `record` says whether a check of this link may be written to the owner's link report (Requirement 29.16). Only
// links Ghost Operator itself showed or sent the owner carry true. The share route signs false, so a stranger
// cannot add records to the owner's monthly report. It defaults to false so a new caller cannot record by accident.
export function signLinkToken(url: string, expiresAt: number, secret: string, auto: boolean, record = false): string {
  if (secret.length < MIN_SECRET_LENGTH) throw new Error('Link secret must be at least ' + MIN_SECRET_LENGTH + ' characters.');
  const shape = checkUrlShape(url);
  if (!shape.ok) throw new Error('That link cannot be guarded: ' + shape.reason + '.');
  if (!Number.isFinite(expiresAt)) throw new Error('Bad expiry.');
  const payload = Buffer.from(JSON.stringify({ u: shape.url.href, e: Math.floor(expiresAt), a: auto ? 1 : 0, r: record ? 1 : 0 })).toString('base64url');
  return payload + '.' + sign(payload, secret).toString('base64url');
}

export type VerifyLink =
  | { readonly ok: true; readonly url: string; readonly expiresAt: number; readonly auto: boolean; readonly record: boolean }
  | { readonly ok: false; readonly reason: 'malformed' | 'bad_signature' | 'expired' | 'bad_url' };

export function verifyLinkToken(token: string, secret: string, now: number): VerifyLink {
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, reason: 'malformed' };
  const [payload, sig] = parts as [string, string];
  if (!TOKEN_PART.test(payload) || !TOKEN_PART.test(sig) || token.length > 4 * MAX_LINK_CHARS) return { ok: false, reason: 'malformed' };
  const expected = sign(payload, secret);
  let given: Buffer;
  try {
    given = Buffer.from(sig, 'base64url');
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: 'bad_signature' };
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (typeof data !== 'object' || data === null) return { ok: false, reason: 'malformed' };
  const r = data as Record<string, unknown>;
  const u = r['u'];
  const e = r['e'];
  if (typeof u !== 'string' || typeof e !== 'number' || !Number.isFinite(e) || (r['a'] !== 0 && r['a'] !== 1)) return { ok: false, reason: 'malformed' };
  // `r` is absent on a token made before the field existed: that means not recorded.
  const rec = r['r'];
  if (rec !== undefined && rec !== 0 && rec !== 1) return { ok: false, reason: 'malformed' };
  if (now >= e) return { ok: false, reason: 'expired' };
  if (!checkUrlShape(u).ok) return { ok: false, reason: 'bad_url' };
  return { ok: true, url: u, expiresAt: e, auto: r['a'] === 1, record: rec === 1 };
}

// --- Assessment ---

export type LinkVerdict = 'safe' | 'unsure' | 'scam';

export const VERDICT_WORDS: Readonly<Record<LinkVerdict, string>> = {
  safe: 'Looks safe so far',
  unsure: 'Not sure',
  scam: 'Likely a scam',
};

export interface LinkAssessmentOk {
  readonly ok: true;
  readonly url: string;
  readonly host: string;
  readonly registrable: string;
  // The part of the host before the registrable domain, with its trailing dot ("login.accounts.").
  readonly rest: string;
  readonly displayHost: string;
  readonly displayRegistrable: string;
  readonly displayRest: string;
  readonly decoded: boolean;
  readonly mixedScript: boolean;
  readonly verdict: LinkVerdict;
  readonly verdictWords: string;
  readonly flags: readonly string[];
  readonly kinds: readonly string[];
  readonly canApprove: boolean;
  readonly whyNot?: string;
}
export type LinkAssessment = LinkAssessmentOk | { readonly ok: false; readonly reason: 'too_long' | 'scheme' | 'invalid' };

const SCRIPTS: readonly RegExp[] = [
  /\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u, /\p{Script=Armenian}/u, /\p{Script=Hebrew}/u,
  /\p{Script=Arabic}/u, /\p{Script=Han}/u, /\p{Script=Hiragana}/u, /\p{Script=Katakana}/u, /\p{Script=Hangul}/u,
];

// True when one name part holds letters from two alphabets, the classic way to imitate a real site.
export function mixesScripts(host: string): boolean {
  return host.split('.').some((label) => SCRIPTS.filter((re) => re.test(label)).length > 1);
}

// Sites where anyone can publish a page. Approving the domain would approve every page on it.
const SHARED_HOSTS: ReadonlySet<string> = new Set([
  'github.io', 'blogspot.com', 'herokuapp.com', 'onrender.com', 'netlify.app', 'vercel.app', 'web.app',
  'firebaseapp.com', 'pages.dev', 'workers.dev', 'weebly.com', 'wixsite.com', 'wordpress.com', 'glitch.me',
  'repl.co', 'ngrok.io', 'duckdns.org', 'sites.google.com', 'myshopify.com', 'azurewebsites.net',
]);

const SCAM_KINDS: ReadonlySet<string> = new Set(['lookalike', 'bad-domain', 'userinfo', 'mixed-script']);

const WHY_NOT: readonly (readonly [string, string])[] = [
  ['lookalike', 'This name imitates a real company. A name that copies a real site can never be approved.'],
  ['mixed-script', 'This name mixes alphabets to copy a real site. It can never be approved.'],
  ['bad-domain', 'This site is on the list of sites used in scams. It can never be approved.'],
  ['userinfo', 'The link has a name or password in front of the site, which can hide where it really goes. It can never be approved.'],
  ['shortener', 'A short link hides where it really goes, so it cannot be approved.'],
  ['ip', 'A raw number address is not a normal website name, so it cannot be approved.'],
  ['nodot', 'This is not a normal website name, so it cannot be approved.'],
  ['idn', 'This name uses encoded characters that can copy a real site, so it cannot be approved.'],
  ['tld', 'This ending is often used in scam links, so the site cannot be approved.'],
];

function kindOf(id: string): string {
  const i = id.indexOf(':');
  return i === -1 ? id : id.slice(0, i);
}

function splitHost(host: string): { registrable: string; rest: string } {
  const registrable = registrableDomain(host);
  return { registrable, rest: host.slice(0, host.length - registrable.length) };
}

export function assessLink(raw: string, options: ReviewOptions = {}): LinkAssessment {
  const shape = checkUrlShape(raw);
  if (!shape.ok) return shape;
  const u = shape.url;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const { registrable, rest } = splitHost(host);

  // The same readers the text and email checks use, on the link itself.
  const review = reviewText(u.href, options);
  const flags: { kind: string; text: string }[] = review.flags.map((f) => ({ kind: kindOf(f.id), text: f.text }));
  const has = (k: string): boolean => flags.some((f) => f.kind === k);
  // analyzeLinks skips names with no dot, so the cases it cannot see are added here.

  const displayHost = domainToUnicode(host) || host;
  const decoded = displayHost !== host;
  const mixedScript = mixesScripts(displayHost);
  if (mixedScript) flags.push({ kind: 'mixed-script', text: 'The name mixes alphabets (' + displayHost + '), which is used to imitate a real site.' });
  if ((u.username !== '' || u.password !== '') && !has('userinfo')) {
    flags.push({ kind: 'userinfo', text: 'The link has text before an @ sign, which can disguise the real site.' });
  }
  if (host.startsWith('[') && !has('ip')) flags.push({ kind: 'ip', text: 'The link goes to a raw number address, not a website name.' });
  if (!host.includes('.') && !host.startsWith('[')) flags.push({ kind: 'nodot', text: 'The link does not use a normal website name.' });

  const kinds = [...new Set(flags.map((f) => f.kind))];
  const verdict: LinkVerdict = kinds.some((k) => SCAM_KINDS.has(k)) ? 'scam' : flags.length > 0 ? 'unsure' : 'safe';
  let whyNot = WHY_NOT.find(([k]) => kinds.includes(k))?.[1];
  if (whyNot === undefined && SHARED_HOSTS.has(registrable)) {
    whyNot = 'Anyone can make a page on ' + registrable + ', so approving it would approve all of them.';
  }
  // A bare country or industry ending is many sites, not one (Requirement 29.18).
  if (whyNot === undefined && isPublicEnding(registrable)) {
    whyNot = registrable + ' is a whole ending shared by many sites, not one site, so it cannot be approved.';
  }
  if (whyNot === undefined && kinds.length > 0) whyNot = 'This link has warning signs, so it cannot be approved.';

  const shown = splitHost(displayHost);
  return {
    ok: true,
    url: u.href,
    host,
    registrable,
    rest,
    displayHost,
    displayRegistrable: shown.registrable,
    displayRest: shown.rest,
    decoded,
    mixedScript,
    verdict,
    verdictWords: VERDICT_WORDS[verdict],
    flags: flags.map((f) => f.text),
    kinds,
    canApprove: whyNot === undefined,
    ...(whyNot !== undefined ? { whyNot } : {}),
  };
}

// --- Links inside a text or an email ---

const BARE_HOST = /^(?:[a-z0-9-]+\.)+[a-z]{2,24}(?::\d+)?(?:[/?#].*)?$/i;

// The links in a text, as full http or https addresses. String work only. A bare name such as bit.ly/x gets https://.
export function extractUrls(text: string, max = MAX_LINKS_PER_TEXT): string[] {
  const out: string[] = [];
  for (const piece of text.split(/\s+/)) {
    let t = piece.replace(/^[<(\[{"']+/, '').replace(/[.,;:!?)>\]}"']+$/, '');
    if (t === '') continue;
    if (/^https?:\/\//i.test(t)) {
      // keep as it is
    } else if (/^www\./i.test(t) || (BARE_HOST.test(t) && !t.includes('@') && analyzeLinks(t).length > 0)) {
      t = 'https://' + t;
    } else {
      continue;
    }
    const shape = checkUrlShape(t);
    if (!shape.ok) continue;
    if (!out.includes(shape.url.href)) out.push(shape.url.href);
    if (out.length >= max) break;
  }
  return out;
}

export interface GuardedLink {
  // The site the link goes to, for the label. Never the whole address.
  readonly host: string;
  readonly token: string;
}

// Every link in a text, as a guarded link. The raw address is inside the signed token only.
export function guardedLinksIn(text: string, secret: string, now: number, auto = true): GuardedLink[] {
  const out: GuardedLink[] = [];
  for (const url of extractUrls(text)) {
    const a = assessLink(url);
    if (!a.ok) continue;
    out.push({ host: a.displayHost, token: signLinkToken(url, now + LINK_TTL_MS, secret, auto, true) });
  }
  return out;
}
