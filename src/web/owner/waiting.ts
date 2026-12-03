// "Caller waiting" banner (task 6.5) and the call screen (Requirement 28). While the owner page is open and the
// owner key is saved for this tab, the page asks for waiting and connected calls every 3 seconds. The newest call
// is shown on the call screen; the old banner and the full review card sit under "See the details" and keep
// working. This is the fallback for when no push or email arrived. Polling stops while the tab is hidden.
//
// The call screen is this web page. It does not replace the phone's own incoming call screen.
import type { ReviewCard } from '../../owner/card.js';
import { renderReviewCard, escapeHtml } from './render.js';
import { renderGuardBanner, wireGuardButtons } from './render-guard.js';
import type { GuardWarning } from '../../owner/guard.js';
import { mountCallScreen, type CallScreenHandle } from '../call/mount.js';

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
  // The call screen comes first. The live call guard banner sits above the caller waiting card, as before.
  const screenHost = document.createElement('div');
  screenHost.hidden = true;
  const guardHost = document.createElement('div');
  const host = document.createElement('div');
  // The old banner and review card, shown inside "See the details" while the call screen is on.
  const details = document.createElement('div');
  details.append(host);
  outer.append(screenHost, guardHost, details);
  let guardSig = '';
  let shownId: string | undefined;
  let shownSig = '';
  let timer: number | undefined;
  let busy = false;
  // Calls the owner closed with "Done" on this page. They are not put back on the call screen.
  const dismissed = new Set<string>();
  let screen: CallScreenHandle | undefined;
  let screenId: string | undefined;
  let lastCard: ReviewCard | undefined;

  function hideScreen(): void {
    screen?.destroy();
    screen = undefined;
    screenId = undefined;
    screenHost.hidden = true;
    outer.append(screenHost, guardHost, details);
  }

  function showScreen(card: ReviewCard): void {
    if (dismissed.has(card.callId)) {
      hideScreen();
      return;
    }
    if (screen === undefined || screenId !== card.callId) {
      screen?.destroy();
      screenHost.hidden = false;
      screenId = card.callId;
      screen = mountCallScreen(screenHost, {
        detailsNode: details,
        onDecide: async (action) => {
          await decide(card.callId, action);
        },
        onGuard: async (hitId, kind) => {
          const r = await ownerCall('/api/owner/guard/respond', { id: card.callId, hitId, kind });
          guardSig = '';
          return String(r.json['message'] ?? r.json['error'] ?? 'Saved.');
        },
        onDone: () => {
          dismissed.add(card.callId);
          hideScreen();
        },
      });
    }
    screen.showCall({ card });
  }

  function draw(card: ReviewCard, waiting: boolean): void {
    // The panel has something to show now (the simple home keeps an idle panel out of the way, Requirement 38.14).
    outer.dataset['active'] = 'true';
    lastCard = card;
    showScreen(card);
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
      btn.addEventListener('click', () => void decide(card.callId, btn.dataset['decision'] ?? '').catch(() => undefined));
    });
  }

  function drawGuard(warnings: readonly GuardWarning[]): void {
    const sig = JSON.stringify(warnings.map((w) => w.callId + w.hitId));
    if (sig === guardSig) return;
    guardSig = sig;
    if (warnings.length > 0) outer.dataset['active'] = 'true';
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
    else {
      host.insertAdjacentHTML('beforeend', '<p class="error" role="alert">' + escapeHtml(String(r.json['error'] ?? 'Could not save the decision.')) + '</p>');
      if (lastCard !== undefined) draw(lastCard, lastCard.outcome === undefined);
      throw new Error('not saved');
    }
  }

  // Which call the screen shows: one with a warning first, then a caller on hold, then the call the owner was
  // just looking at, then a connected call.
  function pick(warnings: readonly GuardWarning[], waiting: readonly WaitingCall[], connected: readonly WaitingCall[]): { id?: string; waiting: boolean } {
    const warned = warnings.find((w) => !dismissed.has(w.callId))?.callId;
    if (warned !== undefined) return { id: warned, waiting: waiting.some((w) => w.id === warned) };
    if (waiting[0] !== undefined) return { id: waiting[0].id, waiting: true };
    if (shownId !== undefined) return { id: shownId, waiting: false };
    const live = connected.find((c) => !dismissed.has(c.id));
    return { id: live?.id, waiting: false };
  }

  async function tick(): Promise<void> {
    if (busy || document.hidden || (sessionStorage.getItem(KEY_NAME) ?? '') === '') return;
    busy = true;
    try {
      const state = await ownerCall('/api/owner/state');
      if (state.status !== 200) return;
      const warnings = (state.json['guardWarnings'] as GuardWarning[] | undefined) ?? [];
      drawGuard(warnings);
      const waiting = (state.json['waiting'] as WaitingCall[] | undefined) ?? [];
      const connected = (state.json['connected'] as WaitingCall[] | undefined) ?? [];
      const chosen = pick(warnings, waiting, connected);
      if (chosen.id === undefined) return;
      if (chosen.id !== shownId) shownSig = '';
      shownId = chosen.id;
      // A call that left the queue (a decision, the 45 second rule, or the caller hung up) shows how it ended.
      const card = await ownerCall('/api/owner/card?id=' + encodeURIComponent(chosen.id));
      if (card.status === 200) draw(card.json['card'] as ReviewCard, chosen.waiting);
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
