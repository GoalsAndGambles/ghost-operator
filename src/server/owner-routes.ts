// Owner API routes. Review routes are opened by a signed, expiring link token
// (Requirement 6.1, 6.2). Dashboard routes (task 6.3) are opened by the owner
// key. Telephony does not exist yet: a decision is recorded here and telephony
// will act on it.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildReviewCard } from '../owner/card.js';
import { isOwnerAction, type OwnerAction } from '../owner/calls.js';
import { verifyReviewToken } from '../owner/links.js';
import { decideCall } from '../owner/state.js';
import type { OwnerStore } from './store.js';
import type { RateLimiter } from './rate-limit.js';
import { bearerToken, clientKey, readJsonBody, sendJson } from './http-util.js';
import { handleDashboard } from './owner-dashboard.js';
import type { LookupSet } from '../lookup/index.js';
import type { Brand } from '../engine/sms-flags.js';
import type { SmsReplyConfig } from '../owner/sms-reply.js';
import type { StallBank } from '../decoy/stall.js';
import type { VoiceStore } from './voice-store.js';

export interface OwnerDeps {
  readonly store: OwnerStore;
  readonly linkSecret: string;
  // The owner key opens the dashboard. Unset means the dashboard is switched off.
  readonly ownerKey?: string;
  readonly now: () => number;
  // Review links. The owner dashboard has its own limiter, so a flood on one cannot lock out the other.
  readonly limiter: RateLimiter;
  readonly dashLimiter?: RateLimiter;
  // Text screening (task 8). All optional: the defaults mean no lookups, no bad domain list and replies off.
  readonly lookups?: LookupSet;
  readonly allowLookup?: () => boolean;
  readonly smsConfig?: SmsReplyConfig;
  readonly badDomains?: ReadonlySet<string>;
  // The VAPID public key (not a secret). Set when push alerts are on (task 6.5).
  readonly vapidPublicKey?: string;
  readonly brands?: readonly Brand[];
  // Your voice (task 13): the consent and clip store, the stall bank that names the clips, and MIMIC_MODE.
  readonly voice?: VoiceStore;
  readonly stallBank?: StallBank;
  readonly mimicOn?: boolean;
  // Called after the owner's decision is saved, so the live call can act on it (task 5.4).
  // It is not awaited: the owner's page answers at once.
  readonly onDecision?: (callId: string, action: OwnerAction) => Promise<void>;
}

// Returns true when the request was handled here.
export async function handleOwnerRoute(
  deps: OwnerDeps,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
): Promise<boolean> {
  if (path === '/api/review/card' || path === '/api/review/decision') {
    if (!deps.limiter.take('review:' + clientKey(req), deps.now())) {
      sendJson(res, 429, { ok: false, error: 'too many requests' });
      return true;
    }
    const token = bearerToken(req);
    const verified = token === undefined
      ? ({ ok: false, reason: 'malformed' } as const)
      : verifyReviewToken(token, deps.linkSecret, deps.now());
    if (!verified.ok) {
      sendJson(res, 401, {
        ok: false,
        error: verified.reason === 'expired' ? 'This review link has expired.' : 'This review link is not valid.',
        reason: verified.reason,
      });
      return true;
    }
    const call = deps.store.get().calls[verified.callId];
    if (call === undefined) {
      sendJson(res, 404, { ok: false, error: 'call not found' });
      return true;
    }

    if (path === '/api/review/card' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, card: buildReviewCard(call, deps.now()) });
      return true;
    }

    if (path === '/api/review/decision' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, body.status, { ok: false, error: body.error });
        return true;
      }
      const action = body.value['action'];
      if (!isOwnerAction(action)) {
        sendJson(res, 400, { ok: false, error: 'action must be connect, voicemail, callback or block' });
        return true;
      }
      const result = decideCall(deps.store.get(), verified.callId, action, deps.now(), 'owner');
      if (!result.ok) {
        sendJson(res, 409, { ok: false, error: 'This call already has a decision.' });
        return true;
      }
      deps.store.set(result.state);
      if (deps.onDecision !== undefined) {
        void deps.onDecision(verified.callId, action).catch(() => undefined);
      }
      sendJson(res, 200, { ok: true, card: buildReviewCard(result.call, deps.now()) });
      return true;
    }
    sendJson(res, 405, { ok: false, error: 'method not allowed' });
    return true;
  }

  if (path.startsWith('/api/owner/')) return handleDashboard(deps, req, res, path);
  return false;
}
