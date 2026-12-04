// The live call flow (task 5). Twilio posts to /voice/<route>; the server
// route (src/server/voice-route.ts) checks the signature and hands the fields
// here. Each handler returns TwiML as a string. This module never decides on
// its own: every decision comes from the engine (decide, checkCode,
// assessScam), and it only turns that into spoken lines and Twilio actions.
//
// Settings behind which the two open questions of task 0 are handled:
//   HOLD_KEYPRESS     where the keypad menu goes (see config.ts)
//   StirVerstat       missing means caller ID "not available" (inbound.ts)
//   ForwardedFrom     optional, only recorded (inbound.ts)

import { FAMILY_PHRASE_LOCKED_REASON, FAMILY_PHRASE_PROMPT_SUFFIX, FAMILY_PHRASE_REASON, assessScam, checkCode, codeEntryPaused, decide, recordWrongEntry, defaultBank, detectEvasive, detectPressure, phraseGate, pickNextQuestion, runFamilyPhrase } from '../engine/index.js';
import { pickEndLine, pickStallLine, type StallBank } from '../decoy/stall.js';
import type { CodeCheckResult, Signals } from '../engine/index.js';
import { HOLD_LIMIT_MS, timeoutAction, type CallInfo, type CallRecord, type GuardHit, type GuardNotRunningWhy, type OwnerAction } from '../owner/calls.js';
import { decideWithCaps } from '../server/safety.js';
import { listMatchFor, markCodeSpent, normalizeNumber } from '../owner/lists.js';
import { addCall, decideCall, setCallbackNumber } from '../owner/state.js';
import type { OwnerStore } from '../server/store.js';
import type { CapTracker } from '../server/caps.js';
import { createSafetyMeters, DEFAULT_ABUSE_LIMITS, LINE_KEY, type AbuseLimits, type SafetyMeters } from '../server/abuse-limits.js';
import type { LookupSet } from '../lookup/index.js';
import type { NetworkSource } from '../lookup/network.js';
import { buildAlert, buildCodesPausedAlert, buildGuardAlert, buildPhraseAlert, type Alerter } from '../owner/alerts.js';
import { alertFactsFromCall, type AlertFacts } from '../owner/alert-facts.js';
import type { ShortLinker } from '../owner/short-links.js';
import { addGuardLine, finishGuard, markNotRunning, removeSpokenCode, startGuard } from '../owner/guard.js';
import { failuresFor, recordFamilyFailures } from '../owner/family-phrase.js';
import { getSettings, guardAvailability } from '../owner/settings.js';
import { numberStateOf, withNumberState } from '../owner/code-numbers.js';
import { noteWrongEntry, notePause } from '../owner/code-events.js';
import { callerTextBody, decideCallerText, dispatchCallerText, isRegistered, makeTextCode, markRegistered, recordCallerText, undoCallerText, type CallerTextDeps } from '../owner/caller-text-check.js';
import { guardToken, verifyGuardToken } from './guard-link.js';
import { runBotCheck, type BotCheckOutput, type BotInput, type Challenge, type RelayExemptList } from '../engine/bot.js';
import { loadRelayExempt } from '../lookup/bot-config.js';
import { botAnswersFrom, challengeAnswerFrom, estimatePromptSeconds, timingFor } from './bot-live.js';
import { codeInputFromDigits, codeInputFromSpeech } from './code-input.js';
import type { TelephonyConfig } from './config.js';
import { parseInbound } from './inbound.js';
import { allAnswerText, answersBySlot, callbackNumberFrom, recordAnswer } from './interview.js';
import { boundedBundle, EMPTY_BUNDLE, liveSignals, startLookups, type SpoofConfig } from './lookups.js';
import type { TwilioRest } from './rest.js';
import { createSessionStore, isCallId, type CallSession, type SessionStore } from './session.js';
import { whisperText } from './whisper.js';
import * as tw from './twiml.js';

export const RECORDING_NOTICE = 'This call is screened by an automated assistant and may be recorded.';
// Asked only when the owner has set a family phrase, after a valid access code (Requirement 27).
export const PURPOSE_PROMPT = 'Thanks. What is the call about?';
export const PHRASE_CHECK_FAILED_NOTE = 'Could not check the family phrase, so the call went to voicemail.';

export const NAME_OR_CODE_PROMPT = 'Thanks for calling. May I have your name, or your access code?';
// Asked instead while the owner has access codes switched off (Requirement 37.15).
export const NAME_ONLY_PROMPT = 'Thanks for calling. May I have your name?';
export const OWNER_RING_SECONDS = 20;

export const SORRY_SILENCE = 'Sorry, I did not hear you.';
// A lookup that is still running this long after the interview ends is treated as missing.
export const DEFAULT_LOOKUP_BOUND_MS = 3500;

export const HOLD_INTRO = 'Thank you. Please hold while I find the owner.';
export const HOLD_OPTIONS = 'Press 1 to leave a voicemail, or press 2 to request a callback.';
export const HOLD_MENU = HOLD_OPTIONS + ' Or stay on the line.';
// Each hold loop is short, so the owner's decision and the 45 second rule are noticed quickly.
export const HOLD_LOOP_SECONDS = 10;
export const MENU_SECONDS = 5;

// Requirement 13.6 and 43.5: a decoy call lasts at most 3 minutes (it was 10), and never past the call's own limit. A timer
// ends it at the limit (by REST), and each turn ends it a little early so the goodbye is spoken in time.
export const DECOY_MAX_MS = DEFAULT_ABUSE_LIMITS.decoySeconds * 1000;
export const DECOY_SOFT_STOP_MS = DECOY_MAX_MS - 20_000;
export const DECOY_LISTEN_SECONDS = 8;
export const DECOY_MAX_SILENT_TURNS = 3;

// Requirement 43.3: what a caller hears when the line is over its cap, and when a call runs out of time.
export const BUSY_LINE = 'Ghost Operator is busy. Please call back later.';
export const TIME_UP_LINE = 'Sorry, we have run out of time for this call. Goodbye.';
// The routes where a call past its length limit is ended. A bridged caller is on the owner's Dial, which has its own limit.
const LIMITED_ROUTES: ReadonlySet<string> = new Set(['code', 'purpose', 'phrase', 'textcode', 'answer', 'challenge', 'hold-wait', 'hold-key', 'after-queue', 'route', 'callback-confirm']);

export const VOICE_ROUTES = [
  'decoy-turn',
  'decoy-recording',
  'incoming',
  'code',
  'purpose',
  'phrase',
  'textcode',
  'answer',
  'partial',
  'challenge',
  'hold-wait',
  'hold-key',
  'after-queue',
  'route',
  'voicemail-done',
  'callback-confirm',
  'owner-whisper',
  'owner-accept',
  'owner-status',
  'dial-done',
  'guard-transcript',
] as const;
export type VoiceRoute = (typeof VOICE_ROUTES)[number];

export function isVoiceRoute(name: string): name is VoiceRoute {
  return (VOICE_ROUTES as readonly string[]).includes(name);
}

export interface FlowDeps {
  readonly config: TelephonyConfig;
  readonly store: OwnerStore;
  readonly now: () => number;
  readonly caps: CapTracker;
  // Needed to sign the owner's review link.
  readonly linkSecret: string;
  readonly lookups?: LookupSet;
  readonly networkSource?: NetworkSource;
  readonly allowLookup?: () => boolean;
  readonly lookupTimeoutMs?: number;
  // How long the end of the interview waits for the lookups (default 3.5 seconds).
  readonly lookupBoundMs?: number;
  readonly spoof?: SpoofConfig;
  // 911, 711 and relay numbers that skip the voice check (config/relay-exempt.json when not given).
  readonly relayExempt?: RelayExemptList;
  // Owner's name, if known, so an answer that names the owner counts as grounded.
  readonly ownerName?: string;
  readonly rest?: TwilioRest;
  readonly alerter?: Alerter;
  // Makes the short link codes for owner alerts (Requirement 39.10). Absent means alerts carry the long signed link.
  readonly shortLinks?: ShortLinker;
  // The caps on calls (Requirement 43). With none given the defaults apply and the counters are private to this flow.
  readonly limits?: AbuseLimits;
  readonly meters?: SafetyMeters;
  readonly sessions?: SessionStore;
  // The approved decoy lines. With none, decoy mode cannot start.
  readonly stallBank?: StallBank;
  // Task 13: the signed link of the owner's clip for a line, or undefined. Asked only inside decoy mode.
  // It already checks MIMIC_MODE, the consent record and that the clip exists.
  readonly mimicClipUrl?: (clipId: string) => string | undefined;
  readonly random?: () => number;
  // The value of LIVE_GUARD. The live call guard can run only when this is exactly "true" and the owner turned it on (Requirement 22.1).
  readonly guardEnv?: string;
  // The caller text check (Requirement 36). Off unless the config says on and a sender exists; none is built in.
  readonly callerText?: CallerTextDeps;
  // Called after a guard warning was saved, for the trusted contact alert (Requirement 23). Never awaited.
  readonly onGuardHit?: (call: CallRecord, hit: GuardHit) => void;
  // Called after any screened call was stored (decided at once, held, or decoyed), for the owner text alert (Requirement 35.17). Never awaited.
  readonly onScreened?: (call: CallRecord) => void;
  // Called after a call was recorded as blocked, for the trusted contact alert (Requirement 23). Never awaited.
  readonly onBlocked?: (call: CallRecord) => void;
  // Run n after ms, and return a function that cancels it. Tests pass a manual one.
  readonly schedule?: (ms: number, fn: () => void) => () => void;
}

// The real timer. It never keeps the process alive by itself.
export function realSchedule(ms: number, fn: () => void): () => void {
  const t = setTimeout(fn, ms);
  t.unref();
  return () => clearTimeout(t);
}

export interface CallFlow {
  // Returns a complete TwiML document.
  handle(route: VoiceRoute, query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string>;
  // The owner's decision on the review card was saved. Act on the live caller (Requirement 6.3 and 6.4).
  onOwnerDecision(callId: string, action: OwnerAction): Promise<void>;
  // The owner tapped "End the call" on a guard warning. True when Twilio was asked to end the live call.
  endCall(callId: string): Promise<boolean>;
}

export const CALLS_PER_HOUR = 10;

// A recording link is kept only if it is an https link on twilio.com.
function isTwilioHttps(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && (u.hostname === 'twilio.com' || u.hostname.endsWith('.twilio.com'));
  } catch {
    return false;
  }
}

export function createCallFlow(deps: FlowDeps): CallFlow {
  const cfg = deps.config;
  const base = (cfg.publicBaseUrl ?? '').replace(/\/+$/, '');
  const sessions = deps.sessions ?? createSessionStore(deps.now);
  const schedule = deps.schedule ?? realSchedule;
  const limits = deps.limits ?? DEFAULT_ABUSE_LIMITS;
  const meters = deps.meters ?? createSafetyMeters(limits);
  const callMaxMs = limits.callSeconds * 1000;
  const decoyMaxMs = Math.min(limits.decoySeconds * 1000, callMaxMs);
  const allowLookup = deps.allowLookup ?? ((): boolean => deps.caps.tryConsume('lookups', 1, deps.now()));
  // If the exempt list cannot be read, the check runs with no exempt numbers. The spoken
  // relay announcement still exempts a caller (the engine reads it from the answers).
  const relayExempt: RelayExemptList | undefined = deps.relayExempt ?? (() => {
    const r = loadRelayExempt();
    return r.ok ? r.value : undefined;
  })();

  const url = (name: string, params: Readonly<Record<string, string>> = {}): string => {
    const qs = new URLSearchParams(params).toString();
    return base + '/voice/' + name + (qs === '' ? '' : '?' + qs);
  };

  // --- Records ---

  const callInfo = (s: CallSession): CallInfo => {
    // The name the caller said, with any spoken code taken out (Requirement 35.14).
    const said = s.slots.name?.text;
    const saidName = said === undefined ? '' : removeSpokenCode(said).replace(/\s+/g, ' ').trim().slice(0, 80);
    return {
      to: s.to,
      callSid: s.callSid,
      forwardedFrom: s.forwardedFrom,
      stirVerstat: s.stirVerstat,
      fromCity: s.fromCity,
      fromState: s.fromState,
      codeResult: s.codeResult,
      ...(s.numberConfirmed ? { numberConfirmed: true } : {}),
      ...(saidName === '' ? {} : { saidName }),
    };
  };

  // A call was stored. The owner text alert (off unless configured) hears about it; a failure never touches the call.
  function noticeScreened(callId: string): void {
    const call = deps.store.get().calls[callId];
    if (call === undefined || deps.onScreened === undefined) return;
    try {
      deps.onScreened(call);
    } catch {
      // A failing notice never touches the call.
    }
  }

  // Every spoken line is also kept in the transcript (Requirement 4.7).
  function say(s: CallSession, text: string): string {
    s.transcript.push({ speaker: 'operator', text });
    return tw.say(text);
  }

  function patchCall(callId: string, change: (c: CallRecord) => CallRecord): void {
    const state = deps.store.get();
    const call = state.calls[callId];
    if (call === undefined) return;
    deps.store.set({ ...state, calls: { ...state.calls, [callId]: change(call) } });
  }

  function callbackFromSlots(s: CallSession): string | undefined {
    const said = s.slots.callback?.text;
    return said === undefined ? undefined : callbackNumberFrom(said);
  }

  // A call that was decided without holding the caller (list, code, rules).
  function recordImmediate(
    s: CallSession,
    signals: Signals,
    action: 'connect' | 'block' | 'voicemail',
    recommendation = decide(signals),
    liveNote?: string,
  ): void {
    s.signals = signals;
    const call: CallRecord = {
      id: s.callId,
      simulated: false,
      receivedAt: s.startedAt,
      holdStartedAt: s.startedAt,
      signals,
      recommendation,
      transcript: [...s.transcript],
      status: 'decided',
      decided: { action, at: deps.now(), source: 'rules' },
      callbackNumber: callbackFromSlots(s),
      telephony: callInfo(s),
      liveNote,
    };
    deps.store.set(addCall(deps.store.get(), call));
    noticeScreened(s.callId);
    if (action === 'block') noticeBlocked(s.callId);
  }

  function noticeBlocked(callId: string): void {
    const call = deps.store.get().calls[callId];
    if (call === undefined || deps.onBlocked === undefined) return;
    try {
      deps.onBlocked(call);
    } catch {
      // A failing notice never touches the call.
    }
  }

  // --- Call length (Requirement 43.5) ---

  const timeLeftMs = (s: CallSession): number => callMaxMs - (deps.now() - s.startedAt);
  // Seconds for a Dial or a Connect call to the owner. This is the cap on the connected conversation, which is not part of the
  // time Ghost Operator spends with the caller, so it does not shrink as the screening time is used.
  const dialSeconds = (): number => limits.connectedSeconds;
  const callExpired = (s: CallSession): boolean => s.phase !== 'bridged' && timeLeftMs(s) <= 0;
  // A decoy ends at its own limit or the call's, whichever comes first.
  const decoyDeadline = (s: CallSession): number => Math.min((s.decoyStartedAt ?? s.startedAt) + decoyMaxMs, s.startedAt + callMaxMs);

  function timeUpVerbs(s: CallSession): string {
    s.phase = 'ended';
    s.cancelTimer?.();
    s.cancelTimer = undefined;
    return say(s, TIME_UP_LINE) + tw.hangup();
  }

  // --- Spoken pieces (each returns TwiML verbs, not a whole document) ---

  function goodbyeBlocked(s: CallSession): string {
    s.phase = 'blocked';
    return say(s, 'We cannot take your call. Goodbye.') + tw.hangup();
  }

  // Voicemail: up to 2 minutes (Requirement 7.1). Only a caller who is sent
  // here is recorded, and the notice at the start of the call covered it.
  function voicemailVerbs(callId: string | undefined, lead?: string): string {
    // The recording is cut to the time left in the call, but never under 10 seconds (Requirement 43.5).
    const session = callId === undefined ? undefined : sessions.get(callId);
    const maxLength = session === undefined ? 120 : Math.min(120, Math.max(10, Math.floor(timeLeftMs(session) / 1000)));
    return (
      tw.say((lead === undefined ? '' : lead + ' ') + 'Please leave your message after the tone. You have up to two minutes. Press pound when you are done.') +
      tw.record({
        maxLength,
        finishOnKey: '#',
        playBeep: 'true',
        action: url('voicemail-done', callId === undefined ? {} : { callId }),
      }) +
      tw.say('We did not get a message. Goodbye.') +
      tw.hangup()
    );
  }

  // Connect now, for an allow-listed number or a valid access code. The owner's
  // phone rings from the Ghost Operator number (saved in their contacts) and a
  // whisper plays first. If they do not take it, the caller goes to voicemail.
  function connectNowVerbs(s: CallSession): string {
    if (cfg.ownerNumber === undefined || cfg.ghostNumber === undefined) {
      return voicemailVerbs(s.callId, 'The owner cannot be reached right now.');
    }
    s.phase = 'connecting';
    return (
      say(s, 'Connecting you now.') +
      tw.dial(
        { callerId: cfg.ghostNumber, timeout: OWNER_RING_SECONDS, timeLimit: dialSeconds(), action: url('dial-done', { callId: s.callId }) },
        tw.number(cfg.ownerNumber, { url: url('owner-whisper', { callId: s.callId, mode: 'direct' }) }),
      )
    );
  }

  function codePromptVerbs(s: CallSession, lead?: string): string {
    // A caller turned away as busy never hears a question (Requirement 43.3).
    if (s.busy === true) return busyEndVerbs();
    const text = lead ?? (getSettings(deps.store.get()).codesOn ? NAME_OR_CODE_PROMPT : NAME_ONLY_PROMPT);
    s.transcript.push({ speaker: 'operator', text });
    return (
      tw.gather(
        { input: 'dtmf speech', finishOnKey: '#', timeout: 6, speechTimeout: 'auto', action: url('code', { callId: s.callId }) },
        tw.say(text),
      ) + tw.redirect(url('code', { callId: s.callId, silent: '1' }))
    );
  }

  // The busy line (Requirement 43.3): one Say inside a keypad-only gather, so a caller who knows an access code can still type it,
  // then a hang up. No speech recognition, no lookup, no hold, no stored call and no alert.
  function busyVerbs(s: CallSession, now: number): string {
    s.busy = true;
    meters.busy.take('busy', now);
    return tw.gather({ input: 'dtmf', finishOnKey: '#', timeout: 5, action: url('code', { callId: s.callId, busy: '1' }) }, tw.say(BUSY_LINE)) + tw.hangup();
  }

  function busyEndVerbs(): string {
    return tw.say(BUSY_LINE) + tw.hangup();
  }

  // --- 5.1 Incoming call ---

  async function incoming(fields: Readonly<Record<string, string>>): Promise<string> {
    const parsed = parseInbound(fields);
    if (!parsed.ok) return tw.say('Sorry, this call cannot be taken. Goodbye.') + tw.hangup();
    const c = parsed.call;
    const now = deps.now();
    const s = sessions.create({
      callSid: c.callSid,
      from: c.from,
      to: c.to,
      forwardedFrom: c.forwardedFrom,
      stirVerstat: c.stirVerstat,
      stir: c.stir,
      fromCity: c.fromCity,
      fromState: c.fromState,
      startedAt: now,
      // Lookups cost money, so they start only after the line and number caps below let the call in.
      lookup: Promise.resolve(EMPTY_BUNDLE),
    });
    // Requirement 1.4: every caller hears the notice before any question.
    const notice = say(s, RECORDING_NOTICE);
    const list = listMatchFor(deps.store.get(), c.from);
    const listSignals: Signals = { from: c.from, stir: c.stir, listMatch: list };

    // Requirement 5.2: a block-listed number ends politely and is logged.
    if (list === 'block') {
      const bye = goodbyeBlocked(s);
      recordImmediate(s, listSignals, 'block');
      return notice + bye;
    }
    // Requirement 5.1: an allow-listed number connects without holding.
    if (list === 'allow') {
      recordImmediate(s, listSignals, 'connect');
      return notice + connectNowVerbs(s);
    }
    // Requirement 36.11, 36.12: a number the caller confirmed by text is shown as confirmed. It rings through only when the
    // owner chose that, and never when the caller ID failed verification.
    const nowState = deps.store.get();
    s.numberConfirmed = isRegistered(nowState, c.from);
    if (s.numberConfirmed && getSettings(nowState).confirmedRingThrough && c.stir !== 'failed') {
      recordImmediate(s, listSignals, 'connect', decide(listSignals), 'This number was confirmed by text before, and you chose to ring confirmed numbers through.');
      return notice + connectNowVerbs(s);
    }
    // Requirement 43.3 and 43.4: past the line's hour or day limit, or this number's day limit, the call hears the busy line.
    // The number's day limit is checked first and the three counts are taken together, so one number cannot use up the line.
    const numberKey = 'from:' + c.from;
    if (!meters.numberDay.would(numberKey, now) || !meters.lineHour.would(LINE_KEY, now) || !meters.lineDay.would(LINE_KEY, now)) {
      return busyVerbs(s, now);
    }
    meters.numberDay.take(numberKey, now);
    meters.lineHour.take(LINE_KEY, now);
    meters.lineDay.take(LINE_KEY, now);
    s.lookup = startLookups(
      { lookups: deps.lookups, networkSource: deps.networkSource, allowLookup, timeoutMs: deps.lookupTimeoutMs },
      c.from,
      now,
    );
    // Requirement 11.1: a spent minutes cap, or a number that keeps calling, means no interview and no hold.
    // The code prompt stays, so a valid access code still connects (grounding rule 2).
    if (deps.caps.isHit('minutes', now)) s.voicemailOnlyWhy = 'The daily minutes cap was reached, so the caller went straight to voicemail.';
    else if (!meters.numberHour.take(numberKey, now)) s.voicemailOnlyWhy = 'This number called more than ' + limits.numberCallsPerHour + ' times in an hour, so the caller went straight to voicemail.';
    return notice + codePromptVerbs(s);
  }

  // --- 3.1 to 3.4 Access code ---

  async function code(query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    consumeMinutes(s);
    if (s.phase !== 'code') return voicemailVerbs(s.callId);
    const digits = (fields['Digits'] ?? '').trim();
    const speech = s.busy === true ? '' : (fields['SpeechResult'] ?? '').trim();
    const input = digits !== '' ? codeInputFromDigits(digits) : speech !== '' ? codeInputFromSpeech(speech) : null;

    // Requirement 37.15: with access codes switched off nothing typed or said is checked or counted as a code.
    if (input !== null && getSettings(deps.store.get()).codesOn) {
      const now = deps.now();
      // Requirement 35.2: while code entry is paused for everyone, nothing is checked and nothing is said about codes.
      // The caller is screened like a caller with no code. What was typed or said is dropped, not kept as a name,
      // because a code spoken as one word is a code.
      if (codeEntryPaused(deps.store.get().codeGuard, now)) {
        s.codeResult = 'paused';
        return startInterview(s);
      }
      const numberState = numberStateOf(deps.store.get(), s.from);
      const codes = deps.store.get().codes;
      const wrongBefore = s.codeState.wrongOnCall;
      let first: CodeCheckResult | undefined;
      let valid: CodeCheckResult | undefined;
      for (const candidate of input.candidates) {
        const r = checkCode({ input: candidate, codes, callState: s.codeState, numberState, now });
        first ??= r;
        if (r.outcome.outcome === 'valid') {
          valid = r;
          break;
        }
      }
      const result = valid ?? first;
      if (result !== undefined) {
        // A lone word that is not a code is never counted as a wrong try.
        if (valid !== undefined || input.counts) {
          s.codeState = result.callState;
          deps.store.set(withNumberState(deps.store.get(), s.from, result.numberState, now));
          // A code that was typed and not accepted: wrong, or refused because this call or number is locked.
          if (valid === undefined) s.codeResult = 'wrong';
        }
        // Requirement 35.1: a wrong entry that was really checked counts across all callers.
        if (valid === undefined && input.counts && result.callState.wrongOnCall > wrongBefore) recordGlobalWrongEntry(now);
        const outcome = result.outcome.outcome;
        // The code itself is never put in the transcript (Requirement 3.5).
        if (outcome === 'valid' && valid !== undefined) return validCode(s, valid);
        if (input.counts) {
          if (outcome === 'call_locked' || outcome === 'number_locked') {
            return startInterview(s, 'I cannot take any more codes on this call.');
          }
          return codePromptVerbs(s, 'That code did not work. Please try again, or say your name.');
        }
      }
    }
    // Silence at the first prompt: ask once more, then move on (Requirement 4.3).
    if (digits === '' && speech === '' && s.codeSilences === 0) {
      s.codeSilences = 1;
      return codePromptVerbs(s, SORRY_SILENCE + ' ' + (getSettings(deps.store.get()).codesOn ? NAME_OR_CODE_PROMPT : NAME_ONLY_PROMPT));
    }
    // Not a code. A spoken answer is the caller's name (Requirement 4.1).
    const spokenName = digits === '' && speech !== '' ? speech : undefined;
    if (spokenName !== undefined) {
      const offer = await offerTextCheck(s, spokenName);
      if (offer !== undefined) return offer;
    }
    return startInterview(s, undefined, spokenName);
  }

  // --- Caller text check (Requirement 36.8 to 36.12), off unless configured and a sender exists ---

  const TEXT_SENT_PROMPT = 'I sent a text with a 6 digit code to the phone number you are using for this call. Please type it now, then press pound. Or press pound to skip.';

  function textCodeVerbs(s: CallSession, lead: string): string {
    s.transcript.push({ speaker: 'operator', text: lead });
    return (
      tw.gather({ input: 'dtmf', finishOnKey: '#', timeout: 10, action: url('textcode', { callId: s.callId }) }, tw.say(lead)) +
      tw.redirect(url('textcode', { callId: s.callId, silent: '1' }))
    );
  }

  // Send the caller a code by text, when every setting allows it. Returns undefined when nothing was sent, so the call
  // goes on to the screening questions exactly as before. A number that is locked, or code entry that is paused, gets no text.
  async function offerTextCheck(s: CallSession, spokenName: string): Promise<string | undefined> {
    const ct = deps.callerText;
    if (ct === undefined || s.textTried || s.numberConfirmed || s.codeState.callLocked) return undefined;
    const now = deps.now();
    const state = deps.store.get();
    // The owner's switch (Requirement 37.15). The environment settings still have to be met as well.
    if (!getSettings(state).callerTextCheck) return undefined;
    if (codeEntryPaused(state.codeGuard, now)) return undefined;
    const ns = numberStateOf(state, s.from);
    if ((ns.lockedUntil !== undefined && now < ns.lockedUntil) || ns.wrongTimes.filter((t) => t > now - 24 * 60 * 60 * 1000).length >= 3) return undefined;
    const d = decideCallerText(ct.config, { state, to: s.from, callAlreadyTexted: s.textTried, senderExists: ct.sender !== undefined, now });
    if (!d.send || ct.sender === undefined) return undefined;
    s.textTried = true;
    // Count before sending, so two calls at once cannot both pass a limit; give it back if the send fails.
    deps.store.set(recordCallerText(state, s.from, now));
    const made = makeTextCode(now);
    const ok = await dispatchCallerText(ct.sender, d.from, d.to, callerTextBody(made.value));
    if (!ok) {
      deps.store.set(undoCallerText(deps.store.get(), s.from, now));
      return undefined;
    }
    s.textCode = made.record;
    s.pendingName = spokenName;
    s.phase = 'textcode';
    return textCodeVerbs(s, TEXT_SENT_PROMPT);
  }

  async function textcode(query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    consumeMinutes(s);
    const record = s.textCode;
    if (s.phase !== 'textcode' || record === undefined) return resume(s);
    const goOn = (lead?: string): Promise<string> => {
      s.textCode = undefined;
      return startInterview(s, lead, s.pendingName);
    };
    const typed = (fields['Digits'] ?? '').replace(/\D/g, '').slice(0, 12);
    // Silence or pound only: the caller skips the check.
    if (typed === '') return goOn();
    const now = deps.now();
    if (codeEntryPaused(deps.store.get().codeGuard, now)) return goOn();
    const wrongBefore = s.codeState.wrongOnCall;
    const r = checkCode({ input: typed, codes: [record], callState: s.codeState, numberState: numberStateOf(deps.store.get(), s.from), now });
    s.codeState = r.callState;
    deps.store.set(withNumberState(deps.store.get(), s.from, r.numberState, now));
    if (r.outcome.outcome === 'valid') {
      // The number is confirmed. Screening goes on: this never connects the call by itself.
      s.numberConfirmed = true;
      deps.store.set(markRegistered(deps.store.get(), s.from, now));
      return goOn('Thank you.');
    }
    // A wrong text code is a wrong code entry for the call, the number and everyone (Requirement 36.10).
    if (r.callState.wrongOnCall > wrongBefore) {
      s.codeResult = 'wrong';
      recordGlobalWrongEntry(now);
    }
    if (r.outcome.outcome === 'call_locked' || r.outcome.outcome === 'number_locked') return goOn('I cannot take any more codes on this call.');
    return textCodeVerbs(s, 'That code did not work. Please try again, or press pound to skip.');
  }

  // Count one wrong entry for all callers. The entry that starts a pause tells the owner, once (Requirement 35.3).
  function recordGlobalWrongEntry(now: number): void {
    const state = deps.store.get();
    const r = recordWrongEntry(state.codeGuard, now);
    const counted = noteWrongEntry({ ...state, codeGuard: r.guard }, now);
    deps.store.set(r.justTripped ? notePause(counted, now, r.pauseMs ?? 0) : counted);
    if (!r.justTripped || deps.alerter === undefined || base === '') return;
    try {
      void deps.alerter.alert(buildCodesPausedAlert({ baseUrl: base, pauseMs: r.pauseMs })).catch(() => undefined);
    } catch {
      // A failed alert changes nothing: the pause is already saved.
    }
  }

  function validCode(s: CallSession, result: CodeCheckResult): string {
    const outcome = result.outcome;
    if (outcome.outcome !== 'valid') return voicemailVerbs(s.callId);
    s.codeResult = 'valid';
    // A valid code lets a caller through even when the line was busy (Requirement 43.3).
    s.busy = false;
    // Requirement 35.12: a one-time code is spent now, before anything else can happen, so a second call cannot use it.
    deps.store.set(markCodeSpent(deps.store.get(), outcome.codeId, deps.now()));
    s.accessCodeName = outcome.name;
    s.phraseCodeId = outcome.codeId;
    // Requirement 27: with a family phrase set, a caller the code let in is first asked what the call is about.
    // With none set (or if the store cannot be read) the flow below is exactly what it was before this feature.
    let phraseSet: boolean;
    try {
      phraseSet = deps.store.get().familyPhrase !== undefined && getSettings(deps.store.get()).familyPhraseOn;
    } catch {
      return phraseUnavailable(s);
    }
    if (phraseSet) {
      s.phase = 'purpose';
      return purposeVerbs(s);
    }
    const signals: Signals = { from: s.from, stir: s.stir, accessCode: { valid: true, name: outcome.name } };
    // Requirement 3.2: connect without more screening, and log which code was used (its name, never its value).
    recordImmediate(s, signals, 'connect');
    return connectNowVerbs(s);
  }

  // --- Family phrase (Requirement 27) ---
  // After a valid code, with a phrase set: "What is the call about?" is read with the same pressure rules as screening.
  // No match: connect as for any valid code. Match: the family question, up to 2 tries. Wrong, silent or unreadable:
  // voicemail, never a block. Any error: voicemail, never a silent connect. The answer, its hash and the code are never
  // put in TwiML, a URL, a log line, an alert or the call record.

  function purposeVerbs(s: CallSession, lead?: string): string {
    const text = (lead === undefined ? '' : lead + ' ') + PURPOSE_PROMPT;
    s.transcript.push({ speaker: 'operator', text });
    return (
      tw.gather(
        { input: 'speech', timeout: 6, speechTimeout: 'auto', action: url('purpose', { callId: s.callId }) },
        tw.say(text),
      ) + tw.redirect(url('purpose', { callId: s.callId, silent: '1' }))
    );
  }

  function phraseVerbs(s: CallSession, lead?: string): string {
    const question = deps.store.get().familyPhrase?.question ?? '';
    const text = (lead === undefined ? '' : lead + ' ') + question + ' ' + FAMILY_PHRASE_PROMPT_SUFFIX;
    s.transcript.push({ speaker: 'operator', text });
    return (
      tw.gather(
        { input: 'speech', timeout: 8, speechTimeout: 'auto', action: url('phrase', { callId: s.callId }) },
        tw.say(text),
      ) + tw.redirect(url('phrase', { callId: s.callId, silent: '1' }))
    );
  }

  const cleanSpeech = (fields: Readonly<Record<string, string>>): string => (fields['SpeechResult'] ?? '').replace(/[\u2014\u2013]/g, ' ').trim().slice(0, 300);

  function phraseSignals(s: CallSession, extra: Partial<Signals> = {}): Signals {
    const words = s.purposeWords ?? '';
    return {
      from: s.from,
      stir: s.stir,
      accessCode: { valid: true, name: s.accessCodeName ?? 'access code', ...(s.phraseCodeId !== undefined ? { id: s.phraseCodeId } : {}) },
      stated: { text: removeSpokenCode(words), pressure: detectPressure(words) },
      ...extra,
    };
  }

  // What an alert says about this call: from the stored record when there is one, else only the number.
  function alertFactsOf(callId: string, from: string, extra: Partial<AlertFacts> = {}): AlertFacts {
    const call = deps.store.get().calls[callId];
    return { ...(call === undefined ? { number: from } : alertFactsFromCall(call)), ...extra };
  }

  function alertPhrase(s: CallSession, why: 'failed' | 'error', codeMayHaveLeaked: boolean): void {
    if (deps.alerter === undefined || base === '') return;
    try {
      const facts = alertFactsOf(s.callId, s.from);
      void deps.alerter.alert(buildPhraseAlert({ callId: s.callId, baseUrl: base, secret: deps.linkSecret, now: deps.now(), why, codeMayHaveLeaked, facts, shortLinks: deps.shortLinks })).catch(() => undefined);
    } catch {
      // A link secret that is too short cannot sign a link. The call is still in voicemail and in the log.
    }
  }

  // Anything went wrong while asking or checking: voicemail with the reason. Never a block, never a connect.
  function phraseUnavailable(s: CallSession): string {
    try {
      const signals = phraseSignals(s);
      const decision = {
        action: 'voicemail' as const,
        risk: 'high' as const,
        reasons: ['The call went to voicemail because Ghost Operator could not check the family phrase.'],
      };
      s.signals = signals;
      s.decision = decision;
      const out = sendToVoicemail(s, signals, decision, PHRASE_CHECK_FAILED_NOTE);
      alertPhrase(s, 'error', false);
      return out;
    } catch {
      s.phase = 'voicemail';
      s.routeTo = 'voicemail';
      return voicemailVerbs(s.callId);
    }
  }

  async function purpose(query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    consumeMinutes(s);
    if (s.phase !== 'purpose') return resume(s);
    const said = cleanSpeech(fields);
    // After 6 seconds of silence ask once more, then go on with no words (nothing was said that trips a rule).
    if (said === '' && s.purposeSilences === 0) {
      s.purposeSilences = 1;
      return purposeVerbs(s, SORRY_SILENCE);
    }
    try {
      s.purposeWords = said;
      if (said !== '') s.transcript.push({ speaker: 'caller', text: removeSpokenCode(said) });
      const state = deps.store.get();
      const codeId = s.phraseCodeId ?? '';
      const now = deps.now();
      const gate = phraseGate({ record: state.familyPhrase, accessCodeValid: true, words: said, failureTimes: failuresFor(state, codeId, now), now });
      if (gate.action === 'none') {
        // Nothing the pressure rules read: connect exactly as for any valid code.
        recordImmediate(s, phraseSignals(s), 'connect');
        return connectNowVerbs(s);
      }
      if (gate.action === 'locked') {
        // The code used its 5 failed tries today and this caller asks for money: voicemail with no question and no more guesses.
        const signals = phraseSignals(s, { familyPhrase: { outcome: 'locked' } });
        const decision = decide(signals);
        s.signals = signals;
        s.decision = decision;
        return sendToVoicemail(s, signals, decision, FAMILY_PHRASE_LOCKED_REASON);
      }
      s.phraseBase = [...gate.failureTimes];
      s.phase = 'phrase';
      return phraseVerbs(s);
    } catch {
      return phraseUnavailable(s);
    }
  }

  async function phrase(query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    consumeMinutes(s);
    // A call that never gave a valid code is never in this phase, so the question cannot be probed from here.
    if (s.phase !== 'phrase') return resume(s);
    try {
      const said = cleanSpeech(fields);
      s.phraseSays.push(said);
      const state = deps.store.get();
      const codeId = s.phraseCodeId ?? '';
      const now = deps.now();
      const run = runFamilyPhrase({
        record: state.familyPhrase,
        accessCodeValid: true,
        codeId,
        words: s.purposeWords ?? '',
        says: s.phraseSays,
        failureTimes: s.phraseBase,
        now,
      });
      if (run.outcome === 'none' || run.outcome === 'locked') {
        // The phrase was removed while the caller was on the line: connect as for any valid code.
        recordImmediate(s, phraseSignals(s), 'connect');
        return connectNowVerbs(s);
      }
      // Each wrong or silent try is counted at once, so hanging up between tries does not give free guesses.
      deps.store.set(recordFamilyFailures(state, codeId, run.failureTimes, now));
      if (run.outcome === 'passed') {
        const signals = phraseSignals(s, { familyPhrase: { outcome: 'passed' } });
        const decision = decide(signals);
        recordImmediate(s, signals, 'connect', decision);
        return connectNowVerbs(s);
      }
      if (run.canTryAgain) return phraseVerbs(s, said === '' ? SORRY_SILENCE : 'That was not right.');
      const signals = phraseSignals(s, { familyPhrase: { outcome: run.outcome } });
      const decision = decide(signals);
      s.signals = signals;
      s.decision = decision;
      const out = sendToVoicemail(s, signals, decision, FAMILY_PHRASE_REASON + '.');
      alertPhrase(s, 'failed', s.phraseBase.length < 5 && run.failureTimes.length >= 5);
      return out;
    } catch {
      return phraseUnavailable(s);
    }
  }

  // --- 5.2 Screening interview (Requirement 4) ---

  function questionVerbs(s: CallSession, text: string, slot: string): string {
    s.transcript.push({ speaker: 'operator', text });
    // For the voice check: when this question went out and when Twilio first reports speech after it.
    s.promptSentAt = deps.now();
    s.promptSeconds = estimatePromptSeconds(text);
    s.firstPartialAt = undefined;
    s.promptSeq += 1;
    // A callback number may be said or typed.
    const keypad = slot === 'callback';
    return (
      tw.gather(
        {
          input: keypad ? 'dtmf speech' : 'speech',
          finishOnKey: keypad ? '#' : undefined,
          timeout: 6,
          speechTimeout: 'auto',
          action: url('answer', { callId: s.callId }),
          partialResultCallback: url('partial', { callId: s.callId, q: String(s.promptSeq) }),
          partialResultCallbackMethod: 'POST',
        },
        tw.say(text),
      ) + tw.redirect(url('answer', { callId: s.callId, silent: '1' }))
    );
  }

  async function startInterview(s: CallSession, lead?: string, firstAnswer?: string): Promise<string> {
    if (s.busy === true) return busyEndVerbs();
    s.phase = 'interview';
    if (s.voicemailOnlyWhy !== undefined) return finishInterview(s);
    s.interviewStartedAt = deps.now();
    if (firstAnswer !== undefined) {
      const said = firstAnswer.replace(/[\u2014\u2013]/g, ' ').trim().slice(0, 300);
      s.transcript.push({ speaker: 'caller', text: said });
      s.slots = recordAnswer(s.slots, 'name', said);
      s.asked = 1;
    }
    return askNext(s, lead);
  }

  // The engine picks the next question from the approved bank, or says the
  // interview is over (6 questions or 90 seconds, Requirement 4.2).
  async function askNext(s: CallSession, lead?: string): Promise<string> {
    const elapsed = deps.now() - (s.interviewStartedAt ?? s.startedAt);
    const next = pickNextQuestion(s.slots, defaultBank, s.asked, elapsed);
    if (next === null) return finishInterview(s);
    s.pending = { slot: next.slot, text: next.text };
    s.asked += 1;
    s.repeated = false;
    return questionVerbs(s, (lead === undefined ? '' : lead + ' ') + next.text, next.slot);
  }

  async function answer(query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    consumeMinutes(s);
    if (s.phase !== 'interview') return resume(s);
    const pending = s.pending;
    if (pending === undefined) return askNext(s);
    const text = ((fields['Digits'] ?? '') !== '' ? fields['Digits'] ?? '' : fields['SpeechResult'] ?? '').replace(/[\u2014\u2013]/g, ' ').trim().slice(0, 300);
    // Requirement 4.3: after 6 seconds of silence, ask once more, then move on.
    if (text === '' && !s.repeated) {
      s.repeated = true;
      return questionVerbs(s, SORRY_SILENCE + ' ' + pending.text, pending.slot);
    }
    if (text !== '') {
      s.transcript.push({ speaker: 'caller', text });
      const t = timingFor(s.promptSentAt, s.promptSeconds, s.firstPartialAt);
      if (t !== undefined) s.botTiming[pending.slot] = t;
    }
    s.slots = recordAnswer(s.slots, pending.slot, text);
    s.pending = undefined;
    return askNext(s);
  }

  // Twilio reports speech while the caller is still talking. Only the first report per question is kept.
  // The URL carries the prompt number (q). A late report for an earlier prompt is ignored, so it cannot
  // become the first report of the next question (Requirement 20.4).
  function partial(query: URLSearchParams): string {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s !== undefined && s.phase === 'interview' && s.firstPartialAt === undefined && query.get('q') === String(s.promptSeq)) {
      s.firstPartialAt = deps.now();
    }
    return '';
  }

  // --- Voice bot check (Requirement 20) ---
  // The engine scores, picks the challenge and grades it. This only gathers its input and speaks its output.

  const botInputFor = (s: CallSession): BotInput => ({
    callId: s.callId,
    from: s.from,
    answers: botAnswersFrom(s.slots, s.botTiming),
    ownerName: deps.ownerName,
    exempt: relayExempt,
  });

  function challengeVerbs(s: CallSession, challenge: Challenge): string {
    s.phase = 'challenge';
    s.transcript.push({ speaker: 'operator', text: challenge.text });
    return (
      tw.gather(
        { input: 'dtmf speech', numDigits: 1, timeout: 8, speechTimeout: 'auto', action: url('challenge', { callId: s.callId }) },
        tw.say(challenge.text),
      ) + tw.redirect(url('challenge', { callId: s.callId, silent: '1' }))
    );
  }

  async function challengeStep(query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    consumeMinutes(s);
    if (s.phase !== 'challenge') return resume(s);
    const answered = challengeAnswerFrom(fields);
    if (answered.kind === 'keypad') s.transcript.push({ speaker: 'caller', text: '(pressed ' + answered.digit + ')' });
    else if (answered.kind === 'voice') s.transcript.push({ speaker: 'caller', text: answered.text });
    const out = runBotCheck({ ...botInputFor(s), challengeAnswer: answered, repeatsUsed: s.botRepeats });
    // The caller asked to hear it again: the engine keeps it pending, once.
    if (out.challenge !== undefined) {
      s.botRepeats += 1;
      return challengeVerbs(s, out.challenge);
    }
    s.phase = 'interview';
    return finishInterview(s, out);
  }

  // Wait for the lookups (bounded), build the signals, and ask the engine.
  // `checked` is the voice check result after a challenge; without it the check runs here.
  async function finishInterview(s: CallSession, checked?: BotCheckOutput): Promise<string> {
    const now = deps.now();
    const bundle = await boundedBundle(s.lookup, deps.lookupBoundMs ?? DEFAULT_LOOKUP_BOUND_MS);
    const base = liveSignals({
      from: s.from,
      stir: s.stir,
      bundle,
      ownerNumber: cfg.ownerNumber,
      spoof: deps.spoof,
      answers: answersBySlot(s.slots),
    });
    const withoutBot: Signals = {
      ...base,
      stated: { text: s.slots.reason?.text ?? '', pressure: detectPressure(allAnswerText(s.slots)) },
      evasive: detectEvasive(s.slots),
    };
    // Requirement 13.1 to 13.3: only code rules can start the decoy, only with decoy mode on,
    // and not when the daily minutes cap is used up. A decoy call skips the voice check.
    const scam = assessScam(withoutBot, cfg.decoyOn && deps.stallBank !== undefined && s.voicemailOnlyWhy === undefined && !deps.caps.isHit('minutes', now));
    if (scam.highConfidence) {
      const decision = decideWithCaps(withoutBot, deps.caps, now);
      s.signals = withoutBot;
      s.decision = decision;
      return startDecoy(s, withoutBot, decision);
    }
    // Requirement 20: a caller already bound for voicemail by a cap or limit gets no challenge.
    const out = checked ?? (s.voicemailOnlyWhy === undefined ? runBotCheck(botInputFor(s)) : undefined);
    // 20.2: in the uncertain middle band, ask the one call-tied question before deciding.
    if (out?.challenge !== undefined) return challengeVerbs(s, out.challenge);
    const signals: Signals = out === undefined ? withoutBot : { ...withoutBot, bot: out.result };
    const decision = decideWithCaps(signals, deps.caps, now);
    s.signals = signals;
    s.decision = decision;
    // The caller chose voicemail at the challenge: that is their choice, not a score.
    if (out?.result.challenge === 'chose_voicemail') return sendToVoicemail(s, signals, decision, 'The caller chose voicemail at the short question.');
    // 20.3: a score that stays high after the challenge goes to voicemail with its reasons (the engine says so).
    if (out !== undefined && !out.result.exempt && out.result.voicemail && decision.action === 'voicemail') {
      return sendToVoicemail(s, signals, decision, 'The voice check score stayed high, so the caller went to voicemail. See the score and reasons.');
    }
    return conclude(s, signals, decision);
  }

  function sendToVoicemail(s: CallSession, signals: Signals, decision: NonNullable<CallSession['decision']>, note: string): string {
    s.phase = 'voicemail';
    s.routeTo = 'voicemail';
    recordImmediate(s, signals, 'voicemail', decision, note);
    return voicemailVerbs(s.callId);
  }

  function conclude(s: CallSession, signals: Signals, decision: NonNullable<CallSession['decision']>): string {
    if (decision.action === 'block') {
      recordImmediate(s, signals, 'block', decision);
      return goodbyeBlocked(s);
    }
    if (decision.action === 'connect') {
      recordImmediate(s, signals, 'connect', decision);
      return connectNowVerbs(s);
    }
    // Holding costs paid minutes, so with a cap or a limit reached the caller goes to voicemail instead.
    const why = s.voicemailOnlyWhy ?? (deps.caps.isHit('minutes', deps.now()) ? 'The daily minutes cap was reached, so the caller went straight to voicemail.' : undefined);
    if (why !== undefined) {
      s.phase = 'voicemail';
      s.routeTo = 'voicemail';
      recordImmediate(s, signals, 'voicemail', decision, why);
      return voicemailVerbs(s.callId);
    }
    return holdVerbs(s);
  }

  // --- 5.3 Hold queue (Requirement 6.1 and 6.6) ---

  // Tell the owner a caller is waiting. The alert holds only a signed link: no
  // number, name or words (alerts.ts). A failed alert changes nothing, because
  // the 45 second rule still applies.
  function alertOwner(s: CallSession): void {
    if (deps.alerter === undefined || base === '') return;
    try {
      // The facts are for the email and the push number: the stored call record, with no transcript and no access code value.
      const facts = alertFactsOf(s.callId, s.from);
      const alert = buildAlert({ callId: s.callId, baseUrl: base, secret: deps.linkSecret, now: deps.now(), facts, shortLinks: deps.shortLinks, textTo: cfg.ghostNumber });
      void deps.alerter.alert(alert).catch(() => undefined);
    } catch {
      // A link secret that is too short cannot sign a link. The call still holds.
    }
  }

  // Put the caller on hold. With HOLD_KEYPRESS=before the keypad menu plays
  // first and the hold music has no keypad; with "during" (the default) the
  // keypad is inside the hold loop (task 0 decides which one works on a real call).
  function holdVerbs(s: CallSession): string {
    createHeldRecord(s);
    s.phase = 'hold';
    s.holdStartedAt = deps.now();
    // Requirement 6.5: with no decision after 45 seconds, the rules decide.
    s.cancelTimer = schedule(HOLD_LIMIT_MS, () => void applyTimeout(s));
    alertOwner(s);
    const menu = cfg.holdKeypress === 'before' ? menuVerbs(s) : '';
    return say(s, HOLD_INTRO) + menu + enqueueVerbs(s);
  }

  function menuVerbs(s: CallSession): string {
    s.transcript.push({ speaker: 'operator', text: HOLD_MENU });
    return tw.gather(
      { numDigits: 1, timeout: MENU_SECONDS, action: url('hold-key', { callId: s.callId, menu: '1' }) },
      tw.say(HOLD_MENU),
    );
  }

  function enqueueVerbs(s: CallSession): string {
    return tw.enqueue(s.callId, {
      waitUrl: url('hold-wait', { callId: s.callId }),
      action: url('after-queue', { callId: s.callId }),
    });
  }

  // What the caller hears while waiting: music if HOLD_MUSIC_URL is set, else a spoken line.
  function holdSound(): string {
    return cfg.holdMusicUrl !== undefined ? tw.play(cfg.holdMusicUrl) : tw.pause(2);
  }

  // Twilio asks for this again and again while the caller is in the queue.
  async function holdWait(query: URLSearchParams): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    // Leaving the queue sends the call to the queue's action URL, which finds the right next step.
    if (s === undefined) return tw.leave();
    consumeMinutes(s);
    // The timer may be lost (a restart, a slow server). The clock here is the backstop for the 45 second rule.
    if (s.phase === 'hold' && s.holdStartedAt !== undefined && deps.now() - s.holdStartedAt >= HOLD_LIMIT_MS) await applyTimeout(s);
    // Connecting or bridged: keep waiting, a bridge may be starting. Never leave the queue then.
    if (s.phase !== 'hold' && s.phase !== 'connecting' && s.phase !== 'bridged') return tw.leave();
    if (s.phase === 'hold' && s.routeTo !== undefined) return tw.leave();
    const again = tw.redirect(url('hold-wait', { callId: s.callId }));
    if (cfg.holdKeypress === 'during') {
      // The keypad inside the hold loop: Requirement 6.6, unconfirmed by Twilio's docs (task 0).
      return (
        tw.gather(
          { numDigits: 1, timeout: HOLD_LOOP_SECONDS, action: url('hold-key', { callId: s.callId }) },
          tw.say('Please hold. ' + HOLD_OPTIONS),
          holdSound(),
        ) + again
      );
    }
    return tw.say('Please continue to hold.') + holdSound() + tw.pause(HOLD_LOOP_SECONDS) + again;
  }

  // Press 1 for voicemail, 2 for a callback (Requirement 6.6). Inside the queue
  // the caller is told to leave it, and the queue's action URL does the rest.
  function holdKey(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    const inMenu = query.get('menu') === '1';
    const digit = (fields['Digits'] ?? '').trim();
    const stay = inMenu ? enqueueVerbs(s) : tw.redirect(url('hold-wait', { callId: s.callId }));
    // Already moved on (the owner or the 45 second rule got there first): follow that.
    if (s.routeTo !== undefined) return leaveOrRoute(s, inMenu);
    if (s.phase !== 'hold') return stay;
    if (digit !== '1' && digit !== '2') return stay;
    s.transcript.push({ speaker: 'caller', text: digit === '1' ? '(pressed 1 for voicemail)' : '(pressed 2 for a callback)' });
    if (!chooseRoute(s, digit === '1' ? 'voicemail' : 'callback', 'caller')) return stay;
    return leaveOrRoute(s, inMenu);
  }

  function leaveOrRoute(s: CallSession, inMenu: boolean): string {
    return inMenu ? routeVerbs(s) : tw.leave();
  }

  // Record where the caller goes next. The first decision wins (applyDecision),
  // so a late key press cannot undo what the owner already chose.
  function chooseRoute(s: CallSession, action: 'voicemail' | 'callback' | 'block', source: 'caller' | 'owner' | 'timeout'): boolean {
    const r = decideCall(deps.store.get(), s.callId, action, deps.now(), source);
    // Someone decided first (the owner tapped just before). Their decision stands and moves the caller.
    if (!r.ok) return false;
    deps.store.set(r.state);
    s.cancelTimer?.();
    s.cancelTimer = undefined;
    s.phase = action === 'block' ? 'blocked' : action;
    s.routeTo = action;
    return true;
  }

  // Where the caller leg goes once it has left the queue, or was moved out of it.
  function routeVerbs(s: CallSession): string {
    switch (s.routeTo) {
      case 'callback':
        return callbackVerbs(s);
      case 'block':
        return goodbyeBlocked(s);
      case 'voicemail':
        return voicemailVerbs(s.callId);
      default:
        return s.phase === 'bridged' ? tw.hangup() : voicemailVerbs(s.callId);
    }
  }

  // --- 12.2 Decoy over live speech gathers (Requirement 13) ---

  const rand = deps.random ?? Math.random;
  const ownerFacts = (): string[] => [cfg.ownerNumber, cfg.ghostNumber].filter((x): x is string => x !== undefined);

  // Use the minutes since the last webhook of this call against the daily minutes
  // cap. False means the cap does not have room for them.
  function consumeMinutes(s: CallSession): boolean {
    const n = deps.now();
    const dt = Math.min(Math.max(0, n - s.lastTouchAt), 120_000);
    s.lastTouchAt = n;
    return dt === 0 ? true : deps.caps.tryConsume('minutes', dt / 60000, n);
  }

  function startDecoy(s: CallSession, signals: Signals, decision: NonNullable<CallSession['decision']>): string {
    const now = deps.now();
    s.phase = 'decoy';
    s.decoyStartedAt = now;
    const call: CallRecord = {
      id: s.callId,
      simulated: false,
      receivedAt: s.startedAt,
      holdStartedAt: now,
      signals,
      recommendation: decision,
      transcript: [...s.transcript],
      status: 'decided',
      // The decoy takes the place of the block.
      decided: { action: 'block', at: now, source: 'rules' },
      callbackNumber: callbackFromSlots(s),
      telephony: callInfo(s),
      decoy: { startedAt: now, durationSec: 0, turns: 0, recording: deps.rest === undefined ? 'not_configured' : 'started' },
    };
    deps.store.set(addCall(deps.store.get(), call));
    noticeScreened(s.callId);
    // Only decoy calls are recorded, as report evidence (Requirement 11.2). The notice at the start of the call covered it.
    if (deps.rest !== undefined) {
      deps.rest.startRecording(s.callSid, url('decoy-recording', { callId: s.callId })).catch(() => {
        patchCall(s.callId, (c) => (c.decoy === undefined ? c : { ...c, decoy: { ...c.decoy, recording: 'failed' } }));
      });
      // Hard stop at 10 minutes even if the caller never stops talking.
      s.cancelTimer = schedule(Math.max(0, decoyDeadline(s) - now), () => {
        if (s.phase !== 'decoy' || deps.rest === undefined) return;
        deps.rest.redirectCall(s.callSid, url('decoy-turn', { callId: s.callId, stop: 'time_limit' })).catch(() => undefined);
      });
    }
    return decoyLineVerbs(s);
  }

  // The owner's own clip when one may be played, the plain synthetic voice otherwise.
  // Only the decoy calls this, so an owner clip is never played in any other path.
  function speakLine(line: { readonly clip: string; readonly text: string }): string {
    const clip = deps.mimicClipUrl?.(line.clip);
    return clip === undefined ? tw.say(line.text) : tw.play(clip);
  }

  function decoyLineVerbs(s: CallSession): string {
    const bank = deps.stallBank;
    const line = bank === undefined ? undefined : pickStallLine(bank, s.decoyLines, s.decoyTurns, rand, { ownerFacts: ownerFacts() });
    if (line === undefined) return endDecoy(s, 'no_safe_line');
    s.decoyLines.push(line.id);
    s.decoyTurns += 1;
    s.transcript.push({ speaker: 'operator', text: line.text });
    return (
      tw.gather(
        { input: 'speech', timeout: DECOY_LISTEN_SECONDS, speechTimeout: 'auto', action: url('decoy-turn', { callId: s.callId }) },
        speakLine(line),
      ) + tw.redirect(url('decoy-turn', { callId: s.callId, silent: '1' }))
    );
  }

  function saveDecoy(s: CallSession, reason?: NonNullable<CallRecord['decoy']>['endReason']): void {
    const now = deps.now();
    patchCall(s.callId, (c) =>
      c.decoy === undefined
        ? c
        : {
            ...c,
            transcript: [...s.transcript],
            decoy: {
              ...c.decoy,
              durationSec: Math.max(0, Math.round((now - c.decoy.startedAt) / 1000)),
              turns: s.decoyTurns,
              ...(reason === undefined ? {} : { endedAt: now, endReason: reason }),
            },
          },
    );
  }

  // End politely with a bank line, and save the transcript and duration (Requirement 13.7).
  function endDecoy(s: CallSession, reason: NonNullable<NonNullable<CallRecord['decoy']>['endReason']>): string {
    const bank = deps.stallBank;
    const line = bank === undefined ? undefined : pickEndLine(bank, rand, { ownerFacts: ownerFacts() });
    s.phase = 'ended';
    s.cancelTimer?.();
    s.cancelTimer = undefined;
    if (line !== undefined) s.transcript.push({ speaker: 'operator', text: line.text });
    saveDecoy(s, reason);
    return (line === undefined ? '' : speakLine(line)) + tw.hangup();
  }

  function decoyTurn(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined || s.phase !== 'decoy') return tw.hangup();
    const stop = query.get('stop');
    if (stop === 'time_limit') {
      consumeMinutes(s);
      return endDecoy(s, 'time_limit');
    }
    const said = (fields['SpeechResult'] ?? '').replace(/[\u2014\u2013]/g, ' ').trim().slice(0, 300);
    if (said !== '') s.transcript.push({ speaker: 'caller', text: said });
    s.decoySilent = said === '' ? s.decoySilent + 1 : 0;
    // Requirement 13.6: the daily cap and the 10 minute limit end the call politely.
    if (!consumeMinutes(s)) return endDecoy(s, 'daily_cap');
    if (deps.now() >= decoyDeadline(s) - (DECOY_MAX_MS - DECOY_SOFT_STOP_MS)) return endDecoy(s, 'time_limit');
    if (s.decoySilent >= DECOY_MAX_SILENT_TURNS) return endDecoy(s, 'caller_silent');
    const verbs = decoyLineVerbs(s);
    // Saved after the line is chosen, so the stored turn count and transcript are current.
    saveDecoy(s);
    return verbs;
  }

  function decoyRecording(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const recordingUrl = fields['RecordingUrl'] ?? '';
    if (isCallId(callId) && isTwilioHttps(recordingUrl)) {
      patchCall(callId, (c) => (c.decoy === undefined ? c : { ...c, decoy: { ...c.decoy, recordingUrl } }));
    }
    return '';
  }

  // --- 5.4 Callback confirm, Connect with a whisper, goodbye ---

  // Read the number back (Requirement 7.2). Press 1 if right, or type another number.
  function callbackVerbs(s: CallSession, correction = false): string {
    const number = s.callbackNumber ?? callbackFromSlots(s) ?? s.from;
    s.callbackNumber = number;
    const text =
      (correction ? 'Thank you. ' : '') +
      'We will ask the owner to call you back at ' +
      tw.speakDigits(number) +
      '. Press 1 if that is right, or type a different number followed by pound.';
    s.transcript.push({ speaker: 'operator', text });
    return (
      tw.gather(
        { input: 'dtmf', finishOnKey: '#', timeout: 8, action: url('callback-confirm', { callId: s.callId }) },
        tw.say(text),
      ) + tw.redirect(url('callback-confirm', { callId: s.callId, silent: '1' }))
    );
  }

  function callbackConfirm(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return tw.say('Thank you. Goodbye.') + tw.hangup();
    const digits = (fields['Digits'] ?? '').trim();
    const typed = digits === '' || digits === '1' ? null : normalizeNumber(digits);
    // One correction is allowed; the second answer is final (silence also counts as yes).
    if (typed !== null && s.callbackRounds < 1) {
      s.callbackRounds += 1;
      s.callbackNumber = typed;
      return callbackVerbs(s, true);
    }
    const final = s.callbackNumber ?? s.from;
    deps.store.set(setCallbackNumber(deps.store.get(), s.callId, final));
    return say(s, 'Thank you. The owner will call you back. Goodbye.') + tw.hangup();
  }

  // The caller leg moves to a new step by REST, so the owner's choice acts within 2 seconds.
  // If REST is not set up or fails, the hold loop notices the new phase and the
  // caller leaves the queue at the next loop (at most 10 seconds).
  async function redirectCaller(s: CallSession): Promise<void> {
    if (deps.rest === undefined) return;
    try {
      await deps.rest.redirectCall(s.callSid, url('route', { callId: s.callId }));
    } catch {
      // The hold loop is the fallback.
    }
  }

  async function onOwnerDecision(callId: string, action: OwnerAction): Promise<void> {
    const s = sessions.get(callId);
    // Only a caller still waiting in the queue is moved. A caller who already chose voicemail is left alone.
    if (s === undefined || s.phase !== 'hold') return;
    s.cancelTimer?.();
    s.cancelTimer = undefined;
    if (action === 'connect') {
      await startConnect(s);
      return;
    }
    s.phase = action === 'block' ? 'blocked' : action;
    s.routeTo = action;
    if (action === 'block') noticeBlocked(s.callId);
    await redirectCaller(s);
  }

  // Requirement 6.5: no owner decision in 45 seconds. The recommendation applies,
  // except that connect becomes voicemail (timeoutAction in owner/calls.ts).
  async function applyTimeout(s: CallSession): Promise<void> {
    if (s.phase !== 'hold') return;
    const call = deps.store.get().calls[s.callId];
    if (call === undefined || call.status === 'decided') return;
    const chosen = timeoutAction(call.recommendation.action);
    // timeoutAction never returns connect; this keeps it that way even if it changed.
    const action = chosen === 'connect' ? 'voicemail' : chosen;
    if (!chooseRoute(s, action, 'timeout')) return;
    if (action === 'block') noticeBlocked(s.callId);
    await redirectCaller(s);
  }

  // Connect: call the owner from the Ghost Operator number, whisper, and bridge
  // when they press 1. The caller keeps hearing hold music meanwhile.
  async function startConnect(s: CallSession): Promise<void> {
    s.phase = 'connecting';
    if (cfg.ownerNumber === undefined || cfg.ghostNumber === undefined || deps.rest === undefined) {
      await connectFailed(s, 'Connect could not call your phone because the owner number or the Twilio keys are not set up, so the caller was sent to voicemail.');
      return;
    }
    try {
      await deps.rest.createCall({
        to: cfg.ownerNumber,
        from: cfg.ghostNumber,
        url: url('owner-whisper', { callId: s.callId, mode: 'queue' }),
        statusCallback: url('owner-status', { callId: s.callId }),
        timeoutSec: OWNER_RING_SECONDS,
        timeLimitSec: dialSeconds(),
      });
    } catch {
      await connectFailed(s, 'Connect could not reach your phone, so the caller was sent to voicemail.');
    }
  }

  // Requirement design "Error handling": a failed Connect sends the caller to voicemail and tells the owner on the card.
  async function connectFailed(s: CallSession, note: string): Promise<void> {
    if (s.phase === 'bridged') return;
    s.phase = 'voicemail';
    s.routeTo = 'voicemail';
    patchCall(s.callId, (c) => ({ ...c, liveNote: note }));
    await redirectCaller(s);
  }

  // --- Live call guard (Requirement 22) ---
  // It reads only the caller's side, as text, with the same pressure rules as screening. It warns the
  // owner and keeps text. It never ends, blocks or redirects a call: the only thing that ends a call
  // is the owner tapping "End the call", which goes through endCall below.

  const GUARD_START_WAIT_MS = 10_000;
  const GUARD_MINUTE_MS = 60_000;
  interface GuardLive {
    started: boolean;
    paidUntil: number;
    cancelTimer?: () => void;
  }
  const guards = new Map<string, GuardLive>();

  function setGuard(callId: string, change: (c: CallRecord) => CallRecord): void {
    patchCall(callId, change);
  }

  function guardNotRunning(callId: string, why: GuardNotRunningWhy): void {
    const live = guards.get(callId);
    live?.cancelTimer?.();
    guards.delete(callId);
    setGuard(callId, (c) => ({ ...c, guard: markNotRunning(c.guard ?? startGuard(deps.now()), why) }));
  }

  function guardFinish(callId: string): void {
    const live = guards.get(callId);
    if (live === undefined) return;
    live.cancelTimer?.();
    guards.delete(callId);
    setGuard(callId, (c) => (c.guard === undefined ? c : { ...c, guard: finishGuard(c.guard) }));
  }

  // The TwiML that starts transcription of the caller's track, or '' when the guard does not run.
  // Called when the owner presses 1, on the owner's leg: there the track Twilio sends to the owner
  // (outbound_track) is the caller's voice. The track is checked again on every callback.
  function guardStartVerbs(s: CallSession): string {
    const state = deps.store.get();
    if (!getSettings(state).liveGuard) return '';
    const avail = guardAvailability(state, deps.guardEnv);
    const now = deps.now();
    if (!avail.active) {
      setGuard(s.callId, (c) => ({ ...c, guard: markNotRunning(startGuard(now), avail.why) }));
      return '';
    }
    if (base === '') {
      setGuard(s.callId, (c) => ({ ...c, guard: markNotRunning(startGuard(now), 'error') }));
      return '';
    }
    if (!deps.caps.tryConsume('guardMinutes', 1, now)) {
      setGuard(s.callId, (c) => ({ ...c, guard: markNotRunning(startGuard(now), 'cap_reached') }));
      return '';
    }
    setGuard(s.callId, (c) => ({ ...c, guard: startGuard(now) }));
    const live: GuardLive = { started: false, paidUntil: now + GUARD_MINUTE_MS };
    live.cancelTimer = schedule(GUARD_START_WAIT_MS, () => {
      const g = guards.get(s.callId);
      if (g !== undefined && !g.started) guardNotRunning(s.callId, 'timeout');
    });
    guards.set(s.callId, live);
    return tw.startTranscription({
      statusCallbackUrl: url('guard-transcript', { callId: s.callId, t: guardToken(s.callId, deps.linkSecret) }),
      track: 'outbound_track',
      partialResults: 'false',
      languageCode: 'en-US',
      name: 'guard-' + s.callId,
    });
  }

  function alertGuard(callId: string, tactic: string): void {
    if (deps.alerter === undefined || base === '') return;
    try {
      const from = deps.store.get().calls[callId]?.signals.from ?? '';
      const facts = alertFactsOf(callId, from, { tactic });
      void deps.alerter.alert(buildGuardAlert({ callId, baseUrl: base, secret: deps.linkSecret, now: deps.now(), facts, shortLinks: deps.shortLinks, textTo: cfg.ghostNumber })).catch(() => undefined);
    } catch {
      // A link secret that is too short cannot sign a link. The warning is still on the owner page.
    }
  }

  // Twilio's status callback for the transcription. Every path ends with an empty answer and
  // changes nothing about the call itself: it only keeps text, or marks the guard not running.
  function guardTranscript(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const token = query.get('t') ?? '';
    if (!isCallId(callId) || !verifyGuardToken(callId, token, deps.linkSecret)) return '';
    const call = deps.store.get().calls[callId];
    const live = guards.get(callId);
    if (call === undefined || call.guard?.status !== 'running' || live === undefined) return '';
    const event = fields['TranscriptionEvent'] ?? '';
    if (event === 'transcription-started') {
      live.started = true;
      return '';
    }
    if (event === 'transcription-error') {
      guardNotRunning(callId, 'error');
      return '';
    }
    if (event === 'transcription-stopped') {
      guardFinish(callId);
      return '';
    }
    // Only a final utterance on the caller's track is read.
    if (event !== 'transcription-content' || fields['Track'] !== 'outbound_track' || fields['Final'] !== 'true') return '';
    let transcript: unknown;
    try {
      transcript = (JSON.parse(fields['TranscriptionData'] ?? '') as { transcript?: unknown }).transcript;
    } catch {
      return '';
    }
    if (typeof transcript !== 'string' || transcript.trim() === '') return '';
    live.started = true;
    const now = deps.now();
    if (now >= live.paidUntil) {
      if (!deps.caps.tryConsume('guardMinutes', 1, now)) {
        guardNotRunning(callId, 'cap_reached');
        return '';
      }
      live.paidUntil = Math.max(live.paidUntil, now) + GUARD_MINUTE_MS;
    }
    const added = addGuardLine(call.guard, transcript.slice(0, 600), now, call.signals.accessCode?.valid === true || call.signals.listMatch === 'allow');
    setGuard(callId, (c) => ({ ...c, guard: added.record }));
    if (added.hit !== undefined) {
      alertGuard(callId, added.hit.why);
      const saved = deps.store.get().calls[callId];
      if (saved !== undefined) {
        try {
          deps.onGuardHit?.(saved, added.hit);
        } catch {
          // A failing notice never touches the call.
        }
      }
    }
    return '';
  }

  async function endCall(callId: string): Promise<boolean> {
    const s = sessions.get(callId);
    if (s === undefined || deps.rest === undefined) return false;
    try {
      await deps.rest.endCall(s.callSid);
      return true;
    } catch {
      return false;
    }
  }

  function ownerWhisper(query: URLSearchParams): string {
    const callId = query.get('callId');
    const mode = query.get('mode') === 'queue' ? 'queue' : 'direct';
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return tw.say('Ghost Operator lost track of this call. Goodbye.') + tw.hangup();
    const sentence = whisperText(s.signals ?? { from: s.from, stir: s.stir });
    return (
      tw.gather(
        { numDigits: 1, timeout: 8, action: url('owner-accept', { callId: s.callId, mode }) },
        tw.say('Ghost Operator. ' + sentence + ' Press 1 to take the call.'),
      ) +
      tw.say('No key was pressed. Goodbye.') +
      tw.hangup()
    );
  }

  function ownerAccept(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const mode = query.get('mode') === 'queue' ? 'queue' : 'direct';
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return tw.hangup();
    if ((fields['Digits'] ?? '').trim() !== '1') {
      // The owner declined. The status callback (queue mode) or the dial action (direct mode) sends the caller to voicemail.
      return tw.say('Okay. The caller will be sent to voicemail.') + tw.hangup();
    }
    s.phase = 'bridged';
    // The live call guard (off by default) starts here, once the owner has accepted the call.
    const guardVerbs = guardStartVerbs(s);
    // Queue mode pulls the waiting caller out of the queue. Direct mode lets the bridge continue.
    return guardVerbs + (mode === 'queue' ? tw.dial({ timeLimit: dialSeconds() }, tw.queue(s.callId)) : '');
  }

  // Status of the call to the owner. If it ended and the owner never took it, the caller goes to voicemail.
  async function ownerStatus(query: URLSearchParams, fields: Readonly<Record<string, string>>): Promise<string> {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    const status = fields['CallStatus'] ?? '';
    const ended = ['completed', 'no-answer', 'busy', 'failed', 'canceled'].includes(status);
    if (s !== undefined && ended) guardFinish(s.callId);
    if (s !== undefined && ended && s.phase === 'connecting') {
      await connectFailed(s, status === 'completed' ? 'You did not press 1, so the caller was sent to voicemail.' : 'Your phone did not answer (' + status + '), so the caller was sent to voicemail.');
    }
    return '';
  }

  // The direct connect (allow list or access code) ended.
  function dialDone(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return tw.hangup();
    // The bridged minutes count against the daily cap too.
    const secs = Number(fields['DialCallDuration'] ?? '0');
    if (Number.isFinite(secs) && secs > 0) deps.caps.tryConsume('minutes', secs / 60, deps.now());
    s.lastTouchAt = deps.now();
    guardFinish(s.callId);
    // Only a call the owner accepted (pressed 1) counts as connected. A call the owner hung up on during the whisper may also read as completed.
    if ((fields['DialCallStatus'] ?? '') === 'completed' && s.phase === 'bridged') {
      s.phase = 'ended';
      return tw.hangup();
    }
    // Never drop the caller: the owner did not take it, so offer voicemail.
    s.phase = 'voicemail';
    s.routeTo = 'voicemail';
    patchCall(s.callId, (c) => ({ ...c, liveNote: 'You did not take the call, so the caller was offered voicemail.' }));
    return voicemailVerbs(s.callId, 'The owner is not available right now.');
  }

  function routeNow(query: URLSearchParams): string {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    return routeVerbs(s);
  }
  function afterQueue(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const s = isCallId(callId) ? sessions.get(callId) : undefined;
    if (s === undefined) return voicemailVerbs(undefined, 'Sorry, we lost track of this call.');
    consumeMinutes(s);
    guardFinish(s.callId);
    const result = fields['QueueResult'] ?? '';
    if (result === 'bridged') return tw.hangup();
    if (result === 'hangup') return '';
    return routeVerbs(s);
  }
  function createHeldRecord(s: CallSession): void {
    const signals = s.signals;
    const decision = s.decision;
    if (signals === undefined || decision === undefined) return;
    const call: CallRecord = {
      id: s.callId,
      simulated: false,
      receivedAt: s.startedAt,
      holdStartedAt: deps.now(),
      signals,
      recommendation: decision,
      transcript: [...s.transcript],
      status: 'on_hold',
      callbackNumber: callbackFromSlots(s),
      telephony: callInfo(s),
    };
    deps.store.set(addCall(deps.store.get(), call));
    noticeScreened(s.callId);
  }

  // A webhook arrived for a step the call is no longer on. Never drop the caller.
  function resume(s: CallSession): string {
    return voicemailVerbs(s.callId);
  }
  function voicemailDone(query: URLSearchParams, fields: Readonly<Record<string, string>>): string {
    const callId = query.get('callId');
    const recordingUrl = fields['RecordingUrl'] ?? '';
    const duration = Number(fields['RecordingDuration'] ?? '0');
    if (isCallId(callId) && isTwilioHttps(recordingUrl)) {
      patchCall(callId, (c) => ({
        ...c,
        voicemail: { recordingUrl, durationSec: Number.isFinite(duration) ? Math.max(0, Math.round(duration)) : 0, at: deps.now() },
      }));
    }
    return tw.say('Thank you. Goodbye.') + tw.hangup();
  }

  // --- Entry point ---

  return {
    async handle(route, query, fields) {
      // Requirement 43.5: a call past its length limit is ended at its next callback.
      if (LIMITED_ROUTES.has(route)) {
        const id = query.get('callId');
        const live = isCallId(id) ? sessions.get(id) : undefined;
        if (live !== undefined && callExpired(live)) {
          return tw.response(route === 'hold-wait' ? tw.leave() : timeUpVerbs(live));
        }
      }
      switch (route) {
        case 'incoming':
          return tw.response(await incoming(fields));
        case 'code':
          return tw.response(await code(query, fields));
        case 'textcode':
          return tw.response(await textcode(query, fields));
        case 'purpose':
          return tw.response(await purpose(query, fields));
        case 'phrase':
          return tw.response(await phrase(query, fields));
        case 'answer':
          return tw.response(await answer(query, fields));
        case 'partial':
          return tw.response(partial(query));
        case 'challenge':
          return tw.response(await challengeStep(query, fields));
        case 'hold-wait':
          return tw.response(await holdWait(query));
        case 'hold-key':
          return tw.response(holdKey(query, fields));
        case 'after-queue':
          return tw.response(afterQueue(query, fields));
        case 'decoy-turn':
          return tw.response(decoyTurn(query, fields));
        case 'decoy-recording':
          return tw.response(decoyRecording(query, fields));
        case 'route':
          return tw.response(routeNow(query));
        case 'callback-confirm':
          return tw.response(callbackConfirm(query, fields));
        case 'owner-whisper':
          return tw.response(ownerWhisper(query));
        case 'owner-accept':
          return tw.response(ownerAccept(query, fields));
        case 'owner-status':
          return tw.response(await ownerStatus(query, fields));
        case 'dial-done':
          return tw.response(dialDone(query, fields));
        case 'voicemail-done':
          return tw.response(voicemailDone(query, fields));
        case 'guard-transcript':
          return tw.response(guardTranscript(query, fields));
      }
    },
    onOwnerDecision,
    endCall,
  };
}
