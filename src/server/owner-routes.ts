// Owner API routes. Review routes are opened by a signed, expiring link token
// (Requirement 6.1, 6.2). Dashboard routes (task 6.3) are opened by the owner
// key. Telephony does not exist yet: a decision is recorded here and telephony
// will act on it.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildReviewCard } from '../owner/card.js';
import { summaryContextFor } from '../owner/summary.js';
import { isOwnerAction, type OwnerAction } from '../owner/calls.js';
import { verifyReviewToken } from '../owner/links.js';
import { decideCall } from '../owner/state.js';
import type { OwnerStore } from './store.js';
import type { RateLimiter } from './rate-limit.js';
import { bearerToken, clientKey, readJsonBody, sendJson } from './http-util.js';
import { applyGuardResponse, handleDashboard } from './owner-dashboard.js';
import type { LookupSet } from '../lookup/index.js';
import type { Brand } from '../engine/sms-flags.js';
import type { SmsReplyConfig } from '../owner/sms-reply.js';
import type { StallBank } from '../decoy/stall.js';
import type { VoiceStore } from './voice-store.js';
import type { TrustedService } from './trusted-routes.js';
import type { SafetyRow } from './abuse-limits.js';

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
  // The value of LIVE_GUARD, so the owner page can say whether the guard is available (task 21).
  readonly liveGuardEnv?: string;
  // The owner tapped "End the call" on a guard warning. True when Twilio was asked to end the live call.
  readonly endCall?: (callId: string) => Promise<boolean>;
  // The trusted contact (task 22). The demo desk passes one with no mail sender.
  readonly trusted?: TrustedService;
  // True in the judge demo desk.
  readonly demo?: boolean;
  // The Ghost Operator number, for the share line of a one-time code (Requirement 35.10).
  readonly ghostNumber?: string;
  // What this server can do, so the desk shows each switch honestly (Requirement 37.14).
  readonly alertChannels?: { readonly push: boolean; readonly email: boolean };
  // Why the owner text alert and the caller text check cannot run yet. Absent means their settings are met.
  readonly ownerSmsMissing?: string;
  readonly callerTextMissing?: string;
  // OWNER_NAME, for the greeting on the simple view.
  readonly ownerName?: string;
  // The caps and what has been used (Requirement 43.13). Absent in the demo desk.
  readonly safety?: () => readonly SafetyRow[];
}

// Returns true when the request was handled here.
export async function handleOwnerRoute(
  deps: OwnerDeps,
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
): Promise<boolean> {
  if (path === '/api/review/card' || path === '/api/review/decision' || path === '/api/review/guard') {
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
      sendJson(res, 200, { ok: true, card: buildReviewCard(call, deps.now(), summaryContextFor(deps.store.get(), call)) });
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
      sendJson(res, 200, { ok: true, card: buildReviewCard(result.call, deps.now(), summaryContextFor(result.state, result.call)) });
      return true;
    }
    if (path === '/api/review/guard' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, body.status, { ok: false, error: body.error });
        return true;
      }
      const r = await applyGuardResponse(deps, verified.callId, body.value['hitId'], body.value['kind']);
      sendJson(res, r.status, r.body);
      return true;
    }
    sendJson(res, 405, { ok: false, error: 'method not allowed' });
    return true;
  }

  if (path.startsWith('/api/owner/')) return handleDashboard(deps, req, res, path);
  return false;
}
