// Plays a simulated call or text through the call screen (Requirement 28.1). Used by the judge simulator
// and by the demo desk. Everything here is simulated: the decisions the owner taps change this page only.
// The data is the simulator's own result (the real engine, the real card, the real plain summary).

import { buildReviewCard, type ReviewCard } from '../../owner/card.js';
import { HOLD_LIMIT_MS, applyDecision, timeoutAction, type CallRecord, type OwnerAction } from '../../owner/calls.js';
import { respondToHit } from '../../owner/guard.js';
import type { SimCallResult, SimTextResult } from '../../server/simulator.js';
import type { SimScenario } from '../../server/sim-scenarios.js';
import { renderReviewCard } from '../owner/render.js';
import { SIM_END_MESSAGE, SIM_KNOWN_MESSAGE } from '../owner/render-guard.js';
import { mountCallScreen, type CallScreenHandle } from './mount.js';
import type { ScreenLine } from './render.js';
import { demoSessionId } from '../owner/demo.js';
import { toTextLinks } from '../shared/link-href.js';

// The simulator returns the whole guard record at once. On a call the owner hears the warning some time
// after answering, so the screen shows "You are talking" first and reveals the warning after this pause.
export const SIM_WARNING_DELAY_MS = 2000;
// The ghost's questions appear one at a time, paced so the whole screening takes about this long.
export const SIM_SCREENING_MS = 3500;

export interface PlayHandle {
  readonly mount: CallScreenHandle;
  stop(): void;
}

export function screenLines(result: SimCallResult): ScreenLine[] {
  const out: ScreenLine[] = [];
  for (const s of result.steps) if (s.who === 'operator' || s.who === 'caller') out.push({ who: s.who, text: s.text });
  return out;
}

export function startCallScreen(host: HTMLElement, result: SimCallResult, opts: { readonly onDone?: () => void } = {}): PlayHandle {
  const timers: number[] = [];
  let call: CallRecord = result.call;
  let screening = true;
  let revealed = 0;
  let stopped = false;
  const lines = screenLines(result);
  let shown: ScreenLine[] = [];

  function cardNow(): ReviewCard {
    const now = Date.now();
    if (screening) {
      // While the ghost is asking, nothing is decided and nothing has been heard on a call yet.
      const { familyPhrase: _f, ...signals } = call.signals;
      void _f;
      const { decided: _d, guard: _g, ...rest } = call;
      void _d;
      void _g;
      return buildReviewCard({ ...rest, signals, status: 'on_hold', holdStartedAt: now }, now);
    }
    const g = call.guard;
    // A finished guard record means the story is over. While the owner is "on the call" it is still listening.
    const guard = g === undefined ? undefined : { ...g, status: g.status === 'finished' ? ('running' as const) : g.status, hits: g.hits.slice(0, revealed) };
    return buildReviewCard({ ...call, ...(guard === undefined ? {} : { guard }) }, now);
  }

  const mount: CallScreenHandle = mountCallScreen(host, {
    detailsHtml: (card) => renderReviewCard(card, { guardButtons: false, landmarks: false }),
    onDone: opts.onDone,
    onDecide: (action: OwnerAction) => {
      if (screening) {
        // The owner tapped Send to voicemail while the ghost was still asking: the story ends here.
        stopTimers();
        screening = false;
        shown = lines;
        call = { ...call, status: 'decided', decided: { action, at: Date.now(), source: 'owner' }, holdStartedAt: Date.now() };
        revealed = 0;
      } else {
        const r = applyDecision(call, action, Date.now(), 'owner');
        if (r.ok) call = r.call;
      }
      refresh();
    },
    onGuard: (hitId, kind) => {
      if (call.guard !== undefined) call = { ...call, guard: respondToHit(call.guard, hitId, kind, Date.now()) };
      refresh();
      return kind === 'end' ? SIM_END_MESSAGE : SIM_KNOWN_MESSAGE;
    },
  });

  function refresh(): void {
    if (stopped) return;
    mount.showCall({ card: cardNow(), lines: shown, screening });
  }

  function stopTimers(): void {
    timers.splice(0).forEach((t) => window.clearTimeout(t));
  }

  function endScreening(): void {
    screening = false;
    shown = lines;
    call = { ...call, holdStartedAt: Date.now() };
    if (call.status === 'on_hold') {
      timers.push(
        window.setTimeout(() => {
          const r = applyDecision(call, timeoutAction(call.recommendation.action), Date.now(), 'timeout');
          if (r.ok) call = r.call;
          refresh();
        }, HOLD_LIMIT_MS),
      );
    }
    const hits = call.guard?.hits.length ?? 0;
    if (hits > 0) {
      timers.push(
        window.setTimeout(() => {
          revealed = hits;
          refresh();
        }, SIM_WARNING_DELAY_MS),
      );
    }
    refresh();
  }

  const gap = Math.max(250, Math.min(700, Math.floor(SIM_SCREENING_MS / Math.max(1, lines.length))));
  refresh();
  lines.forEach((line, i) => {
    timers.push(
      window.setTimeout(() => {
        shown = [...shown, line];
        refresh();
      }, (i + 1) * gap),
    );
  });
  timers.push(window.setTimeout(endScreening, (lines.length + 1) * gap));

  return {
    mount,
    stop(): void {
      stopped = true;
      stopTimers();
      mount.destroy();
    },
  };
}

// After a tap starts a call or a text, bring the call screen to the top of the window and put focus on its
// heading, so the visitor sees (and a screen reader reads) what changed. No smooth scrolling with reduced motion.
export function bringIntoView(host: HTMLElement): void {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  host.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  host.querySelector<HTMLElement>('#cs-heading')?.focus({ preventScroll: true });
}

export function startTextScreen(host: HTMLElement, result: SimTextResult): PlayHandle {
  const mount = mountCallScreen(host, {});
  // The links in a simulated text are guarded links for the demo sandbox (Requirement 29.12).
  mount.showText({ suspicious: result.review.suspicious, flags: result.review.flags.map((f) => f.text), simulated: true, links: toTextLinks(result.guardedLinks, demoSessionId()) });
  return { mount, stop: () => mount.destroy() };
}

// The demo desk plays these in turn: a call held for the owner, a connected call with a live guard warning,
// a leaked code that failed the family phrase, and a call the rules sent to voicemail.
export const DESK_CALLS: readonly string[] = ['real-sounding', 'friendly-then-gift-cards', 'leaked-code', 'hard-scam'];
export const DESK_TEXT = 'text-scam';

async function postJson(path: string, body: unknown): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return (await res.json()) as { ok: boolean; result?: unknown; error?: string };
  } catch {
    return { ok: false, error: 'The line went quiet. Try again in a moment.' };
  }
}

let cachedScenarios: readonly SimScenario[] | undefined;
async function scenarios(): Promise<readonly SimScenario[] | undefined> {
  if (cachedScenarios !== undefined) return cachedScenarios;
  try {
    const res = await fetch('/api/sim/scenarios');
    cachedScenarios = ((await res.json()) as { scenarios: SimScenario[] }).scenarios;
  } catch {
    return undefined;
  }
  return cachedScenarios;
}

// Fetch one scenario from the simulator routes and play it. Returns a plain message when it could not.
export async function playScenario(host: HTMLElement, id: string, opts: { readonly onDone?: () => void } = {}): Promise<{ handle?: PlayHandle; error?: string }> {
  const list = await scenarios();
  const s = list?.find((x) => x.id === id);
  if (s === undefined) return { error: 'The line went quiet. Try again in a moment.' };
  if (s.kind === 'text' && s.text !== undefined) {
    const r = await postJson('/api/sim/text', { text: s.text });
    if (!r.ok || r.result === undefined) return { error: r.error ?? 'I could not read that text.' };
    return { handle: startTextScreen(host, r.result as SimTextResult) };
  }
  if (s.call === undefined) return { error: 'That caller is not available.' };
  const r = await postJson('/api/sim/call', s.call);
  if (!r.ok || r.result === undefined) return { error: r.error ?? 'I dropped that call. Try again.' };
  return { handle: startCallScreen(host, r.result as SimCallResult, opts) };
}
