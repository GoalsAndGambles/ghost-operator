// Pure HTML pieces for the judge simulator. Everything dynamic is escaped.

import { escapeHtml } from '../owner/render.js';
import type { SimCallResult, SimStep, SimTextResult } from '../../server/simulator.js';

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

export function renderDecision(result: SimCallResult): string {
  const d = result.decision;
  return (
    '<section class="panel" aria-label="Engine decision"><h2>Engine decision: ' +
    escapeHtml(ACTION_WORDS[d.action] ?? d.action) + ' (risk ' + escapeHtml(d.risk) + ')</h2>' +
    '<p>' + escapeHtml(result.summary) + '</p><h3>Reasons</h3><ul>' +
    d.reasons.map((r) => '<li>' + escapeHtml(r) + '</li>').join('') + '</ul>' +
    (result.missing.length > 0
      ? '<p class="note">Missing signals: ' + escapeHtml(result.missing.join(', ')) + '. The rules ran on what was left.</p>'
      : '') +
    '<p class="note">Every fact on the owner card below comes from the lookups or the caller\'s own words. ' +
    (result.reviewTextChecked ? 'The review text passed the grounding check.' : 'The review text FAILED the grounding check.') +
    '</p></section>'
  );
}

export function renderTextResult(result: SimTextResult): string {
  const r = result.review;
  return (
    '<section class="panel" aria-label="Text review"><h2>' + escapeHtml(result.verdict) + '</h2>' +
    '<p class="banner-sim"><strong>Simulated.</strong> Nothing was sent, opened or fetched.</p>' +
    (r.flags.length > 0
      ? '<h3>Red flags</h3><ul>' + r.flags.map((f) => '<li>' + escapeHtml(f.text) + '</li>').join('') + '</ul>'
      : '<p>No red flags matched.</p>') +
    '<h3>Link domains (read as text only)</h3>' +
    (r.domains.length > 0 ? '<ul>' + r.domains.map((d) => '<li><code>' + escapeHtml(d) + '</code></li>').join('') + '</ul>' : '<p class="note">None found.</p>') +
    (r.phones.length > 0 ? '<h3>Phone numbers in the text</h3><ul>' + r.phones.map((p) => '<li>' + escapeHtml(p) + '</li>').join('') + '</ul>' : '') +
    '<h3>What to do</h3><ul>' + result.advice.map((a) => '<li>' + escapeHtml(a) + '</li>').join('') + '</ul></section>'
  );
}

export function renderDecoyNote(result: SimCallResult): string {
  const d = result.decoy;
  return (
    '<section class="panel" aria-label="Decoy mode"><h2>Decoy mode: ' + (d.wouldEngage ? 'would engage' : 'would not engage') + '</h2>' +
    '<p class="banner-sim"><strong>Simulated.</strong> No call is placed and nothing is played.</p>' +
    '<p>' + escapeHtml(d.note) + '</p></section>'
  );
}
