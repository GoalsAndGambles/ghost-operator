// Owner page. The review card opens from a signed link (#review=<token>). The
// dashboard (log, lists, callbacks, codes) opens with the owner key.
import '../shared/switchboard.css';
import { masthead, cordSvg, pulledCordSvg } from '../shared/art.js';
import type { ReviewCard } from '../../owner/card.js';
import { renderReviewCard, escapeHtml } from './render.js';
import { wireGuardButtons } from './render-guard.js';
import { mountDashboard } from './dashboard.js';
import { mountAlertsButton } from './alerts.js';
import { mountWaiting } from './waiting.js';
import { DESK_CALLS, DESK_TEXT, bringIntoView, playScenario, type PlayHandle } from '../call/play.js';
import { mountCallScreen, type CallScreenHandle } from '../call/mount.js';
import { DEMO_DETAIL, DEMO_HREF, DEMO_LABEL, DEMO_NOTICE, isDemoUrl } from './demo.js';

const root = document.getElementById('owner-app');

function reviewToken(): string | undefined {
  const m = /^#review=([A-Za-z0-9._-]+)$/.exec(window.location.hash);
  return m?.[1];
}

async function api(path: string, token: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, json };
}

function showCard(host: HTMLElement, card: ReviewCard, token: string): void {
  host.innerHTML = renderReviewCard(card) + '<div class="cord-bay" aria-live="polite"></div>';
  const bay = host.querySelector('.cord-bay');
  if (bay && card.outcome !== undefined) {
    if (card.outcome.includes('Connect')) bay.innerHTML = cordSvg;
    if (card.outcome.includes('Block')) bay.innerHTML = pulledCordSvg;
  }
  wireGuardButtons(host, async (_id, hitId, kind) => {
    const r = await api('/api/review/guard', token, { hitId, kind });
    return String(r.json['message'] ?? r.json['error'] ?? 'Saved.');
  });
  host.querySelectorAll<HTMLButtonElement>('button[data-decision]').forEach((btn) => {
    btn.addEventListener('click', () => {
      void decide(host, token, btn.dataset['decision'] ?? '').catch(() => undefined);
    });
  });
}

async function decide(host: HTMLElement, token: string, action: string): Promise<void> {
  host.querySelectorAll<HTMLButtonElement>('button[data-decision]').forEach((b) => (b.disabled = true));
  const r = await api('/api/review/decision', token, { action });
  if (r.status === 200) {
    const card = r.json['card'] as ReviewCard;
    showCard(host, card, token);
    reviewScreen?.showCall({ card });
  } else {
    host.insertAdjacentHTML('beforeend', '<p class="error" role="alert">' + escapeHtml(String(r.json['error'] ?? 'Could not save the decision.')) + '</p>');
    throw new Error('not saved');
  }
}

// The call screen for the review link (Requirement 28.1). It is this web page, opened from the alert. It does not
// replace the phone's own call screen. The full review card stays under "See the details".
let reviewScreen: CallScreenHandle | undefined;

function showReviewScreen(host: HTMLElement, card: ReviewCard, token: string): void {
  const screenHost = document.getElementById('review-screen');
  if (screenHost === null) return;
  if (reviewScreen === undefined) {
    screenHost.hidden = false;
    reviewScreen = mountCallScreen(screenHost, {
      detailsNode: host,
      onDecide: async (action) => {
        await decide(host, token, action);
      },
      onGuard: async (hitId, kind) => {
        const r = await api('/api/review/guard', token, { hitId, kind });
        return String(r.json['message'] ?? r.json['error'] ?? 'Saved.');
      },
      onDone: () => {
        reviewScreen?.destroy();
        reviewScreen = undefined;
        screenHost.hidden = true;
        screenHost.after(host);
      },
    });
  }
  reviewScreen.showCall({ card });
}

async function loadReview(host: HTMLElement, token: string): Promise<void> {
  const r = await api('/api/review/card', token);
  if (r.status !== 200) {
    // A link that worked and then expired keeps the last screen; only a link that never opened shows the error.
    if (reviewScreen !== undefined) return;
    host.innerHTML = '<p class="error" role="alert">' + escapeHtml(String(r.json['error'] ?? 'Could not open this review link.')) + '</p>';
    return;
  }
  const card = r.json['card'] as ReviewCard;
  showCard(host, card, token);
  showReviewScreen(host, card, token);
  // Keep asking while the caller waits, and while a connected call may still be going (for guard warnings).
  if (card.outcome === undefined || card.connectedNow) {
    window.setTimeout(() => void loadReview(host, token), 2000);
  }
}

// The demo desk button plays a simulated call (or text) on the same call screen the simulator uses.
function mountIncoming(): void {
  const seeCall = document.getElementById('see-call') as HTMLButtonElement | null;
  const seeText = document.getElementById('see-text') as HTMLButtonElement | null;
  const phoneHost = document.getElementById('desk-phone');
  if (!seeCall || !seeText || !phoneHost) return;
  let handle: PlayHandle | undefined;
  let next = 0;
  async function play(id: string): Promise<void> {
    handle?.stop();
    handle = undefined;
    const r = await playScenario(phoneHost as HTMLElement, id, {
      onDone: () => {
        handle?.stop();
        handle = undefined;
        (phoneHost as HTMLElement).innerHTML = '<p class="note">Done. Tap See an incoming call to see another one.</p>';
        seeCall?.focus();
      },
    });
    if (r.handle !== undefined) {
      handle = r.handle;
      bringIntoView(phoneHost as HTMLElement);
    } else (phoneHost as HTMLElement).innerHTML = '<p class="error" role="alert">' + escapeHtml(r.error ?? 'Could not play the call.') + '</p>';
  }
  seeCall.addEventListener('click', () => {
    const id = DESK_CALLS[next % DESK_CALLS.length] ?? 'real-sounding';
    next += 1;
    void play(id);
  });
  seeText.addEventListener('click', () => void play(DESK_TEXT));
}

if (root && isDemoUrl(window.location.search)) {
  // The judge demo desk: fictional data in a sandbox, no owner key, no call alerts, no live calls.
  root.innerHTML = masthead('Owner desk (demo)') +
    '<section class="panel" aria-label="Demo notice"><p class="banner-sim"><strong>' + DEMO_NOTICE + '</strong></p><p>' + DEMO_DETAIL + '</p>' +
    '<p><a class="btn-link" href="/owner.html">Leave the demo</a> <a class="btn-link" href="/practice.html">Spot the scam practice</a></p></section>' +
    '<section class="panel" id="incoming" aria-label="See an incoming call"><h2>See an incoming call</h2>' +
    '<p class="note">This plays a made-up call on the call screen: the page you open from an alert. It is not your phone\'s own call screen, and nothing is placed or saved.</p>' +
    '<p><button id="see-call" type="button" class="small primary">See an incoming call</button> <button id="see-text" type="button" class="small">See an incoming text</button></p>' +
    '<div id="desk-phone" role="region" aria-live="off" aria-label="Call screen (simulated)"></div></section>' +
    '<section class="panel" id="dashboard"></section>' +
    '<footer class="small-links"><a href="/privacy.html">Privacy</a></footer>';
  mountIncoming();
  const dash = document.getElementById('dashboard');
  if (dash) mountDashboard(dash, { demo: true });
} else if (root) {
  root.innerHTML = masthead('Owner desk') +
    '<section class="panel" id="demo-entry" aria-label="Demo"><h2>Just looking?</h2><p>See the whole owner desk with made-up data. No key needed, and nothing real is touched.</p>' +
    '<p><a class="btn-link" id="demo-link" href="' + DEMO_HREF + '">' + DEMO_LABEL + '</a></p></section>' +
    '' + '<section class="panel" id="waiting" aria-label="Caller waiting"></section><div id="review-screen" hidden></div><section class="panel" id="review" aria-live="polite"></section>' +
    '<section class="panel" id="alerts"></section><section class="panel" id="dashboard"></section>' +
    '<footer class="small-links"><a href="/privacy.html">Privacy</a></footer>';
  const host = document.getElementById('review');
  const token = reviewToken();
  if (host) {
    if (token === undefined) {
      host.innerHTML = '<h2>No call to review</h2><p class="note">Open the review link from your alert. It works for 15 minutes.</p>';
    } else {
      void loadReview(host, token);
    }
  }
  const waitingHost = document.getElementById('waiting');
  if (waitingHost) mountWaiting(waitingHost);
  // A tapped alert changes only the #review=... part of the address. Load the new call.
  window.addEventListener('hashchange', () => window.location.reload());
  const alertsHost = document.getElementById('alerts');
  if (alertsHost) mountAlertsButton(alertsHost);
  const dash = document.getElementById('dashboard');
  if (dash) mountDashboard(dash);
}
