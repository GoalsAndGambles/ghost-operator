// Pure HTML pieces for the judge simulator. Everything dynamic is escaped.

import { escapeHtml } from '../owner/render.js';
import type { SimCallResult, SimStep, SimTextResult } from '../../server/simulator.js';
import { ghostGuide, lampLabel } from '../shared/art.js';
import { renderSummary } from '../shared/summary.js';
import { phoneHtml } from '../shared/phone.js';
import { icon, type IconName } from '../shared/icons.js';
import { parseStallBank, pickStallLine, type StallLine } from '../../decoy/stall.js';
import stallBankJson from '../../../config/stall-bank.json';

export function renderStep(step: SimStep): string {
  const cls = step.who === 'operator' ? 'operator-line' : step.who === 'caller' ? 'caller-line' : 'system-line';
  const who = step.who === 'operator' ? 'Operator' : step.who === 'caller' ? 'Caller' : 'Note';
  return '<li class="' + cls + '"><span class="who">' + who + ':</span>' + escapeHtml(step.text) + '</li>';
}

export function renderSteps(steps: readonly SimStep[]): string {
  return '<ul class="chat" aria-label="Call transcript">' + steps.map(renderStep).join('') + '</ul>';
}

const ACTION_WORDS: Readonly<Record<string, string>> = {
  connect: 'Connect',
  block: 'Block',
  voicemail: 'Voicemail',
  callback: 'Callback',
  hold_for_owner: 'Hold for the owner',
};

// The one word the judge reads first, and the lamp that goes with it.
interface Verdict {
  readonly word: string;
  readonly css: string;
  readonly lamp: string;
  readonly lampText: string;
}

// True when the owner connected the call and the live call guard warned during it.
// The engine decision at screening stays "hold for the owner"; the call ended up connected.
export function connectedWithGuardWarning(result: SimCallResult): boolean {
  const d = result.call.decided;
  return d?.action === 'connect' && d.source === 'owner' && (result.call.guard?.hits.length ?? 0) > 0;
}

export function verdictFor(result: SimCallResult): Verdict {
  const a = result.decision.action;
  if (connectedWithGuardWarning(result)) {
    return { word: 'Connected', css: 'verdict-connect', lamp: 'lamp-steady', lampText: 'Lamp lit: plugged in. Live guard warning on this call' };
  }
  if (a === 'connect') return { word: 'Connected', css: 'verdict-connect', lamp: 'lamp-steady', lampText: 'Lamp lit: plugged in' };
  if (a === 'hold_for_owner') return { word: 'Held for you', css: 'verdict-hold', lamp: 'lamp-blink-slow', lampText: 'Lamp blinking: waiting on hold' };
  if (a === 'voicemail') return { word: 'Voicemail', css: 'verdict-voicemail', lamp: 'lamp-dark', lampText: 'Lamp dark: taking a message' };
  if (a === 'callback') return { word: 'Callback', css: 'verdict-voicemail', lamp: 'lamp-steady', lampText: 'Lamp lit: callback requested' };
  if (result.signals.stir === 'failed') return { word: 'Blocked', css: 'verdict-block', lamp: 'lamp-cracked', lampText: 'Lamp cracked: caller ID failed verification' };
  return { word: 'Blocked', css: 'verdict-block', lamp: 'lamp-dark', lampText: 'Lamp dark: cord pulled' };
}

// What the ghost operator says about the result. Kind to callers, never about victims.
export function guideLine(result: SimCallResult): string {
  const a = result.decision.action;
  if (connectedWithGuardWarning(result)) return 'You are plugged in, and I am still listening. I heard a scam sign.';
  if (a === 'block') return 'This one won&rsquo;t be bothering you again.';
  if (a === 'connect') return 'A friend at the door. Plugging them in.';
  if (a === 'voicemail') return 'I took a message, politely. Nobody had to hang up.';
  if (a === 'callback') return 'I wrote down their number. Ring back when it suits you.';
  if (result.decision.risk === 'low') return 'Someone real is waiting. Your move.';
  return 'I cannot tell yet, so I kept them on the line. Your move.';
}

// The cloned family voice story: shown only for that scenario, and only from engine output.
export const CLONE_ID = 'voice-clone';
export const CLONE_GUIDE = 'Sounds like family. No code, no ring.';

function cloneNote(result: SimCallResult): string {
  const pressure = result.signals.stated?.pressure ?? [];
  const noCode = result.signals.accessCode === undefined;
  return (
    '<div class="clone-note">' +
    '<p class="banner-sim"><strong>Simulated text.</strong> No real or cloned voice is played or made here. Typed words stand in for the voice.</p>' +
    '<ul class="reasons">' +
    (noCode ? '<li>No access code was given.</li>' : '') +
    (pressure.length > 0 ? '<li>Pressure tactics found: ' + escapeHtml(pressure.join(', ')) + '.</li>' : '') +
    '</ul>' +
    '<p>A scammer can copy a voice. They cannot know your family code.</p>' +
    '<p><button type="button" class="small" data-play="valid-code">See the real grandson get through</button></p>' +
    '</div>'
  );
}

export const LEAKED_ID = 'leaked-code';

// The leaked code story (Requirement 27.11): the code got the caller in, the family question is the second layer.
function phraseNote(result: SimCallResult, interactive: boolean): string {
  const fp = result.familyPhrase;
  // Where the page cannot act on the button (the pitch), the reasons list already says everything, so no extra note takes room.
  if (fp === undefined || !interactive) return '';
  const passed = fp.outcome === 'passed';
  return (
    '<div class="clone-note">' +
    '<p class="banner-sim"><strong>Simulated text.</strong> No real or cloned voice is played or made here. The family question and its answer are fictional and only exist in this demo.</p>' +
    '<p>' + (passed
      ? 'The caller knew the family phrase, so the call connects as it does for any valid code. Because the caller asked for money, the advice is the same. Hang up and call them on the number you already have.'
      : 'A leaked code lets a scammer in. The family question is a second layer, and the caller could not answer it. The call went to voicemail and the code was not revoked. The owner decides.') + '</p>' +
    (passed || !interactive ? '' : '<p><button type="button" class="small primary" data-real-grandson>See the real grandson answer it</button></p>') +
    '</div>'
  );
}

// The body of the verdict: the engine decision, the notes for the clone and leaked code stories, the reasons and the grounding note.
function verdictBody(result: SimCallResult, scenarioId: string | undefined, interactive: boolean): string {
  const d = result.decision;
  const clone = scenarioId === CLONE_ID && d.action !== 'connect';
  const guardWarned = connectedWithGuardWarning(result);
  return (
    '<h2 class="verdict-sub">Engine decision' + (guardWarned ? ' at screening' : '') + ': ' + escapeHtml(ACTION_WORDS[d.action] ?? d.action) + ' (risk ' + escapeHtml(d.risk) + ')</h2>' +
    (guardWarned ? '<p class="warn">Live guard warning: a scam sign was heard after you connected the call. The warning and its two buttons are on the call timeline.</p>' : '') +
    (clone ? cloneNote(result) : '') +
    phraseNote(result, interactive) +
    '<p>' + (guardWarned ? 'The call was screened, you connected it, and the live call guard is listening.' : escapeHtml(result.summary)) + '</p><h3>' + (guardWarned ? 'Why it was held at screening' : 'Why') + '</h3><ul class="reasons">' +
    d.reasons.map((r) => '<li>' + escapeHtml(r) + '</li>').join('') + '</ul>' +
    (result.missing.length > 0
      ? '<p class="note">Missing signals: ' + escapeHtml(result.missing.join(', ')) + '. The rules ran on what was left.</p>'
      : '') +
    '<p class="note">Every fact on the owner card below comes from the lookups or the caller\'s own words. ' +
    (result.reviewTextChecked ? 'The review text passed the grounding check.' : 'The review text FAILED the grounding check.') +
    '</p>'
  );
}

function verdictHead(result: SimCallResult, scenarioId: string | undefined): string {
  const v = verdictFor(result);
  const clone = scenarioId === CLONE_ID && result.decision.action !== 'connect';
  return (
    '<div class="verdict-head">' + lampLabel(v.lamp, escapeHtml(v.lampText)) + '</div>' +
    '<p class="verdict-word" id="verdict-word">' + escapeHtml(v.word) + '</p>' +
    ghostGuide(clone ? CLONE_GUIDE : guideLine(result))
  );
}

// interactive is false where the page cannot act on the buttons (the pitch page), so no dead button is drawn.
export function renderVerdict(result: SimCallResult, scenarioId?: string, label = 'Verdict', interactive = true): string {
  const v = verdictFor(result);
  return (
    '<section class="panel verdict ' + v.css + '" aria-label="' + escapeHtml(label) + '">' +
    verdictHead(result, scenarioId) + verdictBody(result, scenarioId, interactive) + '</section>'
  );
}

// The next step the first screen offers (Requirement 45.5). One button, and the words say what it does.
export type NextStep = 'report' | 'card' | 'another';
export function nextStepFor(result: SimCallResult): { readonly kind: NextStep; readonly label: string } {
  if (result.report !== undefined) return { kind: 'report', label: 'Report ready, tap to file' };
  if (result.decision.action === 'hold_for_owner' && result.call.decided === undefined) return { kind: 'card', label: 'Decide: open the review card' };
  return { kind: 'another', label: 'Play another caller' };
}

const VERDICT_ICON: Readonly<Record<string, IconName>> = {
  'verdict-connect': 'check',
  'verdict-hold': 'ring',
  'verdict-voicemail': 'voicemail',
  'verdict-block': 'blocked',
};

// The first phone screen of a result (Requirement 45.12): the verdict word with its icon, one line of why, the caller as a
// formatted number with where it is registered, the Simulated chip and one next step. The ghost line and the lamp come after.
// Everything else is behind See the details (renderDetailsOpen in main.ts).
export function renderResultTop(result: SimCallResult, scenarioId?: string): string {
  const v = verdictFor(result);
  const next = nextStepFor(result);
  const why = result.decision.reasons[0] ?? 'The rules ran on what was found.';
  const clone = scenarioId === CLONE_ID && result.decision.action !== 'connect';
  const area = result.signals.issuedIn;
  return (
    '<section class="panel verdict ' + v.css + '" aria-label="Verdict">' +
    '<div class="verdict-line">' + icon(VERDICT_ICON[v.css] ?? 'check') +
    '<p class="verdict-word" role="heading" aria-level="2" id="verdict-word">' + escapeHtml(v.word) + '</p></div>' +
    '<p class="why-line">' + escapeHtml(why) + '</p>' +
    '<p class="who-line"><strong>Caller</strong> ' + phoneHtml(result.signals.from) +
    (area === undefined || area === '' ? '' : '<span class="who-area">Number registered in ' + escapeHtml(area) + '</span>') + '</p>' +
    '<p class="cs-meta"><span class="cs-chip banner-sim"><strong>Simulated</strong></span></p>' +
    '<p class="next-step"><button type="button" class="btn" data-next="' + next.kind + '">' + escapeHtml(next.label) + '</button></p>' +
    ghostGuide(clone ? CLONE_GUIDE : guideLine(result)) +
    '<div class="verdict-head">' + lampLabel(v.lamp, escapeHtml(v.lampText)) + '</div>' +
    '</section>'
  );
}
// The verdict details that sit inside See the details.
export function renderVerdictDetails(result: SimCallResult, scenarioId?: string): string {
  return '<section class="panel" aria-label="Why this verdict">' + verdictBody(result, scenarioId, true) + '</section>';
}
// The ghost is thinking while the transcript plays.
export function renderScreening(): string {
  return '<section class="panel verdict" aria-label="Screening">' +
    '<div class="verdict-head">' + lampLabel('lamp-blink-fast', 'Lamp blinking: screening the call') + '</div>' +
    ghostGuide('Number, please? One moment while I listen.') + '</section>';
}
export function renderTextResult(result: SimTextResult): string {
  const r = result.review;
  return (
    '<section class="panel" aria-label="Text review"><h2>' + escapeHtml(result.verdict) + '</h2>' +
    '<p class="banner-sim"><strong>Simulated.</strong> Nothing was sent, opened or fetched.</p>' +
    ghostGuide('I only read it. I opened nothing, so no link knows you are home.') +
    (r.flags.length > 0
      ? '<h3>Red flags</h3><ul>' + r.flags.map((f) => '<li>' + escapeHtml(f.text) + '</li>').join('') + '</ul>'
      : '<p>No red flags matched.</p>') +
    '<h3>Link domains (read as text only)</h3>' +
    (r.domains.length > 0 ? '<ul>' + r.domains.map((d) => '<li><code>' + escapeHtml(d) + '</code></li>').join('') + '</ul>' : '<p class="note">None found.</p>') +
    (r.phones.length > 0 ? '<h3>Phone numbers in the text</h3><ul>' + r.phones.map((p) => '<li>' + escapeHtml(p) + '</li>').join('') + '</ul>' : '') +
    '<h3>What to do</h3><ul>' + result.advice.map((a) => '<li>' + escapeHtml(a) + '</li>').join('') + '</ul></section>' +
    renderSummary(result.plainSummary)
  );
}

// Three stall lines from the approved bank, picked by the real picker (which runs
// the decoy line checker on each line). Fixed random value so the preview is stable.
export function decoyPreviewLines(): readonly string[] {
  const loaded = parseStallBank(stallBankJson as unknown);
  if (!loaded.ok) return [];
  const used: string[] = [];
  const out: string[] = [];
  for (let turn = 0; turn < 3; turn++) {
    const line: StallLine | undefined = pickStallLine(loaded.bank, used, turn, () => 0.4);
    if (line === undefined) continue;
    used.push(line.id);
    out.push(line.text);
  }
  return out;
}

export function renderDecoyNote(result: SimCallResult): string {
  const d = result.decoy;
  const lines = d.wouldEngage ? decoyPreviewLines() : [];
  return (
    '<section class="panel" aria-label="Decoy mode"><h2>Decoy mode: ' + (d.wouldEngage ? 'would engage' : 'would not engage') + '</h2>' +
    '<p class="banner-sim"><strong>Simulated.</strong> No call is placed and nothing is played.</p>' +
    '<p>' + escapeHtml(d.note) + '</p>' +
    (lines.length > 0
      ? '<h3>What the operator would say to the scammer</h3><ol class="stall-preview">' +
        lines.map((l) => '<li><span class="who">Decoy:</span>' + escapeHtml(l) + '</li>').join('') +
        '</ol><p class="note">Lines come from the approved stall bank. The decoy never agrees, pays or shares a detail.</p>'
      : '') +
    '</section>'
  );
}