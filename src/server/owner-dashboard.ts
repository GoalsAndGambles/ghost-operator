// Dashboard routes (task 6.3). They need the owner key in the x-owner-key
// header. With no OWNER_KEY set the dashboard is off and says so.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildReviewCard } from '../owner/card.js';
import {
  addAccessCode,
  addToList,
  decisionLog,
  publicCode,
  removeCallback,
  removeFromList,
  revokeAccessCode,
} from '../owner/lists.js';
import type { OwnerState } from '../owner/state.js';
import { isReportKind, markReportFiled } from '../owner/reports.js';
import { buildReport, isReportWorthy } from '../report/draft.js';
import type { OwnerDeps } from './owner-routes.js';
import { lookupNumber } from '../lookup/index.js';
import { extractPhones } from '../engine/sms-flags.js';
import { MAX_LOOKUP_NUMBERS_IN_TEXT, listTexts, redactCode, reviewPasted } from '../owner/texts.js';
import type { TextLookup } from '../owner/texts.js';
import { NO_REPLIES, SMS_PENDING_NOTICE, repliesPending } from '../owner/sms-reply.js';
import type { SmsReplyConfig } from '../owner/sms-reply.js';
import { clientKey, keyMatches, readJsonBody, sendJson } from './http-util.js';

export const MAX_TEXTS_SHOWN = 50;

export function dashboardView(state: OwnerState, now: number, smsConfig: SmsReplyConfig = NO_REPLIES) {
  return {
    log: decisionLog(state),
    allow: state.allow,
    block: state.block,
    callbacks: state.callbacks,
    codes: state.codes.map((c) => publicCode(c, now)),
    texts: listTexts(state).slice(0, MAX_TEXTS_SHOWN),
    // Requirement 9.6: say so while any condition for text replies is not met.
    sms: {
      repliesPending: repliesPending(smsConfig),
      notice: repliesPending(smsConfig) ? SMS_PENDING_NOTICE : undefined,
    },
  };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export async function handleDashboard(
  deps: OwnerDeps,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
): Promise<boolean> {
  if (deps.ownerKey === undefined || deps.ownerKey.length === 0) {
    sendJson(res, 503, { ok: false, error: 'The owner dashboard is off. Set OWNER_KEY to turn it on.' });
    return true;
  }
  if (!deps.limiter.take('dash:' + clientKey(req), deps.now())) {
    sendJson(res, 429, { ok: false, error: 'too many requests' });
    return true;
  }
  const given = req.headers['x-owner-key'];
  if (!keyMatches(typeof given === 'string' ? given : undefined, deps.ownerKey)) {
    sendJson(res, 401, { ok: false, error: 'The owner key is not right.' });
    return true;
  }
  const now = deps.now();
  const state = deps.store.get();

  if (req.method === 'GET' && path === '/api/owner/state') {
    sendJson(res, 200, { ok: true, ...dashboardView(state, now, deps.smsConfig) });
    return true;
  }

  if (req.method === 'GET' && path === '/api/owner/card') {
    const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id') ?? '';
    const call = state.calls[id];
    if (call === undefined) {
      sendJson(res, 404, { ok: false, error: 'call not found' });
      return true;
    }
    sendJson(res, 200, { ok: true, card: buildReviewCard(call, now) });
    return true;
  }

  if (req.method === 'GET' && path === '/api/owner/report') {
    const q = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const call = state.calls[q.get('id') ?? ''];
    if (call === undefined) {
      sendJson(res, 404, { ok: false, error: 'call not found' });
      return true;
    }
    if (!isReportWorthy(call)) {
      sendJson(res, 404, { ok: false, error: 'There is nothing to report for this call.' });
      return true;
    }
    sendJson(res, 200, { ok: true, draft: buildReport(call, q.get('tz') ?? undefined), filed: state.reportsFiled[call.id] ?? {} });
    return true;
  }

  if (req.method !== 'POST') {    sendJson(res, 404, { ok: false, error: 'not found' });
    return true;
  }
  const body = await readJsonBody(req);
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.error });
    return true;
  }
  const b = body.value;

  const finish = (next: OwnerState): void => {
    deps.store.set(next);
    sendJson(res, 200, { ok: true, ...dashboardView(next, now, deps.smsConfig) });
  };
  const fail = (reason: string): void => sendJson(res, 400, { ok: false, error: reason });

  switch (path) {
    case '/api/owner/lists': {
      const list = b['list'];
      const op = b['op'];
      if ((list !== 'allow' && list !== 'block') || (op !== 'add' && op !== 'remove')) {
        fail('list must be allow or block and op must be add or remove');
        return true;
      }
      const r = op === 'add' ? addToList(state, list, str(b['number'])) : removeFromList(state, list, str(b['number']));
      if (!r.ok) fail('That is not a phone number I can use. Try +14045550100 or 10 digits.');
      else finish(r.state);
      return true;
    }
    case '/api/owner/codes': {
      const exp = b['expiresAt'];
      const r = addAccessCode(
        state,
        { name: str(b['name']), value: str(b['value']), expiresAt: typeof exp === 'number' ? exp : undefined },
        now,
      );
      if (!r.ok) {
        const msg: Record<string, string> = {
          invalid_name: 'Give the code a name of 1 to 40 characters.',
          invalid_value: 'A code is 4 to 12 letters or digits.',
          invalid_expiry: 'The expiry must be in the future.',
          duplicate: 'Another live code already uses that value.',
        };
        fail(msg[r.reason] ?? 'Could not add the code.');
      } else finish(r.state);
      return true;
    }
    case '/api/owner/codes/revoke': {
      const r = revokeAccessCode(state, str(b['id']), now);
      if (!r.ok) sendJson(res, 404, { ok: false, error: 'code not found' });
      else finish(r.state);
      return true;
    }
    // Paste-in review (Requirement 9.3): the same review as a received text. The
    // pasted text is read as a string and is not stored.
    case '/api/owner/text/review': {
      const text = str(b['text']);
      if (text.trim() === '') {
        fail('Paste the text message to review.');
        return true;
      }
      const numbers: { number: string; lookup: TextLookup }[] = [];
      for (const n of extractPhones(redactCode(text).text).slice(0, MAX_LOOKUP_NUMBERS_IN_TEXT)) {
        const r = await lookupNumber(deps.lookups ?? {}, n, now, { allow: deps.allowLookup });
        numbers.push({ number: n, lookup: { facts: r.facts, missing: r.missing } });
      }
      sendJson(res, 200, { ok: true, result: reviewPasted(text, numbers, { badDomains: deps.badDomains, brands: deps.brands }) });
      return true;
    }
    case '/api/owner/callbacks/remove':
      finish(removeCallback(state, str(b['id'])));
      return true;
    case '/api/owner/report/filed': {
      const kind = b['kind'];
      if (!isReportKind(kind)) {
        fail('kind must be ftc or dnc');
        return true;
      }
      const r = markReportFiled(state, str(b['id']), kind, now);
      if (!r.ok) sendJson(res, r.reason === 'not_found' ? 404 : 400, { ok: false, error: 'That report cannot be marked.' });
      else finish(r.state);
      return true;
    }
    default:      sendJson(res, 404, { ok: false, error: 'not found' });
      return true;
  }
}
