// Pure HTML for the live call guard warnings (Requirement 22.5 to 22.7). Used on the review card,
// the owner page banner and the simulator timeline. Every value is escaped.

import type { ReviewCard } from '../../owner/card.js';
import type { GuardWarning } from '../../owner/guard.js';

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const END_LABEL = 'End the call';
export const KNOWN_LABEL = 'I know this caller';
export const NEVER_HANGS_UP = 'The guard never hangs up or blocks by itself. You choose.';
// What the simulated buttons say. Used by the judge simulator and the pitch page, so they cannot differ.
export const SIM_END_MESSAGE = 'Simulated: in a real call this asks the phone company to end the call. Nothing was placed here.';
export const SIM_KNOWN_MESSAGE = 'Simulated: okay, no more warnings on this call.';

export function guardButtons(callId: string, hitId: string): string {
  return (
    '<div class="guard-buttons">' +
    '<button type="button" class="btn btn-end" data-guard-call="' + esc(callId) + '" data-guard-hit="' + esc(hitId) + '" data-guard-kind="end">' + END_LABEL + '</button>' +
    '<button type="button" class="btn btn-known" data-guard-call="' + esc(callId) + '" data-guard-hit="' + esc(hitId) + '" data-guard-kind="known">' + KNOWN_LABEL + '</button>' +
    '</div>'
  );
}

export function renderGuardHit(callId: string, hit: { id: string; said: string; why: string; response?: 'end' | 'known' }, buttons = true): string {
  return (
    '<div class="guard-hit" data-guard-hit-box="' + esc(hit.id) + '">' +
    '<p class="guard-said"><strong>The caller said:</strong> &ldquo;' + esc(hit.said) + '&rdquo;</p>' +
    '<p class="guard-why"><strong>Why this is a scam sign:</strong> ' + esc(hit.why) + '</p>' +
    (hit.response === undefined
      ? buttons ? guardButtons(callId, hit.id) : '<p class="note">The two buttons for this warning are on the call timeline above.</p>'
      : '<p class="note" role="status">' + (hit.response === 'end' ? 'You chose to end the call.' : 'You said you know this caller. No more warnings on this call.') + '</p>') +
    '</div>'
  );
}

// The guard part of the review card. landmark is false for a copy inside the call screen.
export function renderCardGuard(callId: string, guard: NonNullable<ReviewCard['guard']>, buttons = true, landmark = true): string {
  const head = (landmark ? '<section class="guard-card" aria-label="Live call guard">' : '<section class="guard-card">') + '<h3>Live call guard</h3>';
  if (guard.status === 'not_running') {
    return head + '<p>The live call guard was switched on but was not running on this call, so nobody listened for scam signs.</p></section>';
  }
  if (guard.hits.length === 0) {
    return head + '<p>' + (guard.status === 'running' ? 'Listening to the caller\'s side of the call. No scam signs so far.' : 'The guard listened to the caller\'s side of the call and found no scam signs.') + '</p></section>';
  }
  return head + '<p class="warn">Warning: a scam sign was heard on this call.</p>' + guard.hits.map((h) => renderGuardHit(callId, h, buttons)).join('') + '<p class="note">' + NEVER_HANGS_UP + '</p><p class="guard-msg" role="status"></p></section>';
}

// The banner on the owner page while a warning waits for an answer.
export function renderGuardBanner(warnings: readonly GuardWarning[]): string {
  if (warnings.length === 0) return '';
  return (
    '<div class="guard-banner" role="alert"><h2>Possible scam on your call</h2>' +
    warnings.map((w) => renderGuardHit(w.callId, { id: w.hitId, said: w.said, why: w.why })).join('') +
    '<p class="note">' + NEVER_HANGS_UP + '</p><p class="guard-msg" role="status"></p></div>'
  );
}

// Attach the two buttons. `respond` asks the server and returns the plain message to show.
export function wireGuardButtons(root: ParentNode, respond: (callId: string, hitId: string, kind: 'end' | 'known') => Promise<string>): void {
  root.querySelectorAll<HTMLButtonElement>('button[data-guard-hit]').forEach((b) => {
    b.addEventListener('click', () => {
      const kind = b.dataset['guardKind'] === 'end' ? 'end' : 'known';
      b.closest('.guard-hit')?.querySelectorAll<HTMLButtonElement>('button').forEach((x) => (x.disabled = true));
      const box = b.closest('.guard-hit');
      const out = b.closest('section, .guard-banner')?.querySelector('.guard-msg');
      void respond(b.dataset['guardCall'] ?? '', b.dataset['guardHit'] ?? '', kind).then((msg) => {
        box?.querySelector('.guard-buttons')?.remove();
        if (out) out.textContent = msg;
      });
    });
  });
}
// The live call guard timeline for the simulator (Requirement 22.13). Simulated: the buttons
// change this page only. The warning sits on the line that raised it.
export function renderGuardTimeline(callId: string, steps: readonly { who: string; text: string; at?: number; warning?: { id: string; said: string; why: string } }[]): string {
  const rows = steps.filter((s) => (s.at !== undefined && s.who === 'caller') || s.warning !== undefined);
  if (rows.length === 0) return '';
  const clock = (at: number): string => String(Math.floor(at / 60)) + ':' + String(at % 60).padStart(2, '0');
  return (
    '<section class="panel" id="guard-sim" aria-label="Live call guard timeline"><h2>Live call guard (simulated)</h2>' +
    '<p class="banner-sim"><strong>Simulated.</strong> No audio is heard and no call is placed. The owner accepted the call, and the guard reads the caller\'s side as text.</p>' +
    '<ol class="timeline">' +
    rows.map((s) => s.warning !== undefined
      ? '<li class="timeline-warn"><span class="at">' + clock(s.at ?? 0) + '</span><strong>Warning</strong>' + renderGuardHit(callId, s.warning) + '</li>'
      : '<li><span class="at">' + clock(s.at ?? 0) + '</span>Caller: ' + esc(s.text) + '</li>').join('') +
    '</ol><p class="note">' + NEVER_HANGS_UP + '</p><p class="guard-msg" role="status"></p></section>'
  );
}
