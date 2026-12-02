// Pure HTML for the Spot the scam practice page (Requirement 30). One item at a time. The page follows the call screen
// rules (20 px body, 32 px headings, 64 px full width buttons, a shape with every verdict word). It has no timer and no
// sound, and nothing is saved. Every dynamic value is escaped. Links in an item are plain text, never a live link.

import type { PracticeItem } from '../../server/practice.js';
import { shape } from '../call/render.js';
import { escapeHtml as esc } from '../owner/render.js';

export type PracticePhase = 'ask' | 'answered' | 'done';

export interface PracticeView {
  readonly phase: PracticePhase;
  readonly index: number;
  readonly total: number;
  readonly item: PracticeItem;
  readonly answer?: 'real' | 'scam';
  readonly score: number;
  readonly size: 0 | 1 | 2;
}

export const MISSED_LINE = 'The ghost missed this one too.';

export function scoreWords(score: number, total: number): string {
  return 'You spotted ' + score + ' of ' + total;
}

// Half real and half scam when the pool allows. `rand` is Math.random in the page and a fixed value in tests.
export function pickRounds(pool: readonly PracticeItem[], n: number, rand: () => number): PracticeItem[] {
  const shuffle = <T>(xs: readonly T[]): T[] => {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j] as T, a[i] as T];
    }
    return a;
  };
  const real = shuffle(pool.filter((p) => p.label === 'real'));
  const scam = shuffle(pool.filter((p) => p.label === 'scam'));
  const half = Math.floor(n / 2);
  let takeReal = Math.min(real.length, half);
  let takeScam = Math.min(scam.length, n - half);
  // If one side is short, the other fills the rounds.
  takeReal = Math.min(real.length, n - takeScam);
  takeScam = Math.min(scam.length, n - takeReal);
  return shuffle([...real.slice(0, takeReal), ...scam.slice(0, takeScam)]);
}

const KIND_WORDS: Readonly<Record<PracticeItem['kind'], string>> = { call: 'A call arrived', text: 'A text arrived', email: 'An email arrived' };
const KIND_NOUN: Readonly<Record<PracticeItem['kind'], string>> = { call: 'call', text: 'text', email: 'email' };

function btn(cls: string, attrs: string, label: string): string {
  return '<button type="button" class="cs-btn ' + cls + '" ' + attrs + '>' + esc(label) + '</button>';
}

function itemHtml(item: PracticeItem): string {
  const s = item.shown;
  if (s.kind === 'call') {
    return (
      '<p class="cs-number"><span class="cs-label">Caller</span> <strong>' + esc(s.number) + '</strong></p>' +
      '<ol class="cs-lines" aria-label="What the caller said">' +
      s.lines.map((l) => '<li class="cs-line cs-caller"><span class="cs-who">The caller says</span> ' + esc(l) + '</li>').join('') + '</ol>'
    );
  }
  if (s.kind === 'text') return '<blockquote class="pr-text">' + esc(s.text) + '</blockquote>';
  return (
    '<p><span class="cs-label">From</span> ' + esc(s.from) + '</p><p><span class="cs-label">Subject</span> ' + esc(s.subject) + '</p>' +
    '<blockquote class="pr-text">' + esc(s.body) + '</blockquote>'
  );
}

function ghostShape(item: PracticeItem): string {
  if (item.engine.flagged) return shape('triangle');
  return shape(item.engine.verdictWords === 'Not sure' ? 'question' : 'check');
}

function body(v: PracticeView): string {
  const item = v.item;
  if (v.phase === 'ask') {
    return (
      '<p class="pr-kind">' + shape('envelope') + '<span>' + esc(KIND_WORDS[item.kind]) + '</span></p>' + itemHtml(item) +
      '<p class="cs-why">Is it real, or a scam?</p>' +
      '<div class="cs-actions">' + btn('cs-btn-main', 'data-pr="real"', 'Real') + btn('cs-btn-main', 'data-pr="scam"', 'Scam') + '</div>'
    );
  }
  const said = v.answer ?? 'real';
  const right = said === item.label;
  const saidWord = said === 'scam' ? 'Scam' : 'Real';
  const was = item.label === 'scam' ? 'This was a scam.' : 'This was a real ' + KIND_NOUN[item.kind] + '.';
  const flags = item.engine.flags.length > 0
    ? '<ul class="cs-flags" aria-label="Red flags">' + item.engine.flags.map((f) => '<li>' + shape('triangle') + '<span>' + esc(f) + '</span></li>').join('') + '</ul>'
    : '<p class="cs-why">The ghost found no red flags.</p>';
  const last = v.index + 1 >= v.total;
  return (
    '<p class="cs-verdict cs-verdict-' + (right ? 'low' : 'high') + '" role="status">' + shape(right ? 'check' : 'triangle') +
    '<span class="cs-verdict-word">You said ' + saidWord + '. ' + (right ? 'That is right.' : 'That is not right.') + '</span></p>' +
    '<p class="cs-why">' + esc(was) + '</p>' +
    '<p class="pr-ghost">' + ghostShape(item) + '<span>The ghost says: ' + esc(item.engine.verdictWords) + '</span></p>' +
    (item.missed ? '<p class="pr-missed">' + esc(MISSED_LINE) + '</p>' : '') +
    flags +
    '<p class="cs-why"><strong>What to do:</strong> ' + esc(item.advice) + '</p>' +
    '<div class="cs-actions">' + btn('cs-btn-main', 'data-pr="next"', last ? 'See my score' : 'Next round') + '</div>'
  );
}

export function renderPractice(v: PracticeView): string {
  if (v.phase === 'done') {
    return (
      '<div class="cs cs-size-' + v.size + ' pr" data-stage="practice-done"><div class="cs-main">' +
      '<h1 class="cs-heading" id="cs-heading" tabindex="-1">' + shape('done') + '<span>' + esc(scoreWords(v.score, v.total)) + '</span></h1>' +
      '<p class="cs-why">No one gets every one. The ghost does not either. Nothing was saved, not here and not on the server.</p>' +
      '<div class="cs-actions">' + btn('cs-btn-main', 'data-pr="again"', 'Play again') + '<a class="cs-btn cs-btn-quiet ck-link" href="/">Back to Ghost Operator</a></div>' +
      '</div></div>'
    );
  }
  return (
    '<div class="cs cs-size-' + v.size + ' pr" data-stage="practice-' + v.phase + '"><div class="cs-main">' +
    '<p class="banner-sim"><strong>Practice.</strong> Made-up calls, texts and emails. Nothing is saved.</p>' +
    '<h1 class="cs-heading" id="cs-heading" tabindex="-1">' + shape('question') + '<span>Round ' + (v.index + 1) + ' of ' + v.total + '</span></h1>' +
    body(v) +
    '</div></div>'
  );
}
