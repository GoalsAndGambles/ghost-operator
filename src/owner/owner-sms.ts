// The owner text alert (Requirement 35.17 to 35.19). Built, and off. A short text with the caller summary goes to the
// owner's own saved phone, and only when every condition holds:
//   - OWNER_SMS_ALERTS is exactly "true"
//   - OWNER_SMS_FROM is a number, and it is not the Ghost Operator voice and screening number or the owner's own number
//   - SMS_CARRIER_VERIFICATION is "approved" (the same rule as text replies in sms-reply.ts)
//   - the owner's saved number (OWNER_PHONE_NUMBER) is set
//   - a sender exists (none is built into this repository, as for text replies)
// This is the one exception to "Owner alerts go by web push or email, never SMS" in the tech steering, and it is off by
// default. The text goes to the owner's saved number and to no one else, carries no access code value, and has one
// link: the owner page, through the link guard. At most 1 text for a call and 30 a day, counted in the owner file.

import type { CallRecord } from './calls.js';
import { LINK_TTL_MS, signLinkToken } from './link-check.js';
import { buildReviewUrl, REVIEW_LINK_TTL_MS, signReviewToken } from './links.js';
import { formatUsNumber, riskWord, verdictWordsFor } from './alert-facts.js';
import { shortUrl, type ShortLinker } from './short-links.js';
import { normalizeNumber } from './lists.js';
import { buildCallerSummary } from './caller-summary.js';
import { utcDay, type DispatchStatus } from './sms-reply.js';
import type { OwnerSmsCount, OwnerState } from './state.js';

// The part of the owner store used here, so this module does not depend on the server.
interface CountStore {
  get(): OwnerState;
  set(state: OwnerState): void;
}

export const MAX_OWNER_TEXTS_PER_DAY = 30;

export interface OwnerSmsConfig {
  readonly enabled: boolean;
  // OWNER_SMS_FROM as set, and as a normalized number (absent when it is not a number).
  readonly fromRaw?: string;
  readonly from?: string;
  readonly ownerNumber?: string;
  readonly carrierApproved: boolean;
  // Numbers that are used for something else and so can never be the sender.
  readonly otherNumbers: readonly string[];
}

export function ownerSmsConfigFromEnv(env: Readonly<Record<string, string | undefined>>): OwnerSmsConfig {
  const read = (k: string): string | undefined => {
    const v = env[k]?.trim();
    return v === undefined || v === '' ? undefined : v;
  };
  const fromRaw = read('OWNER_SMS_FROM');
  const ghost = read('GHOST_OPERATOR_NUMBER');
  const owner = read('OWNER_PHONE_NUMBER');
  const ownerNumber = owner === undefined ? undefined : (normalizeNumber(owner) ?? undefined);
  const ghostNumber = ghost === undefined ? undefined : (normalizeNumber(ghost) ?? undefined);
  return {
    enabled: env['OWNER_SMS_ALERTS']?.trim() === 'true',
    ...(fromRaw === undefined ? {} : { fromRaw }),
    ...(fromRaw === undefined || normalizeNumber(fromRaw) === null ? {} : { from: normalizeNumber(fromRaw) as string }),
    ...(ownerNumber === undefined ? {} : { ownerNumber }),
    carrierApproved: env['SMS_CARRIER_VERIFICATION']?.trim() === 'approved',
    otherNumbers: [ghostNumber, ownerNumber].filter((n): n is string => n !== undefined),
  };
}

// The first thing missing before the owner text alert can run, in plain words, or undefined when its settings are met.
// The desk shows it under a disabled switch (Requirement 37.14).
export function ownerSmsGap(config: OwnerSmsConfig, senderExists: boolean): string | undefined {
  if (!config.enabled) return 'It needs OWNER_SMS_ALERTS=true.';
  if (config.fromRaw === undefined) return 'It needs OWNER_SMS_FROM, a number used for nothing else.';
  if (config.from === undefined) return 'OWNER_SMS_FROM is not a phone number.';
  if (config.otherNumbers.includes(config.from) || config.from === config.ownerNumber) return 'OWNER_SMS_FROM is a number used for something else.';
  if (!config.carrierApproved) return 'It needs SMS_CARRIER_VERIFICATION=approved.';
  if (config.ownerNumber === undefined) return 'It needs OWNER_PHONE_NUMBER.';
  if (!senderExists) return 'No text sender is built into this server yet.';
  return undefined;
}

export type OwnerSmsNoSend =
  | 'simulated'
  | 'disabled'
  | 'no_sender_number'
  | 'not_approved'
  | 'no_owner_number'
  | 'bad_sender'
  | 'sender_shared'
  | 'already_sent'
  | 'daily_limit';

export type OwnerSmsDecision =
  | { readonly send: true; readonly from: string; readonly to: string; readonly body: string; readonly next: OwnerSmsCount }
  | { readonly send: false; readonly reason: OwnerSmsNoSend };

// Today's count. A new day starts at zero.
function countFor(state: OwnerState, now: number): OwnerSmsCount {
  const day = utcDay(now);
  const saved = state.ownerSms;
  return saved !== undefined && saved.day === day ? saved : { day, count: 0, callIds: [] };
}

function callerIdShort(stir: CallRecord['signals']['stir']): string {
  return stir === 'not_available' ? 'Caller ID not checked' : stir === 'failed' ? 'Caller ID failed' : 'Caller ID rated ' + stir;
}

// A short text: the number, the city and state Twilio reported (when it did), the caller ID rating, the verdict, the
// code result, and one guarded link. The name the caller said is left out on purpose: it is the caller's own words.
// A call that is on hold has its own approved text (Requirement 39.12, docs/ALERT-COPY.md section 4).
export const OWNER_TEXT_MAX = 160;

export interface OwnerSmsLink {
  readonly secret: string;
  readonly baseUrl: string;
  readonly shortLinks?: ShortLinker;
  // The Ghost Operator number, for the "Or text BLOCK {REF} to {GHOST NUMBER}" line (Requirement 41.12).
  readonly textTo?: string;
}

// "Ghost Operator: {NUMBER} is on hold. {VERDICT}, {RISK} risk. Decide: {SHORT_URL} Voicemail in 45s." At most 160 characters:
// when a long number or address would pass that, the "Voicemail in 45s." tail goes and the link is kept whole. With a text
// command reference the reference line comes before the tail: "Ref {REF}. Or text BLOCK {REF} to {GHOST NUMBER}", or just
// "Ref {REF}." when the longer line does not fit.
export function buildHeldOwnerText(call: CallRecord, link: OwnerSmsLink, now: number): string {
  const base = link.baseUrl.replace(/\/+$/, '');
  const token = signReviewToken(call.id, link.secret, now);
  const url = link.shortLinks === undefined ? buildReviewUrl(base, token) : shortUrl(base, link.shortLinks.shorten(call.id, now + REVIEW_LINK_TTL_MS));
  const ref = link.shortLinks?.reference?.(call.id, now + REVIEW_LINK_TTL_MS);
  const risk = call.recommendation.risk;
  const head = 'Ghost Operator: ' + formatUsNumber(call.signals.from) + ' is on hold. ' + verdictWordsFor(risk) + ', ' + riskWord(risk) + ' risk. Decide: ' + url;
  let text = head;
  if (ref !== undefined) {
    const to = link.textTo === undefined || link.textTo === '' ? undefined : formatUsNumber(link.textTo);
    const options = [...(to === undefined ? [] : [' Ref ' + ref + '. Or text BLOCK ' + ref + ' to ' + to]), ' Ref ' + ref + '.'];
    const fits = options.find((o) => (head + o).length <= OWNER_TEXT_MAX);
    if (fits !== undefined) text = head + fits;
  }
  const full = text + ' Voicemail in 45s.';
  return (full.length <= OWNER_TEXT_MAX ? full : text).replace(/[\u2014\u2013]/g, ' ');
}

export function buildOwnerSmsBody(call: CallRecord, link: OwnerSmsLink, now: number): string {
  if (call.status === 'on_hold' && link.baseUrl.trim() !== '') return buildHeldOwnerText(call, link, now);
  const rows = Object.fromEntries(buildCallerSummary(call).rows.map((r) => [r.key, r.value]));
  const place = rows['city_state'] === undefined || rows['city_state'] === 'unknown' ? '' : ' (' + rows['city_state'] + ')';
  const parts = ['Ghost Operator: call screened. ' + call.signals.from + place + '.', callerIdShort(call.signals.stir) + '.', String(rows['verdict']) + '.'];
  const code = String(rows['code']);
  if (code !== 'No code given') parts.push(code + '.');
  const base = link.baseUrl.replace(/\/+$/, '');
  if (base !== '') {
    const token = signLinkToken(base + '/owner.html', now + LINK_TTL_MS, link.secret, false, false);
    parts.push('Open: ' + base + '/check.html?t=' + token);
  }
  return parts.join(' ').replace(/[\u2014\u2013]/g, ' ');
}

export function decideOwnerSms(
  config: OwnerSmsConfig,
  call: CallRecord,
  state: OwnerState,
  now: number,
  link: OwnerSmsLink,
): OwnerSmsDecision {
  if (call.simulated) return { send: false, reason: 'simulated' };
  if (!config.enabled) return { send: false, reason: 'disabled' };
  if (config.fromRaw === undefined) return { send: false, reason: 'no_sender_number' };
  if (!config.carrierApproved) return { send: false, reason: 'not_approved' };
  if (config.ownerNumber === undefined) return { send: false, reason: 'no_owner_number' };
  if (config.from === undefined) return { send: false, reason: 'bad_sender' };
  if (config.otherNumbers.includes(config.from) || config.from === config.ownerNumber) return { send: false, reason: 'sender_shared' };
  const today = countFor(state, now);
  if (today.callIds.includes(call.id)) return { send: false, reason: 'already_sent' };
  if (today.count >= MAX_OWNER_TEXTS_PER_DAY) return { send: false, reason: 'daily_limit' };
  return {
    send: true,
    from: config.from,
    // The owner's saved number and nobody else's.
    to: config.ownerNumber,
    body: buildOwnerSmsBody(call, link, now),
    next: { day: today.day, count: today.count + 1, callIds: [...today.callIds, call.id] },
  };
}

export interface OwnerSmsSender {
  send(from: string, to: string, body: string): Promise<{ readonly ok: boolean }>;
}

export async function dispatchOwnerSms(sender: OwnerSmsSender | undefined, decision: OwnerSmsDecision): Promise<DispatchStatus> {
  if (!decision.send) return 'not_sent';
  if (sender === undefined) return 'no_sender';
  try {
    const r = await sender.send(decision.from, decision.to, decision.body);
    return r.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

export interface RecordingOwnerSmsSender extends OwnerSmsSender {
  readonly sent: { readonly from: string; readonly to: string; readonly body: string }[];
}

// A sender that only records what it was asked to send. Used in tests.
export function createRecordingOwnerSmsSender(): RecordingOwnerSmsSender {
  const sent: { from: string; to: string; body: string }[] = [];
  return {
    sent,
    async send(from, to, body) {
      sent.push({ from, to, body });
      return { ok: true };
    },
  };
}

export interface OwnerSmsDeps {
  readonly config: OwnerSmsConfig;
  readonly sender?: OwnerSmsSender;
  readonly store: CountStore;
  readonly linkSecret: string;
  readonly baseUrl: string;
  readonly shortLinks?: ShortLinker;
  readonly textTo?: string;
  readonly now: () => number;
}

// Decide, reserve the count, send, and give the count back if the send failed. The count is taken before the send so two
// calls at once cannot both pass the daily limit.
export async function notifyOwnerBySms(deps: OwnerSmsDeps, call: CallRecord): Promise<DispatchStatus> {
  const now = deps.now();
  const decision = decideOwnerSms(deps.config, call, deps.store.get(), now, { secret: deps.linkSecret, baseUrl: deps.baseUrl, ...(deps.shortLinks === undefined ? {} : { shortLinks: deps.shortLinks }), ...(deps.textTo === undefined ? {} : { textTo: deps.textTo }) });
  if (!decision.send || deps.sender === undefined) return dispatchOwnerSms(deps.sender, decision);
  deps.store.set({ ...deps.store.get(), ownerSms: decision.next });
  const status = await dispatchOwnerSms(deps.sender, decision);
  if (status !== 'sent') {
    const cur = deps.store.get();
    const today = countFor(cur, now);
    deps.store.set({
      ...cur,
      ownerSms: { day: today.day, count: Math.max(0, today.count - 1), callIds: today.callIds.filter((id) => id !== call.id) },
    });
  }
  return status;
}
