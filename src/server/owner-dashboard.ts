// Dashboard routes (task 6.3). They need the owner key in the x-owner-key
// header. With no OWNER_KEY set the dashboard is off and says so.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildReviewCard } from '../owner/card.js';
import { summaryContextFor } from '../owner/summary.js';
import { guardWarnings, respondToHit } from '../owner/guard.js';
import { isConnectedNow } from '../owner/call-stage.js';
import { applySetting, getSettings } from '../owner/settings.js';
import { buildDesk, clampOffset, switchStates, type DeskEnv } from '../owner/desk-stats.js';
import { isApproved } from '../owner/approved-sites.js';
import { familyPhraseView, removeFamilyPhrase, setFamilyPhrase } from '../owner/family-phrase.js';
import { trustedView } from './trusted-routes.js';
import {
  addAccessCode,
  addToList,
  codeLengthNote,
  decisionLog,
  makeOneTimeCode,
  oneTimeShareLine,
  publicCode,
  removeCallback,
  removeFromList,
  revokeAccessCode,
} from '../owner/lists.js';
import { decideCall, type OwnerState } from '../owner/state.js';
import { liveRefOf } from '../owner/command-refs.js';
import { isOwnerAction } from '../owner/calls.js';
import { addSubscription, checkSubscription } from '../owner/push.js';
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
import { handleVoice } from './owner-voice.js';
import { assessLink, guardedLinksIn, verifyLinkToken } from '../owner/link-check.js';
import { reviewEmail } from '../engine/email.js';
import { buildMonthReport } from '../owner/month-report.js';
import { approveSite, approvedSites, removeApproved } from '../owner/approved-sites.js';
import type { SafetyRow } from './abuse-limits.js';

export const MAX_TEXTS_SHOWN = 50;
// A call still undecided after this long is left over from a restart, not a caller waiting.
export const WAITING_MAX_AGE_MS = 120_000;

export interface WaitingCall {
  readonly id: string;
  readonly holdStartedAt: number;
  // The text command reference of this caller, shown to the owner key only (Requirement 41.3). The live call script reads it.
  readonly ref?: string;
}

// Real calls on hold with no decision yet, newest first. The owner page polls this.
export function waitingCalls(state: OwnerState, now: number): WaitingCall[] {
  return Object.values(state.calls)
    .filter((c) => !c.simulated && c.status === 'on_hold' && c.decided === undefined && now - c.holdStartedAt < WAITING_MAX_AGE_MS)
    .map((c) => ({ id: c.id, holdStartedAt: c.holdStartedAt, ...(liveRefOf(state, c.id, now) === undefined ? {} : { ref: liveRefOf(state, c.id, now) }) }))
    .sort((a, b) => b.holdStartedAt - a.holdStartedAt);
}

// Real calls the owner connected that may still be going, newest first. The call screen shows "You are talking".
export function connectedCalls(state: OwnerState, now: number): WaitingCall[] {
  return Object.values(state.calls)
    .filter((c) => !c.simulated && isConnectedNow(c, now))
    .map((c) => ({ id: c.id, holdStartedAt: c.decided?.at ?? c.holdStartedAt }))
    .sort((a, b) => b.holdStartedAt - a.holdStartedAt);
}

// The owner's settings as the page sees them. "available" is true only when the server has LIVE_GUARD=true.
export function settingsView(state: OwnerState, liveGuardEnv: string | undefined) {
  return { liveGuard: getSettings(state).liveGuard, available: liveGuardEnv === 'true' };
}

// What the page needs to know about this server and this browser, and nothing else (Requirement 37.14, 37.16).
export interface DeskContext {
  readonly env: DeskEnv;
  readonly tzOffsetMinutes: number;
  readonly ownerName?: string;
  // The caps and what has been used (Requirement 43.13). Absent in the demo desk.
  readonly safety?: readonly SafetyRow[];
}

const NO_DESK: DeskContext = { env: { push: false, email: false, liveGuardAvailable: false }, tzOffsetMinutes: 0 };
const MAX_LINKS_REVIEWED = 20;
export function dashboardView(state: OwnerState, now: number, smsConfig: SmsReplyConfig = NO_REPLIES, liveGuardEnv?: string, trustedEmailReady = false, demo = false, linkSecret?: string, desk: DeskContext = NO_DESK) {
  return {
    log: decisionLog(state),
    waiting: waitingCalls(state, now),
    connected: connectedCalls(state, now),
    allow: state.allow,
    block: state.block,
    callbacks: state.callbacks,
    codes: state.codes.map((c) => publicCode(c, now)),
    // A plain note while a standing code may be shorter than 6 digits (Requirement 35.7).
    codeNote: codeLengthNote(state, now),
    // Each text carries its links as guarded links (Requirement 29.1): the domain and a signed token, never a live raw address.
    texts: listTexts(state).slice(0, MAX_TEXTS_SHOWN).map((t) => ({ ...t, guardedLinks: linkSecret === undefined ? [] : guardedLinksIn(t.body, linkSecret, now) })),
    approvedSites: approvedSites(state),
    // The monthly report, counted from the stored calls, texts and link checks (Requirement 32).
    month: buildMonthReport(state, now),
    settings: settingsView(state, liveGuardEnv),
    // Both desk views read these. Every number is counted here, from stored data (Requirement 37.16).
    // Every setting the desk can change, with the desk view (Requirement 37.1, 37.14).
    allSettings: getSettings(state),
    desk: buildDesk(state, now, desk.tzOffsetMinutes, { ...desk.env, liveGuardAvailable: liveGuardEnv === 'true' }),
    settingsPanel: switchStates(state, { ...desk.env, liveGuardAvailable: liveGuardEnv === 'true' }),
    ownerName: desk.ownerName,
    // Each cap and what has been used, in plain words (Requirement 43.13). Absent in the demo desk.
    safety: desk.safety,
    // Links the owner or the ghost checked, newest first: the site, the verdict, and whether it is approved. Never the address.
    linksReviewed: [...(state.linkChecks ?? [])].reverse().slice(0, MAX_LINKS_REVIEWED).map((l) => ({ domain: l.domain, verdict: l.verdict, at: l.at, approved: isApproved(state, l.domain) })),
    trusted: trustedView(state, trustedEmailReady, demo),
    // The question and the date only. The answer and its hash are never sent (Requirement 27.3).
    familyPhrase: familyPhraseView(state),
    // Live call guard warnings that wait for an answer (Requirement 22.5).
    guardWarnings: guardWarnings(state, now),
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

export interface GuardResponseResult {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

const END_FAILED = 'Hang up on your phone. We could not end the call for you.';

// The owner's answer to a live call guard warning (Requirement 22.7). "known" stops new warnings on
// the call. "end" is the owner asking Twilio to end it. The guard itself never does either.
export async function applyGuardResponse(deps: OwnerDeps, callId: string, hitId: unknown, kind: unknown): Promise<GuardResponseResult> {
  if (kind !== 'end' && kind !== 'known') return { status: 400, body: { ok: false, error: 'kind must be end or known' } };
  if (typeof hitId !== 'string') return { status: 400, body: { ok: false, error: 'hitId is required' } };
  const state = deps.store.get();
  const call = state.calls[callId];
  if (call?.guard === undefined || !call.guard.hits.some((h) => h.id === hitId)) return { status: 404, body: { ok: false, error: 'warning not found' } };
  const now = deps.now();
  const guard = respondToHit(call.guard, hitId, kind, now);
  deps.store.set({ ...state, calls: { ...state.calls, [callId]: { ...call, guard } } });
  if (kind === 'known') return { status: 200, body: { ok: true, message: 'Okay. We will not warn you again on this call.' } };
  let ended = false;
  if (deps.endCall !== undefined) {
    try {
      ended = await deps.endCall(callId);
    } catch {
      ended = false;
    }
  }
  return { status: 200, body: { ok: true, ended, message: ended ? 'We asked the phone company to end the call.' : END_FAILED } };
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
  if (!(deps.dashLimiter ?? deps.limiter).take('dash:' + clientKey(req), deps.now())) {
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
  const tzHeader = req.headers['x-tz-offset'];
  const deskCtx: DeskContext = {
    env: { push: deps.alertChannels?.push === true, email: deps.alertChannels?.email === true, liveGuardAvailable: false, ownerSmsMissing: deps.ownerSmsMissing, callerTextMissing: deps.callerTextMissing },
    tzOffsetMinutes: clampOffset(typeof tzHeader === 'string' ? Number(tzHeader) : 0),
    ownerName: deps.ownerName,
    ...(deps.safety === undefined ? {} : { safety: deps.safety() }),
  };
  const view = (s: OwnerState) => dashboardView(s, now, deps.smsConfig, deps.liveGuardEnv, deps.trusted?.emailReady === true, deps.demo === true, deps.linkSecret, deskCtx);

  if (deps.voice !== undefined && (await handleVoice({ voice: deps.voice, stallBank: deps.stallBank, mimicOn: deps.mimicOn === true, now: deps.now }, req, res, path))) return true;

  if (req.method === 'GET' && path === '/api/owner/state') {
    sendJson(res, 200, { ok: true, ...view(state) });
    return true;
  }

  // Call alerts: the page asks whether push is set up, then saves this browser's subscription.
  if (req.method === 'GET' && path === '/api/owner/push/config') {
    sendJson(res, 200, { ok: true, enabled: deps.vapidPublicKey !== undefined, publicKey: deps.vapidPublicKey ?? null, subscriptions: state.pushSubscriptions.length });
    return true;
  }

  if (req.method === 'GET' && path === '/api/owner/card') {
    const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('id') ?? '';
    const call = state.calls[id];
    if (call === undefined) {
      sendJson(res, 404, { ok: false, error: 'call not found' });
      return true;
    }
    sendJson(res, 200, { ok: true, card: buildReviewCard(call, now, summaryContextFor(state, call)) });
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
    sendJson(res, 200, { ok: true, ...view(next) });
  };
  const fail = (reason: string): void => sendJson(res, 400, { ok: false, error: reason });

  switch (path) {
    case '/api/owner/push/subscribe': {
      if (deps.vapidPublicKey === undefined) {
        sendJson(res, 503, { ok: false, error: 'Push alerts are off. Set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT.' });
        return true;
      }
      const checked = checkSubscription(b['subscription']);
      if (!checked.ok) {
        fail('That browser subscription is not usable: ' + checked.reason + '.');
        return true;
      }
      deps.store.set(addSubscription(state, checked, now));
      sendJson(res, 200, { ok: true, subscriptions: deps.store.get().pushSubscriptions.length });
      return true;
    }
    // The owner's decision for a waiting call, from the page banner (the same effect as the card behind the signed link).
    case '/api/owner/decision': {
      const action = b['action'];
      if (!isOwnerAction(action)) {
        fail('action must be connect, voicemail, callback or block');
        return true;
      }
      const id = str(b['id']);
      const result = decideCall(state, id, action, now, 'owner');
      if (!result.ok) {
        if (result.reason === 'not_found') sendJson(res, 404, { ok: false, error: 'call not found' });
        else sendJson(res, 409, { ok: false, error: 'This call already has a decision.' });
        return true;
      }
      deps.store.set(result.state);
      if (deps.onDecision !== undefined) void deps.onDecision(id, action).catch(() => undefined);
      sendJson(res, 200, { ok: true, card: buildReviewCard(result.call, now, summaryContextFor(result.state, result.call)) });
      return true;
    }
    case '/api/owner/trusted': {
      if (deps.trusted === undefined) {
        sendJson(res, 503, { ok: false, error: 'Trusted contact is not available on this server.' });
        return true;
      }
      const r = await deps.trusted.add(str(b['name']), str(b['email']));
      if (!r.ok) {
        const msg: Record<string, string> = {
          already_set: 'You already have a trusted contact. Remove them first.',
          invalid_name: 'Give a name of 1 to 60 characters.',
          invalid_email: 'That email address does not look right. Use a plain address such as name@example.com.',
        };
        fail(msg[r.reason] ?? 'Could not add the trusted contact.');
        return true;
      }
      sendJson(res, 200, { ok: true, ...view(deps.store.get()) });
      return true;
    }
    case '/api/owner/trusted/remove': {
      deps.trusted?.remove();
      sendJson(res, 200, { ok: true, ...view(deps.store.get()) });
      return true;
    }
    case '/api/owner/family-phrase': {
      const r = setFamilyPhrase(state, { question: str(b['question']), answer: str(b['answer']) }, now);
      if (!r.ok) {
        const msg: Record<string, string> = {
          invalid_question: 'Give a question of 8 to 120 characters.',
          answer_too_short: 'The answer must be at least 3 letters or digits.',
          answer_too_long: 'The answer must be 80 characters or fewer.',
          answer_in_question: 'The question must not contain the answer.',
        };
        fail(msg[r.reason] ?? 'Could not save the family phrase.');
        return true;
      }
      deps.store.set(r.state);
      // The one time the answer is returned: the normalized form that will be compared. Never stored in this form.
      sendJson(res, 200, { ok: true, ...view(deps.store.get()), answerShownOnce: r.shownOnce });
      return true;
    }
    case '/api/owner/family-phrase/remove': {
      deps.store.set(removeFamilyPhrase(state));
      sendJson(res, 200, { ok: true, ...view(deps.store.get()) });
      return true;
    }
    // One switch at a time (Requirement 37.14): exactly one known key with a value of the right type.
    case '/api/owner/settings': {
      const keys = Object.keys(b);
      if (keys.length !== 1) {
        fail('Send one setting at a time.');
        return true;
      }
      const r = applySetting(state, keys[0] ?? '', b[keys[0] ?? '']);
      if (!r.ok) {
        fail(r.error);
        return true;
      }
      deps.store.set(r.state);
      sendJson(res, 200, { ok: true, ...view(deps.store.get()) });
      return true;
    }
    case '/api/owner/guard/respond': {
      const r = await applyGuardResponse(deps, str(b['id']), b['hitId'], b['kind']);
      sendJson(res, r.status, r.body);
      return true;
    }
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
        undefined,
        // New codes are exactly 6 digits (Requirement 35.7). Codes already stored keep working.
        'new',
      );
      if (!r.ok) {
        const msg: Record<string, string> = {
          invalid_name: 'Give the code a name of 1 to 40 characters.',
          invalid_value: 'A new code is exactly 6 digits.',
          invalid_expiry: 'The expiry must be in the future.',
          duplicate: 'Another live code already uses that value.',
        };
        fail(msg[r.reason] ?? 'Could not add the code.');
      } else finish(r.state);
      return true;
    }
    // Requirement 35.10 to 35.13: a code made on the server for one person. The value is in this one answer and nowhere else.
    case '/api/owner/codes/temporary': {
      const oneUse = typeof b['oneUse'] === 'boolean' ? b['oneUse'] : undefined;
      const r = makeOneTimeCode(state, { name: str(b['name']), expiresIn: typeof b['expiresIn'] === 'string' ? b['expiresIn'] : undefined, oneUse }, now);
      if (!r.ok) {
        const msg: Record<string, string> = {
          invalid_name: 'Give the code a name of 1 to 40 characters.',
          invalid_expiry: 'Choose 1 hour, 24 hours or 7 days.',
          could_not_make: 'Could not make a new code. Try again.',
        };
        fail(msg[r.reason] ?? 'Could not make the code.');
        return true;
      }
      deps.store.set(r.state);
      sendJson(res, 200, {
        ok: true,
        ...view(r.state),
        oneTimeCode: { id: r.code.id, name: r.code.name, value: r.value, expiresAt: r.expiresAt, oneUse: oneUse !== false, shareLine: oneTimeShareLine(deps.ghostNumber, r.value) },
      });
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
      sendJson(res, 200, { ok: true, result: { ...reviewPasted(text, numbers, { badDomains: deps.badDomains, brands: deps.brands }), guardedLinks: guardedLinksIn(redactCode(text).text, deps.linkSecret, now) } });
      return true;
    }
    case '/api/owner/callbacks/remove':
      finish(removeCallback(state, str(b['id'])));
      return true;
    // The link guard (Requirement 29). Approving takes the signed token, never a bare domain, so the same rules
    // that decide what the check page offers decide what can be approved.
    case '/api/owner/link/approve': {
      const v = verifyLinkToken(str(b['t']), deps.linkSecret, now);
      if (!v.ok) {
        fail('This link check is not valid or has expired.');
        return true;
      }
      const a = assessLink(v.url, { badDomains: deps.badDomains, brands: deps.brands });
      if (!a.ok) {
        fail('This link cannot be checked.');
        return true;
      }
      const r = approveSite(state, a, now);
      if (!r.ok) fail(r.reason === 'full' ? 'The approved list is full. Remove a site first.' : 'This site cannot be approved. ' + (a.whyNot ?? ''));
      else finish(r.state);
      return true;
    }
    case '/api/owner/link/remove':
      finish(removeApproved(state, str(b['domain'])));
      return true;
    // Check an email (Requirement 31): pasted text only. Nothing is stored and no mailbox is touched.
    case '/api/owner/email/review': {
      const from = str(b['from']).slice(0, 300);
      const subject = str(b['subject']);
      const emailBody = str(b['body']);
      if (subject.trim() === '' && emailBody.trim() === '') {
        fail('Paste the subject or the message of the email.');
        return true;
      }
      const review = reviewEmail({ from, subject, body: emailBody, headers: str(b['headers']) }, { badDomains: deps.badDomains, brands: deps.brands });
      const links = guardedLinksIn((subject.slice(0, 300) + '\n' + emailBody.slice(0, 5000)), deps.linkSecret, now);
      sendJson(res, 200, {
        ok: true,
        result: {
          review,
          suspicious: review.suspicious,
          guardedLinks: links,
          advice: ['Nothing was opened, fetched or previewed.', 'Ghost Operator does not touch your mailbox. Delete it there if you decide to.'],
        },
      });
      return true;
    }
    case '/api/owner/link/guard': {
      const links = guardedLinksIn(str(b['text']).slice(0, 4000), deps.linkSecret, now);
      if (links.length === 0) {
        fail('Paste a web link that starts with http or https, or a web address such as example.com.');
        return true;
      }
      sendJson(res, 200, { ok: true, links });
      return true;
    }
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
