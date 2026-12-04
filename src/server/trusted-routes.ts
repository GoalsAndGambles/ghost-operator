// Trusted contact on the server (Requirement 23): the service that sends the confirmation and the
// alerts, and the public confirm and stop pages.
//
//   GET  /trusted/confirm?t=...   a page with a Confirm button. GET changes nothing, so a mail scanner
//                                 that opens links cannot confirm by itself.
//   POST /trusted/confirm         confirms (form field t)
//   GET  /trusted/stop?t=...      a page with a Stop button
//   POST /trusted/stop            removes the contact
//
// Links are HMAC signed and expire (src/owner/trusted.ts). Every route is rate limited and the form
// body is capped. A failing email is recorded and never thrown into the call path.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CallRecord, GuardHit } from '../owner/calls.js';
import {
  addTrusted,
  buildConfirmEmail,
  buildTrustedAlert,
  canAlert,
  confirmTrusted,
  markConfirmSent,
  recordAlert,
  removeTrusted,
  signTrustedToken,
  stopTrusted,
  type TrustedContact,
  type TrustedResult,
} from '../owner/trusted.js';
import type { OwnerState } from '../owner/state.js';
import type { MailSender } from './alert-providers.js';
import { clientKey, readFormBody, sendJson } from './http-util.js';
import type { RateLimiter } from './rate-limit.js';
import { securityHeaders } from './security-headers.js';
import type { OwnerStore } from './store.js';

export interface TrustedView {
  readonly name: string;
  readonly email: string;
  readonly status: 'pending' | 'confirmed';
  readonly addedAt: number;
  readonly confirmedAt?: number;
  readonly confirmSendError?: TrustedContact['confirmSendError'];
  readonly emailReady: boolean;
  readonly demo?: boolean;
}

// What the owner page shows. With no contact, only whether email is set up.
export function trustedView(state: OwnerState, emailReady: boolean, demo = false): TrustedView | { readonly emailReady: boolean; readonly demo?: boolean } {
  const t = state.trusted;
  const extra = demo ? { demo: true } : {};
  if (t === undefined) return { emailReady, ...extra };
  return {
    name: t.name,
    email: t.email,
    status: t.status,
    addedAt: t.addedAt,
    ...(t.confirmedAt !== undefined ? { confirmedAt: t.confirmedAt } : {}),
    ...(t.confirmSendError !== undefined ? { confirmSendError: t.confirmSendError } : {}),
    emailReady,
    ...extra,
  };
}

export interface TrustedService {
  readonly emailReady: boolean;
  add(name: string, email: string): Promise<TrustedResult>;
  remove(): void;
  confirm(token: unknown): TrustedResult;
  stop(token: unknown): TrustedResult;
  notifyGuard(call: CallRecord, hit: GuardHit): Promise<void>;
  notifyBlock(call: CallRecord): Promise<void>;
}

export function createTrustedService(opts: {
  readonly store: OwnerStore;
  readonly mail?: MailSender;
  readonly linkSecret: string;
  readonly publicBaseUrl?: string;
  readonly now: () => number;
}): TrustedService {
  const base = (opts.publicBaseUrl ?? '').replace(/\/+$/, '');
  const emailReady = opts.mail !== undefined && base !== '';
  const link = (kind: 'confirm' | 'stop', id: string): string => base + '/trusted/' + kind + '?t=' + signTrustedToken(kind, id, opts.linkSecret, opts.now());

  async function notify(build: (stopUrl: string) => { subject: string; text: string }): Promise<void> {
    const now = opts.now();
    const state = opts.store.get();
    const t = state.trusted;
    if (!emailReady || opts.mail === undefined || t === undefined || !canAlert(state, now)) return;
    opts.store.set(recordAlert(state, now));
    try {
      await opts.mail.send(t.email, build(link('stop', t.id)));
    } catch {
      // A failed alert never touches the call. The owner page still has the warning.
    }
  }

  return {
    emailReady,
    async add(name, email) {
      const now = opts.now();
      const r = addTrusted(opts.store.get(), { name, email }, now);
      if (!r.ok) return r;
      opts.store.set(r.state);
      const t = r.state.trusted;
      if (!emailReady || opts.mail === undefined || t === undefined) {
        opts.store.set(markConfirmSent(opts.store.get(), now, 'email_not_configured'));
        return { ok: true, state: opts.store.get() };
      }
      try {
        await opts.mail.send(t.email, buildConfirmEmail({ contactName: t.name, confirmUrl: link('confirm', t.id) }));
        opts.store.set(markConfirmSent(opts.store.get(), now));
      } catch {
        opts.store.set(markConfirmSent(opts.store.get(), now, 'send_failed'));
      }
      return { ok: true, state: opts.store.get() };
    },
    remove() {
      opts.store.set(removeTrusted(opts.store.get()));
    },
    confirm(token) {
      const r = confirmTrusted(opts.store.get(), token, opts.linkSecret, opts.now());
      if (r.ok) opts.store.set(r.state);
      return r;
    },
    stop(token) {
      const r = stopTrusted(opts.store.get(), token, opts.linkSecret, opts.now());
      if (r.ok) opts.store.set(r.state);
      return r;
    },
    notifyGuard(call, hit) {
      return notify((stopUrl) => buildTrustedAlert({ kind: 'guard', category: hit.category, number: call.signals.from, at: hit.at, stopUrl }));
    },
    notifyBlock(call) {
      // Only a block of a high-risk caller. The owner blocking an ordinary caller is not news for the contact.
      if (call.decided?.action !== 'block' || call.recommendation.risk !== 'high') return Promise.resolve();
      return notify((stopUrl) => buildTrustedAlert({ kind: 'blocked', category: '', number: call.signals.from, at: call.decided?.at ?? opts.now(), stopUrl }));
    },
  };
}

// --- Public pages ---

function page(res: ServerResponse, status: number, title: string, body: string): void {
  res.writeHead(status, { ...securityHeaders(), 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + title + '</title></head><body style="font-family: system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; font-size: 20px; line-height: 1.5; max-width: 34em; margin: 2em auto; padding: 0 1em; background: #f4f8ff; color: #14233f">' +
      '<h1 style="color: #14233f">' + title + '</h1>' + body + '</body></html>',
  );
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const BUTTON = 'style="min-height: 56px; padding: 12px 24px; font: inherit; background: #1d4ed8; color: #ffffff; border: 3px solid #1e3a8a; border-radius: 14px; font-weight: bold"';
const NOT_VALID = '<p>This link is not valid or has expired. Nothing was changed.</p>';

export function createTrustedRoutes(service: TrustedService, limiter: RateLimiter, now: () => number) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== '/trusted/confirm' && path !== '/trusted/stop') return false;
    if (!limiter.take('trusted:' + clientKey(req), now())) {
      sendJson(res, 429, { ok: false, error: 'too many requests' });
      return true;
    }
    const kind = path === '/trusted/confirm' ? 'confirm' : 'stop';
    if (req.method === 'GET') {
      const t = new URL(req.url ?? '/', 'http://localhost').searchParams.get('t') ?? '';
      const safe = /^[A-Za-z0-9._-]{1,400}$/.test(t) ? t : '';
      page(
        res,
        200,
        kind === 'confirm' ? 'Confirm you are a trusted contact' : 'Stop trusted contact emails',
        (kind === 'confirm'
          ? '<p>If you confirm, you will get a short email when a call shows signs of a scam or a high-risk caller is blocked. It never includes what was said.</p>'
          : '<p>This stops every email to you and removes you as the trusted contact.</p>') +
          '<form method="post" action="/trusted/' + kind + '"><input type="hidden" name="t" value="' + esc(safe) + '">' +
          '<button type="submit" ' + BUTTON + '>' + (kind === 'confirm' ? 'Confirm' : 'Stop the emails') + '</button></form>',
      );
      return true;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return true;
    }
    const form = await readFormBody(req);
    if (!form.ok) {
      sendJson(res, form.status, { ok: false, error: form.error });
      return true;
    }
    const r = kind === 'confirm' ? service.confirm(form.fields['t']) : service.stop(form.fields['t']);
    if (!r.ok) page(res, 400, 'Link not valid', NOT_VALID);
    else page(res, 200, kind === 'confirm' ? 'Thank you' : 'Stopped', kind === 'confirm' ? '<p>You are now a trusted contact. You can stop at any time from the link in each email.</p>' : '<p>You will get no more emails.</p>');
    return true;
  };
}
