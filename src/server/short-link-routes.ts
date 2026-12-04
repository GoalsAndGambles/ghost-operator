// GET /r/<code>: the short link in owner alerts (Requirement 39.7 to 39.9).
//
// A live code answers 302 to the signed review link for the same call, signed fresh so it ends when the code does. An unknown code,
// an expired code and a code of the wrong shape all get the same page, so nothing says whether a code ever existed. The route is
// rate limited per client. The redirect target is relative, so it never depends on a Host header.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildReviewUrl, signReviewToken } from '../owner/links.js';
import { SHORT_LINK_PREFIX, resolveShortLink } from '../owner/short-links.js';
import type { OwnerStore } from './store.js';
import type { RateLimiter } from './rate-limit.js';
import { clientKey } from './http-util.js';
import { securityHeaders } from './security-headers.js';

export const SHORT_LINK_LIMIT_PER_MINUTE = 30;

export const EXPIRED_PAGE =
  '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="robots" content="noindex"><title>Link expired</title></head>' +
  '<body style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:48px auto;padding:0 16px;color:#1f2933;font-size:18px;line-height:26px;">' +
  '<h1 style="font-size:24px;">This link has expired.</h1><p>Open your owner desk from your bookmark.</p></body></html>';

export interface ShortLinkRouteDeps {
  readonly store: Pick<OwnerStore, 'get'>;
  readonly linkSecret: string;
  readonly now: () => number;
  readonly limiter: RateLimiter;
  readonly publicBaseUrl?: string;
}

function page(res: ServerResponse, status: number, html: string, publicBaseUrl: string | undefined): void {
  res.writeHead(status, {
    ...securityHeaders(publicBaseUrl),
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(html);
}

export function createShortLinkRoute(deps: ShortLinkRouteDeps) {
  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    if (req.method !== 'GET' || !path.startsWith(SHORT_LINK_PREFIX)) return false;
    const now = deps.now();
    if (!deps.limiter.take('short-link:' + clientKey(req), now)) {
      page(res, 429, '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Slow down</title></head><body><p>Too many requests. Try again in a minute.</p></body></html>', deps.publicBaseUrl);
      return true;
    }
    const hit = resolveShortLink(deps.store.get(), path.slice(SHORT_LINK_PREFIX.length), now);
    if (hit === undefined) {
      page(res, 404, EXPIRED_PAGE, deps.publicBaseUrl);
      return true;
    }
    try {
      // A token that ends exactly when the short code does.
      const token = signReviewToken(hit.callId, deps.linkSecret, now, hit.expiresAt - now);
      res.writeHead(302, {
        ...securityHeaders(deps.publicBaseUrl),
        location: buildReviewUrl('', token),
        'cache-control': 'no-store',
      });
      res.end();
    } catch {
      page(res, 404, EXPIRED_PAGE, deps.publicBaseUrl);
    }
    return true;
  };
}
