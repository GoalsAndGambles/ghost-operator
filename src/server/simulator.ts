// Judge simulator (task 9, Requirements 10.1 and 10.2).
//
// A public, no-login route that plays a whole call or text through the real
// engine: code check, screening interview from the approved bank, pressure and
// evasive detectors, the rules, and the review card. It uses no phone, no paid
// API and no environment variable. Nothing is stored: a simulated call never
// touches the owner's data, so it stays apart from real calls by construction.
//
// Lookups are fixtures that the judge can edit. When the judge turns lookups
// off, the engine runs on the signals it has, which is the same fallback a
// failed lookup takes in a real call (Requirement 2.3).

import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  MAX_QUESTIONS,
  buildReviewText,
  checkCode,
  assessScam,
  checkReview,
  createCode,
  decide,
  defaultBank,
  detectEvasive,
  detectPressure,
  freshCallState,
  freshNumberState,
  pickNextQuestion,
  createFamilyPhrase,
  runFamilyPhrase,
  FAMILY_PHRASE_PROMPT_SUFFIX,
  type FamilyPhraseRecord,
  type FamilyRun,
} from '../engine/index.js';
import type {
  CallAttemptState,
  CodeRecord,
  Decision,
  LineType,
  NumberAttemptState,
  Signals,
  InterviewState,
  Slot,
  StirVerstat,
} from '../engine/index.js';
import { recordAnswer } from '../telephony/interview.js';
import { reviewText as reviewSms, type SmsReview } from '../engine/sms-flags.js';
import type { CallRecord, GuardRecord, TranscriptTurn } from '../owner/calls.js';
import { addGuardLine, finishGuard, startGuard } from '../owner/guard.js';
import { buildReport, isReportWorthy, type ReportDraft } from '../report/draft.js';
import { normalizeNumber } from '../owner/lists.js';
import { DEMO_CODE, DEMO_CODE_NAME, DEMO_PHRASE_ANSWER, DEMO_PHRASE_QUESTION, SIM_SCENARIOS } from './sim-scenarios.js';
import { buildCallSummary, buildTextSummary, type PlainSummary } from '../owner/summary.js';
import { clientKey, readJsonBody, sendJson } from './http-util.js';
import { guardedLinksIn, type GuardedLink } from '../owner/link-check.js';
import { DEMO_LINK_SECRET } from './demo-links.js';
import type { RateLimiter } from './rate-limit.js';

const SLOTS: readonly Slot[] = ['name', 'target', 'reason', 'source', 'callback'];
const STIRS: readonly StirVerstat[] = ['A', 'B', 'C', 'failed', 'not_available'];
const LINES: readonly LineType[] = ['mobile', 'landline', 'voip', 'other'];

export const MAX_ANSWER_CHARS = 300;
export const MAX_TEXT_CHARS = 1000;
export const MAX_CODE_ATTEMPTS = 3;
export const MAX_LIVE_LINES = 8;
export const MAX_LIVE_CHARS = 300;
export const MAX_PHRASE_ANSWER_CHARS = 80;

export interface SimLookups {
  readonly available: boolean;
  readonly stir: StirVerstat;
  readonly lineType?: LineType;
  readonly carrier?: string;
  readonly callerName?: string;
  readonly issuedIn?: string;
  readonly ftcCount: number;
}

export interface SimCallInput {
  readonly number: string;
  readonly lookups: SimLookups;
  readonly answers: Readonly<Record<Slot, string>>;
  readonly codeAttempts: readonly string[];
  readonly networkFlagged: boolean;
  // What the caller says after the owner accepts the call (the live call guard, Requirement 22). Simulated.
  readonly liveLines?: readonly string[];
  // Requirement 27, simulated: the caller's words once the code is accepted, whether the demo family phrase is set,
  // what the caller answers (one per try, an empty string for silence), and "the real grandson" who knows the answer.
  readonly callerWords?: string;
  readonly familyPhrase?: true;
  readonly phraseAnswers?: readonly string[];
  readonly realGrandson?: true;
}

export interface SimStep {
  readonly who: 'operator' | 'caller' | 'system';
  readonly text: string;
  // Seconds after the owner accepted the call, for the live call guard timeline.
  readonly at?: number;
  // A live call guard warning raised by this step.
  readonly warning?: { readonly id: string; readonly category: string; readonly said: string; readonly why: string };
}

export interface SimCallResult {
  readonly simulated: true;
  readonly steps: readonly SimStep[];
  readonly decision: Decision;
  readonly signals: Signals;
  readonly missing: readonly string[];
  readonly reviewText: string;
  readonly reviewTextChecked: boolean;
  readonly call: CallRecord;
  readonly summary: string;
  // The plain four-part summary (Requirement 21). Simulated.
  readonly plainSummary: PlainSummary;
  // Report draft for the owner to file, when the call is worth reporting (task 11).
  readonly report?: ReportDraft;
  // What decoy mode would do if the owner had it on (task 12.1). Nothing is called or played.
  readonly decoy: SimDecoyNote;
  // Set when the simulated owner had the demo family phrase on and the caller was asked or the code was locked.
  readonly familyPhrase?: { readonly asked: boolean; readonly outcome: string; readonly tries: number; readonly question: string };
}

export interface SimDecoyNote {
  readonly wouldEngage: boolean;
  readonly why: string;
  readonly note: string;
}

// The demo code store lives for the life of the process. The code is public.
let demoCodes: readonly CodeRecord[] | undefined;
function getDemoCodes(): readonly CodeRecord[] {
  if (demoCodes === undefined) demoCodes = [createCode({ name: DEMO_CODE_NAME, value: DEMO_CODE })];
  return demoCodes;
}

// The demo phrase is fixed, public and fictional, like the demo code. It is not an owner's phrase.
let demoPhrase: FamilyPhraseRecord | undefined;
function getDemoPhrase(): FamilyPhraseRecord {
  if (demoPhrase === undefined) demoPhrase = createFamilyPhrase({ question: DEMO_PHRASE_QUESTION, answer: DEMO_PHRASE_ANSWER, setAt: 0 });
  return demoPhrase;
}

function clip(s: unknown, max: number): string {
  return typeof s === 'string' ? s.slice(0, max).replace(/[\u2014\u2013]/g, ' ').trim() : '';
}

export type ParseResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export function parseCallInput(raw: unknown): ParseResult<SimCallInput> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'Send a JSON object.' };
  const r = raw as Record<string, unknown>;
  const number = normalizeNumber(typeof r['number'] === 'string' ? r['number'] : '');
  if (number === null) return { ok: false, error: 'Enter a phone number such as +14045550100 or 10 digits.' };

  const lk = (typeof r['lookups'] === 'object' && r['lookups'] !== null ? r['lookups'] : {}) as Record<string, unknown>;
  const stir = STIRS.find((s) => s === lk['stir']) ?? 'not_available';
  const lineType = LINES.find((l) => l === lk['lineType']);
  const ftcRaw = typeof lk['ftcCount'] === 'number' ? Math.floor(lk['ftcCount']) : 0;
  const lookups: SimLookups = {
    available: lk['available'] !== false,
    stir,
    lineType,
    carrier: clip(lk['carrier'], 60) || undefined,
    callerName: clip(lk['callerName'], 60) || undefined,
    issuedIn: clip(lk['issuedIn'], 60) || undefined,
    ftcCount: Math.min(999, Math.max(0, ftcRaw)),
  };

  const a = (typeof r['answers'] === 'object' && r['answers'] !== null ? r['answers'] : {}) as Record<string, unknown>;
  const answers = Object.fromEntries(SLOTS.map((s) => [s, clip(a[s], MAX_ANSWER_CHARS)])) as Record<Slot, string>;

  const attemptsRaw = Array.isArray(r['codeAttempts']) ? r['codeAttempts'] : [];
  const codeAttempts = attemptsRaw
    .slice(0, MAX_CODE_ATTEMPTS)
    .map((c) => (typeof c === 'string' ? c.slice(0, 24).trim() : ''))
    .filter((c) => c.length > 0);

  const liveRaw = Array.isArray(r['liveLines']) ? r['liveLines'] : [];
  const liveLines = liveRaw.slice(0, MAX_LIVE_LINES).map((l) => clip(l, MAX_LIVE_CHARS)).filter((l) => l.length > 0);
  const words = clip(r['callerWords'], MAX_ANSWER_CHARS);
  const phraseAnswers = Array.isArray(r['phraseAnswers']) ? r['phraseAnswers'].slice(0, 2).map((a) => clip(a, MAX_PHRASE_ANSWER_CHARS)) : undefined;
  return {
    ok: true,
    value: {
      number, lookups, answers, codeAttempts, networkFlagged: r['networkFlagged'] === true,
      ...(liveLines.length > 0 ? { liveLines } : {}),
      ...(words !== '' ? { callerWords: words } : {}),
      ...(r['familyPhrase'] === true ? { familyPhrase: true as const } : {}),
      ...(phraseAnswers !== undefined ? { phraseAnswers } : {}),
      ...(r['realGrandson'] === true ? { realGrandson: true as const } : {}),
    },
  };
}

function signalsFor(input: SimCallInput): { signals: Signals; missing: string[] } {
  const l = input.lookups;
  const missing: string[] = [];
  if (!l.available) {
    missing.push('caller ID rating', 'line type and carrier', 'caller name', 'number issued in', 'FTC complaints');
    return {
      signals: {
        from: input.number,
        stir: 'not_available',
        network: input.networkFlagged
          ? { flagged: true, installs: 4, categories: ['simulated'], simulated: true }
          : undefined,
      },
      missing,
    };
  }
  if (l.stir === 'not_available') missing.push('caller ID rating');
  return {
    signals: {
      from: input.number,
      stir: l.stir,
      lineType: l.lineType,
      carrier: l.carrier,
      callerName: l.callerName,
      issuedIn: l.issuedIn,
      ftc: l.ftcCount > 0 ? { count: l.ftcCount, subjects: ['Simulated subject'], first: '2025-09-01', last: '2025-11-20' } : undefined,
      network: input.networkFlagged
        ? { flagged: true, installs: 4, categories: ['simulated'], simulated: true }
        : undefined,
    },
    missing,
  };
}

function toTranscript(steps: readonly SimStep[]): TranscriptTurn[] {
  const out: TranscriptTurn[] = [];
  for (const s of steps) if (s.who !== 'system') out.push({ speaker: s.who, text: s.text });
  return out;
}

export function runSimCall(input: SimCallInput, now: number, callId?: string): SimCallResult {
  const steps: SimStep[] = [];
  steps.push({ who: 'system', text: 'Simulated call from ' + input.number + '. No phone, real lookup or payment is involved.' });
  steps.push({ who: 'operator', text: 'This call is screened by an automated assistant and may be recorded.' });
  steps.push({ who: 'operator', text: 'Thanks for calling. May I have your name, or your access code?' });

  const base = signalsFor(input);
  let signals: Signals = base.signals;
  const missing = base.missing;
  if (!input.lookups.available) {
    steps.push({ who: 'system', text: 'Lookups are switched off for this run, so the rules use only what they have.' });
  }

  // Access code attempts (Requirements 3.2 and 3.3). The code is never echoed.
  let callState: CallAttemptState = freshCallState;
  let numberState: NumberAttemptState = freshNumberState;
  let validCode = false;
  let codeId = '';
  for (const attempt of input.codeAttempts) {
    steps.push({ who: 'caller', text: '(enters a code on the keypad, hidden)' });
    const r = checkCode({ input: attempt, codes: getDemoCodes(), callState, numberState, now });
    callState = r.callState;
    numberState = r.numberState;
    if (r.outcome.outcome === 'valid') {
      validCode = true;
      signals = { ...signals, accessCode: { valid: true, name: r.outcome.name, id: r.outcome.codeId } };
      codeId = r.outcome.codeId;
      steps.push({ who: 'system', text: 'Access code accepted (' + r.outcome.name + '). Screening is skipped.' });
      break;
    }
    if (r.outcome.outcome === 'call_locked' || r.outcome.outcome === 'number_locked') {
      steps.push({ who: 'operator', text: 'That code did not work.' });
      steps.push({ who: 'system', text: 'Three wrong codes. No more code attempts on this call, and the caller is still screened.' });
      break;
    }
    steps.push({ who: 'operator', text: 'That code did not work.' });
  }

  // Requirement 27: a caller the code let in may still use a pressure tactic. Their words are read with the
  // same rules as screening. Only when the demo family phrase is set, and only then, the question is asked.
  let phraseRun: FamilyRun | undefined;
  if (validCode && input.callerWords !== undefined) {
    const words = input.callerWords;
    steps.push({ who: 'caller', text: words });
    const pressure = detectPressure(words);
    signals = { ...signals, stated: { text: words, pressure } };
    if (pressure.length > 0) steps.push({ who: 'system', text: 'Pressure tactic found in the caller\'s words: ' + pressure.join(', ') + '.' });
    if (input.familyPhrase === true) {
      phraseRun = runFamilyPhrase({
        record: getDemoPhrase(),
        accessCodeValid: true,
        codeId,
        words,
        says: input.realGrandson === true ? [DEMO_PHRASE_ANSWER] : (input.phraseAnswers ?? []),
        failureTimes: [],
        now,
      });
      if (phraseRun.asked) {
        steps.push({ who: 'system', text: 'The caller used a valid code and a pressure tactic, so the family question is asked.' });
        steps.push({ who: 'operator', text: DEMO_PHRASE_QUESTION + ' ' + FAMILY_PHRASE_PROMPT_SUFFIX });
        const heard = input.realGrandson === true ? [DEMO_PHRASE_ANSWER] : (input.phraseAnswers ?? []);
        for (let i = 0; i < phraseRun.tries; i++) {
          const said = (heard[i] ?? '').trim();
          // The answer itself is never put in a step. Only whether one was given and whether it was right.
          steps.push({ who: 'caller', text: said === '' ? '(says nothing)' : '(says an answer, hidden)' });
          const right = phraseRun.outcome === 'passed' && i === phraseRun.tries - 1;
          steps.push({ who: 'system', text: right ? 'The answer was right.' : 'The answer was not right.' });
        }
      }
      if (phraseRun.outcome !== 'none') signals = { ...signals, familyPhrase: { outcome: phraseRun.outcome } };
    }
  }

  if (!validCode) {
    // Screening interview from the approved bank (Requirements 4.1, 4.2, 4.5).
    let state: InterviewState = {};
    let total = 0;
    while (total < MAX_QUESTIONS) {
      const next = pickNextQuestion(state, defaultBank, total, 0);
      if (next === null) break;
      steps.push({ who: 'operator', text: next.text });
      const text = input.answers[next.slot] ?? '';
      // The same answer recording the live call path uses (src/telephony/interview.ts).
      state = recordAnswer(state, next.slot, text);
      steps.push({ who: 'caller', text: text === '' ? '(says nothing)' : text });
      total += 1;
    }
    const allText = SLOTS.map((s) => input.answers[s]).join(' ');
    const pressure = detectPressure(allText);
    if (pressure.length > 0) {
      steps.push({ who: 'system', text: 'Pressure tactic found in the caller\'s words: ' + pressure.join(', ') + '.' });
    }
    const evasive = detectEvasive(state);
    if (evasive) steps.push({ who: 'system', text: 'The caller avoided saying who they are or why.' });
    signals = { ...signals, stated: { text: input.answers.reason, pressure }, evasive };
  }

  if (input.lookups.available) {
    steps.push({
      who: 'system',
      text: 'Lookups (simulated fixtures): caller ID ' + signals.stir + ', ' + (signals.ftc ? signals.ftc.count + ' unverified consumer reports' : 'no FTC reports') + '.',
    });
  } else if (missing.length > 0) {
    steps.push({ who: 'system', text: 'Missing: ' + missing.join(', ') + '.' });
  }

  const decision = decide(signals);
  const phraseVoicemail = validCode && decision.action === 'voicemail';
  const immediate = decision.action === 'connect' || decision.action === 'block' || phraseVoicemail;
  steps.push({ who: 'system', text: 'Engine decision: ' + decision.action.replace('_', ' ') + ', risk ' + decision.risk + '.' });
  let summary: string;
  switch (decision.action) {
    case 'connect':
      steps.push({ who: 'operator', text: 'Connecting you now.' });
      summary = 'Connected right away.';
      break;
    case 'block':
      steps.push({ who: 'operator', text: 'We cannot take your call. Goodbye.' });
      summary = 'Ended politely and logged.';
      break;
    default:
      if (phraseVoicemail) {
        steps.push({ who: 'operator', text: 'We cannot put you through right now. Please leave a message after the tone.' });
        summary = 'Sent to voicemail. It never rang the owner, and the code was not revoked.';
      } else {
        steps.push({ who: 'operator', text: 'Please hold while I find the owner. Press 1 to leave a voicemail or 2 to request a callback.' });
        summary = 'Caller is on hold. The owner decides, or the rules do after 45 seconds.';
      }
  }

  // The live call guard (simulated): the owner accepts, then the caller keeps talking.
  let guard: GuardRecord | undefined;
  const live = input.liveLines ?? [];
  const connectedByOwner = live.length > 0 && (decision.action === 'hold_for_owner' || decision.action === 'connect');
  if (connectedByOwner) {
    if (decision.action === 'hold_for_owner') steps.push({ who: 'system', text: 'Simulated: you tap Connect and press 1 to take the call. The caller is put through.' });
    steps.push({ who: 'system', text: 'Simulated: the live call guard is on. It reads the caller\'s side as text, with the same rules as screening, and never hangs up for you.' });
    let rec = startGuard(now);
    live.forEach((line, i) => {
      const at = (i + 1) * 9;
      const added = addGuardLine(rec, line, now + at * 1000, validCode);
      rec = added.record;
      steps.push({ who: 'caller', text: line, at });
      if (added.hit !== undefined) {
        steps.push({ who: 'system', text: 'LIVE GUARD WARNING: ' + added.hit.why, at, warning: { id: added.hit.id, category: added.hit.category, said: added.hit.said, why: added.hit.why } });
      }
    });
    guard = finishGuard(rec);
  }

  const text = buildReviewText(signals);
  const checked = checkReview(text, signals).ok;
  const id = callId ?? 'sim-' + randomBytes(6).toString('hex');
  const call: CallRecord = {
    id,
    simulated: true,
    receivedAt: now,
    holdStartedAt: now,
    signals,
    recommendation: decision,
    transcript: toTranscript(steps),
    status: immediate || connectedByOwner ? 'decided' : 'on_hold',
    decided: immediate
      ? { action: decision.action === 'connect' ? 'connect' : decision.action === 'voicemail' ? 'voicemail' : 'block', at: now, source: 'rules' }
      : connectedByOwner
        ? { action: 'connect', at: now + 1000, source: 'owner' }
        : undefined,
    ...(guard !== undefined ? { guard } : {}),
  };
  // Decoy mode is judged as if the owner had turned it on. Rules decide; no model is involved.
  const scam = assessScam(signals, true);
  const decoy: SimDecoyNote = {
    wouldEngage: scam.highConfidence,
    why: scam.why,
    note: scam.highConfidence
      ? 'Decoy would engage (simulated, decoy mode assumed on): ' + scam.why + ' A decoy keeps the scammer talking for at most 10 minutes, never agrees to anything and never shares personal details. Then a report draft is prepared. No call is placed here.'
      : 'Decoy would not engage: ' + scam.why + ((guard?.hits.length ?? 0) > 0 ? ' The live call guard heard a scam sign later, after you accepted the call.' : ''),
  };
  const report = isReportWorthy(call) ? buildReport(call, 'UTC') : undefined;
  const plainSummary = buildCallSummary(call, { sharingOn: false, secrets: [DEMO_CODE] });
  const familyPhrase = phraseRun !== undefined && phraseRun.outcome !== 'none' ? { asked: phraseRun.asked, outcome: phraseRun.outcome, tries: phraseRun.tries, question: DEMO_PHRASE_QUESTION } : undefined;
  return { simulated: true, steps, decision, signals, missing, reviewText: text, reviewTextChecked: checked, call, summary, plainSummary, report, decoy, ...(familyPhrase !== undefined ? { familyPhrase } : {}) };
}

export interface SimTextResult {
  readonly simulated: true;
  readonly review: SmsReview;
  readonly advice: readonly string[];
  readonly verdict: string;
  readonly plainSummary: PlainSummary;
  // The links in the text as guarded links, signed for the demo sandbox (Requirement 29). Never the raw address.
  readonly guardedLinks: readonly GuardedLink[];
}

export function runSimText(raw: unknown, links?: { readonly secret: string; readonly now: number }): ParseResult<SimTextResult> {
  const text = typeof raw === 'string' ? raw.slice(0, MAX_TEXT_CHARS) : '';
  if (text.trim().length === 0) return { ok: false, error: 'Paste or type a text message.' };
  const review = reviewSms(text);
  const advice = [
    'Links are shown as plain text. Nothing was opened, fetched or previewed.',
    review.suspicious
      ? 'Do not tap the link or reply. Forward the text to 7726 (carrier spam reporting).'
      : 'No red flags found. This does not mean the text is safe. Do not tap links you did not expect.',
  ];
  return {
    ok: true,
    value: {
      simulated: true,
      review,
      advice,
      verdict: review.suspicious ? 'Red flags found' : 'No red flags found',
      plainSummary: buildTextSummary({ review, simulated: true }, { sharingOn: false }),
      guardedLinks: links === undefined ? [] : guardedLinksIn(text, links.secret, links.now),
    },
  };
}

// --- Routes ---

export function createSimRoutes(limiter: RateLimiter, now: () => number) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (!path.startsWith('/api/sim/')) return false;
    if (!limiter.take('sim:' + clientKey(req), now())) {
      sendJson(res, 429, { ok: false, error: 'Slow down a little and try again in a minute.' });
      return true;
    }
    if (req.method === 'GET' && path === '/api/sim/scenarios') {
      sendJson(res, 200, { ok: true, simulated: true, demoCode: DEMO_CODE, scenarios: SIM_SCENARIOS });
      return true;
    }
    if (req.method === 'POST' && (path === '/api/sim/call' || path === '/api/sim/text')) {
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, body.status, { ok: false, error: body.error });
        return true;
      }
      if (path === '/api/sim/call') {
        const parsed = parseCallInput(body.value);
        if (!parsed.ok) sendJson(res, 400, { ok: false, error: parsed.error });
        else sendJson(res, 200, { ok: true, result: runSimCall(parsed.value, now()) });
        return true;
      }
      const t = runSimText(body.value['text'], { secret: DEMO_LINK_SECRET, now: now() });
      if (!t.ok) sendJson(res, 400, { ok: false, error: t.error });
      else sendJson(res, 200, { ok: true, result: t.value });
      return true;
    }
    sendJson(res, 404, { ok: false, error: 'not found' });
    return true;
  };
}
