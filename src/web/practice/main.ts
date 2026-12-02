// Spot the scam practice page (Requirement 30). It asks the server for the items once (the real engine's verdicts are
// already in them), plays 8 rounds in the browser and keeps the score in memory only. No timers, no sound, no storage.
import '../shared/switchboard.css';
import '../shared/call.css';
import './practice.css';
import type { PracticeItem } from '../../server/practice.js';
import { escapeHtml } from '../owner/render.js';
import { pickRounds, renderPractice, type PracticeView } from './render.js';

const root = document.getElementById('practice-app');
let pool: readonly PracticeItem[] = [];
let rounds: PracticeItem[] = [];
let total = 8;
let index = 0;
let score = 0;

function draw(v: PracticeView): void {
  if (root === null) return;
  root.innerHTML = renderPractice(v);
  document.getElementById('cs-heading')?.focus({ preventScroll: false });
  root.querySelectorAll<HTMLButtonElement>('button[data-pr]').forEach((b) =>
    b.addEventListener('click', () => {
      const act = b.dataset['pr'];
      const item = rounds[index];
      if (act === 'again') start();
      else if (item === undefined) return;
      else if (act === 'real' || act === 'scam') {
        if (act === item.label) score += 1;
        draw({ phase: 'answered', index, total, item, answer: act, score, size: 0 });
      } else if (act === 'next') {
        index += 1;
        const next = rounds[index];
        if (next === undefined) draw({ phase: 'done', index, total, item, score, size: 0 });
        else draw({ phase: 'ask', index, total, item: next, score, size: 0 });
      }
    }),
  );
}

function start(): void {
  rounds = pickRounds(pool, total, Math.random);
  index = 0;
  score = 0;
  const first = rounds[0];
  if (first === undefined) return;
  total = rounds.length;
  draw({ phase: 'ask', index, total, item: first, score, size: 0 });
}

async function load(): Promise<void> {
  if (root === null) return;
  try {
    const res = await fetch('/api/practice/items');
    const json = (await res.json()) as { ok?: boolean; items?: PracticeItem[]; rounds?: number; error?: string };
    if (!res.ok || json.items === undefined) throw new Error(json.error ?? 'The practice could not start.');
    pool = json.items;
    total = json.rounds ?? 8;
    start();
  } catch (e) {
    root.innerHTML = '<div class="cs"><div class="cs-main"><h1 class="cs-heading">Practice could not start</h1><p role="alert">' +
      escapeHtml(e instanceof Error ? e.message : 'Try again in a moment.') + '</p><a class="cs-btn cs-btn-quiet ck-link" href="/">Back to Ghost Operator</a></div></div>';
  }
}

void load();
