// Pure HTML for the call screen (Requirement 28). One stage on screen at a time. Every dynamic value is
// escaped, nothing here touches the DOM, and no decision text is made here: the verdict, the why, the
// timeout rule and the guard words come from the review card, the plain summary and labels.ts.
//
// It is a web page the owner opens from an alert. It does not replace the phone's own call screen.

import type { ReviewCard } from '../../owner/card.js';
import { baseStage, callStage, choiceOrder, pendingWarning, type CallStage, type CallView, type PendingWarning } from '../../owner/call-stage.js';
import { CALL_BACK_ADVICE } from '../../engine/guard.js';
import { escapeHtml as esc } from '../owner/render.js';
import { END_LABEL, KNOWN_LABEL, NEVER_HANGS_UP } from '../owner/render-guard.js';
import { ghostIcon, lampLabel } from '../shared/art.js';
import { phoneHtml } from '../shared/phone.js';
import { plainChoice, plainGuardLine, plainLamp, plainStatusFor, plainTextVerdict, plainTimeout, plainVerdict, verdictShape, type VerdictShape } from '../shared/labels.js';
import questionsJson from '../../../config/questions.json';

export type TextSize = 0 | 1 | 2;
export const TEXT_SIZE_NAMES: readonly string[] = ['Normal', 'Large', 'Largest'];

export interface ScreenLine {
  readonly who: 'operator' | 'caller';
  readonly text: string;
}

export interface CallScreenView extends CallView {
  readonly lines: readonly ScreenLine[];
  readonly secondsLeft: number;
  // The owner tapped "Block this number" and has not answered the one question yet.
  readonly confirming: boolean;
  readonly size: TextSize;
  // The full review card for "See the details", already made by the page that owns the buttons in it.
  readonly detailsHtml?: string;
  readonly detailsOpen?: boolean;
  readonly busy?: boolean;
}

export interface TextScreenView {
  readonly suspicious: boolean;
  readonly flags: readonly string[];
  readonly simulated: boolean;
  readonly confirming: boolean;
  readonly size: TextSize;
  // What the owner chose on this page. Nothing is sent anywhere by the simulator.
  readonly result?: 'blocked' | 'fine' | 'deleted';
  // A pasted email uses the same screen (Requirement 31): its heading and its two buttons are different.
  readonly kind?: 'text' | 'email';
  // Links in the text as guarded links (Requirement 29.14). The label is the domain, the href is /check.html?t=... and
  // never the raw address. With none given the screen shows no link at all, as before.
  readonly links?: readonly TextLink[];
}

export interface TextLink {
  readonly host: string;
  readonly href: string;
}

const BANK = (questionsJson as { questions: { slot: string; text: string }[] }).questions;

// The last line of the family phrase warning. That call already went to voicemail, so the live guard line does not fit.
export const PHRASE_NOTE = 'This call already went to voicemail. Nothing else happens unless you choose.';

const STAGE_HEADING: Readonly<Record<CallStage, string>> = {
  ghost: 'The ghost is answering',
  your_turn: 'Your turn',
  talking: 'You are talking',
  warning: 'Scam warning',
  after: 'After the call',
};

// Shapes, so no state is told by color alone. All are decorative; the words beside them carry the meaning.
export function shape(kind: VerdictShape | 'hand' | 'phone' | 'envelope' | 'ear' | 'done'): string {
  const open = '<svg class="cs-shape cs-shape-' + kind + '" viewBox="0 0 48 48" aria-hidden="true" focusable="false">';
  const paths: Record<string, string> = {
    check: '<circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="4"/><path d="M13 25l8 8 15-17" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
    question: '<circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="4"/><path d="M17 19c0-5 4-7 7-7s7 2 7 6c0 5-7 5-7 11" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round"/><circle cx="24" cy="37" r="2.8" fill="currentColor"/>',
    triangle: '<path d="M24 5L45 41H3z" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/><path d="M24 17v12" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><circle cx="24" cy="35" r="2.8" fill="currentColor"/>',
    hand: '<path d="M16 26V12a3 3 0 016 0v10m0-12a3 3 0 016 0v12m0-9a3 3 0 016 0v14c0 8-5 13-11 13s-9-3-12-9l-4-8a3 3 0 015-3l3 4" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
    phone: '<path d="M9 9c2-3 5-3 7 0l3 5c1 2 0 4-2 5l-1 1c2 4 5 7 9 9l1-1c1-2 3-3 5-2l5 3c3 2 3 5 0 7-6 5-17-1-24-9S4 14 9 9z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round"/>',
    envelope: '<rect x="5" y="10" width="38" height="28" rx="3" fill="none" stroke="currentColor" stroke-width="4"/><path d="M6 13l18 14 18-14" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>',
    ear: '<path d="M17 38c-4 0-6-3-6-6M33 20c0-8-4-13-10-13S13 12 13 20c0 6 4 7 5 12s6 6 9 3 2-6 6-9 0-6 0-6z" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
    done: '<circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="4"/><path d="M13 25l8 8 15-17" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
  };
  return open + (paths[kind] ?? '') + '</svg>';
}

function stageIcon(stage: CallStage): string {
  if (stage === 'ghost') return '<span class="cs-ghost">' + ghostIcon + '</span>';
  if (stage === 'your_turn') return shape('hand');
  if (stage === 'talking') return shape('phone');
  if (stage === 'warning') return shape('triangle');
  return shape('done');
}

function areaOf(card: ReviewCard): string | undefined {
  const v = card.rows.find((r) => r.key === 'issued')?.value;
  return v === undefined || v === 'not available' || v === '' ? undefined : v;
}

function lampHtml(card: ReviewCard): string {
  const cls = 'lamp-' + card.lamp.replace('_', '-') + (card.crackedLamp ? ' lamp-cracked' : '');
  const words = plainLamp(card.lamp) + (card.crackedLamp ? '. Cracked lamp: the caller ID did not check out.' : '');
  return '<p class="cs-lamp">' + lampLabel(cls, esc(words)) + '</p>';
}

function numberHtml(card: ReviewCard): string {
  const area = areaOf(card);
  return (
    '<p class="cs-number"><span class="cs-label">Caller</span> <strong>' + phoneHtml(card.callerNumber) + '</strong></p>' +
    (area === undefined ? '' : '<p class="cs-area">Number registered in ' + esc(area) + '</p>')
  );
}

export function renderLine(line: ScreenLine): string {
  const op = line.who === 'operator';
  return '<li class="cs-line ' + (op ? 'cs-op' : 'cs-caller') + '"><span class="cs-who">' + (op ? 'The ghost asks' : 'The caller says') + '</span> ' + esc(line.text) + '</li>';
}

export function statusOf(lines: readonly ScreenLine[]): string {
  const last = [...lines].reverse().find((l) => l.who === 'operator');
  return plainStatusFor(last?.text, BANK);
}

// The strongest plain reason the engine already gives (Requirement 45.12), then the first found fact, then a plain fallback.
function why(card: ReviewCard): string {
  return card.suggestion.reasons[0] ?? card.summary.found[0]?.text ?? 'We could not read any facts for this call.';
}

function btn(cls: string, attrs: string, label: string, disabled = false): string {
  return '<button type="button" class="cs-btn ' + cls + '" ' + attrs + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
}

function detailsBlock(v: CallScreenView): string {
  return '<details class="cs-details"' + (v.detailsOpen === true ? ' open' : '') + '><summary>See the details</summary><div class="cs-details-body">' + (v.detailsHtml ?? '') + '</div></details>';
}

function ghostBody(v: CallScreenView): string {
  return (
    numberHtml(v.card) + metaHtml(v.card, 'ghost') +
    '<p class="cs-status" role="status">' + esc(statusOf(v.lines)) + '</p>' +
    '<ol class="cs-lines" aria-label="What has been said so far">' + v.lines.map(renderLine).join('') + '</ol>' +
    '<div class="cs-actions">' + btn('cs-btn-quiet', 'data-choice="voicemail"', 'Send to voicemail', v.busy === true) + '</div>' +
    lampHtml(v.card)
  );
}

// The verdict is the heading (Requirement 45.12): its icon is the verdict shape, so a scam or a block never shows a check mark.
function verdictHeading(card: ReviewCard): string {
  const risk = card.suggestion.risk;
  return (
    '<h2 class="cs-heading cs-verdict cs-verdict-' + esc(risk) + '" id="cs-heading" tabindex="-1">' + shape(verdictShape(risk)) +
    '<span class="cs-verdict-word">' + esc(plainVerdict(risk)) + '</span></h2>' +
    '<p class="cs-why">' + esc(why(card)) + '</p>'
  );
}

// One slim line under the caller: the stage name and, for a made-up call, the Simulated chip.
function metaHtml(card: ReviewCard, stage: Exclude<CallStage, 'warning'>): string {
  return (
    '<p class="cs-meta">' + (stage === 'your_turn' || stage === 'after' ? '<span class="cs-stage">' + esc(STAGE_HEADING[stage]) + '</span>' : '') +
    (card.simulated ? '<span class="cs-chip banner-sim"><strong>Simulated</strong></span>' : '') + '</p>'
  );
}

function turnBody(v: CallScreenView): string {
  const card = v.card;
  if (v.confirming) {
    return (
      verdictHeading(card) +
      '<div class="cs-confirm" role="group" aria-labelledby="cs-confirm-title"><h3 id="cs-confirm-title" tabindex="-1">Block this number?</h3>' +
      '<p>Only block if you are sure. A real caller will not get through.</p>' +
      '<div class="cs-actions">' + btn('cs-btn-danger', 'data-confirm="yes"', 'Yes, block', v.busy === true) + btn('cs-btn-quiet', 'data-confirm="no"', 'No, go back') + '</div></div>'
    );
  }
  const order = choiceOrder(card.suggestion.risk, card.suggestion.action);
  return (
    verdictHeading(card) + numberHtml(card) + metaHtml(card, 'your_turn') +
    '<div class="cs-actions">' +
    order.map((c, i) => btn((i === 0 ? 'cs-btn-main' : 'cs-btn-quiet') + (c === 'block' ? ' cs-btn-block' : ''), 'data-choice="' + c + '"', plainChoice(c), v.busy === true)).join('') +
    '</div>' +
    '<p class="cs-timer">' + esc(plainTimeout(card.timeoutAction, v.secondsLeft)) + '</p>' +
    lampHtml(card) + detailsBlock(v)
  );
}

function talkingBody(v: CallScreenView): string {
  return (
    numberHtml(v.card) + metaHtml(v.card, 'talking') +
    '<p class="cs-guard">' + shape('ear') + '<span>' + esc(plainGuardLine(v.card.guard)) + '</span></p>' +
    '<div class="cs-actions">' + btn('cs-btn-main', 'data-act="over"', 'The call is over') + '</div>' + lampHtml(v.card) + detailsBlock(v)
  );
}

function afterBody(v: CallScreenView): string {
  // Answer first (Requirement 45.12): the verdict heading, one line of why, the caller, the buttons, then the lamp. The four part summary is in See the details.
  return (
    verdictHeading(v.card) + numberHtml(v.card) + metaHtml(v.card, 'after') +
    '<div class="cs-actions">' + btn('cs-btn-main', 'data-act="done"', 'Done') + '<a class="cs-btn cs-btn-quiet cs-link" href="/practice.html">Practice spotting scams</a></div>' +
    lampHtml(v.card) + detailsBlock(v)
  );
}
function warningDialog(w: PendingWarning): string {
  const whyText = w.why.split(CALL_BACK_ADVICE).join('').replace(/\s+/g, ' ').trim();
  const heard = w.kind === 'guard'
    ? '<p class="cs-heard-label">The words we heard:</p><blockquote class="cs-heard">&ldquo;' + esc(w.said) + '&rdquo;</blockquote>'
    : '';
  const buttons = w.kind === 'guard'
    ? btn('cs-btn-end cs-btn-xl', 'data-warn="end"', END_LABEL) + btn('cs-btn-known', 'data-warn="known"', KNOWN_LABEL)
    : btn('cs-btn-end cs-btn-xl', 'data-warn="details"', 'See the details') + btn('cs-btn-known', 'data-warn="known"', KNOWN_LABEL);
  return (
    '<div class="cs-warning" role="alertdialog" aria-modal="true" aria-labelledby="cs-warn-title" aria-describedby="cs-warn-desc">' +
    '<div class="cs-warning-inner">' +
    '<h2 id="cs-warn-title" tabindex="-1">' + shape('triangle') + '<span>Scam warning</span></h2>' +
    '<div id="cs-warn-desc">' + heard + '<p class="cs-warn-why">' + esc(whyText) + '</p>' +
    (w.callBack ? '<p class="cs-callback"><strong>' + esc(CALL_BACK_ADVICE) + '</strong></p>' : '') + '</div>' +
    '<div class="cs-actions">' + buttons + '</div>' +
    '<p class="cs-note">' + esc(w.kind === 'guard' ? NEVER_HANGS_UP : PHRASE_NOTE) + '</p>' +
    '</div></div>'
  );
}

function simBanner(sim: boolean): string {
  return sim ? '<p class="cs-meta"><span class="cs-chip banner-sim"><strong>Simulated</strong></span></p>' : '';
}

function toolsHtml(size: TextSize): string {
  const next = TEXT_SIZE_NAMES[(size + 1) % 3] ?? 'Normal';
  return (
    '<div class="cs-tools"><button type="button" class="cs-btn cs-btn-tool" data-act="size" aria-label="Larger text. Now ' + TEXT_SIZE_NAMES[size] + '. Tap for ' + next + '">' +
    'Larger text: ' + TEXT_SIZE_NAMES[size] + '</button></div>'
  );
}

export function renderCallScreen(v: CallScreenView): string {
  const stage = callStage(v);
  const under = baseStage(v);
  const w = pendingWarning(v);
  const heading = under === 'ghost' || under === 'talking'
    ? '<h2 class="cs-heading" id="cs-heading" tabindex="-1">' + stageIcon(under) + '<span>' + esc(STAGE_HEADING[under]) + '</span></h2>'
    : '';
  const body = under === 'ghost' ? ghostBody(v) : under === 'your_turn' ? turnBody(v) : under === 'talking' ? talkingBody(v) : afterBody(v);
  return (
    '<div class="cs cs-size-' + v.size + '" data-stage="' + stage + '" data-under="' + under + '" data-call-id="' + esc(v.card.callId) + '">' +
    '<div class="cs-main">' +
    heading + body + toolsHtml(v.size) +
    '</div>' +
    (w !== undefined ? warningDialog(w) : '') +
    '</div>'
  );
}

// Guarded links only (Requirement 29): the label is the domain and the address is a same-origin check page.
function linksHtml(links: readonly TextLink[] | undefined): string {
  if (links === undefined || links.length === 0) return '';
  return (
    '<div class="cs-links"><p class="cs-why">Links here. The ghost checks a link first.</p><ul class="cs-flags" aria-label="Links">' +
    links.map((l) => '<li><a class="cs-btn cs-btn-quiet cs-link" href="' + esc(l.href) + '">Check first: ' + esc(l.host) + '</a></li>').join('') +
    '</ul></div>'
  );
}

export function renderTextScreen(v: TextScreenView): string {
  const risk = v.suspicious ? 'high' : 'medium';
  const flags = v.flags.length > 0
    ? '<ul class="cs-flags" aria-label="Warning signs">' + v.flags.map((f) => '<li>' + shape('triangle') + '<span>' + esc(f) + '</span></li>').join('') + '</ul>'
    : '<p class="cs-why">We found no warning signs. That does not mean the ' + (v.kind === 'email' ? 'email' : 'text') + ' is safe.</p>';
  const email = v.kind === 'email';
  let actions: string;
  if (v.result !== undefined) {
    const done = v.result === 'blocked' ? 'Done. This sender is blocked.' : v.result === 'deleted' ? 'Delete it in your email app. Ghost Operator does not touch your mailbox.' : 'Done. We left it as it is.';
    actions = '<p class="cs-status" role="status">' + done + (v.simulated ? ' (Simulated: nothing was saved.)' : '') + '</p>';
  } else if (v.confirming) {
    actions =
      '<div class="cs-confirm" role="group" aria-labelledby="cs-confirm-title"><h3 id="cs-confirm-title" tabindex="-1">Block this sender?</h3>' +
      '<p>Only block if you are sure.</p><div class="cs-actions">' +
      btn('cs-btn-danger', 'data-text-confirm="yes"', 'Yes, block') + btn('cs-btn-quiet', 'data-text-confirm="no"', 'No, go back') + '</div></div>';
  } else {
    actions = '<div class="cs-actions">' + (email ? btn('cs-btn-block cs-btn-main', 'data-text="delete"', 'Delete it') : btn('cs-btn-block cs-btn-main', 'data-text="block"', 'Block this sender')) + btn('cs-btn-quiet', 'data-text="fine"', 'It is fine') + '</div>';
  }
  return (
    '<div class="cs cs-size-' + v.size + '" data-stage="text"><div class="cs-main">' +
    '<h2 class="cs-heading" id="cs-heading" tabindex="-1">' + shape('envelope') + '<span>' + (email ? 'An email arrived' : 'A text arrived') + '</span></h2>' +
    '<p class="cs-verdict cs-verdict-' + risk + '">' + shape(v.suspicious ? 'triangle' : 'question') + '<span class="cs-verdict-word">' + esc(plainTextVerdict(v.suspicious)) + '</span></p>' +
    '<p class="cs-why">We did not open the link.</p>' + simBanner(v.simulated) + flags + linksHtml(v.links) + actions + toolsHtml(v.size) +
    '</div></div>'
  );
}
