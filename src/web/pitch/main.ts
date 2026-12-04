// The pitch page (Requirement 26). Wiring only: the DOM, one timer, keyboard, and the simulator loader.
// What each scene shows is decided in render.ts (and, for calls, by the real simulator API). Nothing
// plays until the visitor presses Play. With reduced motion nothing plays at all.
import '../shared/switchboard.css';
import '../shared/phone-display.js';
import './pitch.css';
import factsJson from './facts.json';
import type { PitchFacts } from '../../../scripts/pitch-facts-logic.mjs';
import { operatorSvg } from '../shared/art.js';
import { wireGuardButtons, SIM_END_MESSAGE, SIM_KNOWN_MESSAGE } from '../owner/render-guard.js';
import { SCENES, TOTAL_MS } from './scenes.js';
import { back, initialState, jump, next, restart, setReduced, start, tick, togglePlay, totalElapsedMs, type PlayerState } from './player.js';
import { renderPoster, renderScene } from './render.js';
import { createSimLoader, type SimEntry } from './sim.js';

const TICK_MS = 250;
const facts = factsJson as unknown as PitchFacts;

function clock(ms: number): string {
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function shell(): string {
  const ghost = operatorSvg.replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true" focusable="false"');
  return (
    '<header class="pitch-head"><div class="brand">' + ghost + '<h1>Ghost Operator <span>the 2 minute pitch</span></h1></div>' +
    '<p class="sim-chip"><strong>Simulated.</strong> Made-up callers. No phone.</p></header>' +
    '<div id="pitch-error" class="pitch-error" role="alert" hidden></div>' +
    '<main id="stage" class="stage" tabindex="-1"></main>' +
    '<nav class="controls" aria-label="Pitch controls">' +
    '<div class="control-row">' +
    '<button type="button" id="c-back" class="pitch-btn">Back</button>' +
    '<button type="button" id="c-play" class="pitch-btn primary">Play</button>' +
    '<button type="button" id="c-next" class="pitch-btn">Next</button>' +
    '<button type="button" id="c-restart" class="pitch-btn">Restart</button>' +
    '</div>' +
    '<p id="reduced-note" class="note" hidden>Reduced motion is on. Scenes change only when you press Next, Back or a scene number.</p>' +
    '<div class="progress-wrap"><div class="progress" role="progressbar" aria-label="Pitch progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="Not started"><span id="bar"></span></div>' +
    '<p id="progress-name" class="progress-name">Press Play to start</p></div>' +
    '<ol class="scene-list" aria-label="Scenes">' +
    SCENES.map((s, i) => '<li><button type="button" class="scene-btn" data-jump="' + i + '" aria-label="Scene ' + s.number + ': ' + s.title + '" title="' + s.title + '">' + s.number + '</button></li>').join('') +
    '</ol></nav>' +
    '<div id="announce" class="visually-hidden" aria-live="polite"></div>'
  );
}

function boot(root: HTMLElement): void {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  let state: PlayerState = initialState(mq.matches);
  const loader = createSimLoader(window.fetch.bind(window));
  const failed = new Set<string>();
  root.innerHTML = shell();

  const $ = <T extends HTMLElement>(id: string): T => root.querySelector<T>('#' + id) as T;
  const stage = $('stage');
  const playBtn = $<HTMLButtonElement>('c-play');
  const backBtn = $<HTMLButtonElement>('c-back');
  const bar = $('bar');
  const progress = root.querySelector<HTMLElement>('.progress') as HTMLElement;
  const nameEl = $('progress-name');
  const announce = $('announce');
  const errorBox = $('pitch-error');
  let timer: number | undefined;
  let last = 0;
  let announced = -2;

  function showError(): void {
    errorBox.hidden = false;
    errorBox.innerHTML = 'Something went wrong on this page, so the pitch cannot go on. <a href="/simulator.html">Try the simulator instead</a>.';
  }
  window.addEventListener('error', showError);
  window.addEventListener('unhandledrejection', showError);

  function snapshot(ids: readonly string[]): Record<string, SimEntry | undefined> {
    const out: Record<string, SimEntry | undefined> = {};
    for (const id of ids) out[id] = loader.peek(id) ?? (failed.has(id) ? { ok: false } : undefined);
    return out;
  }

  // Ask the simulator for a scene's data, redraw that scene when it arrives, and fetch the next one a scene ahead.
  function ensureData(index: number, redrawWhenDone: boolean): void {
    const scene = SCENES[index];
    if (scene === undefined) return;
    for (const id of scene.simScenarios) {
      if (loader.peek(id) !== undefined) continue;
      failed.delete(id);
      void loader.get(id).then((entry) => {
        if (!entry.ok) failed.add(id);
        if (redrawWhenDone && state.index === index) drawStage();
      });
    }
  }

  function applyCues(): void {
    const all = !state.playing;
    stage.classList.toggle('live', state.playing);
    stage.querySelectorAll<HTMLElement>('[data-at]').forEach((el) => {
      if (all || Number(el.dataset['at']) <= state.elapsedMs) {
        el.classList.add('on');
        el.removeAttribute('aria-hidden');
      } else if (!el.classList.contains('on')) {
        el.setAttribute('aria-hidden', 'true');
      }
    });
    if (all) stage.querySelectorAll<HTMLElement>('.swap-keep').forEach((el) => el.classList.add('stacked'));
    stage.querySelectorAll<HTMLElement>('[data-hide-at]').forEach((el) => {
      if (all && el.dataset['keep'] !== undefined) return;
      if (all || Number(el.dataset['hideAt']) <= state.elapsedMs) {
        el.classList.add('gone');
        el.setAttribute('aria-hidden', 'true');
      }
    });
  }

  function wireScene(): void {
    wireGuardButtons(stage, async (_c, _h, kind) => (kind === 'end' ? SIM_END_MESSAGE : SIM_KNOWN_MESSAGE));
    stage.querySelector<HTMLButtonElement>('button[data-play]')?.addEventListener('click', () => {
      const valid = stage.querySelector<HTMLElement>('#cue-valid');
      valid?.classList.add('on');
      valid?.removeAttribute('aria-hidden');
    });
  }

  function drawStage(): void {
    if (state.index < 0) {
      stage.innerHTML = renderPoster(state.reduced);
      stage.querySelector('#poster-play')?.addEventListener('click', () => navigate(start));
      return;
    }
    const scene = SCENES[state.index];
    if (scene === undefined) return;
    stage.innerHTML = renderScene(scene, { facts, sim: snapshot(scene.simScenarios), now: Date.now() });
    wireScene();
    applyCues();
  }

  function updateControls(): void {
    const started = state.index >= 0;
    playBtn.hidden = state.reduced;
    $('reduced-note').hidden = !state.reduced;
    playBtn.textContent = state.playing ? 'Pause' : 'Play';
    backBtn.disabled = !started;
    const total = state.reduced ? SCENES.length : TOTAL_MS;
    const done = state.reduced ? (started ? state.index + 1 : 0) : totalElapsedMs(state);
    const pct = Math.min(100, Math.round((done / total) * 100));
    bar.style.width = pct + '%';
    progress.setAttribute('aria-valuenow', String(pct));
    const scene = started ? SCENES[state.index] : undefined;
    const label = scene === undefined ? 'Press ' + (state.reduced ? 'Start' : 'Play') + ' to begin' : 'Scene ' + scene.number + ' of ' + SCENES.length + ': ' + scene.title;
    progress.setAttribute('aria-valuetext', label);
    nameEl.textContent = state.reduced || scene === undefined ? label : label + '  (' + clock(done) + ' of ' + clock(TOTAL_MS) + ')';
    root.querySelectorAll<HTMLButtonElement>('button[data-jump]').forEach((b) => {
      if (Number(b.dataset['jump']) === state.index) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
  }

  function sync(): void {
    if (state.playing && timer === undefined) {
      last = Date.now();
      timer = window.setInterval(onTick, TICK_MS);
    } else if (!state.playing && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  }

  function announceScene(): void {
    if (state.index === announced) return;
    announced = state.index;
    const scene = SCENES[state.index];
    if (scene !== undefined) announce.textContent = 'Scene ' + scene.number + ' of ' + SCENES.length + ': ' + scene.title;
  }

  function redraw(): void {
    drawStage();
    updateControls();
    announceScene();
    ensureData(state.index, true);
    ensureData(state.index + 1, false);
    sync();
  }

  function navigate(fn: (s: PlayerState) => PlayerState): void {
    const wasPoster = state.index < 0;
    state = fn(state);
    redraw();
    if (wasPoster && state.index >= 0) (state.reduced ? $('c-next') : playBtn).focus();
  }

  function onTick(): void {
    const now = Date.now();
    const dt = Math.min(1000, Math.max(0, now - last));
    last = now;
    const before = state.index;
    state = tick(state, dt);
    if (state.index !== before) {
      redraw();
    } else {
      applyCues();
      updateControls();
      sync();
    }
  }

  $('c-back').addEventListener('click', () => navigate(back));
  $('c-next').addEventListener('click', () => navigate(next));
  $('c-restart').addEventListener('click', () => navigate(restart));
  playBtn.addEventListener('click', () => navigate(togglePlay));
  root.querySelectorAll<HTMLButtonElement>('button[data-jump]').forEach((b) => b.addEventListener('click', () => navigate((s) => jump(s, Number(b.dataset['jump'])))));

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    const tag = t?.tagName ?? '';
    if (e.key === 'ArrowRight') {
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      navigate(next);
    } else if (e.key === 'ArrowLeft') {
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      navigate(back);
    } else if (e.key === ' ' || e.code === 'Space') {
      // A focused button or link already acts on Space by itself.
      if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'SUMMARY') return;
      e.preventDefault();
      navigate(togglePlay);
    }
  });

  mq.addEventListener('change', (e) => {
    state = setReduced(state, e.matches);
    redraw();
  });

  redraw();
}

const root = document.getElementById('pitch-app');
if (root) {
  try {
    boot(root);
  } catch {
    root.innerHTML = '<p class="pitch-error">Something went wrong on this page. <a href="/simulator.html">Try the simulator instead</a>.</p>';
  }
}
