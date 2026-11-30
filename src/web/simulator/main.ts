// Judge simulator page. Public, no login. The server plays the call through
// the real engine; this page shows the screening step by step, the decision
// with its reasons, and the owner's review card with working buttons. All of it
// is simulated and nothing is stored.
import '../shared/switchboard.css';
import { masthead, cordSvg, pulledCordSvg } from '../shared/art.js';
import { renderReviewCard, escapeHtml } from '../owner/render.js';
import { buildReviewCard } from '../../owner/card.js';
import { applyDecision, timeoutAction, HOLD_LIMIT_MS, isOwnerAction, type CallRecord } from '../../owner/calls.js';
import type { SimCallInput, SimCallResult, SimTextResult } from '../../server/simulator.js';
import type { SimScenario } from '../../server/sim-scenarios.js';
import { renderDecision, renderDecoyNote, renderStep, renderTextResult } from './render.js';
import { renderReportPanel, wireReportPanel } from '../owner/render-report.js';

const root = document.getElementById('sim-app');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Extras {
  lineType?: string;
  carrier?: string;
  callerName?: string;
  issuedIn?: string;
}

let demoCode = '';
let scenarios: readonly SimScenario[] = [];
let extras: Extras = {};
let runId = 0;
let timers: number[] = [];

function clearTimers(): void {
  timers.forEach((t) => window.clearTimeout(t));
  timers = [];
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const SLOT_FIELDS: readonly { id: string; label: string }[] = [
  { id: 'name', label: 'Name (answer to "May I have your name?")' },
  { id: 'target', label: 'Who they want to reach' },
  { id: 'reason', label: 'What the call is about (the spoken reason)' },
  { id: 'source', label: 'How they got the number' },
  { id: 'callback', label: 'Callback number or how to reach them' },
];

function formHtml(): string {
  return (
    '<section class="panel"><h2>1. Pick a caller</h2><p class="note">Everything here is simulated: fictional numbers, fixture lookups, no phone, no paid service.</p>' +
    '<div id="scenario-buttons" class="row"></div></section>' +
    '<section class="panel"><h2>2. Edit the caller (optional)</h2>' +
    '<div id="call-form"><div class="row"><div><label for="f-number">Caller number</label><input id="f-number" type="text" inputmode="tel" autocomplete="off" value="+14045550100"></div>' +
    '<div><label for="f-stir">Caller ID verification (simulated lookup)</label><select id="f-stir"><option value="A">A</option><option value="B">B</option><option value="C">C</option>' +
    '<option value="failed">failed</option><option value="not_available" selected>not available</option></select></div>' +
    '<div><label for="f-ftc">FTC complaints (simulated, unverified consumer reports)</label><input id="f-ftc" type="number" min="0" max="999" value="0"></div></div>' +
    '<p><label><input id="f-lookups" type="checkbox" checked> Lookups available (turn off to see the rules-only fallback)</label></p>' +
    '<p><label><input id="f-network" type="checkbox"> Scam network flagged this number (simulated data)</label></p>' +
    SLOT_FIELDS.map((f) => '<label for="a-' + f.id + '">' + escapeHtml(f.label) + '</label><input id="a-' + f.id + '" type="text" maxlength="300" autocomplete="off">').join('') +
    '<label for="f-codes">Access codes the caller tries (up to 3, separated by commas)</label><input id="f-codes" type="text" autocomplete="off">' +
    '<p class="note">Demo code for this simulator only: <code id="demo-code"></code>. It is public and opens nothing real.</p>' +
    '<p><button id="play-call" type="button" class="small primary">Play the call</button></p></div></section>' +
    '<section class="panel"><h2>Or send a text</h2><label for="f-text">Text message</label><textarea id="f-text" maxlength="1000"></textarea>' +
    '<p class="note">Links are read as text. Nothing is opened, fetched or previewed.</p><p><button id="play-text" type="button" class="small primary">Review the text</button></p></section>' +
    '<div id="output" aria-live="polite"></div>'
  );
}

function fillForm(input: SimCallInput): void {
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
  };
}

async function post(path: string, body: unknown): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return (await res.json()) as { ok: boolean; result?: unknown; error?: string };
  } catch {
    return { ok: false, error: 'Could not reach the simulator server. Start it with npm run dev:server.' };
  }
}

function showError(message: string): void {
  $('output').innerHTML = '<p class="error" role="alert">' + escapeHtml(message) + '</p>';
}

// Show the owner card with a live countdown and working buttons. The decision
// is made in this page only (simulated).
function mountCard(host: HTMLElement, first: CallRecord, myRun: number): void {
  let call: CallRecord = { ...first, holdStartedAt: Date.now() };
  const draw = (): void => {
    if (myRun !== runId) return;
    const card = buildReviewCard(call, Date.now());
    host.innerHTML = '<h2>The owner\'s review card (simulated)</h2>' + renderReviewCard(card) + '<div class="cord-bay" aria-live="polite"></div>';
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
}

async function playCall(): Promise<void> {
  clearTimers();
  const myRun = ++runId;
  const r = await post('/api/sim/call', readForm());
  if (!r.ok || r.result === undefined) return showError(r.error ?? 'The simulator could not run that call.');
  const result = r.result as SimCallResult;
  const out = $('output');
  out.innerHTML =
    '<section class="panel"><h2>3. The call</h2><p class="banner-sim"><strong>Simulated call.</strong></p><ul class="chat" id="chat" aria-label="Call transcript"></ul></section>' +
    '<div id="decision"></div><div id="decoy"></div><div id="report"></div><section class="panel" id="owner-card"></section>';
  $('decision').hidden = true;
  $('decoy').hidden = true;
  $('report').hidden = true;
  $('owner-card').hidden = true;
  const chat = $('chat');
  const finish = (): void => {
    if (myRun !== runId) return;
    $('decision').innerHTML = renderDecision(result);
    $('decision').hidden = false;
    $('decoy').innerHTML = renderDecoyNote(result);
    $('decoy').hidden = false;
    if (result.report !== undefined) {
      $('report').innerHTML = renderReportPanel(result.report, {}, { allowMarkFiled: false });
      wireReportPanel($('report'));
      $('report').hidden = false;
    }
    $('owner-card').hidden = false;
    mountCard($('owner-card'), result.call, myRun);
  };
  result.steps.forEach((step, i) => {
    const show = (): void => {
      if (myRun !== runId) return;
      chat.insertAdjacentHTML('beforeend', renderStep(step));
      if (i === result.steps.length - 1) finish();
    };
    if (reduceMotion) show();
    else timers.push(window.setTimeout(show, i * 550));
  });
}

async function playText(): Promise<void> {
  clearTimers();
  runId += 1;
  const r = await post('/api/sim/text', { text: $<HTMLTextAreaElement>('f-text').value });
  if (!r.ok || r.result === undefined) return showError(r.error ?? 'The simulator could not review that text.');
  $('output').innerHTML = renderTextResult(r.result as SimTextResult);
}

async function init(): Promise<void> {
  if (!root) return;
  root.innerHTML = masthead('Judge simulator: play a caller, no phone needed') + formHtml();
  try {
    const res = await fetch('/api/sim/scenarios');
    const data = (await res.json()) as { demoCode: string; scenarios: SimScenario[] };
    demoCode = data.demoCode;
    scenarios = data.scenarios;
  } catch {
    showError('Could not reach the simulator server. Start it with npm run dev:server, then reload.');
    return;
  }
  $('demo-code').textContent = demoCode;
  const buttons = $('scenario-buttons');
  buttons.innerHTML = scenarios
    .map((s) => '<div><button type="button" class="small" data-scenario="' + escapeHtml(s.id) + '">' + escapeHtml(s.title) + '</button><p class="note">' + escapeHtml(s.blurb) + '</p></div>')
    .join('');
  buttons.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((b) =>
    b.addEventListener('click', () => {
      const s = scenarios.find((x) => x.id === b.dataset['scenario']);
      if (!s) return;
      if (s.kind === 'text' && s.text !== undefined) {
        $<HTMLTextAreaElement>('f-text').value = s.text;
        void playText();
      } else if (s.call) {
        fillForm(s.call);
        void playCall();
      }
    }),
  );
  $('play-call').addEventListener('click', () => void playCall());
  $('play-text').addEventListener('click', () => void playText());
}

void init();
