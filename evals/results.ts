// The eval numbers as data (Requirement 26.11 and 26.12). `npm run eval` writes them to
// evals/results.json, and the pitch page shows them through scripts/pitch-facts.mjs. They come from
// the same functions that print the report, so the page and the report cannot disagree.
// No timing is included, so the file is stable. Every caller here is simulated or scripted.
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluateEmails, type EmailNumbers } from './email.js';
import { evaluate, evaluateFamilyPhrase, evaluateGuard, evaluateGuardHoldout, loadBotContext, loadGuardHoldout, loadGuardScripts, loadSimulatedNetwork, loadSpoofContext, type EvalResult } from './run.js';

const HERE = dirname(fileURLToPath(import.meta.url));
export const RESULTS_FILE = join(HERE, 'results.json');

export interface RunNumbers {
  readonly run: string;
  readonly total: number;
  readonly real: number;
  readonly scam: number;
  readonly realBlocked: number;
  readonly realVoicemail: number;
  readonly realChallenged: number;
  readonly scamsCaught: number;
  readonly scamsMissed: number;
  readonly realBlockedIds: readonly string[];
  readonly realVoicemailIds: readonly string[];
  readonly realChallengedIds: readonly string[];
  readonly missedIds: readonly string[];
}

export interface SetNumbers {
  readonly id: string;
  readonly label: string;
  readonly runs: readonly RunNumbers[];
}

export interface GuardNumbers {
  readonly replayedReal: { readonly total: number; readonly warned: number; readonly warnedIds: readonly string[] };
  readonly newReal: { readonly total: number; readonly warned: number; readonly warnedIds: readonly string[] };
  readonly scamAsks: { readonly total: number; readonly caught: number; readonly missedIds: readonly string[] };
}

// The frozen guard holdout (Requirement 34.4). A new block: every number above it is unchanged.
export interface GuardHoldoutNumbers {
  readonly real: { readonly total: number; readonly warned: number; readonly warnedIds: readonly string[] };
  readonly scamAsks: { readonly total: number; readonly caught: number; readonly missedIds: readonly string[] };
}

// Holdout-4 (Requirement 27): callers with a valid access code, before and after the family phrase. Simulated.
export interface FamilyPhraseNumbers {
  readonly real: number;
  readonly scam: number;
  readonly realAsked: readonly string[];
  readonly realBlocked: readonly string[];
  readonly realVoicemailKnew: readonly string[];
  readonly realVoicemailForgot: readonly string[];
  readonly scamsStopped: number;
  readonly scamsMissedIds: readonly string[];
}

export interface EvalResultsFile {
  readonly simulated: true;
  readonly note: string;
  readonly sets: readonly SetNumbers[];
  readonly guard: GuardNumbers;
  readonly guardHoldout: GuardHoldoutNumbers;
  readonly familyPhrase: { readonly before: FamilyPhraseNumbers; readonly after: FamilyPhraseNumbers };
  // The email eval (Requirement 31.4). A new block: every number above is unchanged.
  readonly email: EmailNumbers;
}

function numbers(run: string, r: EvalResult): RunNumbers {
  return {
    run,
    total: r.total,
    real: r.real,
    scam: r.scam,
    realBlocked: r.falseBlocks,
    realVoicemail: r.realVoicemail,
    realChallenged: r.realChallenged,
    scamsCaught: r.scamsCaught,
    scamsMissed: r.missedScams,
    realBlockedIds: r.falseBlockIds,
    realVoicemailIds: r.realVoicemailIds,
    realChallengedIds: r.realChallengedIds,
    missedIds: r.missedScamIds,
  };
}

const SETS: readonly { id: string; label: string; dir: string; network: boolean }[] = [
  { id: 'main', label: 'Main set', dir: 'callers', network: true },
  { id: 'holdout', label: 'Holdout', dir: 'holdout', network: false },
  { id: 'holdout-2', label: 'Holdout 2', dir: 'holdout-2', network: false },
  { id: 'holdout-3', label: 'Holdout 3', dir: 'holdout-3', network: false },
];

function phraseNumbers(on: boolean): FamilyPhraseNumbers {
  const r = evaluateFamilyPhrase(on);
  return {
    real: r.real,
    scam: r.scam,
    realAsked: r.realAsked.map((a) => a.id),
    realBlocked: r.realBlocked,
    realVoicemailKnew: r.realVoicemailKnew,
    realVoicemailForgot: r.realVoicemailForgot,
    scamsStopped: r.scamsStopped,
    scamsMissedIds: r.scamsMissedIds,
  };
}

export function buildEvalResults(): EvalResultsFile {
  const sets: SetNumbers[] = SETS.map((s) => {
    const dir = join(HERE, s.dir);
    const runs: RunNumbers[] = [numbers('rules only', evaluate(dir, undefined, { timed: false }))];
    if (s.network) runs.push(numbers('with simulated network', evaluate(dir, loadSimulatedNetwork(), { timed: false })));
    runs.push(numbers('with spoof signals', evaluate(dir, undefined, { spoof: loadSpoofContext(), timed: false })));
    runs.push(numbers('with voice bot check', evaluate(dir, undefined, { bot: loadBotContext(), timed: false })));
    return { id: s.id, label: s.label, runs };
  });
  const g = evaluateGuard();
  const gh = evaluateGuardHoldout();
  return {
    simulated: true,
    note: 'Simulated and scripted callers. Not real calls.',
    sets,
    familyPhrase: { before: phraseNumbers(false), after: phraseNumbers(true) },
    email: evaluateEmails(),
    guard: {
      replayedReal: { total: g.replayedReal.total, warned: g.replayedReal.warned, warnedIds: g.replayedReal.warnedIds },
      newReal: { total: g.newReal.total, warned: g.newReal.warned, warnedIds: g.newReal.warnedIds },
      scamAsks: {
        total: g.scams.total,
        caught: g.scams.warned,
        missedIds: loadGuardScripts('scam-connected.json').filter((s) => !g.scams.warnedIds.includes(s.id)).map((s) => s.id),
      },
    },
    guardHoldout: {
      real: { total: gh.real.total, warned: gh.real.warned, warnedIds: gh.real.warnedIds },
      scamAsks: {
        total: gh.scams.total,
        caught: gh.scams.warned,
        missedIds: loadGuardHoldout('scam.json').filter((s) => !gh.scams.warnedIds.includes(s.id)).map((s) => s.id),
      },
    },
  };
}

export function serializeResults(r: EvalResultsFile): string {
  return JSON.stringify(r, null, 2) + '\n';
}

export function writeEvalResults(): string {
  writeFileSync(RESULTS_FILE, serializeResults(buildEvalResults()));
  return 'evals/results.json';
}

// `npm run eval` runs evals/run.ts (the report) and then this file (the data).
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) console.log('Wrote ' + writeEvalResults());
