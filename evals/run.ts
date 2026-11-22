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
import {
  decide,
  defaultRules,
  defaultBank,
  detectEvasive,
  detectPressure,
  pickNextQuestion,
  MAX_QUESTIONS,
} from '../src/engine/index.js';
import type {
  AccessCodeGiven,
  Action,
  FtcComplaints,
  LineType,
  ListMatch,
  Signals,
  Slot,
  SlotAnswer,
  StirVerstat,
  WatchListMatch,
} from '../src/engine/types.js';

const CALLERS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'callers');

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
function buildSignals(caller: CallerFile): Signals {
  const { evasive, reasonText, allText } = simulateInterview(caller.answers);
  const pressure = detectPressure(allText);
  const stated = { text: reasonText, pressure };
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
export function evaluate(dir: string = CALLERS_DIR): EvalResult {
  const callers = loadCallers(dir);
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
    const signals = buildSignals(caller);
    // Time decide() in batches. A single call is too fast for one
    // performance.now() sample to be stable, so each batch is averaged into one
    // per-call latency sample; the median of those samples is the p50.
    decide(signals, defaultRules);
    for (let b = 0; b < BATCHES; b++) {
      const t0 = performance.now();
      for (let i = 0; i < BATCH; i++) sink += decide(signals, defaultRules).reasons.length;
      const t1 = performance.now();
      timings.push((t1 - t0) / BATCH);
    }
    const action = decide(signals, defaultRules).action;
    counts[action] += 1;

    if (action === caller.expected) {
      expectedMatches += 1;
    } else {
      mismatchIds.push(caller.id);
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
    expectedMatches,
    mismatchIds,
    p50Ms: median(timings),
  };
}

function runEval(): void {
  const r = evaluate();
  console.log('Ghost Operator eval: rules-only baseline');
  console.log('Callers: ' + r.total + ' (' + r.real + ' real, ' + r.scam + ' scam)');
  console.log('');
  console.log('Counts per action:');
  for (const a of ACTION_ORDER) {
    console.log('  ' + a + ': ' + r.counts[a]);
  }
  console.log('');
  console.log(
    'False blocks (real callers blocked): ' +
      r.falseBlocks +
      (r.falseBlockIds.length > 0 ? ' -> ' + r.falseBlockIds.join(', ') : ''),
  );
  console.log(
    'Missed scams (would ring the owner or connect): ' +
      r.missedScams +
      (r.missedScamIds.length > 0 ? ' -> ' + r.missedScamIds.join(', ') : ''),
  );
  console.log(
    'Engine behaving per its own rules (actual == expected): ' +
      r.expectedMatches +
      '/' +
      r.total +
      (r.mismatchIds.length > 0 ? ' MISMATCH ' + r.mismatchIds.join(', ') : ''),
  );
  console.log('p50 decision latency: ' + r.p50Ms.toFixed(5) + ' ms');
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runEval();
}
