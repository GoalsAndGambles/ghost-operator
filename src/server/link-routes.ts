// The link guard routes (Requirement 29).
//
//   GET /check.html?t=<token>   the gate in front of the check page: a bad token is a plain error page, an approved
//                               site is a plain 303 to the original address, anything else is the check page
//   GET /api/link/check?t=      the plain check as JSON, for the page
//   GET /share?title&text&url   the Web Share Target receiver: makes a token that never skips the page
//
// Nothing here fetches, resolves or previews a link. No address is written to a log, an error page or a header
// other than the Location of a 303 for a verified, approved link. The Location is the address after `new URL`,
// so it holds no control character.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Brand } from '../engine/sms-flags.js';
import { LINK_TTL_MS, assessLink, extractUrls, signLinkToken, verifyLinkToken, type LinkAssessmentOk } from '../owner/link-check.js';
import { isApproved, recordLinkCheck } from '../owner/approved-sites.js';
import { getSettings } from '../owner/settings.js';
import { clientKey, keyMatches, sendJson } from './http-util.js';
import type { RateLimiter } from './rate-limit.js';
import { securityHeaders } from './security-headers.js';
import type { OwnerStore } from './store.js';

export interface LinkContext {
  readonly secret: string;
  readonly store: OwnerStore;
  readonly now: () => number;
  readonly badDomains?: ReadonlySet<string>;
  readonly brands?: readonly Brand[];
}

export interface LinkRouteOptions {
  readonly real: LinkContext;
  // The owner key. A request that carries it counts as a check the owner made (Requirement 29.16).
  readonly ownerKey?: string;
  // The demo sandbox for a session id, or undefined when there is none (too many visitors).
  readonly demo?: (sessionId: string) => LinkContext | undefined;
  readonly limiter: RateLimiter;
  // Sends the built check page. Returns false when it is not there.
  readonly serveCheckPage: (res: ServerResponse) => boolean;
}

const DEMO_ID = /^[a-f0-9]{32}$/;

const ERROR_WORDS: Readonly<Record<string, string>> = {
  expired: 'This link check has expired. Ask for the link again.',
  none: 'There is no link to check here.',
};
const NOT_VALID = 'This link check is not valid.';

function errorPage(res: ServerResponse, status: number, message: string): void {
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Ghost Operator: link check</title>' +
    '<style>body{margin:0;padding:24px;background:#f4f8ff;color:#14233f;font:20px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
    'main{max-width:36rem;margin:0 auto}h1{font-size:2rem}a{color:#fff;background:#1d4ed8;display:block;margin-top:24px;padding:18px;border:3px solid #1e3a8a;border-radius:16px;text-align:center;font-weight:bold;text-decoration:none}</style></head>' +
    '<body><main><h1>The ghost could not check this link</h1><p>' + message + '</p>' +
    '<p>We did not open anything.</p><a href="/">Go to Ghost Operator</a></main></body></html>';
  res.writeHead(status, { ...securityHeaders(), 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
}

type Resolved =
  | { readonly kind: 'error'; readonly reason: string }
  | { readonly kind: 'ok'; readonly ctx: LinkContext; readonly a: LinkAssessmentOk; readonly auto: boolean; readonly record: boolean; readonly approved: boolean };

function resolveContext(opts: LinkRouteOptions, params: URLSearchParams): LinkContext | undefined {
  const id = params.get('demo');
  if (id === null) return opts.real;
  if (!DEMO_ID.test(id) || opts.demo === undefined) return undefined;
  return opts.demo(id);
}

export function resolveLink(opts: LinkRouteOptions, params: URLSearchParams): Resolved {
  const ctx = resolveContext(opts, params);
  if (ctx === undefined) return { kind: 'error', reason: 'malformed' };
  const t = params.get('t') ?? '';
  const v = verifyLinkToken(t, ctx.secret, ctx.now());
  if (!v.ok) return { kind: 'error', reason: v.reason };
  const a = assessLink(v.url, { badDomains: ctx.badDomains, brands: ctx.brands });
  if (!a.ok) return { kind: 'error', reason: 'bad_url' };
  return { kind: 'ok', ctx, a, auto: v.auto, record: v.record, approved: a.canApprove && isApproved(ctx.store.get(), a.host) };
}

export function createLinkRoutes(opts: LinkRouteOptions) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (req.method !== 'GET') return false;
    if (path !== '/check.html' && path !== '/api/link/check' && path !== '/share') return false;
    const url = new URL(req.url ?? '/', 'http://localhost');
    const json = path === '/api/link/check';
    if (!opts.limiter.take('link:' + clientKey(req), opts.real.now())) {
      if (json) sendJson(res, 429, { ok: false, error: 'Too many requests. Wait a minute and try again.' });
      else errorPage(res, 429, 'Too many requests. Wait a minute and try again.');
      return true;
    }

    if (path === '/share') {
      const p = url.searchParams;
      const first = [p.get('url') ?? '', p.get('text') ?? '', p.get('title') ?? ''].flatMap((s) => extractUrls(s.slice(0, 4000), 1))[0];
      if (first === undefined) {
        errorPage(res, 400, 'No web link came with that share. Share a link that starts with http or https.');
        return true;
      }
      // auto is false: a link that came in through the public share route never skips the check page.
      // record is false: a check of it never writes to the owner's link report.
      const token = signLinkToken(first, opts.real.now() + LINK_TTL_MS, opts.real.secret, false, false);
      res.writeHead(303, { ...securityHeaders(), location: '/check.html?t=' + token, 'cache-control': 'no-store' });
      res.end();
      return true;
    }

    const r = resolveLink(opts, url.searchParams);
    if (r.kind === 'error') {
      const words = ERROR_WORDS[r.reason] ?? NOT_VALID;
      if (json) sendJson(res, 400, { ok: false, error: words });
      else errorPage(res, 400, words);
      return true;
    }

    if (json) {
      const { a } = r;
      // The domain, the verdict and the kinds of warning are kept for the monthly report. Never the address.
      // Only a check the owner made counts (Requirement 29.16): the request carries the owner key, or the token
      // was made for a link Ghost Operator itself showed or sent. A token from the public /share route never
      // writes, so a stranger cannot add records to the owner's report.
      const given = req.headers['x-owner-key'];
      const ownerMade = keyMatches(typeof given === 'string' ? given : undefined, opts.ownerKey);
      if (r.record || ownerMade) r.ctx.store.set(recordLinkCheck(r.ctx.store.get(), a, r.ctx.now()));
      sendJson(res, 200, {
        ok: true,
        demo: url.searchParams.has('demo'),
        check: {
          url: a.url,
          host: a.host,
          registrable: a.registrable,
          rest: a.rest,
          displayHost: a.displayHost,
          displayRegistrable: a.displayRegistrable,
          displayRest: a.displayRest,
          decoded: a.decoded,
          mixedScript: a.mixedScript,
          verdict: a.verdict,
          verdictWords: a.verdictWords,
          flags: a.flags,
          canApprove: a.canApprove,
          ...(a.whyNot !== undefined ? { whyNot: a.whyNot } : {}),
          approved: r.approved,
        },
      });
      return true;
    }

    if (r.auto && r.approved && getSettings(r.ctx.store.get()).linkAutoOpen) {
      res.writeHead(303, { ...securityHeaders(), location: r.a.url, 'cache-control': 'no-store' });
      res.end();
      return true;
    }
    res.setHeader('cache-control', 'no-store');
    if (!opts.serveCheckPage(res)) errorPage(res, 404, 'The check page is not built on this server.');
    return true;
  };
}
