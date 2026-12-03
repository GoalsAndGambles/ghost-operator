// Judge demo desk routes: the owner dashboard with fictional data.
//
//   /api/demo/owner/...     the same dashboard handler the real desk uses, on a per-visitor sandbox
//   /api/demo/owner/voice   the phrase list; every write answers "Recording is off in the demo."
//   /api/demo/exchange/...  read-only simulated scam network data
//
// How it stays apart from the real desk:
//   - It is given no owner store, no lookups, no Twilio client, no SMS sender, no alerter and no
//     voice store. It cannot reach them.
//   - Each visitor (a random id the page keeps in sessionStorage) gets an in-memory sandbox seeded
//     with fictional data. Sandboxes are capped in number, size and request rate, and expire.
//   - It never reads or checks OWNER_KEY. The dashboard handler is given a random key made at
//     start-up that only this module knows, so the real key can neither open nor be learned here.

import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildReviewCard } from '../owner/card.js';
import { summaryContextFor } from '../owner/summary.js';
import type { OwnerState } from '../owner/state.js';
import { NO_REPLIES } from '../owner/sms-reply.js';
import { buildReport, isReportWorthy } from '../report/draft.js';
import type { StallBank } from '../decoy/stall.js';
import { dashboardView, handleDashboard } from './owner-dashboard.js';
import type { OwnerDeps } from './owner-routes.js';
import type { OwnerStore } from './store.js';
import { createRateLimiter } from './rate-limit.js';
import { clientKey, sendJson } from './http-util.js';
import { createExchange, createExchangeStore, seedSimulated, type Exchange } from './exchange.js';
import { createMemoryVoiceStore } from './voice-store.js';
import { voiceStatus } from './owner-voice.js';
import { seedDemoState } from './demo-seed.js';
import { DEMO_LINK_SECRET } from './demo-links.js';
import type { LinkContext } from './link-routes.js';
import { createTrustedService, type TrustedService } from './trusted-routes.js';
import { confirmTrusted, signTrustedToken } from '../owner/trusted.js';
import { ownerSmsGap } from '../owner/owner-sms.js';
import { callerTextGap } from '../owner/caller-text-check.js';

// The demo has no text sender, so the two text switches read as a real server with every setting met and no sender built
// would show them: off, unavailable, with the same reason line. The wording comes from the real gap helpers.
const DEMO_SMS_NUMBER = '+14045550100';
const DEMO_OWNER_SMS_MISSING = ownerSmsGap(
  { enabled: true, fromRaw: DEMO_SMS_NUMBER, from: DEMO_SMS_NUMBER, ownerNumber: '+14045550101', carrierApproved: true, otherNumbers: [] },
  false,
);
const DEMO_CALLER_TEXT_MISSING = callerTextGap(
  { enabled: true, fromRaw: DEMO_SMS_NUMBER, from: DEMO_SMS_NUMBER, carrierApproved: true, otherNumbers: [] },
  false,
);

export interface DemoDeskLimits {
  // Visitors in the sandbox at once. A new visitor beyond this gets 503 until one expires.
  readonly maxSessions?: number;
  // A sandbox is dropped after this long without a request.
  readonly ttlMs?: number;
  // Allow plus block entries, and access codes, one visitor can hold.
  readonly maxListEntries?: number;
  readonly maxCodes?: number;
  // Requests per minute per client address.
  readonly requestsPerMinute?: number;
}

export const DEMO_DEFAULTS = {
  maxSessions: 200,
  ttlMs: 30 * 60_000,
  maxListEntries: 60,
  maxCodes: 12,
  requestsPerMinute: 120,
} as const;

export const RECORDING_OFF = 'Recording is off in the demo.';
const SESSION_HEADER = 'x-demo-session';
const SESSION_ID = /^[a-f0-9]{32}$/;
const EXCHANGE_MAX_AGE_MS = 12 * 60 * 60_000;

class DemoLimitError extends Error {}

interface Sandbox {
  state: OwnerState;
  lastUsed: number;
  readonly store: OwnerStore;
  trusted?: TrustedService;
}

export interface DemoDeskOptions {
  readonly now: () => number;
  readonly stallBank?: StallBank;
  readonly limits?: DemoDeskLimits;
}

// The dashboard routes a visitor can reach. Decisions on live calls, push alerts and anything
// else on the real API are not here.
const POST_ROUTES: ReadonlySet<string> = new Set([
  '/owner/lists',
  '/owner/codes',
  '/owner/codes/revoke',
  // A one-time code works in the sandbox. It is made and kept in this visitor's memory only (Requirement 35.10).
  '/owner/codes/temporary',
  '/owner/callbacks/remove',
  '/owner/report/filed',
  '/owner/text/review',
  // The live call guard setting works in the sandbox. No real call is ever listened to here.
  '/owner/settings',
  // The trusted contact setting works in the sandbox. The sandbox service has no mail sender, so no email is ever sent.
  '/owner/trusted',
  '/owner/trusted/remove',
  // The family phrase works in the sandbox. It is kept in memory for this visitor only.
  '/owner/family-phrase',
  '/owner/family-phrase/remove',
  // The link guard works in the sandbox only: approved sites live in this visitor's memory (Requirement 29.9).
  '/owner/link/approve',
  '/owner/link/remove',
  '/owner/link/guard',
  // Check an email works in the sandbox. The pasted text is read as text and not kept (Requirement 31).
  '/owner/email/review',
]);

export function createDemoRoutes(options: DemoDeskOptions) {
  const limits = { ...DEMO_DEFAULTS, ...options.limits };
  const limiter = createRateLimiter(limits.requestsPerMinute, 60_000);
  const sandboxes = new Map<string, Sandbox>();
  // Known only to this module, so the dashboard handler's key check passes for demo requests alone.
  const demoKey = randomBytes(24).toString('hex');
  const linkSecret = DEMO_LINK_SECRET;
  const voice = createMemoryVoiceStore();

  let exchange: Exchange | undefined;
  let exchangeMadeAt = 0;
  function demoExchange(): Exchange {
    const t = options.now();
    if (exchange === undefined || t - exchangeMadeAt > EXCHANGE_MAX_AGE_MS) {
      const store = createExchangeStore();
      seedSimulated(store, t);
      // No install keys and no publish key: nothing can be written.
      exchange = createExchange({ store, now: options.now, ownerKey: demoKey, readLimiter: createRateLimiter(120, 60_000) });
      exchangeMadeAt = t;
    }
    return exchange;
  }

  function sandboxFor(id: string, t: number): Sandbox | undefined {
    for (const [k, v] of sandboxes) if (t - v.lastUsed >= limits.ttlMs) sandboxes.delete(k);
    const found = sandboxes.get(id);
    if (found !== undefined) {
      found.lastUsed = t;
      return found;
    }
    if (sandboxes.size >= limits.maxSessions) return undefined;
    const box: Sandbox = {
      state: seedDemoState(t),
      lastUsed: t,
      store: {
        get: () => box.state,
        set: (next) => {
          if (next.allow.length + next.block.length > limits.maxListEntries) throw new DemoLimitError('lists');
          if (next.codes.length > limits.maxCodes) throw new DemoLimitError('codes');
          box.state = next;
        },
      },
    };
    sandboxes.set(id, box);
    return box;
  }

  function depsFor(box: Sandbox): OwnerDeps {
    return {
      store: box.store,
      linkSecret,
      ownerKey: demoKey,
      now: options.now,
      // The route-level limiter above already counts every demo request.
      limiter: { take: () => true },
      dashLimiter: { take: () => true },
      // No lookups, no paid service: a pasted text is read as text only.
      lookups: undefined,
      allowLookup: () => false,
      smsConfig: NO_REPLIES,
      // No voice store: the voice routes are answered here, never by the real handler.
      voice: undefined,
      stallBank: options.stallBank,
      mimicOn: false,
      // The sandbox shows the setting as available. Nothing here can start a transcription.
      liveGuardEnv: 'true',
      // No mail sender and no public address: this service can never send an email.
      trusted: (box.trusted ??= createTrustedService({ store: box.store, linkSecret, now: options.now })),
      demo: true,
      // The sandbox lets every switch work except the two text switches, which read as unavailable (Requirement 38).
      // Nothing in it can send or listen (Requirement 37.14).
      alertChannels: { push: true, email: true },
      ownerSmsMissing: DEMO_OWNER_SMS_MISSING,
      callerTextMissing: DEMO_CALLER_TEXT_MISSING,
      ownerName: 'Alex (demo)',
    };
  }

  // The demo calls are stored as ordinary calls so the real log code runs. Anything shown as a
  // card or a report draft is labeled simulated, so nobody files a made-up report.
  function simulated<T extends { simulated: boolean }>(c: T): T {
    return { ...c, simulated: true };
  }

  const handler = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (!path.startsWith('/api/demo/')) return false;
    if (!limiter.take('demo:' + clientKey(req), options.now())) {
      sendJson(res, 429, { ok: false, error: 'Too many requests. Wait a minute and try again.' });
      return true;
    }
    const given = req.headers[SESSION_HEADER];
    const id = typeof given === 'string' ? given : '';
    if (!SESSION_ID.test(id)) {
      sendJson(res, 400, { ok: false, error: 'Missing or malformed demo session.' });
      return true;
    }
    const sub = path.slice('/api/demo'.length);
    const t = options.now();

    if (sub.startsWith('/exchange/')) {
      // Read-only: hotspots, recent numbers, the watch list and evidence packs for simulated numbers.
      if (req.method !== 'GET') {
        sendJson(res, 404, { ok: false, error: 'not found' });
        return true;
      }
      req.headers['x-owner-key'] = demoKey;
      if (!(await demoExchange().handle(req, res, sub))) sendJson(res, 404, { ok: false, error: 'not found' });
      return true;
    }

    if (!sub.startsWith('/owner/')) {
      sendJson(res, 404, { ok: false, error: 'not found' });
      return true;
    }
    const box = sandboxFor(id, t);
    if (box === undefined) {
      sendJson(res, 503, { ok: false, error: 'The demo is busy. Try again in a few minutes.' });
      return true;
    }

    if (sub === '/owner/voice' || sub.startsWith('/owner/voice/')) {
      if (req.method === 'GET' && sub === '/owner/voice') {
        sendJson(res, 200, { ...voiceStatus({ voice, stallBank: options.stallBank, mimicOn: false, now: options.now }), demo: true, recordingOff: true });
      } else {
        req.resume();
        sendJson(res, 403, { ok: false, error: RECORDING_OFF });
      }
      return true;
    }

    const state = box.state;
    if (req.method === 'GET' && (sub === '/owner/card' || sub === '/owner/report')) {
      const q = new URL(req.url ?? '/', 'http://localhost').searchParams;
      const call = state.calls[q.get('id') ?? ''];
      if (call === undefined) {
        sendJson(res, 404, { ok: false, error: 'call not found' });
      } else if (sub === '/owner/card') {
        sendJson(res, 200, { ok: true, card: buildReviewCard(simulated(call), t, summaryContextFor(state, call)) });
      } else if (!isReportWorthy(call)) {
        sendJson(res, 404, { ok: false, error: 'There is nothing to report for this call.' });
      } else {
        sendJson(res, 200, { ok: true, draft: buildReport(simulated(call), q.get('tz') ?? undefined), filed: state.reportsFiled[call.id] ?? {} });
      }
      return true;
    }

    // Sandbox only: a judge cannot open a confirmation email, so this marks the demo contact confirmed.
    if (req.method === 'POST' && sub === '/owner/trusted/confirm') {
      req.resume();
      const tc = box.state.trusted;
      if (tc !== undefined) {
        const r = confirmTrusted(box.state, signTrustedToken('confirm', tc.id, linkSecret, t), linkSecret, t);
        if (r.ok) box.state = r.state;
      }
      req.headers['x-owner-key'] = demoKey;
      sendJson(res, 200, { ok: true, ...dashboardView(box.state, t, NO_REPLIES, 'true', false, true, linkSecret, { env: { push: true, email: true, liveGuardAvailable: true, ownerSmsMissing: DEMO_OWNER_SMS_MISSING, callerTextMissing: DEMO_CALLER_TEXT_MISSING }, tzOffsetMinutes: 0, ownerName: 'Alex (demo)' }) });
      return true;
    }

    const allowed = (req.method === 'GET' && sub === '/owner/state') || (req.method === 'POST' && POST_ROUTES.has(sub));
    if (!allowed) {
      sendJson(res, 404, { ok: false, error: 'not found' });
      return true;
    }
    req.headers['x-owner-key'] = demoKey;
    try {
      if (!(await handleDashboard(depsFor(box), req, res, '/api' + sub))) sendJson(res, 404, { ok: false, error: 'not found' });
    } catch (e) {
      if (e instanceof DemoLimitError && !res.headersSent) {
        sendJson(res, 400, { ok: false, error: 'Demo limit reached. Remove something first, or start a new demo tab.' });
      } else {
        throw e;
      }
    }
    return true;
  };

  // The link guard looks up a visitor's sandbox here (Requirement 29.9), so a guarded link in the demo checks the same
  // approved sites the demo desk shows. Demo links are signed with their own secret, never the owner's.
  const linkContext = (sessionId: string): LinkContext | undefined => {
    const box = sandboxFor(sessionId, options.now());
    return box === undefined ? undefined : { secret: DEMO_LINK_SECRET, store: box.store, now: options.now };
  };
  return Object.assign(handler, { linkContext });
}
