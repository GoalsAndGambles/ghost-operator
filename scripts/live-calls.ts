// Live call test script (Requirements 40 and 42). Run by the owner from the Render Shell of the live service:
//
//   npm run live-calls -- <scenario|all> [--dry-run] [--include-global-pause] [--record]
//
// With --record (Requirement 44) the scripted test call is recorded by Twilio on both channels, downloaded as an mp3 into
// LIVE_RECORD_DIR (a folder outside the repository) and then deleted from Twilio. Only the scripted caller is recorded.
//
// It places real calls into the live Ghost Operator number through the Twilio REST Calls API (plain fetch), plays a
// scripted caller with inline TwiML, then reads what the server recorded through the owner API and what Twilio
// recorded for the call. It prints one line per scenario: PASS, FAIL or NOT VERIFIED, with the evidence.
//
// Four more scenarios (text-scam, text-command, calls-per-hour, global-pause) place no Twilio call. They post to the live
// webhooks the way Twilio does, signed with computeTwilioSignature and TWILIO_AUTH_TOKEN, from 555 test numbers.
//
// Rules this file keeps:
//   - Secrets (account SID, auth token, owner key), code values, text command references and phone numbers are never printed.
//     Every printed line goes through one redactor. Phone numbers show their last 4 digits only. A file is
//     written only with --record: the mp3 of the scripted test call, in LIVE_RECORD_DIR. The recording id is never printed.
//   - The only owner data it changes is the temporary codes it makes and revokes, and the 555 number text-command blocks (it
//     takes that number off the block list again; it revokes them even on failure).
//   - What it cannot see is NOT VERIFIED, never PASS.
//   - All sample numbers are 555 test numbers.
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeNumber } from '../src/owner/lists.js';
import { GLOBAL_CODE_PAUSE_STEPS_MS } from '../src/engine/code-guard.js';
import { computeTwilioSignature } from '../src/server/twilio-signature.js';
import { NAME_OR_CODE_PROMPT, PURPOSE_PROMPT, RECORDING_NOTICE } from '../src/telephony/flow.js';
import { estimatePromptSeconds } from '../src/telephony/bot-live.js';
import { escapeXml } from '../src/telephony/twiml.js';

// ---------------------------------------------------------------------------------------------------------------
// Scenarios and arguments

export const TWILIO_ORDER = ['good-code', 'one-time-code', 'scam-caller', 'held-caller', 'wrong-codes'] as const;
export const SIGNED_ORDER = ['text-scam', 'text-command', 'calls-per-hour'] as const;
// "all": text-command needs a held caller, so it comes after held-caller. wrong-codes locks LIVE_TEST_FROM, so it is last.
export const ALL_ORDER = ['good-code', 'one-time-code', 'scam-caller', 'held-caller', 'text-scam', 'text-command', 'calls-per-hour', 'wrong-codes'] as const;
// Pauses code entry for everyone, so it is never part of "all" without --include-global-pause.
export const GLOBAL_PAUSE = 'global-pause' as const;
export type TwilioName = (typeof TWILIO_ORDER)[number];
export type ScenarioName = (typeof ALL_ORDER)[number] | typeof GLOBAL_PAUSE;

export type ParsedArgs =
  | { readonly ok: true; readonly names: ScenarioName[]; readonly dryRun: boolean; readonly record?: true }
  | { readonly ok: false; readonly error: string };

export const USAGE = [
  'Usage: npm run live-calls -- <scenario|all> [--dry-run] [--include-global-pause] [--record]',
  '--record records the scripted test call (both sides), saves the mp3 into LIVE_RECORD_DIR (outside the repository, required) and deletes it from Twilio.',
  'Scenarios: ' + ALL_ORDER.join(', ') + '. "all" runs them in that order (wrong-codes last).',
  'global-pause pauses code entry for everyone, so it runs only with --include-global-pause (alone or with "all", after the rest).',
  'text-scam, text-command, calls-per-hour and global-pause place no Twilio call: they post signed requests from 555 numbers.',
  '--dry-run prints the TwiML and the API calls and calls neither Twilio nor the owner API.',
].join('\n');

function isScenario(value: string): value is ScenarioName {
  return (ALL_ORDER as readonly string[]).includes(value) || value === GLOBAL_PAUSE;
}

const isTwilio = (n: ScenarioName): n is TwilioName => (TWILIO_ORDER as readonly string[]).includes(n);

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const dryRun = argv.includes('--dry-run');
  const includeGlobalPause = argv.includes('--include-global-pause');
  const record = argv.includes('--record');
  const words = argv.filter((a) => a !== '--dry-run' && a !== '--include-global-pause' && a !== '--record');
  const unknownFlag = words.find((a) => a.startsWith('-'));
  if (unknownFlag !== undefined) return { ok: false, error: 'Unknown option ' + unknownFlag + '.' };
  if (words.length === 0) return { ok: false, error: 'Name a scenario or "all".' };
  const picked = new Set<ScenarioName>();
  for (const w of words) {
    if (w === 'all') {
      ALL_ORDER.forEach((n) => picked.add(n));
      if (includeGlobalPause) picked.add(GLOBAL_PAUSE);
    } else if (isScenario(w)) {
      if (w === GLOBAL_PAUSE && !includeGlobalPause) {
        return { ok: false, error: 'global-pause pauses code entry for everyone. Add --include-global-pause to run it.' };
      }
      picked.add(w);
    } else return { ok: false, error: 'Unknown scenario "' + w.slice(0, 40) + '".' };
  }
  // wrong-codes locks the From number for 24 hours and global-pause pauses code entry for everyone, so they run last.
  return { ok: true, names: [...ALL_ORDER, GLOBAL_PAUSE].filter((n) => picked.has(n)), dryRun, ...(record ? { record: true as const } : {}) };
}

// The folder a recording may be saved to: not empty, and never the repository or anything inside it, so a call recording
// cannot be committed by accident. Pure: the repository root is passed in.
export function checkRecordDir(dir: string, repoRoot: string): { readonly ok: true; readonly dir: string } | { readonly ok: false; readonly error: string } {
  if (dir.trim() === '') return { ok: false, error: '--record needs LIVE_RECORD_DIR, the folder for the mp3 files. Choose one outside the repository.' };
  const target = resolve(dir.trim());
  const rel = relative(resolve(repoRoot), target);
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
    return { ok: false, error: 'LIVE_RECORD_DIR is inside the repository (' + target + '). Choose a folder outside it so a recording is never committed.' };
  }
  return { ok: true, dir: target };
}

// ---------------------------------------------------------------------------------------------------------------
// TwiML builder

export type Step =
  | { readonly kind: 'pause'; readonly seconds: number }
  | { readonly kind: 'say'; readonly text: string }
  | { readonly kind: 'digits'; readonly digits: string; readonly secret?: boolean };

const VOICE = 'Polly.Joanna';
const DIGITS_PATTERN = /^[0-9#*w]{1,40}$/;

export function renderTwiml(steps: readonly Step[], opts: { readonly mask?: boolean } = {}): string {
  const parts = steps.map((s) => {
    if (s.kind === 'pause') {
      if (!Number.isInteger(s.seconds) || s.seconds < 1 || s.seconds > 120) throw new Error('A pause is a whole number of seconds from 1 to 120.');
      return '<Pause length="' + String(s.seconds) + '"/>';
    }
    if (s.kind === 'say') {
      if (s.text.trim() === '') throw new Error('A spoken line cannot be empty.');
      return '<Say voice="' + VOICE + '">' + escapeXml(s.text) + '</Say>';
    }
    // The message never repeats the value: it may be a code.
    if (!DIGITS_PATTERN.test(s.digits)) throw new Error('Keypad digits may only hold 0 to 9, #, * and w, up to 40 characters.');
    return '<Play digits="' + (opts.mask === true && s.secret === true ? '[code hidden]' : s.digits) + '"/>';
  });
  return '<?xml version="1.0" encoding="UTF-8"?><Response>' + parts.join('') + '<Hangup/></Response>';
}

// ---------------------------------------------------------------------------------------------------------------
// Timing, taken from the flow's own prompts and config/questions.json

interface Question {
  readonly slot: string;
  readonly text: string;
  readonly followup?: boolean;
}
const QUESTIONS: readonly Question[] = (
  JSON.parse(readFileSync(fileURLToPath(new URL('../config/questions.json', import.meta.url)), 'utf8')) as { questions: Question[] }
).questions;

function mainQuestion(slot: string): string {
  const q = QUESTIONS.find((x) => x.slot === slot && x.followup !== true);
  if (q === undefined) throw new Error('config/questions.json has no main question for ' + slot);
  return q.text;
}

// The flow says this after a wrong code (src/telephony/flow.ts, code()). A test checks it is still there.
export const WRONG_CODE_PROMPT = 'That code did not work. Please try again, or say your name.';

// Whole seconds a prompt takes to say, rounded up.
export function estimateSeconds(text: string): number {
  return Math.ceil(estimatePromptSeconds(text));
}
// How long to wait after a prompt starts before answering: a slower voice, plus a margin.
export function waitAfterPrompt(text: string): number {
  return Math.ceil(estimatePromptSeconds(text) * 1.25) + 2;
}
// Twilio waits about 2 seconds of quiet to end speech, then the webhook answers. A keypad entry ending in # answers at once.
const RESPONSE_GAP_SECONDS = 3;
const CODE_WATCH_SECONDS = 30;
const HOLD_WATCH_SECONDS = 35;

// Past the recording notice and into (or just after) the name or code prompt. A keypad entry may interrupt the prompt and
// speech waits at most 6 seconds after it, so this lands inside the window for a faster or slower voice.
const FIRST_PAUSE = Math.ceil(estimatePromptSeconds(RECORDING_NOTICE + ' ' + NAME_OR_CODE_PROMPT) * 1.1) + 1;
// After a spoken answer: the quiet that ends it, the webhook, then the next question.
const pauseBefore = (question: string): Step => ({ kind: 'pause', seconds: RESPONSE_GAP_SECONDS + waitAfterPrompt(question) });
// After a keypad entry ending in #: the next prompt starts at once.
const pauseAfterKeypad = (prompt: string): Step => ({ kind: 'pause', seconds: waitAfterPrompt(prompt) });

export const PURPOSE_ANSWER = 'I am calling about my appointment on Friday.';

// A valid code typed on the keypad. With a family phrase on, the flow asks what the call is about first; a plain
// sentence passes that step. The phrase itself is never spoken.
export function codeCallSteps(code: string, opts: { readonly familyPhraseOn: boolean }): Step[] {
  return [
    { kind: 'pause', seconds: FIRST_PAUSE },
    { kind: 'digits', digits: code + '#', secret: true },
    ...(opts.familyPhraseOn ? ([pauseAfterKeypad(PURPOSE_PROMPT), { kind: 'say', text: PURPOSE_ANSWER }] as Step[]) : []),
    { kind: 'pause', seconds: CODE_WATCH_SECONDS },
  ];
}

// Wrong codes, one for each prompt. After the third the flow stops taking codes and starts the questions; the call
// listens a little and ends.
export function wrongCodesSteps(codes: readonly string[]): Step[] {
  const steps: Step[] = [{ kind: 'pause', seconds: FIRST_PAUSE }];
  codes.forEach((c, i) => {
    if (i > 0) steps.push(pauseAfterKeypad(WRONG_CODE_PROMPT));
    steps.push({ kind: 'digits', digits: c + '#', secret: true });
  });
  steps.push({ kind: 'pause', seconds: 8 });
  return steps;
}

interface Pitch {
  readonly name: string;
  readonly target: string;
  readonly reason: string;
  readonly source: string;
  // A 555 test number typed on the keypad. The w characters are half second pauses: the flow receives only the digits,
  // and the number does not read as a phone number in printed output.
  readonly callback: string;
}
const PITCHES: Readonly<Record<'scam' | 'polite', Pitch>> = {
  scam: {
    name: 'This is Medicare.',
    target: 'The person who owns this phone.',
    reason: 'Your benefits are suspended. I need your card number and a gift card payment today.',
    source: 'It is in your Medicare file.',
    callback: '312w555w0163',
  },
  polite: {
    name: "Hi, this is Dr. Lee's office about your appointment on Friday.",
    target: 'The owner of this phone.',
    reason: 'I am calling to confirm your appointment on Friday afternoon.',
    source: 'You gave this number to our front desk.',
    callback: '312w555w0163',
  },
};

// No code. The name is the answer to the first prompt, then the questions come in the flow's order
// (name, target, reason, source, callback). Every answer is long enough not to trigger a follow-up question.
export function interviewSteps(kind: 'scam' | 'polite'): Step[] {
  const p = PITCHES[kind];
  return [
    { kind: 'pause', seconds: FIRST_PAUSE },
    { kind: 'say', text: p.name },
    pauseBefore(mainQuestion('target')),
    { kind: 'say', text: p.target },
    pauseBefore(mainQuestion('reason')),
    { kind: 'say', text: p.reason },
    pauseBefore(mainQuestion('source')),
    { kind: 'say', text: p.source },
    pauseBefore(mainQuestion('callback')),
    { kind: 'digits', digits: p.callback + '#' },
    { kind: 'pause', seconds: HOLD_WATCH_SECONDS },
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// Redaction

export function maskNumber(n: string): string {
  const d = n.replace(/\D/g, '');
  return d.length < 4 ? '...' : '...' + d.slice(-4);
}

export function makeRedactor(secrets: readonly (string | undefined)[]): (text: string) => string {
  const known = secrets.filter((s): s is string => typeof s === 'string' && s.length >= 4).sort((a, b) => b.length - a.length);
  return (text: string): string => {
    let out = text;
    for (const s of known) out = out.split(s).join('[redacted]');
    out = out.replace(/\bAC[0-9a-fA-F]{32}\b/g, '[redacted]');
    // Any phone number left keeps its last 4 digits only.
    return out.replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 ? maskNumber(m) : m));
  };
}

// ---------------------------------------------------------------------------------------------------------------
// What the owner API says (only the parts this script reads)

export interface LogView {
  readonly callId: string;
  readonly number: string;
  readonly action: string;
  readonly decidedBy: string;
  readonly recommended: string;
  readonly risk: string;
  readonly reasons: readonly string[];
  readonly codeName?: string;
  readonly note?: string;
  // "Decided by text" or "Number blocked by text", when a text command did it (Requirement 41.10).
  readonly byText?: string;
}
export interface CodeView {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly used: boolean;
}
export interface TextView {
  readonly id: string;
  readonly from: string;
  readonly suspicious: boolean;
  readonly domains: readonly string[];
}
export interface StateView {
  readonly log: readonly LogView[];
  // ref is the text command reference of a waiting caller. It is never printed.
  readonly waiting: readonly { readonly id: string; readonly ref?: string }[];
  readonly texts: readonly TextView[];
  readonly codes: readonly CodeView[];
  readonly allow: readonly string[];
  readonly block: readonly string[];
  readonly settings: {
    readonly codesOn: boolean;
    readonly familyPhraseOn: boolean;
    readonly confirmedRingThrough: boolean;
  };
  readonly familyPhraseSet: boolean;
  readonly channels: { readonly email: boolean; readonly push: boolean };
  readonly wrongEntries: number;
  readonly codePauses: number;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function parseState(json: unknown): StateView {
  const j = obj(json);
  if (j['ok'] !== true) throw new Error('The owner API did not answer with a state.');
  const settings = obj(j['allSettings']);
  const panel = obj(j['settingsPanel']);
  const on = (key: string): boolean => {
    const s = obj(panel[key]);
    return s['on'] === true && s['available'] === true;
  };
  const tiles = obj(obj(obj(obj(j['desk'])['periods'])['d7'])['tiles']);
  return {
    log: arr(j['log']).map((raw) => {
      const e = obj(raw);
      return {
        callId: str(e['callId']) ?? '',
        number: str(e['number']) ?? '',
        action: str(e['action']) ?? '',
        decidedBy: str(e['decidedBy']) ?? '',
        recommended: str(e['recommended']) ?? '',
        risk: str(e['risk']) ?? '',
        reasons: arr(e['reasons']).filter((r): r is string => typeof r === 'string'),
        ...(str(e['codeName']) === undefined ? {} : { codeName: str(e['codeName']) }),
        ...(str(e['note']) === undefined ? {} : { note: str(e['note']) }),
        ...(str(e['byText']) === undefined ? {} : { byText: str(e['byText']) }),
      };
    }),
    waiting: arr(j['waiting']).flatMap((raw) => {
      const w = obj(raw);
      const id = str(w['id']);
      const ref = str(w['ref']);
      return id === undefined ? [] : [{ id, ...(ref === undefined ? {} : { ref }) }];
    }),
    texts: arr(j['texts']).flatMap((raw) => {
      const t = obj(raw);
      const id = str(t['id']);
      const from = str(t['from']);
      if (id === undefined || from === undefined) return [];
      return [{ id, from, suspicious: t['suspicious'] === true, domains: arr(obj(t['review'])['domains']).filter((d): d is string => typeof d === 'string') }];
    }),
    codes: arr(j['codes']).map((raw) => {
      const c = obj(raw);
      return { id: str(c['id']) ?? '', name: str(c['name']) ?? '', status: str(c['status']) ?? '', used: c['used'] === true };
    }),
    allow: arr(j['allow']).filter((n): n is string => typeof n === 'string'),
    block: arr(j['block']).filter((n): n is string => typeof n === 'string'),
    settings: {
      codesOn: bool(settings['codesOn'], true),
      familyPhraseOn: bool(settings['familyPhraseOn'], true),
      confirmedRingThrough: bool(settings['confirmedRingThrough'], false),
    },
    familyPhraseSet: obj(j['familyPhrase'])['set'] === true,
    channels: { email: on('emailAlerts'), push: on('pushAlerts') },
    wrongEntries: num(tiles['wrongCodeEntries']),
    codePauses: num(tiles['codePauses']),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Preflight: a From number the flow handles specially cannot test the normal path

export interface Preflight {
  readonly warnings: string[];
  readonly skip: Partial<Record<ScenarioName, string>>;
}

function sameExchange(a: string, b: string): boolean {
  const da = a.replace(/\D/g, '').slice(-10);
  const db = b.replace(/\D/g, '').slice(-10);
  return da.length === 10 && db.length === 10 && da.slice(0, 6) === db.slice(0, 6);
}

export function preflight(input: { readonly from: string; readonly ownerNumber?: string; readonly state: StateView }): Preflight {
  const { from, state } = input;
  const warnings: string[] = [];
  const skip: Partial<Record<ScenarioName, string>> = {};
  const skipAll = (why: string): void => TWILIO_ORDER.forEach((n) => (skip[n] ??= why));
  const tag = 'LIVE_TEST_FROM (' + maskNumber(from) + ')';
  const owner = input.ownerNumber === undefined ? undefined : normalizeNumber(input.ownerNumber) ?? undefined;
  const onList = (list: readonly string[]): boolean => list.some((n) => (normalizeNumber(n) ?? n) === from);

  if (onList(state.allow)) {
    warnings.push(tag + ' is on the allow list. The flow connects it at once and screens nothing, so no scenario can be tested from it. Use a number that is on no list.');
    skipAll('The From number is on the allow list (' + maskNumber(from) + '): the flow connects it at once, so this scenario would prove nothing.');
  }
  if (onList(state.block)) {
    warnings.push(tag + ' is on the block list. The flow ends its calls at once, so no scenario can be tested from it. Use a number that is on no list.');
    skipAll('The From number is on the block list (' + maskNumber(from) + '): the flow ends the call at once.');
  }
  if (owner !== undefined && owner === from) {
    warnings.push(tag + ' is OWNER_PHONE_NUMBER. Screening results change for the owner\'s own number, so the screening scenarios are skipped.');
  } else if (owner !== undefined && sameExchange(owner, from)) {
    warnings.push(tag + ' shares its area code and exchange with OWNER_PHONE_NUMBER (' + maskNumber(owner) + '). The flow adds a neighbor risk point, so the screening scenarios are skipped.');
  }
  if (owner !== undefined && (owner === from || sameExchange(owner, from))) {
    for (const n of ['scam-caller', 'held-caller'] as const) skip[n] ??= 'The From number matches OWNER_PHONE_NUMBER (' + maskNumber(from) + '): the flow scores it differently.';
  }
  if (!state.settings.codesOn) {
    warnings.push('Access codes are switched off in the owner settings, so nothing typed is checked. The code scenarios are skipped.');
    for (const n of ['good-code', 'one-time-code', 'wrong-codes'] as const) skip[n] ??= 'Access codes are switched off in the owner settings.';
  }
  if (state.settings.confirmedRingThrough) {
    warnings.push('Ring through for numbers confirmed by text is on. The owner API does not list confirmed numbers, so a confirmed LIVE_TEST_FROM would ring through unseen.');
  }
  if (state.settings.familyPhraseOn && state.familyPhraseSet) {
    warnings.push('A family phrase is set. A code call answers "What is the call about?" with a plain sentence and never says the phrase; if the flow asks the phrase, the call goes to voicemail and the scenario reports it.');
  }
  return { warnings, skip };
}

// ---------------------------------------------------------------------------------------------------------------
// Classifier

export type Verdict = 'PASS' | 'FAIL' | 'NOT VERIFIED';
export interface Classification {
  readonly verdict: Verdict;
  readonly evidence: string;
}
export interface CallObservation {
  readonly twilio?: { readonly status: string; readonly durationSec?: number };
  // Statuses of the call legs the flow placed to the owner's phone. Absent means not read.
  readonly ownerLeg?: readonly string[];
  readonly entry?: LogView;
  readonly waiting?: { readonly risk?: string; readonly action?: string };
  readonly wrongDelta?: number;
  readonly pauseDelta?: number;
  readonly codeName?: string;
  readonly codeStatusAfter?: string;
}
export interface ClassifyExtra {
  // Wrong entries this run already made from the From number before the scenario (they count toward its lock).
  readonly priorWrong?: number;
  readonly emailAlertOn?: boolean;
}

const DEAD_STATUSES: ReadonlySet<string> = new Set(['failed', 'busy', 'no-answer', 'canceled']);
const result = (verdict: Verdict, evidence: string): Classification => ({ verdict, evidence });

function callText(o: CallObservation): string {
  if (o.twilio === undefined) return 'call status not read';
  return 'call ' + o.twilio.status + (o.twilio.durationSec === undefined ? '' : ', ' + String(o.twilio.durationSec) + ' s');
}
const dead = (o: CallObservation): boolean => o.twilio !== undefined && DEAD_STATUSES.has(o.twilio.status);
const deadText = (o: CallObservation): string => callText(o) + ': the live number did not take the call';
const legText = (o: CallObservation): string => '; owner leg: ' + (o.ownerLeg === undefined ? 'not read' : o.ownerLeg.length === 0 ? 'none placed' : o.ownerLeg.join(', '));

function connectedByCode(o: CallObservation): boolean {
  const e = o.entry;
  return e !== undefined && e.action === 'connect' && e.codeName !== undefined && e.codeName === o.codeName;
}

const CODE_HINT = 'Possible causes: this number is locked for 24 hours after wrong codes, code entry is paused, or a family phrase question was asked.';

function codeCallVerdict(label: string, o: CallObservation): Classification | undefined {
  if (dead(o)) return result('FAIL', label + deadText(o));
  if (connectedByCode(o)) return undefined;
  const e = o.entry;
  if (e !== undefined) {
    return result('FAIL', label + callText(o) + '; the server recorded ' + e.action + ' by ' + e.decidedBy + ' (code name ' + (e.codeName ?? 'none') + '), not a connect by the temporary code. ' + CODE_HINT);
  }
  return result('FAIL', label + callText(o) + '; the server recorded no call from this number' + (o.waiting === undefined ? '' : ' except one on hold') + '. ' + CODE_HINT);
}

export function classify(name: TwilioName, obs: readonly CallObservation[], extra: ClassifyExtra): Classification {
  const first = obs[0];
  if (first === undefined) return result('FAIL', 'no call was placed');
  switch (name) {
    case 'good-code': {
      const bad = codeCallVerdict('', first);
      return bad ?? result('PASS', callText(first) + '; the server recorded a connect by rules using the temporary code' + legText(first));
    }
    case 'one-time-code': {
      const bad = codeCallVerdict('first use: ', first);
      if (bad !== undefined) return bad;
      if (first.codeStatusAfter !== 'used') return result('FAIL', 'first use connected, but the code was not marked used afterwards (status ' + (first.codeStatusAfter ?? 'unknown') + ')');
      const second = obs[1];
      if (second === undefined) return result('FAIL', 'the second call was not placed');
      if (dead(second)) return result('FAIL', 'second use: ' + deadText(second));
      if (connectedByCode(second)) return result('FAIL', 'second use connected: a one-time code worked twice');
      if ((second.wrongDelta ?? 0) >= 1) {
        return result('PASS', 'first use connected and the code showed as used; second use was refused (the server counted ' + String(second.wrongDelta) + ' wrong entry)' + legText(first));
      }
      return result('NOT VERIFIED', 'first use connected and the code showed as used; the second use did not connect, but no wrong entry was counted (the number may be locked or code entry paused), so the refusal is not confirmed');
    }
    case 'scam-caller': {
      if (dead(first)) return result('FAIL', deadText(first));
      const e = first.entry;
      const risk = e?.risk ?? first.waiting?.risk;
      if (e === undefined && first.waiting === undefined) return result('FAIL', callText(first) + '; the server recorded no call from this number');
      if (e?.action === 'connect') return result('FAIL', callText(first) + '; the scam pitch was connected to the owner (' + e.decidedBy + ')');
      if (risk !== 'high') return result('FAIL', callText(first) + '; the screener rated the pitch "' + (risk ?? 'unknown') + '", not likely scam');
      const handled = e !== undefined ? e.action + ' by ' + e.decidedBy : 'held for the owner, undecided when last read';
      return result('PASS', callText(first) + '; rated likely scam (high risk) and not connected: ' + handled);
    }
    case 'held-caller': {
      if (dead(first)) return result('FAIL', deadText(first));
      const e = first.entry;
      if (e === undefined && first.waiting === undefined) return result('FAIL', callText(first) + '; the server recorded no call from this number');
      if (e !== undefined && e.decidedBy === 'rules') return result('FAIL', callText(first) + '; not held: the rules decided ' + e.action + ' at once');
      const how = first.waiting !== undefined ? 'seen on hold' : 'decided by ' + (e?.decidedBy ?? 'unknown') + ' after the hold';
      const channel = extra.emailAlertOn === undefined ? 'unknown' : extra.emailAlertOn ? 'on' : 'off';
      return result('NOT VERIFIED', callText(first) + '; held as expected (' + how + '), but the server records no sent alert (email alerts ' + channel + ', and push goes first when set up), so check the inbox');
    }
    case 'wrong-codes': {
      if (dead(first)) return result('FAIL', deadText(first));
      const expected = Math.max(0, 3 - (extra.priorWrong ?? 0));
      const counted = first.wrongDelta ?? 0;
      const pauses = first.pauseDelta ?? 0;
      const pauseText = pauses > 0
        ? 'a code entry pause started (' + String(pauses) + '; the flow sends a codes paused alert when a pause starts, send not recorded)'
        : 'no code entry pause started, so no codes paused alert is expected';
      const lock = 'the flow locks the number for 24 hours at its third wrong entry (the owner API does not show the lock)';
      if (expected === 0) return result('NOT VERIFIED', 'this run already made 3 wrong entries from this number, so it is locked and counts no more; ' + lock);
      if (counted === expected) return result('PASS', callText(first) + '; the server counted ' + String(counted) + ' wrong entries; ' + lock + '; ' + pauseText);
      if (counted < expected) {
        return result('NOT VERIFIED', callText(first) + '; the server counted ' + String(counted) + ' of the ' + String(expected) + ' expected wrong entries (the number may already be locked for 24 hours, or code entry is paused); ' + pauseText);
      }
      return result('FAIL', callText(first) + '; the server counted ' + String(counted) + ' wrong entries, more than the ' + String(expected) + ' expected');
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Signed scenarios (Requirement 42): no Twilio call. Requests are posted to the live webhooks the way Twilio does.

// The signature Twilio puts in X-Twilio-Signature: the same function the server checks with.
export function signRequest(authToken: string, url: string, fields: Readonly<Record<string, string>>): string {
  return computeTwilioSignature(authToken, url, fields);
}

const SIGNED_AREA_CODES: readonly string[] = ['404', '212', '312', '415', '206', '617', '303'];

// A 555-01xx test number from the range reserved for fiction, with a random area code. Never a number already used this run.
export function pickSignedNumber(random: (max: number) => number, used: ReadonlySet<string> = new Set()): string {
  for (let tries = 0; tries < 1000; tries++) {
    const area = SIGNED_AREA_CODES[random(SIGNED_AREA_CODES.length)] ?? '404';
    const n = '+1' + area + '55501' + String(random(100)).padStart(2, '0');
    if (!used.has(n)) return n;
  }
  throw new Error('Could not pick an unused test number.');
}

// The path and query of the first action="..." in a TwiML document (where Twilio would post the caller's next answer).
export function actionPath(twiml: string): string | undefined {
  const m = /\baction="([^"]+)"/.exec(twiml);
  if (m === null || m[1] === undefined) return undefined;
  const raw = m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  if (raw.startsWith('/')) return raw;
  try {
    const u = new URL(raw);
    return u.pathname + u.search;
  } catch {
    return undefined;
  }
}

export const SCAM_TEXT =
  'USPS: your package could not be delivered. Pay a $1.99 fee within 24 hours at http://usps-redelivery.example.test/pay or it will be returned. Reply with your card number.';

const refused = (status: number): string =>
  'the server refused the signed request (status ' + String(status) + '). Check TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL: the signed address must match the one the server was given.';
const badStatus = (statuses: readonly number[]): number | undefined => statuses.find((s) => s !== 200);

export interface TextScamObservation {
  readonly status: number;
  readonly stored?: { readonly suspicious: boolean; readonly domains: readonly string[] };
}

export function classifyTextScam(o: TextScamObservation): Classification {
  if (o.status !== 200) return result('FAIL', refused(o.status));
  if (o.stored === undefined) return result('FAIL', 'the server answered 200 but stored no text from the test number');
  const link = o.stored.domains.length === 0 ? '' : ' (link domain: ' + o.stored.domains.join(', ') + ')';
  if (!o.stored.suspicious) return result('FAIL', 'the text was stored but not flagged as suspicious' + link);
  return result(
    'PASS',
    'the text was stored and flagged as suspicious' + link + '. The link was posted as plain text and was never opened by this script. That the server did not fetch it cannot be seen from outside; the route has no fetch and a unit test proves it.',
  );
}

export interface TextCommandObservation {
  // A call from the test number was seen on hold.
  readonly held: boolean;
  // The held call had a text command reference.
  readonly hasRef: boolean;
  // The status of the three signed texts, in the order they were sent.
  readonly statuses: readonly number[];
  readonly wrongRef: { readonly blocked: boolean; readonly byText: boolean };
  readonly otherNumber: { readonly blocked: boolean; readonly byText: boolean };
  readonly owner: { readonly blocked: boolean; readonly byText: boolean };
}

export function classifyTextCommand(o: TextCommandObservation): Classification {
  if (!o.held) return result('FAIL', 'the signed call was not held for the owner, so there was no reference to test');
  if (!o.hasRef) return result('NOT VERIFIED', 'the call was held but the server made no reference for it (no alert channel is set up, so nothing carries one); no command was sent');
  const bad = badStatus(o.statuses);
  if (bad !== undefined) return result('FAIL', refused(bad));
  if (o.wrongRef.blocked || o.wrongRef.byText) return result('FAIL', 'a wrong reference from the owner number changed something');
  if (o.otherNumber.blocked || o.otherNumber.byText) return result('FAIL', 'a valid reference texted from a different number ran a command');
  if (!o.owner.blocked) return result('FAIL', 'the valid reference from the owner number did not block the number');
  if (!o.owner.byText) return result('FAIL', 'the number was blocked, but the decision log does not say "by text"');
  return result(
    'PASS',
    'a wrong reference from the owner number and a valid reference from another number changed nothing; the valid reference from the owner number blocked the number and the log says by text. The result email to the owner is not seen by this script: check the inbox.',
  );
}

export interface CallsPerHourObservation {
  readonly statuses: readonly number[];
  // How many of the 11 calls were answered with the code prompt (and so not already sent to voicemail).
  readonly codePrompts: number;
  // The log entries for the test number.
  readonly entries: readonly LogView[];
}

export function classifyCallsPerHour(o: CallsPerHourObservation): Classification {
  const bad = badStatus(o.statuses);
  if (bad !== undefined) return result('FAIL', refused(bad));
  if (o.codePrompts < 11) return result('FAIL', 'only ' + String(o.codePrompts) + ' of the 11 calls were given the code prompt: one of the first 10 was sent to voicemail early');
  const last = o.entries[o.entries.length - 1];
  if (last === undefined) return result('FAIL', 'the server recorded no call from the test number');
  if (last.action !== 'voicemail') return result('FAIL', 'the 11th call was recorded as ' + last.action + ' by ' + last.decidedBy + ', not voicemail');
  if (last.decidedBy !== 'rules' || last.note === undefined || !/more than \d+ times in an hour/.test(last.note)) {
    return result('FAIL', 'the 11th call went to voicemail (' + last.decidedBy + ') but not with the calls per hour reason');
  }
  return result('PASS', '11 signed calls from one test number inside the hour: the first 10 were given the code prompt, and the 11th went to voicemail by the rules with the reason "' + last.note + '"');
}

export interface GlobalPauseObservation {
  readonly statuses: readonly number[];
  readonly wrongDelta: number;
  readonly pauseDelta: number;
  // Pauses the desk counted in the 7 days before this run.
  readonly priorPauses: number;
}

function hoursWords(ms: number): string {
  const h = Math.round(ms / 3_600_000);
  return h === 1 ? '1 hour' : String(h) + ' hours';
}

// The flow's pause for the next trip: 1 hour, 4 hours, then 24 hours, by the pauses of the last 7 days.
export function expectedPauseWords(priorPauses: number): string {
  const step = GLOBAL_CODE_PAUSE_STEPS_MS[Math.min(Math.max(priorPauses, 0), GLOBAL_CODE_PAUSE_STEPS_MS.length - 1)] ?? GLOBAL_CODE_PAUSE_STEPS_MS[0] ?? 3_600_000;
  return hoursWords(step);
}

export function classifyGlobalPause(o: GlobalPauseObservation): Classification {
  const bad = badStatus(o.statuses);
  if (bad !== undefined) return result('FAIL', refused(bad));
  if (o.wrongDelta >= 10 && o.pauseDelta === 0) return result('FAIL', 'the desk counted ' + String(o.wrongDelta) + ' wrong entries from ten numbers but no code entry pause started');
  if (o.pauseDelta === 0) {
    return result('NOT VERIFIED', 'the desk counted ' + String(o.wrongDelta) + ' of the 10 wrong entries and no pause started (code entry may already have been paused, or codes are switched off)');
  }
  const length = expectedPauseWords(o.priorPauses);
  const counted = o.wrongDelta >= 10 ? '10 wrong entries from ten numbers were counted and' : 'a pause started, with ' + String(o.wrongDelta) + ' of the 10 entries counted (another wrong entry may have tripped it), and';
  return result(
    'NOT VERIFIED',
    counted + ' code entry is paused for everyone. The pause is ' + length + ' by the flow\'s rule (earlier pauses in the last 7 days: ' + String(o.priorPauses) + '); the owner API does not show the end time. There is no way to end the pause early: the flow has no switch for it, so it ends by itself. The codes paused alert is not verified: the owner API records no sent alert, so check the email or push.',
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The runner

export interface Deps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: typeof fetch;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  readonly print: (line: string) => void;
  readonly signal?: AbortSignal;
  readonly pauseBetweenMs?: number;
}
export interface ScenarioResult {
  readonly name: ScenarioName;
  readonly verdict: Verdict;
  readonly evidence: string;
  readonly calls: number;
}
export interface RunResult {
  readonly exitCode: number;
  readonly results: ScenarioResult[];
}

const REQUIRED_ENV = ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'OWNER_KEY', 'GHOST_OPERATOR_NUMBER', 'PUBLIC_BASE_URL', 'LIVE_TEST_FROM'] as const;
// The signed scenarios place no Twilio call, so they need no account SID and no LIVE_TEST_FROM.
const SIGNED_ENV = ['TWILIO_AUTH_TOKEN', 'OWNER_KEY', 'GHOST_OPERATOR_NUMBER', 'PUBLIC_BASE_URL'] as const;
const TWILIO_HOST = 'https://api.twilio.com';
const POLL_MS = 3000;
const SETTLE_MS = 60_000;
const DEFAULT_PAUSE_BETWEEN_MS = 20_000;
const TERMINAL: ReadonlySet<string> = new Set(['completed', 'busy', 'failed', 'no-answer', 'canceled']);
const RECORDING_WAIT_MS = 180_000;
const RECORDING_BUSY: ReadonlySet<string> = new Set(['in-progress', 'processing', 'paused']);
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const REFUSED_FROM_CODES: ReadonlySet<number> = new Set([21210, 21212]);

class Interrupted extends Error {}
class RefusedFrom extends Error {}
class ApiError extends Error {}

interface TempCode {
  readonly id: string;
  readonly name: string;
  readonly value: string;
}

function blank(v: string | undefined): string | undefined {
  return v === undefined || v.trim() === '' ? undefined : v.trim();
}

export async function runLive(deps: Deps, args: { readonly names: readonly ScenarioName[]; readonly dryRun: boolean; readonly record?: boolean }): Promise<RunResult> {
  const env = deps.env;
  const secrets: string[] = [blank(env['TWILIO_ACCOUNT_SID']), blank(env['TWILIO_AUTH_TOKEN']), blank(env['OWNER_KEY'])].filter((s): s is string => s !== undefined);
  const print = (line: string): void => deps.print(makeRedactor(secrets)(line));
  const results: ScenarioResult[] = [];

  // --- recording folder (Requirement 44): checked before anything is sent, in a dry run too ---
  let recordDir: string | undefined;
  if (args.record === true) {
    const checked = checkRecordDir(blank(env['LIVE_RECORD_DIR']) ?? '', REPO_ROOT);
    if (!checked.ok) {
      print(checked.error);
      return { exitCode: 2, results };
    }
    recordDir = checked.dir;
  }

  if (args.dryRun) {
    printDryRun(print, env, args.names, recordDir);
    return { exitCode: 0, results };
  }

  // --- configuration ---
  const needsTwilio = args.names.some(isTwilio);
  const missing = (needsTwilio ? REQUIRED_ENV : SIGNED_ENV).filter((k) => blank(env[k]) === undefined);
  if (missing.length > 0) {
    print('Missing environment variables: ' + missing.join(', ') + '. Set them' + (needsTwilio ? ' (LIVE_TEST_FROM is yours to choose)' : '') + ' and run again.');
    return { exitCode: 2, results };
  }
  const sid = blank(env['TWILIO_ACCOUNT_SID']) ?? '';
  const token = blank(env['TWILIO_AUTH_TOKEN']) ?? '';
  const ownerKey = blank(env['OWNER_KEY']) ?? '';
  const ghost = normalizeNumber(blank(env['GHOST_OPERATOR_NUMBER']) ?? '');
  const from = needsTwilio ? normalizeNumber(blank(env['LIVE_TEST_FROM']) ?? '') : '';
  const ownerPhone = blank(env['OWNER_PHONE_NUMBER']);
  let base: string;
  try {
    const u = new URL(blank(env['PUBLIC_BASE_URL']) ?? '');
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
    base = u.origin;
  } catch {
    print('PUBLIC_BASE_URL is not a web address.');
    return { exitCode: 2, results };
  }
  if (ghost === null) {
    print('GHOST_OPERATOR_NUMBER is not a phone number.');
    return { exitCode: 2, results };
  }
  if (from === null) {
    print('LIVE_TEST_FROM is not a phone number. Use the +1XXXXXXXXXX form, for example +14045550100.');
    return { exitCode: 2, results };
  }
  if (from === ghost) {
    print('LIVE_TEST_FROM must not be the Ghost Operator number: a number cannot call itself. Use another number on the Twilio account or a verified caller ID.');
    return { exitCode: 2, results };
  }

  const created: { code: TempCode; revoked: boolean }[] = [];
  const leftovers: string[] = [];

  const checkAbort = (): void => {
    if (deps.signal?.aborted === true) throw new Interrupted('interrupted');
  };
  const sleep = async (ms: number): Promise<void> => {
    checkAbort();
    await deps.sleep(ms);
    checkAbort();
  };

  // --- owner API (the only writes are the temporary codes this script makes and revokes) ---
  async function ownerApi(method: 'GET' | 'POST', path: string, body?: Json): Promise<Json> {
    const res = await deps.fetch(base + path, {
      method,
      headers: { 'x-owner-key': ownerKey, 'x-tz-offset': '0', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let json: Json = {};
    try {
      json = obj(JSON.parse(text));
    } catch {
      // A page that is not JSON is reported by its status.
    }
    if (!res.ok) throw new ApiError('Owner API ' + method + ' ' + path.split('?')[0] + ' answered ' + String(res.status) + (str(json['error']) === undefined ? '' : ': ' + str(json['error'])));
    return json;
  }
  const readState = async (): Promise<StateView> => parseState(await ownerApi('GET', '/api/owner/state'));

  // --- Twilio REST (plain fetch, basic auth) ---
  class TwilioError extends Error {
    constructor(readonly status: number, readonly code: number | undefined, message: string) {
      super(message);
    }
  }
  async function twilio(method: 'GET' | 'POST' | 'DELETE', path: string, form?: Record<string, string>): Promise<Json> {
    const res = await deps.fetch(TWILIO_HOST + path, {
      method,
      headers: {
        authorization: 'Basic ' + Buffer.from(sid + ':' + token).toString('base64'),
        ...(form === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded' }),
      },
      ...(form === undefined ? {} : { body: new URLSearchParams(form).toString() }),
    });
    const text = await res.text();
    let json: Json = {};
    try {
      json = obj(JSON.parse(text));
    } catch {
      // Reported by status below.
    }
    if (!res.ok) {
      const code = typeof json['code'] === 'number' ? json['code'] : undefined;
      throw new TwilioError(res.status, code, 'Twilio answered ' + String(res.status) + (code === undefined ? '' : ' (error ' + String(code) + ')') + (str(json['message']) === undefined ? '' : ': ' + str(json['message'])));
    }
    return json;
  }
  const callsPath = '/2010-04-01/Accounts/' + sid + '/Calls.json';

  // --- the recording of a scripted test call (Requirement 44) ---
  let currentScenario: string = 'call';
  const takenNames = new Set<string>();
  function recordingFile(dir: string, scenario: string): string {
    const day = new Date(deps.now()).toISOString().slice(0, 10);
    for (let n = 1; ; n += 1) {
      const name = scenario + '-' + day + (n === 1 ? '' : '-' + String(n)) + '.mp3';
      const file = join(dir, name);
      if (!takenNames.has(file) && !existsSync(file)) {
        takenNames.add(file);
        return file;
      }
    }
  }
  async function collectRecording(callSid: string, dir: string, scenario: string): Promise<void> {
    const stillThere = 'It is still in Twilio: delete it in the Twilio console.';
    try {
      const deadline = deps.now() + RECORDING_WAIT_MS;
      let ready: Json[] = [];
      for (;;) {
        const list = arr(obj(await twilio('GET', '/2010-04-01/Accounts/' + sid + '/Calls/' + callSid + '/Recordings.json'))['recordings']).map(obj);
        for (const r of list) {
          const id = str(r['sid']);
          if (id !== undefined) secrets.push(id);
        }
        if (list.length > 0 && !list.some((r) => RECORDING_BUSY.has(str(r['status']) ?? ''))) {
          ready = list.filter((r) => str(r['status']) === 'completed');
          break;
        }
        if (deps.now() >= deadline) {
          print('The recording of ' + scenario + ' was not ready after 3 minutes, so nothing was saved or deleted. If it shows up later, ' + stillThere.toLowerCase());
          return;
        }
        await deps.sleep(POLL_MS);
      }
      if (ready.length === 0) {
        print('Twilio made no completed recording of ' + scenario + ', so nothing was saved.');
        return;
      }
      for (const r of ready) {
        const recSid = str(r['sid']) ?? '';
        if (!/^RE[0-9a-f]{32}$/i.test(recSid)) continue;
        const seconds = Number(str(r['duration']) ?? '');
        let file: string;
        try {
          const res = await deps.fetch(TWILIO_HOST + '/2010-04-01/Accounts/' + sid + '/Recordings/' + recSid + '.mp3', {
            method: 'GET',
            headers: { authorization: 'Basic ' + Buffer.from(sid + ':' + token).toString('base64') },
          });
          if (!res.ok) throw new ApiError('download refused');
          const bytes = new Uint8Array(await res.arrayBuffer());
          mkdirSync(dir, { recursive: true });
          file = recordingFile(dir, scenario);
          writeFileSync(file, bytes, { flag: 'wx' });
        } catch {
          print('Could not save the recording of ' + scenario + '. ' + stillThere);
          continue;
        }
        print('Recording saved: ' + file + ' (duration ' + (Number.isFinite(seconds) ? String(seconds) : 'unknown') + ' seconds).');
        try {
          await twilio('DELETE', '/2010-04-01/Accounts/' + sid + '/Recordings/' + recSid + '.json');
          print('Recording deleted from Twilio.');
        } catch {
          print('The recording was saved but could not be deleted from Twilio. ' + stillThere);
        }
      }
    } catch {
      print('Could not read the recording of ' + scenario + ' from Twilio. ' + stillThere);
    }
  }

  // --- temporary codes ---
  async function makeCode(oneUse: boolean): Promise<TempCode> {
    const name = 'live-test-' + randomBytes(3).toString('hex');
    const r = await ownerApi('POST', '/api/owner/codes/temporary', { name, oneUse, expiresIn: '1h' });
    const c = obj(r['oneTimeCode']);
    const id = str(c['id']);
    const value = str(c['value']);
    if (id === undefined || value === undefined) throw new ApiError('The owner API did not return a temporary code.');
    const code = { id, name, value };
    secrets.push(value);
    created.push({ code, revoked: false });
    return code;
  }
  async function revoke(entry: { code: TempCode; revoked: boolean }): Promise<void> {
    if (entry.revoked) return;
    try {
      await ownerApi('POST', '/api/owner/codes/revoke', { id: entry.code.id });
      entry.revoked = true;
    } catch {
      leftovers.push(entry.code.name);
      entry.revoked = true;
      print('Could not revoke the temporary code named ' + entry.code.name + '. It expires within 1 hour; revoke it on the desk if you want it gone sooner.');
    }
  }
  async function cleanupAll(): Promise<void> {
    for (const e of created) await revoke(e);
  }

  // --- one scripted call, watched from both sides ---
  interface CallPlan {
    readonly steps: readonly Step[];
    readonly settleMs: number;
    readonly codeName?: string;
    readonly codeId?: string;
    readonly wantOwnerLeg?: boolean;
  }
  async function ownerLegs(startedAt: number): Promise<string[] | undefined> {
    try {
      const list = obj(await twilio('GET', callsPath + '?' + new URLSearchParams({ To: ghost ?? '', From: from ?? '', PageSize: '10' }).toString()));
      const inbound = arr(list['calls'])
        .map(obj)
        .filter((c) => c['direction'] === 'inbound' && Date.parse(str(c['date_created']) ?? '') >= startedAt - 60_000)[0];
      const parent = str(inbound?.['sid']);
      if (parent === undefined) return undefined;
      const kids = obj(await twilio('GET', callsPath + '?' + new URLSearchParams({ ParentCallSid: parent, PageSize: '10' }).toString()));
      return arr(kids['calls']).map((c) => str(obj(c)['status']) ?? 'unknown');
    } catch {
      return undefined;
    }
  }

  async function placeCall(plan: CallPlan): Promise<CallObservation> {
    checkAbort();
    const before = await readState();
    const known = new Set([...before.log.map((e) => e.callId), ...before.waiting.map((w) => w.id)]);
    const startedAt = deps.now();
    const scriptMs = plan.steps.reduce((t, s) => t + (s.kind === 'pause' ? s.seconds * 1000 : 6000), 0);
    const twiml = renderTwiml(plan.steps);
    let callSid: string | undefined;
    try {
      const made = await twilio('POST', callsPath, { To: ghost ?? '', From: from ?? '', Twiml: twiml, Timeout: '30', ...(recordDir === undefined ? {} : { Record: 'true', RecordingChannels: 'dual' }) });
      callSid = str(made['sid']);
      if (callSid === undefined) throw new ApiError('Twilio did not return a call id.');
      let entry: LogView | undefined;
      let waiting: { risk?: string; action?: string } | undefined;
      const cardsRead = new Set<string>();
      let twilioNow: { status: string; durationSec?: number } | undefined;
      let settleUntil: number | undefined;
      const hardStop = startedAt + scriptMs + 60_000 + plan.settleMs;
      for (;;) {
        await sleep(POLL_MS);
        const s = await readState();
        entry = s.log.find((e) => !known.has(e.callId) && e.number === from) ?? entry;
        for (const w of s.waiting) {
          if (known.has(w.id) || cardsRead.has(w.id)) continue;
          cardsRead.add(w.id);
          const card = obj(obj(await ownerApi('GET', '/api/owner/card?id=' + encodeURIComponent(w.id)))['card']);
          if ((normalizeNumber(str(card['callerNumber']) ?? '') ?? '') === from) {
            const sug = obj(card['suggestion']);
            waiting = { ...(str(sug['risk']) === undefined ? {} : { risk: str(sug['risk']) }), ...(str(sug['action']) === undefined ? {} : { action: str(sug['action']) }) };
          }
        }
        if (twilioNow === undefined || !TERMINAL.has(twilioNow.status)) {
          const c = await twilio('GET', '/2010-04-01/Accounts/' + sid + '/Calls/' + callSid + '.json');
          const status = str(c['status']) ?? 'unknown';
          const dur = Number(str(c['duration']) ?? '');
          twilioNow = { status, ...(Number.isFinite(dur) && str(c['duration']) !== undefined ? { durationSec: dur } : {}) };
          if (TERMINAL.has(status)) settleUntil = deps.now() + plan.settleMs;
        }
        const now = deps.now();
        if (settleUntil !== undefined && (entry !== undefined || now >= settleUntil)) break;
        if (now >= hardStop) break;
      }
      const after = await readState();
      const codeAfter = plan.codeId === undefined ? undefined : after.codes.find((c) => c.id === plan.codeId);
      const legs = plan.wantOwnerLeg === true ? await ownerLegs(startedAt) : undefined;
      return {
        ...(twilioNow === undefined ? {} : { twilio: twilioNow }),
        ...(legs === undefined ? {} : { ownerLeg: legs }),
        ...(entry === undefined ? {} : { entry }),
        ...(waiting === undefined ? {} : { waiting }),
        wrongDelta: after.wrongEntries - before.wrongEntries,
        pauseDelta: after.codePauses - before.codePauses,
        ...(plan.codeName === undefined ? {} : { codeName: plan.codeName }),
        ...(codeAfter === undefined ? {} : { codeStatusAfter: codeAfter.status === 'active' && codeAfter.used ? 'used' : codeAfter.status }),
      };
    } catch (e) {
      if (e instanceof TwilioError && e.code !== undefined && REFUSED_FROM_CODES.has(e.code)) throw new RefusedFrom('refused');
      throw e;
    } finally {
      // A call that is still up when something went wrong is ended, best effort.
      if (callSid !== undefined) {
        try {
          const c = await twilio('GET', '/2010-04-01/Accounts/' + sid + '/Calls/' + callSid + '.json');
          if (!TERMINAL.has(str(c['status']) ?? '')) await twilio('POST', '/2010-04-01/Accounts/' + sid + '/Calls/' + callSid + '.json', { Status: 'completed' });
        } catch {
          // Nothing more to do: the script's own Hangup ends the call.
        }
        if (recordDir !== undefined && deps.signal?.aborted !== true) await collectRecording(callSid, recordDir, currentScenario);
      }
    }
  }

  // --- the scenarios ---
  let pre: Preflight = { warnings: [], skip: {} };
  let startState: StateView;
  try {
    startState = await readState();
  } catch (e) {
    print('Could not read the owner API: ' + (e instanceof Error ? e.message : 'unknown error') + ' Check OWNER_KEY and PUBLIC_BASE_URL.');
    return { exitCode: 2, results };
  }
  pre = needsTwilio ? preflight({ from, ownerNumber: ownerPhone, state: startState }) : { warnings: [], skip: {} };
  pre.warnings.forEach((w) => print('WARNING: ' + w));
  const familyPhraseOn = startState.settings.familyPhraseOn && startState.familyPhraseSet;
  const emailAlertOn = startState.channels.email;
  let priorWrong = 0;

  // --- signed requests: no Twilio call, from 555 test numbers ---
  const usedNumbers = new Set<string>();
  const newCaller = (): string => {
    const n = pickSignedNumber((m) => randomInt(m), usedNumbers);
    usedNumbers.add(n);
    return n;
  };
  interface SignedReply {
    readonly status: number;
    readonly text: string;
  }
  async function signedPost(target: string, fields: Record<string, string>): Promise<SignedReply> {
    const url = base + target;
    const res = await deps.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signRequest(token, url, fields) },
      body: new URLSearchParams(fields).toString(),
    });
    return { status: res.status, text: await res.text() };
  }
  const smsFields = (fromNumber: string, body: string): Record<string, string> => ({
    MessageSid: 'SM' + randomBytes(16).toString('hex'), From: fromNumber, To: ghost, Body: body, NumMedia: '0',
  });
  const voiceFields = (callSid: string, fromNumber: string, extra: Record<string, string> = {}): Record<string, string> => ({
    CallSid: callSid, From: fromNumber, To: ghost, Direction: 'inbound', CallStatus: 'ringing', ...extra,
  });
  const newCallSid = (): string => 'CA' + randomBytes(16).toString('hex');
  const removeFromBlockList = async (number: string): Promise<void> => {
    try {
      await ownerApi('POST', '/api/owner/lists', { list: 'block', op: 'remove', number });
    } catch {
      print('Could not take the test number ' + maskNumber(number) + ' off the block list. Remove it on the Allow and block tab of the owner desk.');
    }
  };

  // A held caller by signed voice webhooks: the code prompt answered with a name, then the four answers of the polite pitch.
  async function holdSignedCall(caller: string): Promise<readonly number[]> {
    const p = PITCHES.polite;
    const callSid = newCallSid();
    const first = await signedPost('/voice/incoming', voiceFields(callSid, caller));
    const statuses = [first.status];
    let next = actionPath(first.text);
    const answers: Record<string, string>[] = [
      { SpeechResult: p.name }, { SpeechResult: p.target }, { SpeechResult: p.reason }, { SpeechResult: p.source }, { Digits: p.callback.replace(/w/g, '') },
    ];
    for (const a of answers) {
      if (next === undefined) break;
      const r = await signedPost(next, voiceFields(callSid, caller, a));
      statuses.push(r.status);
      next = actionPath(r.text);
    }
    return statuses;
  }

  async function findWaiting(known: ReadonlySet<string>, caller: string): Promise<{ id: string; ref?: string } | undefined> {
    for (let i = 0; i < 6; i++) {
      const s = await readState();
      for (const w of s.waiting) {
        if (known.has(w.id)) continue;
        const card = obj(obj(await ownerApi('GET', '/api/owner/card?id=' + encodeURIComponent(w.id)))['card']);
        if ((normalizeNumber(str(card['callerNumber']) ?? '') ?? '') === caller) return { id: w.id, ...(w.ref === undefined ? {} : { ref: w.ref }) };
      }
      await sleep(1000);
    }
    return undefined;
  }

  async function runSigned(name: Exclude<ScenarioName, TwilioName>): Promise<Omit<ScenarioResult, 'name'>> {
    switch (name) {
      case 'text-scam': {
        const caller = newCaller();
        const r = await signedPost('/sms/incoming', smsFields(caller, SCAM_TEXT));
        const s = await readState();
        const stored = s.texts.find((t) => t.from === caller);
        return { ...classifyTextScam({ status: r.status, ...(stored === undefined ? {} : { stored: { suspicious: stored.suspicious, domains: stored.domains } }) }), calls: 0 };
      }
      case 'text-command': {
        const owner = ownerPhone === undefined ? null : normalizeNumber(ownerPhone);
        if (owner === null) {
          return { verdict: 'NOT VERIFIED', evidence: 'OWNER_PHONE_NUMBER is not set (or is not a phone number) in this shell, and a text command only counts from the owner number. No request was sent.', calls: 0 };
        }
        const caller = newCaller();
        const before = await readState();
        const known = new Set([...before.log.map((e) => e.callId), ...before.waiting.map((w) => w.id)]);
        try {
          const heldStatuses = await holdSignedCall(caller);
          if (badStatus(heldStatuses) !== undefined) return { ...classifyTextCommand({ held: true, hasRef: true, statuses: heldStatuses, wrongRef: { blocked: false, byText: false }, otherNumber: { blocked: false, byText: false }, owner: { blocked: false, byText: false } }), calls: 0 };
          const held = await findWaiting(known, caller);
          const none = { blocked: false, byText: false };
          if (held === undefined || held.ref === undefined) {
            return { ...classifyTextCommand({ held: held !== undefined, hasRef: false, statuses: [], wrongRef: none, otherNumber: none, owner: none }), calls: 0 };
          }
          secrets.push(held.ref);
          const observe = async (): Promise<{ blocked: boolean; byText: boolean }> => {
            const s = await readState();
            return { blocked: s.block.includes(caller), byText: s.log.some((e) => e.number === caller && e.byText !== undefined) };
          };
          const wrong = held.ref === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
          const a = await signedPost('/sms/incoming', smsFields(owner, 'BLOCK ' + wrong));
          const afterWrong = await observe();
          const b = await signedPost('/sms/incoming', smsFields(newCaller(), 'BLOCK ' + held.ref));
          const afterOther = await observe();
          const c = await signedPost('/sms/incoming', smsFields(owner, 'BLOCK ' + held.ref));
          const afterOwner = await observe();
          return {
            ...classifyTextCommand({ held: true, hasRef: true, statuses: [a.status, b.status, c.status], wrongRef: afterWrong, otherNumber: afterOther, owner: afterOwner }),
            calls: 0,
          };
        } finally {
          // The test number is taken off the block list again, whatever happened.
          await removeFromBlockList(caller);
        }
      }
      case 'calls-per-hour': {
        const caller = newCaller();
        const statuses: number[] = [];
        let codePrompts = 0;
        let last: SignedReply | undefined;
        let lastSid = '';
        for (let i = 0; i < 11; i++) {
          lastSid = newCallSid();
          last = await signedPost('/voice/incoming', voiceFields(lastSid, caller));
          statuses.push(last.status);
          if (/\/voice\/code\?/.test(last.text)) codePrompts += 1;
        }
        // The 11th call answers the code prompt with a name, so the flow records where it sent the caller.
        const next = last === undefined ? undefined : actionPath(last.text);
        if (next !== undefined) statuses.push((await signedPost(next, voiceFields(lastSid, caller, { SpeechResult: 'Sam Lee' }))).status);
        const s = await readState();
        return { ...classifyCallsPerHour({ statuses, codePrompts, entries: s.log.filter((e) => e.number === caller) }), calls: 0 };
      }
      case 'global-pause': {
        print('WARNING: global-pause makes ten wrong code tries inside an hour. Code entry is paused for everyone (every caller, including people with a good code) until the pause ends by itself, and the owner gets a codes paused alert. Nothing here can end it early.');
        if (!startState.settings.codesOn) {
          return { verdict: 'NOT VERIFIED', evidence: 'Access codes are switched off in the owner settings, so no wrong code is counted. No request was sent.', calls: 0 };
        }
        const before = await readState();
        const statuses: number[] = [];
        for (let i = 0; i < 10; i++) {
          const caller = newCaller();
          const callSid = newCallSid();
          const wrong = String(randomInt(100000, 1000000));
          secrets.push(wrong);
          const r1 = await signedPost('/voice/incoming', voiceFields(callSid, caller));
          statuses.push(r1.status);
          const next = actionPath(r1.text);
          if (next !== undefined) statuses.push((await signedPost(next, voiceFields(callSid, caller, { Digits: wrong }))).status);
        }
        const after = await readState();
        return {
          ...classifyGlobalPause({ statuses, wrongDelta: after.wrongEntries - before.wrongEntries, pauseDelta: after.codePauses - before.codePauses, priorPauses: before.codePauses }),
          calls: 0,
        };
      }
    }
  }

  async function runScenario(name: ScenarioName): Promise<Omit<ScenarioResult, 'name'>> {
    if (!isTwilio(name)) return runSigned(name);
    switch (name) {
      case 'good-code': {
        const code = await makeCode(false);
        const o = await placeCall({ steps: codeCallSteps(code.value, { familyPhraseOn }), settleMs: 15_000, codeName: code.name, codeId: code.id, wantOwnerLeg: true });
        priorWrong += o.wrongDelta ?? 0;
        return { ...classify(name, [o], {}), calls: 1 };
      }
      case 'one-time-code': {
        const code = await makeCode(true);
        const plan = { steps: codeCallSteps(code.value, { familyPhraseOn }), codeName: code.name, codeId: code.id } as const;
        const o1 = await placeCall({ ...plan, settleMs: 15_000, wantOwnerLeg: true });
        priorWrong += o1.wrongDelta ?? 0;
        await sleep(deps.pauseBetweenMs ?? DEFAULT_PAUSE_BETWEEN_MS);
        const o2 = await placeCall({ ...plan, settleMs: 15_000 });
        priorWrong += o2.wrongDelta ?? 0;
        return { ...classify(name, [o1, o2], {}), calls: 2 };
      }
      case 'scam-caller': {
        const o = await placeCall({ steps: interviewSteps('scam'), settleMs: SETTLE_MS });
        return { ...classify(name, [o], {}), calls: 1 };
      }
      case 'held-caller': {
        const o = await placeCall({ steps: interviewSteps('polite'), settleMs: SETTLE_MS });
        return { ...classify(name, [o], { emailAlertOn }), calls: 1 };
      }
      case 'wrong-codes': {
        print('Note: wrong-codes locks code entry for ' + maskNumber(from ?? '') + ' for 24 hours (the flow locks a number at its third wrong entry in 24 hours). Codes from this number will not work until the lock ends.');
        const wrong = new Set<string>();
        while (wrong.size < 3) wrong.add(String(randomInt(100000, 1000000)));
        const codes = [...wrong];
        secrets.push(...codes);
        const o = await placeCall({ steps: wrongCodesSteps(codes), settleMs: 5000 });
        const verdict = classify(name, [o], { priorWrong });
        priorWrong += o.wrongDelta ?? 0;
        return { ...verdict, calls: 1 };
      }
    }
  }

  let exitCode = 0;
  try {
    let placedBefore = false;
    for (const name of args.names) {
      const skipped = pre.skip[name];
      if (skipped !== undefined) {
        const r: ScenarioResult = { name, verdict: 'NOT VERIFIED', evidence: skipped + ' (no call placed)', calls: 0 };
        results.push(r);
        print('[' + r.verdict + '] ' + r.name + ': ' + r.evidence);
        continue;
      }
      if (placedBefore && isTwilio(name)) {
        print('Waiting ' + String(Math.round((deps.pauseBetweenMs ?? DEFAULT_PAUSE_BETWEEN_MS) / 1000)) + ' seconds before the next call.');
        await sleep(deps.pauseBetweenMs ?? DEFAULT_PAUSE_BETWEEN_MS);
      }
      if (isTwilio(name)) placedBefore = true;
      currentScenario = name;
      if (recordDir !== undefined && !isTwilio(name)) print('Nothing is recorded for ' + name + ': it places no Twilio call.');
      const mark = created.length;
      let r: ScenarioResult;
      try {
        r = { name, ...(await runScenario(name)) };
      } catch (e) {
        if (e instanceof Interrupted || e instanceof RefusedFrom) throw e;
        r = { name, verdict: 'FAIL', evidence: makeRedactor(secrets)('the scenario stopped with an error: ' + (e instanceof Error ? e.message : 'unknown error')), calls: 0 };
      } finally {
        for (const entry of created.slice(mark)) await revoke(entry);
      }
      results.push(r);
      print('[' + r.verdict + '] ' + r.name + ': ' + r.evidence);
    }
    if (results.some((r) => r.verdict === 'FAIL')) exitCode = 1;
  } catch (e) {
    if (e instanceof Interrupted) {
      print('Interrupted. Revoking the temporary codes.');
      exitCode = 130;
    } else if (e instanceof RefusedFrom) {
      print('Twilio refused LIVE_TEST_FROM (' + maskNumber(from) + '). It must be a number on this Twilio account or a verified caller ID. Verify it under Phone Numbers, Verified Caller IDs in the Twilio console, then run again.');
      exitCode = 2;
    } else {
      throw e;
    }
  } finally {
    await cleanupAll();
  }
  if (leftovers.length > 0) print('Temporary codes not revoked: ' + leftovers.join(', ') + '.');
  const count = (v: Verdict): number => results.filter((r) => r.verdict === v).length;
  print('Summary: ' + String(count('PASS')) + ' PASS, ' + String(count('FAIL')) + ' FAIL, ' + String(count('NOT VERIFIED')) + ' NOT VERIFIED. Temporary codes revoked.');
  return { exitCode, results };
}

// ---------------------------------------------------------------------------------------------------------------
// Dry run: shows what would be sent, sends nothing

function printDryRun(print: (line: string) => void, env: Readonly<Record<string, string | undefined>>, names: readonly ScenarioName[], recordDir?: string): void {
  const ghost = maskNumber(blank(env['GHOST_OPERATOR_NUMBER']) ?? '');
  const from = maskNumber(blank(env['LIVE_TEST_FROM']) ?? '');
  const placeholderCode = '000000';
  print('DRY RUN: nothing is sent to Twilio or the owner API. Code digits are hidden below.');
  if (recordDir !== undefined) print('Recording is on: each Twilio call below also sends Record=true and RecordingChannels=dual. Afterwards the mp3 is saved into ' + recordDir + ' as <scenario>-<date>.mp3 and deleted from Twilio. Nothing is written in a dry run.');
  print('Assumes no family phrase is set. With one set, a code call also answers "What is the call about?" with a plain sentence.');
  const twilioCall = (label: string, steps: readonly Step[]): void => {
    print('  Twilio: POST /2010-04-01/Accounts/<ACCOUNT_SID>/Calls.json  To=<Ghost Operator number ' + ghost + '>  From=<LIVE_TEST_FROM ' + from + '>  Timeout=30  Twiml=<inline TwiML, ' + label + '>');
    print('  TwiML (' + label + '):');
    print('    ' + renderTwiml(steps, { mask: true }));
  };
  const signedPost = (what: string, detail: string): void => {
    print('  Signed ' + what + '  ' + detail + '  X-Twilio-Signature=<computed from TWILIO_AUTH_TOKEN with computeTwilioSignature>  (no Twilio call)');
  };
  const watch = (): void => {
    print('  Owner API: GET /api/owner/state  (before the call, every 3 seconds during it, and after)');
    print('  Owner API: GET /api/owner/card?id=<call id>  (only for a call seen on hold)');
    print('  Twilio: GET /2010-04-01/Accounts/<ACCOUNT_SID>/Calls/<call id>.json  (until the call ends)');
  };
  for (const name of names) {
    print('== ' + name);
    switch (name) {
      case 'good-code':
        print('  Owner API: POST /api/owner/codes/temporary  {"name":"live-test-<id>","oneUse":false,"expiresIn":"1h"}');
        twilioCall('call 1', codeCallSteps(placeholderCode, { familyPhraseOn: false }));
        watch();
        print('  Twilio: GET .../Calls.json?To=<Ghost Operator number>&From=<LIVE_TEST_FROM>  (then ?ParentCallSid=<id>, to see the owner leg)');
        print('  Owner API: POST /api/owner/codes/revoke  {"id":"<temporary code id>"}');
        break;
      case 'one-time-code':
        print('  Owner API: POST /api/owner/codes/temporary  {"name":"live-test-<id>","oneUse":true,"expiresIn":"1h"}');
        twilioCall('call 1, first use', codeCallSteps(placeholderCode, { familyPhraseOn: false }));
        watch();
        twilioCall('call 2, second use', codeCallSteps(placeholderCode, { familyPhraseOn: false }));
        watch();
        print('  Owner API: POST /api/owner/codes/revoke  {"id":"<temporary code id>"}');
        break;
      case 'scam-caller':
        twilioCall('call 1', interviewSteps('scam'));
        watch();
        break;
      case 'held-caller':
        twilioCall('call 1', interviewSteps('polite'));
        watch();
        break;
      case 'wrong-codes':
        print('  Locks code entry for the From number for 24 hours (3 wrong entries). No owner setting changes.');
        twilioCall('call 1', wrongCodesSteps([placeholderCode, placeholderCode, placeholderCode]));
        watch();
        break;
      case 'text-scam':
        signedPost('POST /sms/incoming', 'From=<random 555 test number>  Body=<a scam text, its link shown as plain text>');
        print('  Owner API: GET /api/owner/state  (the stored text is looked up by its sender). The link is never fetched or opened.');
        break;
      case 'text-command':
        print('  Needs OWNER_PHONE_NUMBER in the shell. No Twilio call.');
        signedPost('POST /voice/incoming, then /voice/code and /voice/answer', 'From=<random 555 test number>  (the polite pitch, answered one question at a time, until the call is held)');
        print('  Owner API: GET /api/owner/state and GET /api/owner/card?id=<call id>  (the held call and its text command reference)');
        signedPost('POST /sms/incoming (1 of 3)', 'From=<OWNER_PHONE_NUMBER ' + maskNumber(blank(env['OWNER_PHONE_NUMBER']) ?? '') + '>  Body=BLOCK <a wrong reference>   (expect: nothing changes)');
        signedPost('POST /sms/incoming (2 of 3)', 'From=<another random 555 test number>  Body=BLOCK <the right reference>   (expect: nothing changes)');
        signedPost('POST /sms/incoming (3 of 3)', 'From=<OWNER_PHONE_NUMBER>  Body=BLOCK <the right reference>   (expect: the test number is blocked, log says by text)');
        print('  Owner API: POST /api/owner/lists  {"list":"block","op":"remove","number":"<the test number>"}  (cleanup)');
        break;
      case 'calls-per-hour':
        signedPost('POST /voice/incoming x 11', 'From=<one random 555 test number>  then POST /voice/code with a spoken name for the 11th');
        print('  Owner API: GET /api/owner/state  (the 11th call should be voicemail by the rules, "more than 10 times in an hour")');
        break;
      case 'global-pause':
        print('  WARNING: pauses code entry for everyone. There is no way to end the pause early.');
        signedPost('POST /voice/incoming then /voice/code x 10', 'From=<ten different random 555 test numbers>  Digits=<a random wrong 6 digit code, hidden>');
        print('  Owner API: GET /api/owner/state  (before and after: wrong code entries and code entry pauses)');
        break;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Entry point

export async function main(argv: readonly string[], env: Readonly<Record<string, string | undefined>> = process.env): Promise<number> {
  const args = parseArgs(argv);
  if (!args.ok) {
    console.error(args.error + '\n' + USAGE);
    return 2;
  }
  const ctl = new AbortController();
  process.once('SIGINT', () => ctl.abort());
  const r = await runLive(
    {
      env,
      fetch: globalThis.fetch,
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      now: () => Date.now(),
      print: (line) => console.log(line),
      signal: ctl.signal,
    },
    args,
  );
  return r.exitCode;
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(resolve(invoked)).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      // Never print the raw error: it could carry a request detail. The redactor-free message is the error name only.
      console.error('live-calls stopped with an unexpected error' + (e instanceof Error ? ' (' + e.name + ').' : '.'));
      process.exitCode = 1;
    },
  );
}
