// Live call test script (Requirement 40). Run by the owner from the Render Shell of the live service:
//
//   npm run live-calls -- <scenario|all> [--dry-run]
//
// It places real calls into the live Ghost Operator number through the Twilio REST Calls API (plain fetch), plays a
// scripted caller with inline TwiML, then reads what the server recorded through the owner API and what Twilio
// recorded for the call. It prints one line per scenario: PASS, FAIL or NOT VERIFIED, with the evidence.
//
// Rules this file keeps:
//   - Secrets (account SID, auth token, owner key), code values and phone numbers are never printed. Every printed line
//     goes through one redactor. Phone numbers show their last 4 digits only. Nothing is written to a file.
//   - The only owner setting it changes is the temporary codes it makes and revokes (and it revokes them even on failure).
//   - What it cannot see is NOT VERIFIED, never PASS.
//   - All sample numbers are 555 test numbers.
import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeNumber } from '../src/owner/lists.js';
import { NAME_OR_CODE_PROMPT, PURPOSE_PROMPT, RECORDING_NOTICE } from '../src/telephony/flow.js';
import { estimatePromptSeconds } from '../src/telephony/bot-live.js';
import { escapeXml } from '../src/telephony/twiml.js';

// ---------------------------------------------------------------------------------------------------------------
// Scenarios and arguments

export const ALL_ORDER = ['good-code', 'one-time-code', 'scam-caller', 'held-caller', 'wrong-codes'] as const;
export type ScenarioName = (typeof ALL_ORDER)[number];

export type ParsedArgs =
  | { readonly ok: true; readonly names: ScenarioName[]; readonly dryRun: boolean }
  | { readonly ok: false; readonly error: string };

export const USAGE = [
  'Usage: npm run live-calls -- <scenario|all> [--dry-run]',
  'Scenarios: ' + ALL_ORDER.join(', ') + '. "all" runs them in that order (wrong-codes last).',
  '--dry-run prints the TwiML and the API calls and calls neither Twilio nor the owner API.',
].join('\n');

function isScenario(value: string): value is ScenarioName {
  return (ALL_ORDER as readonly string[]).includes(value);
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const dryRun = argv.includes('--dry-run');
  const words = argv.filter((a) => a !== '--dry-run');
  const unknownFlag = words.find((a) => a.startsWith('-'));
  if (unknownFlag !== undefined) return { ok: false, error: 'Unknown option ' + unknownFlag + '.' };
  if (words.length === 0) return { ok: false, error: 'Name a scenario or "all".' };
  const picked = new Set<ScenarioName>();
  for (const w of words) {
    if (w === 'all') ALL_ORDER.forEach((n) => picked.add(n));
    else if (isScenario(w)) picked.add(w);
    else return { ok: false, error: 'Unknown scenario "' + w.slice(0, 40) + '".' };
  }
  // wrong-codes locks the From number for 24 hours, so it always runs last.
  return { ok: true, names: ALL_ORDER.filter((n) => picked.has(n)), dryRun };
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
}
export interface CodeView {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly used: boolean;
}
export interface StateView {
  readonly log: readonly LogView[];
  readonly waiting: readonly { readonly id: string }[];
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
      };
    }),
    waiting: arr(j['waiting']).flatMap((raw) => {
      const id = str(obj(raw)['id']);
      return id === undefined ? [] : [{ id }];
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
  const skipAll = (why: string): void => ALL_ORDER.forEach((n) => (skip[n] ??= why));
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

export function classify(name: ScenarioName, obs: readonly CallObservation[], extra: ClassifyExtra): Classification {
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
const TWILIO_HOST = 'https://api.twilio.com';
const POLL_MS = 3000;
const SETTLE_MS = 60_000;
const DEFAULT_PAUSE_BETWEEN_MS = 20_000;
const TERMINAL: ReadonlySet<string> = new Set(['completed', 'busy', 'failed', 'no-answer', 'canceled']);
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

export async function runLive(deps: Deps, args: { readonly names: readonly ScenarioName[]; readonly dryRun: boolean }): Promise<RunResult> {
  const env = deps.env;
  const secrets: string[] = [blank(env['TWILIO_ACCOUNT_SID']), blank(env['TWILIO_AUTH_TOKEN']), blank(env['OWNER_KEY'])].filter((s): s is string => s !== undefined);
  const print = (line: string): void => deps.print(makeRedactor(secrets)(line));
  const results: ScenarioResult[] = [];

  if (args.dryRun) {
    printDryRun(print, env, args.names);
    return { exitCode: 0, results };
  }

  // --- configuration ---
  const missing = REQUIRED_ENV.filter((k) => blank(env[k]) === undefined);
  if (missing.length > 0) {
    print('Missing environment variables: ' + missing.join(', ') + '. Set them (LIVE_TEST_FROM is yours to choose) and run again.');
    return { exitCode: 2, results };
  }
  const sid = blank(env['TWILIO_ACCOUNT_SID']) ?? '';
  const token = blank(env['TWILIO_AUTH_TOKEN']) ?? '';
  const ownerKey = blank(env['OWNER_KEY']) ?? '';
  const ghost = normalizeNumber(blank(env['GHOST_OPERATOR_NUMBER']) ?? '');
  const from = normalizeNumber(blank(env['LIVE_TEST_FROM']) ?? '');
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
  async function twilio(method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<Json> {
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
      const made = await twilio('POST', callsPath, { To: ghost ?? '', From: from ?? '', Twiml: twiml, Timeout: '30' });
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
  pre = preflight({ from, ownerNumber: ownerPhone, state: startState });
  pre.warnings.forEach((w) => print('WARNING: ' + w));
  const familyPhraseOn = startState.settings.familyPhraseOn && startState.familyPhraseSet;
  const emailAlertOn = startState.channels.email;
  let priorWrong = 0;

  async function runScenario(name: ScenarioName): Promise<Omit<ScenarioResult, 'name'>> {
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
      if (placedBefore) {
        print('Waiting ' + String(Math.round((deps.pauseBetweenMs ?? DEFAULT_PAUSE_BETWEEN_MS) / 1000)) + ' seconds before the next call.');
        await sleep(deps.pauseBetweenMs ?? DEFAULT_PAUSE_BETWEEN_MS);
      }
      placedBefore = true;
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

function printDryRun(print: (line: string) => void, env: Readonly<Record<string, string | undefined>>, names: readonly ScenarioName[]): void {
  const ghost = maskNumber(blank(env['GHOST_OPERATOR_NUMBER']) ?? '');
  const from = maskNumber(blank(env['LIVE_TEST_FROM']) ?? '');
  const placeholderCode = '000000';
  print('DRY RUN: nothing is sent to Twilio or the owner API. Code digits are hidden below.');
  print('Assumes no family phrase is set. With one set, a code call also answers "What is the call about?" with a plain sentence.');
  const twilioCall = (label: string, steps: readonly Step[]): void => {
    print('  Twilio: POST /2010-04-01/Accounts/<ACCOUNT_SID>/Calls.json  To=<Ghost Operator number ' + ghost + '>  From=<LIVE_TEST_FROM ' + from + '>  Timeout=30  Twiml=<inline TwiML, ' + label + '>');
    print('  TwiML (' + label + '):');
    print('    ' + renderTwiml(steps, { mask: true }));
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
