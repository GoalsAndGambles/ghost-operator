// Judge simulator page. Public, no login. The server plays the call through
// the real engine; this page shows the screening step by step, the decision
// with its reasons, and the owner's review card with working buttons. All of it
// is simulated and nothing is stored.
import '../shared/switchboard.css';
import '../shared/phone-display.js';
import { masthead, cordSvg, pulledCordSvg } from '../shared/art.js';
import { renderReviewCard, escapeHtml } from '../owner/render.js';
import { renderGuardTimeline, wireGuardButtons, SIM_END_MESSAGE, SIM_KNOWN_MESSAGE } from '../owner/render-guard.js';
import { respondToHit } from '../../owner/guard.js';
import { buildReviewCard } from '../../owner/card.js';
import { applyDecision, timeoutAction, HOLD_LIMIT_MS, isOwnerAction, type CallRecord } from '../../owner/calls.js';
import type { SimCallInput, SimCallResult, SimTextResult } from '../../server/simulator.js';
import type { SimScenario } from '../../server/sim-scenarios.js';
import { renderResultTop, renderVerdictDetails, renderScreening, renderDecoyNote, renderStep, renderTextResult, CLONE_ID, LEAKED_ID } from './render.js';
import { badge, type IconName } from '../shared/icons.js';
import { mountReportPanel } from '../owner/render-report.js';
import { bringIntoView, startCallScreen, startTextScreen, type PlayHandle } from '../call/play.js';

const root = document.getElementById('sim-app');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Extras {
  lineType?: string;
  carrier?: string;
  callerName?: string;
  issuedIn?: string;
  liveLines?: readonly string[];
  callerWords?: string;
  familyPhrase?: true;
  phraseAnswers?: readonly string[];
  realGrandson?: true;
}

let demoCode = '';
let scenarios: readonly SimScenario[] = [];
let extras: Extras = {};
let runId = 0;
let runScenario: (id: string) => void = () => undefined;
let timers: number[] = [];
let phone: PlayHandle | undefined;

// The call screen takes the place of the detailed panels at phone widths and on a short, sideways screen.
const PHONE_QUERY = '(max-width: 640px), (max-height: 500px) and (orientation: landscape)';

function clearTimers(): void {
  timers.forEach((t) => window.clearTimeout(t));
  timers = [];
  phone?.stop();
  phone = undefined;
}

// The toggle between the call screen ("Phone view") and the detailed panels ("Detailed view").
function toggleHtml(): string {
  return '<p class="view-toggle"><button id="view-toggle" type="button" class="small" aria-controls="phone-view"></button></p>';
}

function phoneHostHtml(): string {
  return '<div id="phone-view" role="region" aria-live="off" aria-label="Phone view"></div>';
}

function setPhoneMode(on: boolean): void {
  const out = $('output');
  out.classList.toggle('phone-mode', on);
  const b = $<HTMLButtonElement>('view-toggle');
  b.textContent = on ? 'Detailed view' : 'Phone view';
  b.setAttribute('aria-pressed', String(on));
}

// What the visitor chose with the toggle stays chosen for the next callers on this page.
let phonePref: boolean | undefined;
// See the details starts closed. Once the visitor opens it, it stays open for the next callers on this page.
let detailsPref = false;

function wirePhoneToggle(): void {
  const b = $<HTMLButtonElement>('view-toggle');
  setPhoneMode(phonePref ?? window.matchMedia(PHONE_QUERY).matches);
  b.addEventListener('click', () => {
    phonePref = !$('output').classList.contains('phone-mode');
    setPhoneMode(phonePref);
  });
}

// After "Done" the call screen is gone and the callers are back in front.
function phoneDone(): void {
  phone?.stop();
  phone = undefined;
  $('phone-view').innerHTML = '<p class="note">Done. Pick another caller to see another call.</p>';
  $('pick').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  $<HTMLButtonElement>('scenario-buttons').querySelector<HTMLButtonElement>('.scenario-card')?.focus();
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// Back to the tiles, with the first tile focused.
function pickAnother(): void {
  $('pick').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  $<HTMLButtonElement>('scenario-buttons').querySelector<HTMLButtonElement>('.scenario-card')?.focus();
}

const SLOT_FIELDS: readonly { id: string; label: string }[] = [
  { id: 'name', label: 'Name (answer to "May I have your name?")' },
  { id: 'target', label: 'Who they want to reach' },
  { id: 'reason', label: 'What the call is about (the spoken reason)' },
  { id: 'source', label: 'How they got the number' },
  { id: 'callback', label: 'Callback number or how to reach them' },
];

function formHtml(): string {
  return (
    '<section class="panel" id="pick"><h2>Pick a caller</h2><p class="note">Everything here is simulated: fictional numbers, fixture lookups, no phone, no paid service. Tap a tile and the operator takes the call. New here? <a href="/pitch.html">Watch the 2 minute pitch</a>.</p>' +
    '<div id="scenario-buttons" class="scenario-grid"></div><p id="pick-hint" class="pick-hint" aria-live="polite"></p>' +
    '<p><button id="own-toggle" type="button" class="small" aria-expanded="false" aria-controls="own-caller">Make your own caller</button></p></section>' +
    '<div id="own-caller" hidden>' +
    '<section class="panel"><h2>Edit the caller</h2>' +
    '<div id="call-form"><div class="row"><div><label for="f-number">Caller number</label><input id="f-number" type="text" inputmode="tel" autocomplete="off" value="+14045550100"></div>' +
    '<div><label for="f-stir">Caller ID verification (simulated lookup)</label><select id="f-stir"><option value="A">A</option><option value="B">B</option><option value="C">C</option>' +
    '<option value="failed">failed</option><option value="not_available" selected>not available</option></select></div>' +
    '<div><label for="f-ftc">FTC complaints (simulated, unverified consumer reports)</label><input id="f-ftc" type="number" min="0" max="999" value="0"></div></div>' +
    '<p><label class="check"><input id="f-lookups" type="checkbox" checked> Lookups available (turn off to see the rules-only fallback)</label></p>' +
    '<p><label class="check"><input id="f-network" type="checkbox"> Scam network flagged this number (simulated data)</label></p>' +
    SLOT_FIELDS.map((f) => '<label for="a-' + f.id + '">' + escapeHtml(f.label) + '</label><input id="a-' + f.id + '" type="text" maxlength="300" autocomplete="off">').join('') +
    '<label for="f-codes">Access codes the caller tries (up to 3, separated by commas)</label><input id="f-codes" type="text" autocomplete="off">' +
    '<p class="note">Demo code for this simulator only: <code id="demo-code"></code>. It is public and opens nothing real.</p>' +
    '<p><button id="play-call" type="button" class="small primary">Play the call</button></p></div></section>' +
    '<section class="panel"><h2>Or send a text</h2><label for="f-text">Text message</label><textarea id="f-text" maxlength="1000"></textarea>' +
    '<p class="note">Links are read as text. Nothing is opened, fetched or previewed.</p><p><button id="play-text" type="button" class="small primary">Review the text</button></p></section>' +
    '</div>' +
    '<div id="output" aria-live="polite"></div>'
  );
}

// Each tile: a short title (always part of the full title, so the name a screen reader says contains the words on the tile), an icon,
// and a one line caption that is the tile's description and the hint under the selected tile. The full titles still come from the server.
const CARD_CAPTIONS: Readonly<Record<string, { short: string; caption: string; icon: IconName; kind: string }>> = {
  'valid-code': { short: 'Valid access code', caption: 'Family gives the code and walks right in.', icon: 'key', kind: 'Call' },
  'no-code': { short: 'Caller without a code', caption: 'Wrong codes, still screened, never dropped.', icon: 'wrong', kind: 'Call' },
  'real-sounding': { short: 'Real-sounding caller', caption: 'A clinic calls. You decide.', icon: 'calls', kind: 'Call' },
  'soft-scam': { short: 'Soft scam', caption: 'Polite pitch. No decoy, your call.', icon: 'help', kind: 'Call' },
  'hard-scam': { short: 'Hard scam', caption: 'The scary one. Watch the ghost handle it.', icon: 'scam', kind: 'Call' },
  'friendly-then-gift-cards': { short: 'Friendly at first', caption: 'Sounds like the bank. Then asks for gift cards.', icon: 'decisions', kind: 'Call' },
  'voice-clone': { short: 'Cloned family voice', caption: 'Sounds like your grandson. Doesn\'t know the code.', icon: 'confuse', kind: 'Call' },
  'leaked-code': { short: 'Leaked code', caption: 'A leaked code and a cloned voice. The family question stops it.', icon: 'protect', kind: 'Call' },
  'text-scam': { short: 'A scam text', caption: 'A text with a link. Nothing is opened.', icon: 'texts', kind: 'Text' },
  'text-lookalike': { short: 'Lookalike delivery text', caption: 'A parcel text with a lookalike domain.', icon: 'where', kind: 'Text' },
  'text-tap-lookalike': { short: 'Tap a lookalike link', caption: 'You tap a copycat link. The ghost checks it first.', icon: 'links', kind: 'Text' },
  'text-approved-link': { short: 'Site you approved', caption: 'A clinic text with a link to an approved site.', icon: 'check', kind: 'Text' },
};

function shortTitle(s: SimScenario): string {
  return CARD_CAPTIONS[s.id]?.short ?? (s.title.split(' (')[0] ?? s.title);
}

function captionOf(s: SimScenario): string {
  return CARD_CAPTIONS[s.id]?.caption ?? s.blurb;
}

function cardHtml(s: SimScenario): string {
  const c = CARD_CAPTIONS[s.id] ?? { short: shortTitle(s), caption: s.blurb, icon: 'calls' as IconName, kind: s.kind === 'text' ? 'Text' : 'Call' };
  const descId = 'cap-' + s.id;
  return (
    '<button type="button" class="scenario-card" data-scenario="' + escapeHtml(s.id) + '" aria-label="' + escapeHtml(s.title) + '" aria-describedby="' + escapeHtml(descId) + '" aria-pressed="false">' +
    badge(c.icon) +
    '<span class="card-text"><span class="card-title" aria-hidden="true">' + escapeHtml(c.short) + '</span><span class="tag" aria-hidden="true">' + c.kind + '</span></span>' +
    '<span class="visually-hidden" id="' + escapeHtml(descId) + '">' + escapeHtml(c.caption) + '</span></button>'
  );
}function fillForm(input: SimCallInput): void {
  $<HTMLInputElement>('f-number').value = input.number;
  $<HTMLSelectElement>('f-stir').value = input.lookups.stir;
  $<HTMLInputElement>('f-ftc').value = String(input.lookups.ftcCount);
  $<HTMLInputElement>('f-lookups').checked = input.lookups.available;
  $<HTMLInputElement>('f-network').checked = input.networkFlagged;
  for (const f of SLOT_FIELDS) $<HTMLInputElement>('a-' + f.id).value = input.answers[f.id as keyof typeof input.answers] ?? '';
  $<HTMLInputElement>('f-codes').value = input.codeAttempts.join(', ');
  extras = {
    lineType: input.lookups.lineType,
    carrier: input.lookups.carrier,
    callerName: input.lookups.callerName,
    issuedIn: input.lookups.issuedIn,
    liveLines: input.liveLines,
    callerWords: input.callerWords,
    familyPhrase: input.familyPhrase,
    phraseAnswers: input.phraseAnswers,
  };
}

function readForm(): SimCallInput {
  const answers = Object.fromEntries(SLOT_FIELDS.map((f) => [f.id, $<HTMLInputElement>('a-' + f.id).value])) as unknown as SimCallInput['answers'];
  return {
    number: $<HTMLInputElement>('f-number').value,
    lookups: {
      available: $<HTMLInputElement>('f-lookups').checked,
      stir: $<HTMLSelectElement>('f-stir').value as SimCallInput['lookups']['stir'],
      lineType: extras.lineType as SimCallInput['lookups']['lineType'],
      carrier: extras.carrier,
      callerName: extras.callerName,
      issuedIn: extras.issuedIn,
      ftcCount: Number($<HTMLInputElement>('f-ftc').value) || 0,
    },
    answers,
    codeAttempts: $<HTMLInputElement>('f-codes').value.split(',').map((s) => s.trim()).filter((s) => s.length > 0).slice(0, 3),
    networkFlagged: $<HTMLInputElement>('f-network').checked,
    ...(extras.liveLines !== undefined ? { liveLines: extras.liveLines } : {}),
    ...(extras.callerWords !== undefined ? { callerWords: extras.callerWords } : {}),
    ...(extras.familyPhrase === true ? { familyPhrase: true as const } : {}),
    ...(extras.phraseAnswers !== undefined ? { phraseAnswers: extras.phraseAnswers } : {}),
    ...(extras.realGrandson === true ? { realGrandson: true as const } : {}),
  };
}

async function post(path: string, body: unknown): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return (await res.json()) as { ok: boolean; result?: unknown; error?: string };
  } catch {
    return { ok: false, error: 'The line went quiet and I could not reach the simulator server. Start it with npm run dev:server, then try again.' };
  }
}

function showError(message: string): void {
  $('output').innerHTML = '<p class="error" role="alert">' + escapeHtml(message) + '</p>';
}

// Show the owner card with a live countdown and working buttons. The decision
// is made in this page only (simulated).
function mountCard(host: HTMLElement, first: CallRecord, myRun: number): (next: CallRecord) => void {
  let call: CallRecord = { ...first, holdStartedAt: Date.now() };
  const draw = (): void => {
    if (myRun !== runId) return;
    const card = buildReviewCard(call, Date.now());
    host.innerHTML = '<h2>The owner\'s review card (simulated)</h2>' + renderReviewCard(card, { guardButtons: false }) + '<div class="cord-bay" aria-live="polite"></div>';
    const bay = host.querySelector('.cord-bay');
    if (bay && call.decided) {
      if (call.decided.action === 'connect') bay.innerHTML = cordSvg;
      if (call.decided.action === 'block') bay.innerHTML = pulledCordSvg;
    }
    host.querySelectorAll<HTMLButtonElement>('button[data-decision]').forEach((b) =>
      b.addEventListener('click', () => {
        const action = b.dataset['decision'];
        if (!isOwnerAction(action)) return;
        const r = applyDecision(call, action, Date.now(), 'owner');
        if (r.ok) call = r.call;
        draw();
      }),
    );
  };
  draw();
  if (call.status === 'on_hold') {
    const tick = (): void => {
      if (myRun !== runId || call.status === 'decided') return;
      if (Date.now() - call.holdStartedAt >= HOLD_LIMIT_MS) {
        const r = applyDecision(call, timeoutAction(call.recommendation.action), Date.now(), 'timeout');
        if (r.ok) call = r.call;
        draw();
        return;
      }
      draw();
      timers.push(window.setTimeout(tick, 1000));
    };
    timers.push(window.setTimeout(tick, 1000));
  }
  return (next) => {
    call = next;
    draw();
  };
}

function showOutput(): void {
  const out = $('output');
  const top = out.getBoundingClientRect().top;
  if (top >= 0 && top < 160) return;
  out.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}

function markSelected(id: string | undefined): void {
  document.querySelectorAll<HTMLButtonElement>('.scenario-card').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset['scenario'] === id)));
  const s = scenarios.find((x) => x.id === id);
  const hint = document.getElementById('pick-hint');
  if (hint) hint.textContent = s === undefined ? '' : shortTitle(s) + ': ' + captionOf(s);
}

async function playCall(scenarioId?: string): Promise<void> {
  clearTimers();
  const myRun = ++runId;
  const r = await post('/api/sim/call', readForm());
  if (!r.ok || r.result === undefined) return showError(r.error ?? 'I dropped that call. Check the number and the answers, then play it again.');
  const result = r.result as SimCallResult;
  const out = $('output');
  out.innerHTML =
    toggleHtml() + '<div class="result-top"><div id="decision"></div></div>' +
    '<details id="see-details" class="see-details"><summary>See the details</summary><div class="see-details-body"><div id="verdict-details"></div>' +
    '<section class="panel transcript"><h2>The call</h2><p class="banner-sim"><strong>Simulated call.</strong>' + (scenarioId === CLONE_ID || scenarioId === LEAKED_ID ? ' These are typed words standing in for a cloned voice. No real voice, audio or model output is used.' : '') + '</p><ul class="chat" id="chat" tabindex="0" aria-label="Call transcript"></ul></section>' +
    '<div id="guard-wrap" hidden></div><div id="owner-card-wrap"><section class="panel" id="owner-card"></section></div><div id="decoy"></div><div id="report"></div></div></details>' +
    phoneHostHtml() + '<p><button id="again" type="button" class="small">Play another caller</button></p>' +
    '<p class="note">See what the owner sees after a call: <a class="btn-link" href="/owner.html?demo=1">Try the owner desk with demo data</a></p>';
  wirePhoneToggle();
  const seeDetails = $<HTMLDetailsElement>('see-details');
  seeDetails.open = detailsPref;
  seeDetails.addEventListener('toggle', () => {
    detailsPref = seeDetails.open;
  });
  phone = startCallScreen($('phone-view'), result, { onDone: phoneDone });
  $('decision').innerHTML = renderScreening();
  $('decoy').hidden = true;
  $('report').hidden = true;
  $('owner-card').hidden = true;
  $('again').addEventListener('click', pickAnother);
  // In the phone view the call screen is what the visitor came to see: bring it to the top with its heading focused.
  if ($('output').classList.contains('phone-mode')) bringIntoView($('phone-view'));
  else showOutput();
  const chat = $('chat');
  const finish = (): void => {
    if (myRun !== runId) return;
    $('decision').innerHTML = renderResultTop(result, scenarioId);
    $('verdict-details').innerHTML = renderVerdictDetails(result, scenarioId);
    $('decision').querySelector<HTMLButtonElement>('button[data-next]')?.addEventListener('click', (e) => {
      const kind = (e.currentTarget as HTMLButtonElement).dataset['next'];
      if (kind === 'another') return pickAnother();
      // The report and the review card sit inside See the details: open it, then go to the one that was asked for.
      $<HTMLDetailsElement>('see-details').open = true;
      $(kind === 'report' ? 'report' : 'owner-card').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    });
    $('verdict-details').querySelector<HTMLButtonElement>('button[data-play]')?.addEventListener('click', (e) => {
      const target = (e.currentTarget as HTMLButtonElement).dataset['play'];
      if (target !== undefined) runScenario(target);
    });
    $('verdict-details').querySelector<HTMLButtonElement>('button[data-real-grandson]')?.addEventListener('click', () => {
      // The same caller, now the real grandson who knows the phrase. The answer is filled in by the server, never sent from here.
      extras = { ...extras, realGrandson: true };
      void playCall(scenarioId).finally(() => {
        extras = { ...extras, realGrandson: undefined };
      });
    });
    $('decoy').innerHTML = renderDecoyNote(result);
    $('decoy').hidden = false;
    if (result.report !== undefined) {
      mountReportPanel($('report'), result.report, {}, { allowMarkFiled: false });
      $('report').hidden = false;
    }
    $('owner-card').hidden = false;
    const setCall = mountCard($('owner-card'), result.call, myRun);
    const guardCall = result.call.guard;
    if (guardCall !== undefined && guardCall.hits.length > 0) {
      const panel = $('guard-wrap');
      panel.innerHTML = renderGuardTimeline(result.call.id, result.steps);
      panel.hidden = false;
      let current = result.call;
      wireGuardButtons(panel, async (_id, hitId, kind) => {
        if (current.guard === undefined) return '';
        current = { ...current, guard: respondToHit(current.guard, hitId, kind, Date.now()) };
        setCall(current);
        return kind === 'end'
          ? SIM_END_MESSAGE
          : SIM_KNOWN_MESSAGE;
      });
    }
  };
  const gap = Math.min(300, Math.floor(3000 / Math.max(1, result.steps.length)));
  result.steps.forEach((step, i) => {
    const show = (): void => {
      if (myRun !== runId) return;
      chat.insertAdjacentHTML('beforeend', renderStep(step));
      chat.lastElementChild?.scrollIntoView?.({ block: 'nearest' });
      if (i === result.steps.length - 1) finish();
    };
    if (reduceMotion) show();
    else timers.push(window.setTimeout(show, (i + 1) * gap));
  });
}
async function playText(): Promise<void> {
  clearTimers();
  runId += 1;
  const r = await post('/api/sim/text', { text: $<HTMLTextAreaElement>('f-text').value });
  if (!r.ok || r.result === undefined) return showError(r.error ?? 'I could not read that text. Paste the message and try again.');
  $('output').innerHTML = toggleHtml() + '<div class="sim-extra">' + renderTextResult(r.result as SimTextResult) + '</div>' + phoneHostHtml();
  wirePhoneToggle();
  phone = startTextScreen($('phone-view'), r.result as SimTextResult);
  if ($('output').classList.contains('phone-mode')) bringIntoView($('phone-view'));
}

async function init(): Promise<void> {
  if (!root) return;
  root.classList.add('wide');
  root.innerHTML = masthead('Judge simulator: play a caller, no phone needed') + formHtml();
  try {
    const res = await fetch('/api/sim/scenarios');
    const data = (await res.json()) as { demoCode: string; scenarios: SimScenario[] };
    demoCode = data.demoCode;
    scenarios = data.scenarios;
  } catch {
    showError('The line went quiet and I could not reach the simulator server. Start it with npm run dev:server, then reload.');
    return;
  }
  $('demo-code').textContent = demoCode;
  const buttons = $('scenario-buttons');
  buttons.innerHTML = scenarios.map(cardHtml).join('');
  const run = (id: string | undefined): void => {
    const s = scenarios.find((x) => x.id === id);
    if (!s) return;
    markSelected(s.id);
    if (s.kind === 'text' && s.text !== undefined) {
      $<HTMLTextAreaElement>('f-text').value = s.text;
      void playText();
    } else if (s.call) {
      fillForm(s.call);
      void playCall(s.id);
    }
  };
  runScenario = run;
  buttons.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((b) => b.addEventListener('click', () => run(b.dataset['scenario'])));
  const toggle = $<HTMLButtonElement>('own-toggle');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    $('own-caller').hidden = !open;
    toggle.textContent = open ? 'Hide the caller form' : 'Make your own caller';
  });
  const wanted = new URLSearchParams(window.location.search).get('play');
  if (wanted !== null) {
    // Arrived from the home page: show the result first, with the other callers below it.
    root.insertBefore($('output'), $('pick'));
    run(wanted);
  }  $('play-call').addEventListener('click', () => void playCall());
  $('play-text').addEventListener('click', () => void playText());
}

void init();
