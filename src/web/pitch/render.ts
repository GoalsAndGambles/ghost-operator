// Pure HTML for the pitch page scenes (Requirement 26). Nothing here touches the DOM or the network.
//
// Scenes 3 to 7 draw what the real simulator API returned, through the simulator's own render
// functions. This file holds no decision, reason, transcript line or scenario input. Scenes 1, 9, 10
// and 11 draw the facts file written by scripts/pitch-facts.mjs. Every dynamic value is escaped.
//
// Timing: an element with data-at="<ms>" fades in when the scene's elapsed time passes it, and an element
// with data-hide-at="<ms>" is taken away then. The page code (main.ts) applies them, so Pause also
// pauses the cues, and with reduced motion or a paused jump the final state is shown at once.

import type { PitchFacts } from '../../../scripts/pitch-facts-logic.mjs';
import type { EvalResultsFile, RunNumbers } from '../../../evals/results.js';
import { escapeHtml as esc, renderReviewCard } from '../owner/render.js';
import { renderGuardTimeline } from '../owner/render-guard.js';
import { renderReportPanel } from '../owner/render-report.js';
import { renderSummary } from '../shared/summary.js';
import { cordSvg, ghostGuide, lampLabel, operatorSvg } from '../shared/art.js';
import { renderDecoyNote, renderStep, renderTextResult, renderVerdict, CLONE_ID } from '../simulator/render.js';
import { buildReviewCard } from '../../owner/card.js';
import { applyDecision } from '../../owner/calls.js';
import type { SimCallResult, SimTextResult } from '../../server/simulator.js';
import { TOTAL_MS, type SceneDef } from './scenes.js';
import type { SimEntry } from './sim.js';

export interface SceneData {
  readonly facts: PitchFacts;
  readonly sim: Readonly<Record<string, SimEntry | undefined>>;
  // The clock, for the owner card's hold timer. The page passes Date.now().
  readonly now: number;
}

const SIMULATOR = '/simulator.html';
const DEMO_DESK = '/owner.html?demo=1';

// A piece that fades in at `at` ms.
function cue(at: number, inner: string, cls = '', id = '', attrs = ''): string {
  return '<div class="cue ' + cls + '" data-at="' + at + '"' + (id !== '' ? ' id="' + id + '"' : '') + attrs + '>' + inner + '</div>';
}

// Two pieces in the same place: `before` until `at`, then `after`. The cell keeps its size, so nothing shifts.
// With keepWhenPaused, a paused or reduced-motion visitor sees both, one under the other, so no part is lost.
function swap(at: number, before: string, after: string, keepWhenPaused = false): string {
  const keep = keepWhenPaused ? ' data-keep="1"' : '';
  return '<div class="swap' + (keepWhenPaused ? ' swap-keep' : '') + '"><div class="swap-a"' + keep + ' data-hide-at="' + at + '">' + before + '</div><div class="swap-b cue" data-at="' + at + '">' + after + '</div></div>';
}

const SIM_NOTE: Readonly<Record<string, string>> = {
  'real-caller': 'Made-up caller and made-up lookups. No phone call, no real person.',
  'scam-call': 'Made-up caller and made-up lookups. No phone call, no real person.',
  'voice-clone': 'Typed words stand in for a cloned voice. No audio, no real voice, no real person.',
  'gift-cards': 'Made-up caller and made-up lookups. No phone call, no real person.',
  'scam-text': 'A made-up text. Nothing is sent, opened or fetched.',
  'owner-desk': 'The demo desk uses fictional numbers and fictional calls.',
  'honest-numbers': 'All callers are simulated or scripted callers, not real calls.',
};

function wrap(scene: SceneDef, body: string): string {
  const note = SIM_NOTE[scene.id];
  return (
    '<section class="scene scene-' + scene.id + '" role="region" aria-labelledby="scene-title" data-scene="' + scene.id + '">' +
    '<header class="scene-head"><p class="criteria">Judging criteria: ' +
    scene.criteria.map((c) => '<span class="tag">' + esc(c) + '</span>').join(' ') + '</p>' +
    '<h2 id="scene-title">' + scene.number + '. ' + esc(scene.title) + '</h2></header>' +
    (scene.simulated ? '<p class="banner-sim pitch-sim"><strong>Simulated.</strong> ' + esc(note ?? 'Made-up data. No phone call, no real person.') + '</p>' : '') +
    body + '</section>'
  );
}

export function renderFailure(): string {
  return (
    '<div class="scene-fail" role="status"><p>The simulator did not answer, so this scene cannot be shown.</p>' +
    '<p><a class="btn-link" href="' + SIMULATOR + '">Open the simulator</a></p></div>'
  );
}

export function renderLoading(): string {
  return '<p class="loading" role="status">Asking the simulator...</p>';
}

function roundedLength(): string {
  const total = Math.round(TOTAL_MS / 10_000) * 10;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ' minute' + (m === 1 ? '' : 's') + (s > 0 ? ' ' + s + ' seconds' : '');
}

export function renderPoster(reduced: boolean): string {
  return (
    '<section class="poster" aria-label="Pitch poster">' + operatorSvg +
    '<p class="poster-say">&ldquo;Number, please?&rdquo;</p>' +
    '<p class="poster-sub">A pitch for the judges, about ' + roundedLength() + '. Everything shown is simulated.</p>' +
    '<p><button type="button" id="poster-play" class="pitch-big">' + (reduced ? 'Start the pitch' : 'Play the pitch') + '</button></p>' +
    (reduced
      ? '<p class="note">Reduced motion is on, so nothing moves and scenes change only when you press Next.</p>'
      : '<p class="note">Nothing plays until you press the button.</p>') +
    '</section>'
  );
}

// --- Scenes that read the facts file ---

function sceneProblem(scene: SceneDef, d: SceneData): string {
  const nums = d.facts.problem;
  const cards = nums.map((p, i) =>
    cue(500 + i * 2300,
      '<p class="big-number">' + esc(p.value) + '</p><p class="what">' + esc(p.what) + '</p>' +
      '<p class="source">Source: ' + esc(p.sources.join(', ')) + '</p>', 'num-card'),
  ).join('');
  return wrap(scene,
    (nums.length > 0 ? '<div class="num-grid">' + cards + '</div>' : '<p class="note">No sourced number is available to show.</p>') +
    cue(10000, '<p class="closing">Unknown numbers still might be the doctor, the school or a new customer. So people pick up, or miss the call.</p>'));
}

function sceneIdea(scene: SceneDef): string {
  return wrap(scene,
    '<p class="idea-line">The switchboard operator, brought back.</p>' +
    '<div class="idea-board">' +
    cue(1200, '<div class="lane"><p class="lane-title">' + lampLabel('lamp-steady', 'Contacts') + '</p>' + cordSvg +
      '<p class="lane-line">Contacts ring like always.</p></div>', 'lane-wrap') +
    cue(4200, '<div class="lane"><p class="lane-title">' + lampLabel('lamp-blink-slow', 'Unknown caller') + '</p>' +
      ghostGuide('May I have your name, or your access code?') +
      '<p class="lane-line">Unknown callers meet the operator.</p></div>', 'lane-wrap') +
    '</div>');
}

const SET_ROW = (label: string, id: string, r: RunNumbers): string =>
  '<tr data-set="' + esc(id) + '"><th scope="row">' + esc(label) + '</th><td>' + r.realBlocked + '</td><td>' + r.realVoicemail + '</td><td>' + r.realChallenged +
  '</td><td>' + r.scamsCaught + ' of ' + r.scam + '</td><td>' + r.scamsMissed + '</td></tr>';

function ids(list: readonly string[]): string {
  return list.length > 0 ? ' -> ' + list.join(', ') : '';
}

function realCallerNotes(results: EvalResultsFile): string[] {
  const notes: string[] = [];
  for (const set of results.sets) {
    for (const r of set.runs) {
      const bits: string[] = [];
      if (r.realBlocked > 0) bits.push(r.realBlocked + ' real caller' + (r.realBlocked === 1 ? '' : 's') + ' blocked' + ids(r.realBlockedIds));
      if (r.realVoicemail > 0) bits.push(r.realVoicemail + ' real caller' + (r.realVoicemail === 1 ? '' : 's') + ' sent to voicemail' + ids(r.realVoicemailIds));
      if (r.realChallenged > 0) bits.push(r.realChallenged + ' real caller' + (r.realChallenged === 1 ? '' : 's') + ' challenged' + ids(r.realChallengedIds));
      if (bits.length > 0) notes.push(set.label + ', ' + r.run + ': ' + bits.join('; '));
    }
  }
  return notes;
}

function sceneNumbers(scene: SceneDef, d: SceneData): string {
  const results = d.facts.eval as EvalResultsFile;
  const g = results.guard;
  const rows = results.sets.map((s) => (s.runs[0] !== undefined ? SET_ROW(s.label, s.id, s.runs[0]) : '')).join('');
  const notes = realCallerNotes(results);
  const guardLines = [
    'Real callers warned, existing real-caller scripts replayed as connected calls: ' + g.replayedReal.warned + ' of ' + g.replayedReal.total + ids(g.replayedReal.warnedIds),
    'Real callers warned, new honest connected-call scripts: ' + g.newReal.warned + ' of ' + g.newReal.total + ids(g.newReal.warnedIds),
    'Real callers warned in total (target 0): ' + (g.replayedReal.warned + g.newReal.warned) + ' of ' + (g.replayedReal.total + g.newReal.total),
    'Scam mid-call asks caught: ' + g.scamAsks.caught + ' of ' + g.scamAsks.total,
    'Scam mid-call asks missed: ' + g.scamAsks.missedIds.length + ids(g.scamAsks.missedIds),
  ];
  return wrap(scene,
    cue(300,
      '<table class="eval-table"><caption>Rules only, per set. Scripted callers, not real calls.</caption><thead><tr><th scope="col">Set</th><th scope="col">Real callers blocked</th>' +
      '<th scope="col">Real callers sent to voicemail</th><th scope="col">Real callers challenged</th><th scope="col">Scams caught</th><th scope="col">Scams missed</th></tr></thead><tbody>' +
      rows + '</tbody></table>', 'eval-wrap', '', ' role="region" tabindex="0" aria-label="Eval results table, scrolls sideways"') +
    '<div class="eval-pair">' +
    cue(4500,
      '<div class="eval-notes"><h3>Also in the eval</h3>' +
      (notes.length > 0
        ? '<ul>' + notes.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>'
        : '<p>No real caller was blocked, sent to voicemail or challenged in any run.</p>') + '</div>') +
    cue(7500, '<div class="eval-notes"><h3>Live call guard</h3><ul>' + guardLines.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul></div>') +
    '</div>');
}

function stat(n: string, label: string, at: number): string {
  return cue(at, '<p class="stat-n">' + esc(n) + '</p><p class="stat-label">' + esc(label) + '</p>', 'stat');
}

function sceneKiro(scene: SceneDef, d: SceneData): string {
  const k = d.facts.kiro;
  const caught = k.propertyCaught;
  return wrap(scene,
    '<div class="stat-grid">' +
    stat(String(k.requirements.count), 'requirements in the spec, in EARS form', 300) +
    stat(k.tasks.done + ' of ' + k.tasks.total, 'tasks done (' + k.tasks.subDone + ' of ' + k.tasks.subTotal + ' sub-tasks)', 600) +
    stat(String(k.steering.count), 'steering files', 900) +
    stat(k.hooks.ideCount + ' and ' + k.hooks.agentHookCount, 'IDE hooks and agent hooks', 1200) +
    stat(String(k.agents.length), 'custom agents: ' + k.agents.map((a) => a.name).join(', '), 1500) +
    stat(String(k.mcpTools.length), 'MCP server tools: ' + k.mcpTools.join(', '), 1800) +
    stat(String(k.tests.propertyAsserts), 'property test assertions in ' + k.tests.testFiles + ' test files', 2100) +
    '</div>' +
    '<div class="excerpts">' +
    cue(3500, '<h3>One requirement (Requirement ' + esc(k.requirements.ears.id) + ')</h3><p class="excerpt">' + esc(k.requirements.ears.text) + '</p>', 'excerpt-card') +
    cue(6000, '<h3>One hook (' + esc(k.hooks.excerpt.file) + ')</h3><pre class="excerpt">' + k.hooks.excerpt.lines.map(esc).join('\n') + '</pre>', 'excerpt-card') +
    cue(8500, '<h3>One steering rule (' + esc(k.steering.excerpt.file) + ')</h3><p class="excerpt">' + esc(k.steering.excerpt.text) + '</p>', 'excerpt-card') +
    '</div>' +
    (caught !== null
      ? cue(11000, '<p class="caught"><strong>A property test caught a real bug:</strong> ' + esc(caught.title) + '. The test &ldquo;' + esc(caught.test) + '&rdquo; in ' + esc(caught.file) + ' failed, and a bugfix spec fixed it.</p>')
      : ''));
}

// The one future idea (Requirement 26.22). Text only, marked as not built, and it says the app uses no such data today.
export const IDEA_NOT_BUILT =
  "Idea, not built: share scam warnings with neighborhood safety networks, such as Ring's Neighbors, and run the scam network on Amazon's cloud services. Ghost Operator uses no Ring or Amazon data today.";

function sceneNotDone(scene: SceneDef, d: SceneData): string {
  const n = d.facts.notDone;
  return wrap(scene,
    '<div class="cols cols-2">' +
    cue(300, '<div class="panel"><h3>Not yet tested on a real phone</h3><ul class="tight-list">' + n.notOnRealPhone.map((i) => '<li>' + esc(i) + '</li>').join('') + '</ul>' +
      (n.noRealCall !== null ? '<p class="note">' + esc(n.noRealCall) + '</p>' : '') + '</div>') +
    cue(1800, '<div class="panel"><h3>Not built yet</h3><ul>' + n.notBuilt.map((i) => '<li>' + esc(i) + '</li>').join('') + '</ul>' +
      '<h3>What is next</h3><p>' + esc(n.next) + '</p><ul class="idea-list"><li class="idea">' + esc(IDEA_NOT_BUILT) + '</li></ul></div>') +
    '</div>' +
    cue(8000,
      '<div class="end-card"><p class="end-say">&ldquo;Number, please?&rdquo;</p><p class="end-links">' +
      '<a class="btn-link" href="' + SIMULATOR + '">Try the simulator</a> ' +
      '<a class="btn-link" href="' + DEMO_DESK + '">Open the demo desk</a> ' +
      '<a class="btn-link" href="' + esc(d.facts.github) + '" target="_blank" rel="noopener noreferrer">GitHub</a></p></div>'));
}

function sceneDesk(scene: SceneDef, d: SceneData): string {
  return wrap(scene,
    '<ul class="pitch-tabs" aria-label="Owner desk tabs">' +
    d.facts.desk.tabs.map((t, i) => '<li class="cue" data-at="' + (300 + i * 350) + '">' + esc(t) + '</li>').join('') + '</ul>' +
    '<div class="cols cols-3">' +
    cue(3800, '<div class="panel"><h3>Every call has a card</h3><p>The reasons, the caller&rsquo;s own words, a plain summary and four big buttons.</p></div>') +
    cue(5600, '<div class="panel"><h3>A trusted contact</h3><p>One person you choose gets a short alert, only after they confirm. Never what was said.</p></div>') +
    cue(7400, '<div class="panel"><h3>Your lists, your codes</h3><p>Allow, block and access codes. Your voice stays off until you record your consent.</p></div>') +
    '</div>' +
    cue(9000, '<p class="end-links"><a class="btn-link" href="' + DEMO_DESK + '">Open the demo desk (fictional data)</a></p>'));
}

// --- Scenes that draw simulator results ---

function pending(scene: SceneDef, d: SceneData): string | null {
  const entries = scene.simScenarios.map((id) => d.sim[id]);
  if (entries.some((e) => e !== undefined && !e.ok)) return wrap(scene, renderFailure());
  if (entries.some((e) => e === undefined)) return wrap(scene, renderLoading());
  return null;
}

function callOf(d: SceneData, id: string): SimCallResult | undefined {
  const e = d.sim[id];
  return e !== undefined && e.ok && e.kind === 'call' ? e.result : undefined;
}

function textOf(d: SceneData, id: string): SimTextResult | undefined {
  const e = d.sim[id];
  return e !== undefined && e.ok && e.kind === 'text' ? e.result : undefined;
}

// The caller's own lines, plus the recording notice every caller hears first.
function callerLines(r: SimCallResult): string {
  const lines = r.steps.filter((s) => s.who === 'caller' || (s.who === 'operator' && s.text.includes('screened by an automated assistant')));
  return '<section class="panel pitch-transcript" aria-label="What the caller said"><h3>What the caller said</h3><ul class="chat">' + lines.map(renderStep).join('') + '</ul></section>';
}

function sceneRealCaller(scene: SceneDef, d: SceneData): string {
  const wait = pending(scene, d);
  if (wait !== null) return wait;
  const r = callOf(d, 'real-sounding');
  if (r === undefined) return wrap(scene, renderFailure());
  const held = { ...r.call, holdStartedAt: d.now };
  const before = buildReviewCard(held, d.now);
  const applied = applyDecision(held, 'connect', d.now + 1000, 'owner');
  const after = applied.ok ? buildReviewCard(applied.call, d.now + 1000) : before;
  const card = (c: typeof before): string => '<div class="pitch-card" inert>' + renderReviewCard(c, { guardButtons: false }) + '</div>';
  return wrap(scene,
    '<div class="cols cols-3">' +
    cue(300, callerLines(r), 'col') +
    cue(5500, renderVerdict(r), 'col') +
    cue(7500, '<h3 class="col-title">The owner&rsquo;s review card</h3>' + swap(11000, card(before), card(after) + '<div class="cord-bay">' + cordSvg + '</div>'), 'col') +
    '</div>' +
    cue(11000, '<p class="caption">The owner taps Connect (simulated). The cord plugs in and the caller is put through.</p>'));
}

function sceneScamCall(scene: SceneDef, d: SceneData): string {
  const wait = pending(scene, d);
  if (wait !== null) return wait;
  const r = callOf(d, 'hard-scam');
  if (r === undefined) return wrap(scene, renderFailure());
  return wrap(scene,
    '<div class="cols cols-3">' +
    cue(300, renderVerdict(r), 'col') +
    cue(6500, renderDecoyNote(r), 'col') +
    cue(11500, r.report !== undefined
      ? '<div class="pitch-report">' + renderReportPanel(r.report, {}, { allowMarkFiled: false }) + '</div>'
      : '<section class="panel"><h2>No report for this call</h2></section>', 'col') +
    '</div>');
}

function sceneVoiceClone(scene: SceneDef, d: SceneData): string {
  const wait = pending(scene, d);
  if (wait !== null) return wait;
  const clone = callOf(d, CLONE_ID);
  const valid = callOf(d, 'valid-code');
  const leaked = callOf(d, 'leaked-code');
  if (clone === undefined || valid === undefined || leaked === undefined) return wrap(scene, renderFailure());
  return wrap(scene,
    '<div class="cols cols-3">' +
    cue(300, '<h3 class="col-title">No code</h3>' + renderVerdict(clone, CLONE_ID, 'Verdict: caller without the code'), 'col') +
    cue(6500, '<h3 class="col-title">With the family code</h3>' + renderVerdict(valid, undefined, 'Verdict: caller with the code'), 'col', 'cue-valid') +
    cue(13000, '<h3 class="col-title">Leaked code, family phrase</h3>' + renderVerdict(leaked, undefined, 'Verdict: leaked code, family phrase not known', false), 'col') +
    '</div>');
}

function sceneGiftCards(scene: SceneDef, d: SceneData): string {
  const wait = pending(scene, d);
  if (wait !== null) return wait;
  const r = callOf(d, 'friendly-then-gift-cards');
  if (r === undefined) return wrap(scene, renderFailure());
  return wrap(scene,
    '<div class="cols cols-1-2">' +
    cue(300, renderVerdict(r), 'col') +
    cue(1500, swap(9500, renderGuardTimeline(r.call.id, r.steps), renderSummary(r.plainSummary), true), 'col') +
    '</div>');
}

function sceneScamText(scene: SceneDef, d: SceneData): string {
  const wait = pending(scene, d);
  if (wait !== null) return wait;
  const r = textOf(d, 'text-scam');
  if (r === undefined) return wrap(scene, renderFailure());
  return wrap(scene, cue(300, renderTextResult(r), 'text-result'));
}

export function renderScene(scene: SceneDef, d: SceneData): string {
  switch (scene.id) {
    case 'problem': return sceneProblem(scene, d);
    case 'idea': return sceneIdea(scene);
    case 'real-caller': return sceneRealCaller(scene, d);
    case 'scam-call': return sceneScamCall(scene, d);
    case 'voice-clone': return sceneVoiceClone(scene, d);
    case 'gift-cards': return sceneGiftCards(scene, d);
    case 'scam-text': return sceneScamText(scene, d);
    case 'owner-desk': return sceneDesk(scene, d);
    case 'honest-numbers': return sceneNumbers(scene, d);
    case 'built-with-kiro': return sceneKiro(scene, d);
    case 'not-done': return sceneNotDone(scene, d);
    default: return wrap(scene, '');
  }
}
