// Text screening records (task 8.1, Requirements 9.1 to 9.4). Pure functions
// over OwnerState; the webhook does the lookups first and passes the facts in.
//
// What happens to a text on the screening number:
//   1. STOP words opt the sender out for good.
//   2. An allow-listed sender, or a valid access code written in the text as
//      "code <value>", marks the text trusted so the owner is told.
//   3. Links and numbers are read as plain text (never fetched), red flags come
//      from the text and from the lookups on the sender and on numbers in it.
// The access code value is cut out of the stored text, and the code check keeps
// its wrong-attempt counters per sender, so texts cannot be used to guess codes.

import { checkCode, freshCallState, freshNumberState } from '../engine/codes.js';
import { codeEntryPaused, recordWrongEntry } from '../engine/code-guard.js';
import { getSettings } from './settings.js';
import { noteWrongEntry, notePause } from './code-events.js';
import { isStopKeyword, reviewText } from '../engine/sms-flags.js';
import type { Brand, SmsFlag, SmsReview } from '../engine/sms-flags.js';
import type { NumberAttemptState } from '../engine/types.js';
import type { NumberLookupFacts } from '../lookup/index.js';
import type { OwnerState } from './state.js';
import { listMatchFor, markCodeSpent } from './lists.js';
import { decideSmsReply, noReplyText, utcDay } from './sms-reply.js';
import type { NoReplyReason, ReplyDecision, SmsReplyConfig } from './sms-reply.js';

export const MAX_TEXT_BODY = 1600;
export const MAX_LOOKUP_NUMBERS_IN_TEXT = 3;

export interface TextLookup {
  readonly facts: NumberLookupFacts;
  readonly missing: readonly string[];
}

export interface TextRecord {
  readonly id: string;
  readonly receivedAt: number;
  readonly from: string;
  // The text with any access code value removed.
  readonly body: string;
  readonly review: SmsReview;
  // Red flags that came from lookups (FTC reports, watch list), not from the words.
  readonly lookupFlags: readonly SmsFlag[];
  readonly sender?: TextLookup;
  readonly numbersInText: readonly { readonly number: string; readonly lookup: TextLookup }[];
  readonly trusted?: { readonly via: 'allow_list' | 'access_code'; readonly name?: string };
  readonly blocked: boolean;
  readonly stop: boolean;
  readonly suspicious: boolean;
  // What happened about a reply. Nothing is sent unless every condition holds.
  readonly reply: { readonly status: 'not_sent' | 'sent' | 'failed' | 'no_sender'; readonly why?: string };
}

export interface TextState {
  readonly optOuts: readonly string[];
  readonly lastReplyDay: Readonly<Record<string, string>>;
  readonly codeAttempts: Readonly<Record<string, NumberAttemptState>>;
}

export const emptyTextState: TextState = { optOuts: [], lastReplyDay: {}, codeAttempts: {} };

export interface IncomingText {
  readonly id: string;
  readonly from: string;
  readonly body: string;
  readonly now: number;
}

export interface IngestContext {
  readonly sender?: TextLookup;
  readonly numbersInText?: readonly { readonly number: string; readonly lookup: TextLookup }[];
  readonly replyConfig: SmsReplyConfig;
  readonly badDomains?: ReadonlySet<string>;
  readonly brands?: readonly Brand[];
}

export interface IngestResult {
  readonly state: OwnerState;
  readonly record: TextRecord;
  readonly duplicate: boolean;
  // Tell the owner (trusted sender). The alert carries no number and no text.
  readonly notifyOwner: boolean;
  readonly reply: ReplyDecision;
  // This text's wrong code started a pause on code entry for everyone (Requirement 35.6). True once for each pause.
  readonly codesPausedNow: boolean;
  // How long that pause is, when it just started (Requirement 36.6).
  readonly pauseMs?: number;
}

// "code maple1947" or "code: maple1947". Only this form counts as a code try, so
// ordinary words in a text are never counted as wrong guesses.
const CODE_RE = /\bcode\s*[:=]?\s*([A-Za-z0-9]{4,12})\b/i;

// Every `code <value>` is read, then every copy of every value is removed,
// whatever its case and wherever it sits. The first value is the one checked
// and counted as a try.
export function redactCode(body: string): { readonly text: string; readonly value?: string } {
  const values = [...body.matchAll(new RegExp(CODE_RE.source, 'gi'))].map((m) => m[1]).filter((v): v is string => v !== undefined);
  const first = values[0];
  if (first === undefined) return { text: body };
  const MARK = '\u0000';
  const copies = new RegExp([...new Set(values.map((v) => v.toLowerCase()))].sort((a, b) => b.length - a.length).join('|'), 'gi');
  const text = body
    .replace(/\u0000/g, '')
    .replace(copies, MARK)
    .replace(/\bcode\s*[:=]?\s*\u0000/gi, 'code ' + MARK)
    .replace(/\u0000/g, '[removed]');
  return { text, value: first };
}

function ftcFlag(who: string, facts: NumberLookupFacts): SmsFlag | undefined {
  const f = facts.ftc;
  if (f === undefined) return undefined;
  return {
    id: 'ftc:' + who,
    text:
      who + ' has ' + (f.atLeast === true ? 'at least ' : '') + f.count + ' unverified consumer reports to the FTC (' +
      f.first + ' to ' + f.last + ').',
  };
}

function watchFlag(who: string, facts: NumberLookupFacts): SmsFlag | undefined {
  if (facts.watchList === undefined) return undefined;
  return { id: 'watch:' + who, text: who + ' is on the Scam Watch watch list (' + facts.watchList.reason + ').' };
}

export function lookupFlags(sender: TextLookup | undefined, numbers: readonly { number: string; lookup: TextLookup }[]): SmsFlag[] {
  const out: SmsFlag[] = [];
  const add = (f: SmsFlag | undefined): void => {
    if (f !== undefined) out.push(f);
  };
  if (sender !== undefined) {
    add(ftcFlag('The sender\'s number', sender.facts));
    add(watchFlag('The sender\'s number', sender.facts));
  }
  for (const n of numbers) {
    add(ftcFlag('The number ' + n.number + ' in the text', n.lookup.facts));
    add(watchFlag('The number ' + n.number + ' in the text', n.lookup.facts));
  }
  return out;
}

export function ingestText(state: OwnerState, text: IncomingText, ctx: IngestContext): IngestResult {
  const existing = state.texts[text.id];
  if (existing !== undefined) {
    return {
      state,
      record: existing,
      duplicate: true,
      notifyOwner: false,
      codesPausedNow: false,
      reply: { send: false, reason: 'already_today' },
    };
  }

  const stop = isStopKeyword(text.body);
  const body = text.body.slice(0, MAX_TEXT_BODY);
  const listMatch = listMatchFor(state, text.from);
  const textState = state.textState;

  // Access code in the text, only for senders not already on a list.
  let trusted: TextRecord['trusted'];
  let codeAttempts = textState.codeAttempts;
  let codeGuard = state.codeGuard;
  let codesAfter = state.codes;
  let codesPausedNow = false;
  let pauseMs: number | undefined;
  let wrongNow = false;
  const redacted = redactCode(body);
  if (listMatch === 'allow') {
    trusted = { via: 'allow_list' };
  } else if (listMatch !== 'block' && !stop && redacted.value !== undefined && getSettings(state).codesOn && !codeEntryPaused(codeGuard, text.now)) {
    // Not while code entry is paused for everyone: nothing is checked and the text is screened like any other.
    const r = checkCode({
      input: redacted.value,
      codes: state.codes,
      callState: freshCallState,
      numberState: textState.codeAttempts[text.from] ?? freshNumberState,
      now: text.now,
    });
    codeAttempts = { ...codeAttempts, [text.from]: r.numberState };
    if (r.outcome.outcome === 'valid') {
      trusted = { via: 'access_code', name: r.outcome.name };
      codesAfter = markCodeSpent(state, r.outcome.codeId, text.now).codes;
    } else if (r.callState.wrongOnCall > 0) {
      // A wrong code that was really checked counts across all senders (Requirement 35.6).
      wrongNow = true;
      const counted = recordWrongEntry(codeGuard, text.now);
      codeGuard = counted.guard;
      codesPausedNow = counted.justTripped;
      pauseMs = counted.pauseMs;
    }
  }

  const review = reviewText(redacted.text, { badDomains: ctx.badDomains, brands: ctx.brands });
  const numbers = (ctx.numbersInText ?? []).slice(0, MAX_LOOKUP_NUMBERS_IN_TEXT);
  const extra = stop ? [] : lookupFlags(ctx.sender, numbers);
  const suspicious = review.suspicious || extra.length > 0;
  const optedOut = textState.optOuts.includes(text.from);

  const reply = decideSmsReply(
    ctx.replyConfig,
    {
      from: text.from,
      stopKeyword: stop,
      optedOut,
      trusted: trusted !== undefined,
      blocked: listMatch === 'block',
      flagged: suspicious,
      lastReplyDay: textState.lastReplyDay[text.from],
    },
    text.now,
  );

  const record: TextRecord = {
    id: text.id,
    receivedAt: text.now,
    from: text.from,
    body: redacted.text,
    review,
    lookupFlags: extra,
    sender: ctx.sender,
    numbersInText: numbers,
    trusted,
    blocked: listMatch === 'block',
    stop,
    suspicious,
    reply: { status: 'not_sent', why: reply.send ? undefined : noReplyText(reply.reason as NoReplyReason) },
  };

  let next: OwnerState = {
    ...state,
    codes: codesAfter,
    ...(codeGuard === undefined ? {} : { codeGuard }),
    texts: { ...state.texts, [text.id]: record },
    textState: {
      ...textState,
      codeAttempts,
      // STOP is permanent: the sender is never texted again.
      optOuts: stop && !optedOut ? [...textState.optOuts, text.from] : textState.optOuts,
    },
  };
  if (wrongNow) next = noteWrongEntry(next, text.now);
  if (codesPausedNow) next = notePause(next, text.now, pauseMs ?? 0);
  return { state: next, record, duplicate: false, notifyOwner: trusted !== undefined && !stop, reply, codesPausedNow, ...(pauseMs === undefined ? {} : { pauseMs }) };
}

// Record what the dispatch did. A sent reply uses up the sender's one question for the day.
export function recordReplyOutcome(
  state: OwnerState,
  id: string,
  status: 'sent' | 'failed' | 'no_sender',
  now: number,
): OwnerState {
  const rec = state.texts[id];
  if (rec === undefined) return state;
  const why =
    status === 'sent' ? undefined : status === 'no_sender' ? 'No text sender is set up, so nothing was sent.' : 'The text could not be sent.';
  return {
    ...state,
    texts: { ...state.texts, [id]: { ...rec, reply: { status, why } } },
    textState:
      status === 'sent'
        ? { ...state.textState, lastReplyDay: { ...state.textState.lastReplyDay, [rec.from]: utcDay(now) } }
        : state.textState,
  };
}

// Newest first, for the dashboard.
export function listTexts(state: OwnerState): TextRecord[] {
  return Object.values(state.texts).sort((a, b) => b.receivedAt - a.receivedAt);
}

// --- Paste-in review (Requirement 9.3) ---

export interface PasteReview {
  readonly review: SmsReview;
  readonly lookupFlags: readonly SmsFlag[];
  readonly numbers: readonly { readonly number: string; readonly lookup: TextLookup }[];
  readonly suspicious: boolean;
  readonly advice: readonly string[];
}

// The same review as a received text, without a sender and without storing
// anything. The pasted text may contain an access code; it is cut out first.
export function reviewPasted(
  body: string,
  numbers: readonly { number: string; lookup: TextLookup }[],
  options: { badDomains?: ReadonlySet<string>; brands?: readonly Brand[] } = {},
): PasteReview {
  const text = redactCode(body.slice(0, MAX_TEXT_BODY)).text;
  const review = reviewText(text, options);
  const extra = lookupFlags(undefined, numbers.slice(0, MAX_LOOKUP_NUMBERS_IN_TEXT));
  const suspicious = review.suspicious || extra.length > 0;
  return {
    review,
    lookupFlags: extra,
    numbers: numbers.slice(0, MAX_LOOKUP_NUMBERS_IN_TEXT),
    suspicious,
    advice: [
      'Links are shown as plain text. Nothing was opened, fetched or previewed.',
      suspicious
        ? 'Do not tap the link or reply. Forward the text to 7726 (carrier spam reporting).'
        : 'No red flags found. This does not mean the text is safe. Do not tap links you did not expect.',
    ],
  };
}


