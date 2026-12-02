// Eval runner for the rules-only decision engine.
//
// Loads the scripted callers in evals/callers, replays each one through the
// real engine pipeline (question bank picker, pressure detector, evasive
// detector, then the rules-only decide), and reports:
//   - real callers blocked (false blocks)
//   - scams that would ring the owner or connect (missed scams)
//   - counts per action
//   - p50 decision latency in ms
//
// The caller files only carry the raw signals and the spoken answers. The
// pressure and evasive signals are produced by the engine's own detectors, so
// the eval measures the engine rather than hand authored outcomes.
//
// Hold_for_owner counts as not blocked for real callers, and as missed for a
// scam only if the scam had no pressure signal and no block signal.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { printEmails } from './email.js';
import {
  decide,
  defaultRules,
  defaultBank,
  detectEvasive,
  detectPressure,
  pickNextQuestion,
  MAX_QUESTIONS,
} from '../src/engine/index.js';
import { isSilentInterview, spoofSignals } from '../src/engine/spoof.js';
import { scanUtterance } from '../src/engine/guard.js';
import { createFamilyPhrase, runFamilyPhrase, type FamilyPhraseRecord } from '../src/engine/family-phrase.js';
import type { CarrierTags, NanpaTable, SpoofWatchList } from '../src/engine/spoof.js';
import { loadCarrierTags, loadNanpaTable, loadSpoofWatchList } from '../src/lookup/spoof-config.js';
import { runBotCheck } from '../src/engine/bot.js';
import type { BotAnswer, ChallengeAnswer, RelayExemptList } from '../src/engine/bot.js';
import { loadRelayExempt } from '../src/lookup/bot-config.js';
import { buildSignal } from '../src/network/signal.js';
import type { Signal } from '../src/network/signal.js';
import { scoreNumber } from '../src/network/score.js';
import type {
  AccessCodeGiven,
  Action,
  FtcComplaints,
  LineType,
  ListMatch,
  NetworkFlag,
  Signals,
  Slot,
  SlotAnswer,
  StirVerstat,
  WatchListMatch,
} from '../src/engine/types.js';

const CALLERS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'callers');
// Held-out callers, written before the soft-scam rule work and never edited. Reported separately.
const HOLDOUT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'holdout');
// Second held-out set (2026-11-30): real callers who confirm details on a forwarded call (caller ID not available).
const HOLDOUT2_DIR = join(dirname(fileURLToPath(import.meta.url)), 'holdout-2');

// Third held-out set (2026-12-01): secrecy and fake-emergency callers, written before the rule (Requirement 24).
const HOLDOUT3_DIR = join(dirname(fileURLToPath(import.meta.url)), 'holdout-3');

// Fourth held-out set (2026-12-01): callers with a valid access code, written before the family phrase (Requirement 27).
const HOLDOUT4_DIR = join(dirname(fileURLToPath(import.meta.url)), 'holdout-4');

const SLOTS: readonly Slot[] = ['name', 'target', 'reason', 'source', 'callback'];

// Static signals carried by a caller file. The runner derives the rest
// (stated.pressure and evasive) from the spoken answers with the engine.
interface CallerSignals {
  readonly stir: StirVerstat;
  readonly lineType?: LineType;
  readonly carrier?: string;
  readonly callerName?: string;
  readonly issuedIn?: string;
  readonly ftc?: FtcComplaints;
  readonly watchList?: WatchListMatch;
  readonly listMatch?: ListMatch;
  readonly accessCode?: AccessCodeGiven;
}

export interface CallerFile {
  readonly id: string;
  readonly kind: 'real' | 'scam';
  readonly label: string;
  readonly from: string;
  readonly signals: CallerSignals;
  readonly answers: Readonly<Record<string, readonly string[]>>;
  readonly expected: Action;
  // Used only in the with-simulated-network run, when the label differs.
  readonly expectedWithNetwork?: Action;
  // Used only in the with-spoof-signals run (task 15), when the label differs.
  readonly expectedWithSpoof?: Action;
  // Used only in the with-voice-bot-check run (task 15b), when the label differs.
  readonly expectedWithBot?: Action;
  // What the caller does when asked the short question (task 15b).
  readonly challengeResponse?: ChallengeAnswer;
  // SIMULATED crowd data: how many installs saw these exact answers.
  readonly crowd?: { readonly identicalScriptInstalls: number; readonly simulated: true };
  // Timing and relay fields for the voice bot check (task 15b). The rules-only
  // engine ignores them today; they are carried so 15b can use the same files.
  readonly answerGapsSeconds?: readonly number[];
  readonly announcesRelay?: boolean;
  // holdout-4 only (Requirement 27): what the caller says when asked the family question, one string per try.
  readonly phrase?: { readonly group: string; readonly says: readonly string[] };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NETWORK_FILE = join(dirname(fileURLToPath(import.meta.url)), 'network', 'simulated-network.json');

export interface SimulatedReport {
  readonly installs: number;
  readonly ageDays: number;
  readonly category: string;
  // Extra reports from the first install about the same number (dedupe test).
  readonly duplicateFromFirstInstall?: number;
}

export interface SimulatedNetwork {
  readonly label: 'simulated';
  readonly now: string;
  readonly reports: Readonly<Record<string, SimulatedReport>>;
  readonly expectedWithNetwork: Readonly<Record<string, Action>>;
}

// Fixture data for the spoof run. The owner number is a fictional fixture whose
// area code and exchange (425-555) only the neighbor caller shares. The NANPA
// table is the small FIXTURE file, not real NANPA data.
export const EVAL_OWNER_NUMBER = '+14255550100';

export interface BotContext {
  readonly exempt: RelayExemptList;
}

export function loadBotContext(): BotContext {
  const exempt = loadRelayExempt();
  if (!exempt.ok) throw new Error(exempt.error);
  return { exempt: exempt.value };
}

// The eval's bot input: one answer per asked slot, with the gap from the caller file.
export function botAnswersFor(caller: CallerFile): BotAnswer[] {
  return SLOTS.map((slot, i) => ({
    slot,
    text: (caller.answers[slot] ?? [''])[0] ?? '',
    gapSeconds: caller.answerGapsSeconds?.[i],
  }));
}

export interface SpoofContext {
  readonly watch: SpoofWatchList;
  readonly nanpa: NanpaTable;
  readonly carrierTags: CarrierTags;
  readonly ownerNumber: string;
}

export function loadSpoofContext(): SpoofContext {
  const watch = loadSpoofWatchList();
  const nanpa = loadNanpaTable();
  const carrierTags = loadCarrierTags();
  if (!watch.ok) throw new Error(watch.error);
  if (!nanpa.ok) throw new Error(nanpa.error);
  if (!carrierTags.ok) throw new Error(carrierTags.error);
  return { watch: watch.value, nanpa: nanpa.value, carrierTags: carrierTags.value, ownerNumber: EVAL_OWNER_NUMBER };
}

export function loadSimulatedNetwork(file: string = NETWORK_FILE): SimulatedNetwork {
  return JSON.parse(readFileSync(file, 'utf8')) as SimulatedNetwork;
}

// Turn the seeded reports for one caller into an engine NetworkFlag by running
// them through the real signal builder and the real scoreNumber. The flag is
// never derived from FTC counts or watch lists.
function networkFlagFor(caller: CallerFile, sim: SimulatedNetwork): NetworkFlag | undefined {
  const seed = sim.reports[caller.id];
  if (seed === undefined) return undefined;
  const now = Date.parse(sim.now);
  const signals: Signal[] = [];
  const total = seed.installs + (seed.duplicateFromFirstInstall ?? 0);
  for (let i = 0; i < total; i++) {
    const installId = 'sim-install-' + (i < seed.installs ? i : 0);
    signals.push(
      buildSignal(
        {
          number: caller.from,
          category: seed.category,
          decision: 'voicemail',
          callerIdRating: caller.signals.stir,
          issuedAreaCode: caller.from.slice(2, 5),
          hourBucket: 12,
          installId,
          timestamp: now - seed.ageDays * DAY_MS - i,
          nonce: 'sim-' + caller.id + '-' + i,
        },
        'simulated-key',
      ).signal,
    );
  }
  const r = scoreNumber({ signals, installRegistrations: {}, now });
  return { flagged: r.flagged, installs: r.installs, categories: r.categories, simulated: true };
}

// Load every .json caller file in the directory, sorted for stable order.
export function loadCallers(dir: string = CALLERS_DIR): CallerFile[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const callers: CallerFile[] = [];
  for (const f of files) {
    const raw = readFileSync(join(dir, f), 'utf8');
    callers.push(JSON.parse(raw) as CallerFile);
  }
  return callers;
}

// Replay the screening interview with the real question bank picker. A vague
// answer triggers up to two follow ups from the bank. The caller's spoken
// answers feed the slot, and the final state drives the evasive detector.
function simulateInterview(
  answers: Readonly<Record<string, readonly string[]>>,
): { evasive: boolean; reasonText: string; allText: string } {
  const state: Partial<Record<Slot, SlotAnswer>> = {};
  let total = 0;
  const allParts: string[] = [];

  for (const slot of SLOTS) {
    const arr = answers[slot] ?? [];
    for (const a of arr) allParts.push(a);
  }
  const allText = allParts.join(' ');

  while (total < MAX_QUESTIONS) {
    const next = pickNextQuestion(state, defaultBank, total, 0);
    if (next === null) break;
    const slot = next.slot;
    const prev = state[slot];
    const arr = answers[slot] ?? [''];
    const safeLen = Math.max(1, arr.length);
    const index =
      prev === undefined || !prev.asked ? 0 : Math.min(prev.followupsAsked + 1, safeLen - 1);
    const text = arr[index] ?? '';
    state[slot] = {
      text,
      followupsAsked: prev === undefined || !prev.asked ? 0 : prev.followupsAsked + 1,
      asked: true,
    };
    total += 1;
  }

  const evasive = detectEvasive(state);
  const reasonText = (answers['reason'] ?? [''])[0] ?? '';
  return { evasive, reasonText, allText };
}

// Build the full engine Signals for a caller: static signals from the file
// plus stated.pressure and evasive derived from the spoken answers.
export function buildSignals(caller: CallerFile, network?: NetworkFlag, spoofCtx?: SpoofContext, botCtx?: BotContext): Signals {
  const { evasive, reasonText, allText } = simulateInterview(caller.answers);
  const pressure = detectPressure(allText);
  const stated = { text: reasonText, pressure };
  const spoof =
    spoofCtx === undefined
      ? undefined
      : spoofSignals({
          from: caller.from,
          stir: caller.signals.stir,
          lineType: caller.signals.lineType,
          carrier: caller.signals.carrier,
          ownerNumber: spoofCtx.ownerNumber,
          watch: spoofCtx.watch,
          nanpa: spoofCtx.nanpa,
          carrierTags: spoofCtx.carrierTags,
          silent: isSilentInterview(
            Object.fromEntries(SLOTS.map((s) => [s, (caller.answers[s] ?? [''])[0] ?? ''])),
          ),
        });
  const bot =
    botCtx === undefined
      ? undefined
      : runBotCheck({
          callId: 'eval-' + caller.id,
          from: caller.from,
          answers: botAnswersFor(caller),
          repeatedScriptInstalls: caller.crowd?.identicalScriptInstalls,
          exempt: botCtx.exempt,
          challengeAnswer: caller.challengeResponse,
        }).result;
  return {
    from: caller.from,
    stir: caller.signals.stir,
    lineType: caller.signals.lineType,
    carrier: caller.signals.carrier,
    callerName: caller.signals.callerName,
    issuedIn: caller.signals.issuedIn,
    ftc: caller.signals.ftc,
    watchList: caller.signals.watchList,
    listMatch: caller.signals.listMatch,
    accessCode: caller.signals.accessCode,
    stated,
    evasive,
    network,
    spoof,
    bot,
  };
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid] ?? 0;
  return ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
}

const ACTION_ORDER: readonly Action[] = [
  'connect',
  'hold_for_owner',
  'voicemail',
  'callback',
  'block',
];

export interface EvalResult {
  readonly total: number;
  readonly real: number;
  readonly scam: number;
  readonly counts: Readonly<Record<Action, number>>;
  readonly falseBlocks: number;
  readonly falseBlockIds: readonly string[];
  readonly missedScams: number;
  readonly missedScamIds: readonly string[];
  readonly scamsCaught: number;
  readonly realVoicemail: number;
  readonly realVoicemailIds: readonly string[];
  // The voice bot check (task 15b) does not exist yet, so nobody is challenged.
  readonly realChallenged: number;
  readonly realChallengedIds: readonly string[];
  // True when the voice bot check ran in this run.
  readonly botCheckRan: boolean;
  readonly networkFlaggedIds: readonly string[];
  readonly expectedMatches: number;
  readonly mismatchIds: readonly string[];
  readonly p50Ms: number;
}

function hasBlockSignal(signals: Signals): boolean {
  if (signals.listMatch === 'block') return true;
  if (signals.stir === 'failed' && signals.ftc !== undefined && signals.ftc.count >= 3) return true;
  return false;
}

// Run the rules-only engine over every caller and collect the metrics.
export function evaluate(
  dir: string = CALLERS_DIR,
  sim?: SimulatedNetwork,
  options: { readonly spoof?: SpoofContext; readonly bot?: BotContext; readonly timed?: boolean } = {},
): EvalResult {
  const callers = loadCallers(dir);
  const realVoicemailIds: string[] = [];
  const networkFlaggedIds: string[] = [];
  const realChallengedIds: string[] = [];
  const counts: Record<Action, number> = {
    connect: 0,
    voicemail: 0,
    callback: 0,
    block: 0,
    hold_for_owner: 0,
  };
  let falseBlocks = 0;
  let missedScams = 0;
  let expectedMatches = 0;
  const falseBlockIds: string[] = [];
  const missedScamIds: string[] = [];
  const mismatchIds: string[] = [];
  const timings: number[] = [];
  const BATCH = 10000;
  const BATCHES = 10;
  // A sink keeps the decide() result alive so the JIT cannot elide the timed
  // work and report an artificially low latency.
  let sink = 0;

  for (const caller of callers) {
    const network = sim === undefined ? undefined : networkFlagFor(caller, sim);
    if (network?.flagged === true) networkFlaggedIds.push(caller.id);
    const signals = buildSignals(caller, network, options.spoof, options.bot);
    if (caller.kind === 'real' && signals.bot !== undefined && !signals.bot.exempt && signals.bot.challenge !== 'not_needed') {
      realChallengedIds.push(caller.id);
    }
    // Time decide() in batches. A single call is too fast for one
    // performance.now() sample to be stable, so each batch is averaged into one
    // per-call latency sample; the median of those samples is the p50.
    decide(signals, defaultRules);
    for (let b = 0; b < (options.timed === false ? 0 : BATCHES); b++) {
      const t0 = performance.now();
      for (let i = 0; i < BATCH; i++) sink += decide(signals, defaultRules).reasons.length;
      const t1 = performance.now();
      timings.push((t1 - t0) / BATCH);
    }
    const action = decide(signals, defaultRules).action;
    counts[action] += 1;

    const expected =
      options.bot !== undefined
        ? (caller.expectedWithBot ?? caller.expected)
        : options.spoof !== undefined
        ? (caller.expectedWithSpoof ?? caller.expected)
        : sim === undefined
          ? caller.expected
          : (caller.expectedWithNetwork ?? sim.expectedWithNetwork[caller.id] ?? caller.expected);
    if (action === expected) {
      expectedMatches += 1;
    } else {
      mismatchIds.push(caller.id);
    }

    if (caller.kind === 'real' && action === 'voicemail') {
      realVoicemailIds.push(caller.id);
    }
    if (caller.kind === 'real' && action === 'block') {
      falseBlocks += 1;
      falseBlockIds.push(caller.id);
    }
    if (caller.kind === 'scam') {
      if (action === 'connect') {
        missedScams += 1;
        missedScamIds.push(caller.id);
      } else if (action === 'hold_for_owner') {
        const hasPressure = (signals.stated?.pressure ?? []).length > 0;
        if (!hasPressure && !hasBlockSignal(signals)) {
          missedScams += 1;
          missedScamIds.push(caller.id);
        }
      }
    }
  }

  // Keep the timed decide() work alive so the JIT cannot elide it; sink only
  // grows, so this branch is never taken.
  if (sink < 0) {
    throw new Error('unreachable');
  }

  return {
    total: callers.length,
    real: callers.filter((c) => c.kind === 'real').length,
    scam: callers.filter((c) => c.kind === 'scam').length,
    counts,
    falseBlocks,
    falseBlockIds,
    missedScams,
    missedScamIds,
    scamsCaught: callers.filter((c) => c.kind === 'scam').length - missedScams,
    realVoicemail: realVoicemailIds.length,
    realVoicemailIds,
    realChallenged: realChallengedIds.length,
    realChallengedIds,
    botCheckRan: options.bot !== undefined,
    networkFlaggedIds,
    expectedMatches,
    mismatchIds,
    p50Ms: median(timings),
  };
}

// --- Family phrase measurement (Requirement 27) ---
// Every caller in holdout-4 gave a valid access code. Each is run with the phrase off (the engine as it was
// before this feature) and on. The phrase and its answer are FICTIONAL and exist only in this eval.

export const EVAL_PHRASE_QUESTION = 'What was the name of our first dog? (simulated)';
export const EVAL_PHRASE_ANSWER = 'biscuit';
const EVAL_NOW = Date.parse('2026-12-01T12:00:00Z');

export interface FamilyPhraseEval {
  readonly phraseOn: boolean;
  readonly real: number;
  readonly scam: number;
  // Real family callers who were asked the question, and the pressure phrases that made it necessary.
  readonly realAsked: readonly { readonly id: string; readonly why: string }[];
  readonly realBlocked: readonly string[];
  readonly realVoicemailKnew: readonly string[];
  readonly realVoicemailForgot: readonly string[];
  readonly scamsStopped: number;
  readonly scamsMissedIds: readonly string[];
  readonly actions: Readonly<Record<string, Action>>;
}

export function evaluateFamilyPhrase(phraseOn: boolean, dir: string = HOLDOUT4_DIR): FamilyPhraseEval {
  const record: FamilyPhraseRecord | undefined = phraseOn
    ? createFamilyPhrase({ question: EVAL_PHRASE_QUESTION, answer: EVAL_PHRASE_ANSWER, setAt: EVAL_NOW })
    : undefined;
  const callers = loadCallers(dir);
  const realAsked: { id: string; why: string }[] = [];
  const realBlocked: string[] = [];
  const knew: string[] = [];
  const forgot: string[] = [];
  const missed: string[] = [];
  const actions: Record<string, Action> = {};
  let stopped = 0;
  for (const caller of callers) {
    let signals = buildSignals(caller);
    const words = SLOTS.flatMap((s) => [...(caller.answers[s] ?? [])]).join(' ');
    const run = runFamilyPhrase({
      record,
      accessCodeValid: caller.signals.accessCode?.valid === true,
      codeId: caller.signals.accessCode?.id ?? 'eval-code',
      words,
      says: caller.phrase?.says ?? [],
      failureTimes: [],
      now: EVAL_NOW,
    });
    if (run.outcome !== 'none') signals = { ...signals, familyPhrase: { outcome: run.outcome } };
    const action = decide(signals, defaultRules).action;
    actions[caller.id] = action;
    if (caller.kind === 'real') {
      if (run.asked) realAsked.push({ id: caller.id, why: run.pressure.join('; ') });
      if (action === 'block') realBlocked.push(caller.id);
      if (action === 'voicemail') (caller.phrase?.group === 'forgets' ? forgot : knew).push(caller.id);
    } else if (action === 'connect') missed.push(caller.id);
    else stopped += 1;
  }
  return {
    phraseOn,
    real: callers.filter((c) => c.kind === 'real').length,
    scam: callers.filter((c) => c.kind === 'scam').length,
    realAsked,
    realBlocked,
    realVoicemailKnew: knew,
    realVoicemailForgot: forgot,
    scamsStopped: stopped,
    scamsMissedIds: missed,
    actions,
  };
}

function printFamilyPhrase(): void {
  console.log('Callers: every one gave a valid access code (SIMULATED; the phrase is fictional)');
  for (const on of [false, true]) {
    const r = evaluateFamilyPhrase(on);
    console.log(on ? 'With the family phrase set:' : 'Without a family phrase (today):');
    console.log('  Real family callers asked the phrase: ' + r.realAsked.length + ' of ' + r.real + (r.realAsked.length > 0 ? ' -> ' + r.realAsked.map((a) => a.id + ' (' + a.why + ')').join(', ') : ''));
    console.log('  Real family callers blocked: ' + r.realBlocked.length + ids(r.realBlocked));
    console.log('  Real family callers sent to voicemail who knew the phrase (target 0): ' + r.realVoicemailKnew.length + ids(r.realVoicemailKnew));
    console.log('  Real family callers sent to voicemail who forgot the phrase (by design): ' + r.realVoicemailForgot.length + ids(r.realVoicemailForgot));
    console.log('  Scams with a leaked code stopped: ' + r.scamsStopped + ' of ' + r.scam);
    console.log('  Scams with a leaked code missed: ' + r.scamsMissedIds.length + ids(r.scamsMissedIds));
  }
}

// --- Live call guard measurement (Requirement 22.14) ---
// The guard has no decision of its own. This replays what a caller says AFTER the owner accepted the
// call through the same scanner the live path uses, and counts who would be warned. A real caller who
// is warned is reported here, not hidden.

const GUARD_DIR = join(dirname(fileURLToPath(import.meta.url)), 'guard');

export interface GuardScript {
  readonly id: string;
  readonly title: string;
  readonly lines: readonly string[];
}

export interface GuardSetResult {
  readonly total: number;
  readonly warned: number;
  readonly warnedIds: readonly string[];
}

export interface GuardEval {
  // Real callers from every screening set, replayed as connected-call transcripts.
  readonly replayedReal: GuardSetResult;
  // The new, honest real connected-call scripts (money, cards or codes for honest reasons).
  readonly newReal: GuardSetResult;
  // Scam mid-call asks.
  readonly scams: GuardSetResult;
}

export function loadGuardScripts(file: string): GuardScript[] {
  const parsed = JSON.parse(readFileSync(join(GUARD_DIR, file), 'utf8')) as { scripts: GuardScript[] };
  return parsed.scripts;
}

function warnedIn(scripts: readonly GuardScript[]): GuardSetResult {
  const warnedIds = scripts.filter((s) => s.lines.some((l) => scanUtterance(l) !== null)).map((s) => s.id);
  return { total: scripts.length, warned: warnedIds.length, warnedIds };
}

export function replayedRealScripts(): GuardScript[] {
  const dirs = [CALLERS_DIR, HOLDOUT_DIR, HOLDOUT2_DIR, HOLDOUT3_DIR];
  const out: GuardScript[] = [];
  for (const d of dirs) {
    for (const c of loadCallers(d)) {
      if (c.kind !== 'real') continue;
      out.push({ id: c.id, title: c.label, lines: SLOTS.flatMap((s) => [...(c.answers[s] ?? [])]) });
    }
  }
  return out;
}

export function evaluateGuard(): GuardEval {
  return {
    replayedReal: warnedIn(replayedRealScripts()),
    newReal: warnedIn(loadGuardScripts('real-connected.json')),
    scams: warnedIn(loadGuardScripts('scam-connected.json')),
  };
}

// The frozen guard holdout (evals/guard-holdout, written 2026-12-02 before the guard narrowing).
export interface GuardHoldoutEval {
  readonly real: GuardSetResult;
  readonly scams: GuardSetResult;
}

export function loadGuardHoldout(file: 'real.json' | 'scam.json'): GuardScript[] {
  const parsed = JSON.parse(readFileSync(join(GUARD_DIR + '-holdout', file), 'utf8')) as { scripts: GuardScript[] };
  return parsed.scripts;
}

export function evaluateGuardHoldout(): GuardHoldoutEval {
  return { real: warnedIn(loadGuardHoldout('real.json')), scams: warnedIn(loadGuardHoldout('scam.json')) };
}

function printGuardHoldout(): void {
  const h = evaluateGuardHoldout();
  const list = (r: GuardSetResult): string => (r.warnedIds.length > 0 ? ' -> ' + r.warnedIds.join(', ') : '');
  console.log('Guard holdout (SIMULATED, frozen before the change): honest money-talk calls warned: ' + h.real.warned + ' of ' + h.real.total + list(h.real));
  const missed = loadGuardHoldout('scam.json').filter((s) => !h.scams.warnedIds.includes(s.id)).map((s) => s.id);
  console.log('Guard holdout: scam money asks caught: ' + h.scams.warned + ' of ' + h.scams.total);
  console.log('Guard holdout: scam money asks missed: ' + missed.length + (missed.length > 0 ? ' -> ' + missed.join(', ') : ''));
}

function printGuard(): void {
  const g = evaluateGuard();
  const list = (r: GuardSetResult): string => (r.warnedIds.length > 0 ? ' -> ' + r.warnedIds.join(', ') : '');
  console.log('Real callers warned, existing real-caller scripts replayed as connected calls: ' + g.replayedReal.warned + ' of ' + g.replayedReal.total + list(g.replayedReal));
  console.log('Real callers warned, new honest connected-call scripts: ' + g.newReal.warned + ' of ' + g.newReal.total + list(g.newReal));
  const real = g.replayedReal.warned + g.newReal.warned;
  console.log('Real callers warned in total (target 0): ' + real + ' of ' + (g.replayedReal.total + g.newReal.total));
  console.log('Scam mid-call asks caught: ' + g.scams.warned + ' of ' + g.scams.total);
  const missed = g.scams.total - g.scams.warned;
  console.log('Scam mid-call asks missed: ' + missed + (missed > 0 ? ' -> ' + loadGuardScripts('scam-connected.json').filter((s) => !g.scams.warnedIds.includes(s.id)).map((s) => s.id).join(', ') : ''));
}

function ids(list: readonly string[]): string {
  return list.length > 0 ? ' -> ' + list.join(', ') : '';
}

function printReport(title: string, r: EvalResult): void {
  console.log(title);
  console.log('Callers: ' + r.total + ' (' + r.real + ' real, ' + r.scam + ' scam)');
  console.log('Counts per action:');
  for (const a of ACTION_ORDER) {
    console.log('  ' + a + ': ' + r.counts[a]);
  }
  console.log('Real callers blocked: ' + r.falseBlocks + ids(r.falseBlockIds));
  console.log('Real callers sent to voicemail: ' + r.realVoicemail + ids(r.realVoicemailIds));
  console.log(
    'Real callers challenged: ' + r.realChallenged + (r.realChallengedIds.length > 0 ? ' -> ' + r.realChallengedIds.join(', ') : r.botCheckRan ? '' : ' (no bot check in this run)'),
  );
  console.log('Scams caught: ' + r.scamsCaught + ' of ' + r.scam);
  console.log('Scams missed (would ring the owner or connect): ' + r.missedScams + ids(r.missedScamIds));
  if (r.networkFlaggedIds.length > 0) {
    console.log('Network flagged (simulated): ' + r.networkFlaggedIds.length + ids(r.networkFlaggedIds));
  }
  console.log(
    'Engine matches its labels: ' +
      r.expectedMatches +
      '/' +
      r.total +
      (r.mismatchIds.length > 0 ? ' MISMATCH ' + r.mismatchIds.join(', ') : ''),
  );
  console.log('p50 decision latency: ' + r.p50Ms.toFixed(5) + ' ms');
}

function runEval(): void {
  console.log('=== MAIN SET (evals/callers) ===');
  runSet(CALLERS_DIR, true);
  console.log('');
  console.log('=== HOLDOUT SET (evals/holdout, SIMULATED callers, frozen before the soft-scam rule work) ===');
  runSet(HOLDOUT_DIR, false);
  console.log('');
  console.log('=== HOLDOUT-2 SET (evals/holdout-2, SIMULATED callers, frozen before the soft-ask tightening) ===');
  runSet(HOLDOUT2_DIR, false);
  console.log('');
  console.log('=== HOLDOUT-3 SET (evals/holdout-3, SIMULATED callers, written before the secrecy and fake-emergency rule) ===');
  runSet(HOLDOUT3_DIR, false);
  console.log('');
  console.log('=== HOLDOUT-4 SET (evals/holdout-4, SIMULATED callers with a valid access code, written before the family phrase) ===');
  printFamilyPhrase();
  console.log('');
  console.log('=== LIVE CALL GUARD (evals/guard plus every real caller above, SIMULATED, replayed as connected-call transcripts) ===');
  printGuard();
  console.log('');
  console.log('=== GUARD HOLDOUT (evals/guard-holdout, SIMULATED, written and frozen before the 2026-12-02 narrowing) ===');
  printGuardHoldout();
  console.log('');
  console.log('=== EMAILS (evals/email, SIMULATED, written before the email flags were run) ===');
  printEmails();
}

function runSet(dir: string, withNetwork: boolean): void {
  printReport('Ghost Operator eval: rules-only baseline', evaluate(dir));
  console.log('');
  if (withNetwork) {
    printReport(
      'Ghost Operator eval: with simulated network (SIMULATED data, see evals/network/simulated-network.json)',
      evaluate(dir, loadSimulatedNetwork()),
    );
    console.log('');
    }
  printReport(
    'Ghost Operator eval: with spoof signals (rules plus spoof signals; FIXTURE watch list, NANPA table and carrier tags, see config/ and data/seed/)',
    evaluate(dir, undefined, { spoof: loadSpoofContext() }),
  );
  console.log('');
  printReport(
    'Ghost Operator eval: with voice bot check (rules plus bot score and challenge; relay list is a FIXTURE; crowd data for bot-script-repeat is SIMULATED)',
    evaluate(dir, undefined, { bot: loadBotContext() }),
  );
}
const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runEval();
}

