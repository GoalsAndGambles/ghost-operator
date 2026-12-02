// Pure HTML rendering for the owner review card. Every dynamic value goes
// through escapeHtml, and nothing here touches the DOM, so the output can be
// tested in plain node and reused by the judge simulator.

import type { ReviewCard } from '../../owner/card.js';
import { plainAction } from '../shared/labels.js';
import { renderSummary } from '../shared/summary.js';
import { renderCardGuard } from './render-guard.js';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function lampHtml(card: ReviewCard): string {
  const classes = ['lamp', 'lamp-' + card.lamp.replace('_', '-')];
  if (card.crackedLamp) classes.push('lamp-cracked');
  return (
    '<div class="jack-row">' +
    '<span class="' + classes.join(' ') + '" role="img" aria-label="' + escapeHtml(card.lampLabel) + '"></span>' +
    '<span class="lamp-text">' + escapeHtml(card.lampLabel) +
    (card.crackedLamp ? '. Cracked lamp: caller ID failed verification.' : '') +
    '</span>' +
    '</div>'
  );
}

// Who called (Requirement 35.15): first on the card, in large plain type. Every value is escaped; the phone data and the caller's words are untrusted.
function renderCallerSummary(summary: ReviewCard['callerSummary'], landmark: boolean): string {
  return (
    '<section class="caller-summary"' + (landmark ? ' aria-label="Who called"' : '') + '><h3>' + escapeHtml(summary.heading) + '</h3><dl>' +
    summary.rows.map((r) => '<div class="cs-row" data-key="' + escapeHtml(r.key) + '"><dt>' + escapeHtml(r.label) + '</dt><dd>' + escapeHtml(r.value) + '</dd></div>').join('') +
    '</dl></section>'
  );
}

// landmarks is false for the copy shown under "See the details" on the call screen (Requirement 28), so no
// region on the page repeats a name the detailed panels or the demo desk already use.
export function renderReviewCard(card: ReviewCard, opts: { readonly guardButtons?: boolean; readonly revokeButton?: boolean; readonly landmarks?: boolean } = {}): string {
  const landmarks = opts.landmarks !== false;
  const parts: string[] = [];
  parts.push('<article class="card" aria-label="Review card" data-call-id="' + escapeHtml(card.callId) + '">');
  if (card.simulated) {
    parts.push('<p class="banner-sim"><strong>Simulated call.</strong> Nothing here is a real call, real lookup or real caller.</p>');
  }
  parts.push(renderCallerSummary(card.callerSummary, landmarks));
  parts.push(lampHtml(card));
  parts.push('<p class="caller-number">Caller: <strong>' + escapeHtml(card.callerNumber) + '</strong></p>');
  if (card.guard !== undefined) parts.push(renderCardGuard(card.callId, card.guard, opts.guardButtons !== false, landmarks));
  parts.push(renderSummary(card.summary, { landmark: landmarks }));
  if (card.outcome === undefined) {
    parts.push('<p class="timer" aria-live="polite">' + card.secondsLeft + ' seconds left before the rules decide.</p>');
  }

  parts.push('<dl class="facts">');
  for (const row of card.rows) {
    parts.push(
      '<div class="fact" data-key="' + row.key + '"><dt>' + escapeHtml(row.label) + '</dt><dd>' + escapeHtml(row.value) +
        (row.warning ? '<p class="warn"><span aria-hidden="true">Warning: </span>' + escapeHtml(row.warning) + '</p>' : '') +
        '</dd></div>',
    );
  }
  parts.push('<div class="fact" data-key="said"><dt>What the caller said</dt><dd>');
  if (card.said.length === 0) {
    parts.push('nothing recorded');
  } else {
    parts.push('<ul class="said">' + card.said.map((t) => '<li>' + escapeHtml(t) + '</li>').join('') + '</ul>');
  }
  parts.push('</dd></div>');
  parts.push('</dl>');

  parts.push(
    '<section class="suggest"' + (landmarks ? ' aria-label="Suggested decision"' : '') + '><h3>Suggested decision: ' +
      escapeHtml(plainAction(card.suggestion.action)) +
      ' (risk ' + escapeHtml(card.suggestion.risk) + ')</h3><ul>' +
      card.suggestion.reasons.map((r) => '<li>' + escapeHtml(r) + '</li>').join('') +
      '</ul></section>',
  );

  if (card.outcome !== undefined) {
    parts.push('<p class="outcome" role="status">' + escapeHtml(card.outcome) + '</p>');
  }

  parts.push('<div class="buttons">');
  for (const b of card.buttons) {
    parts.push(
      '<button type="button" class="btn btn-' + b.action + '" data-decision="' + b.action + '"' +
        (b.enabled ? '' : ' disabled') + '>' + escapeHtml(b.label) + '</button>',
    );
  }
  parts.push('</div>');
  if (card.revokeCode !== undefined && opts.revokeButton === true) {
    parts.push(
      '<div class="revoke-box"><p class="note">The code is not revoked for you. If you think it has leaked, one tap revokes it and you can make a new one.</p>' +
        '<button type="button" class="btn btn-revoke" data-revoke-code="' + escapeHtml(card.revokeCode.id) + '">Revoke this code</button></div>',
    );
  }
  parts.push('</article>');
  return parts.join('');
}
