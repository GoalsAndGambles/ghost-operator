// "Caller waiting" banner (task 6.5). While the owner page is open and the owner
// key is saved for this tab, the page asks for waiting calls every 3 seconds and
// shows the review card for the newest one. This is the fallback for when no
// push or email arrived. Polling stops while the tab is hidden.
import type { ReviewCard } from '../../owner/card.js';
import { renderReviewCard, escapeHtml } from './render.js';
import { renderGuardBanner, wireGuardButtons } from './render-guard.js';
import type { GuardWarning } from '../../owner/guard.js';

const KEY_NAME = 'ghost-owner-key';
export const WAITING_POLL_MS = 3000;

interface WaitingCall {
  readonly id: string;
  readonly holdStartedAt: number;
}

async function ownerCall(path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-owner-key': sessionStorage.getItem(KEY_NAME) ?? '', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export function mountWaiting(outer: HTMLElement): void {
  // The live call guard banner sits above the caller waiting card.
  const guardHost = document.createElement('div');
  const host = document.createElement('div');
  outer.append(guardHost, host);
  let guardSig = '';
  let shownId: string | undefined;
  let shownSig = '';
  let timer: number | undefined;
  let busy = false;

  function draw(card: ReviewCard, waiting: boolean): void {
    const { secondsLeft: _s, ...rest } = card;
    void _s;
    const sig = JSON.stringify(rest);
    if (sig === shownSig) {
      // Same card: only the countdown changes, so the buttons keep focus.
      const t = host.querySelector('.timer');
      if (t) t.textContent = String(card.secondsLeft) + ' seconds left before the rules decide.';
      return;
    }
    shownSig = sig;
    host.innerHTML =
      (waiting
        ? '<div class="waiting-banner" role="alert"><span class="lamp lamp-blink-fast" aria-hidden="true"></span>' +
          '<strong>Caller waiting.</strong> An unknown caller is on hold. Decide below.</div>'
        : '<p class="note" role="status">Decision recorded.</p>') +
      renderReviewCard(card);
    host.querySelectorAll<HTMLButtonElement>('button[data-decision]').forEach((btn) => {
      btn.addEventListener('click', () => void decide(card.callId, btn.dataset['decision'] ?? ''));
    });
  }

  function drawGuard(warnings: readonly GuardWarning[]): void {
    const sig = JSON.stringify(warnings.map((w) => w.callId + w.hitId));
    if (sig === guardSig) return;
    guardSig = sig;
    guardHost.innerHTML = renderGuardBanner(warnings);
    wireGuardButtons(guardHost, async (id, hitId, kind) => {
      const r = await ownerCall('/api/owner/guard/respond', { id, hitId, kind });
      guardSig = '';
      return String(r.json['message'] ?? r.json['error'] ?? 'Saved.');
    });
  }

  async function decide(id: string, action: string): Promise<void> {
    host.querySelectorAll<HTMLButtonElement>('button[data-decision]').forEach((b) => (b.disabled = true));
    const r = await ownerCall('/api/owner/decision', { id, action });
    if (r.status === 200 && r.json['card'] !== undefined) draw(r.json['card'] as ReviewCard, false);
    else host.insertAdjacentHTML('beforeend', '<p class="error" role="alert">' + escapeHtml(String(r.json['error'] ?? 'Could not save the decision.')) + '</p>');
  }

  async function tick(): Promise<void> {
    if (busy || document.hidden || (sessionStorage.getItem(KEY_NAME) ?? '') === '') return;
    busy = true;
    try {
      const state = await ownerCall('/api/owner/state');
      if (state.status !== 200) return;
      drawGuard((state.json['guardWarnings'] as GuardWarning[] | undefined) ?? []);
      const waiting = (state.json['waiting'] as WaitingCall[] | undefined) ?? [];
      const id = waiting[0]?.id;
      if (id !== undefined) {
        if (id !== shownId) shownSig = '';
        shownId = id;
        const card = await ownerCall('/api/owner/card?id=' + encodeURIComponent(id));
        if (card.status === 200) draw(card.json['card'] as ReviewCard, true);
      } else if (shownId !== undefined) {
        // The call left the queue (a decision, the 45 second rule, or the caller hung up): show how it ended.
        const card = await ownerCall('/api/owner/card?id=' + encodeURIComponent(shownId));
        if (card.status === 200) draw(card.json['card'] as ReviewCard, false);
      }
    } finally {
      busy = false;
    }
  }

  function start(): void {
    if (timer !== undefined) return;
    void tick();
    timer = window.setInterval(() => void tick(), WAITING_POLL_MS);
  }

  function stop(): void {
    if (timer === undefined) return;
    window.clearInterval(timer);
    timer = undefined;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });
  if (!document.hidden) start();
}
