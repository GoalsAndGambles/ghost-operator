// Which stage of the call screen to show (Requirement 28). Pure: no I/O, no clock reads, and type-only
// imports from the owner modules so the browser bundle stays small. It decides nothing about the call.
// It only reads what the call record and its review card already say.

import { CALL_BACK_ADVICE } from '../engine/guard.js';
import type { ReviewCard } from './card.js';
import type { CallRecord } from './calls.js';

export type CallStage = 'ghost' | 'your_turn' | 'talking' | 'warning' | 'after';

// A real connect has no hang-up signal for the owner's leg, so "connected" is a window after the
// connect that also ends when the live call guard finishes. The owner can end it by hand.
export const CONNECTED_WINDOW_MS = 30 * 60_000;

// The id the family phrase warning uses in `answered`.
export const PHRASE_WARNING_ID = 'phrase';

export interface CallView {
  readonly card: ReviewCard;
  // The ghost is still asking its questions.
  readonly screening: boolean;
  // The owner said the call is over.
  readonly over: boolean;
  // Warning ids the owner answered on this page (guard hit ids, or PHRASE_WARNING_ID).
  readonly answered: readonly string[];
}

export type PendingWarning =
  | { readonly kind: 'guard'; readonly id: string; readonly said: string; readonly why: string; readonly callBack: boolean }
  | { readonly kind: 'phrase'; readonly id: string; readonly said: string; readonly why: string; readonly callBack: boolean };

export function isConnectedNow(call: CallRecord, now: number): boolean {
  const d = call.decided;
  if (d === undefined || d.action !== 'connect') return false;
  if (call.guard?.status === 'finished') return false;
  return now - d.at < CONNECTED_WINDOW_MS;
}

// The warning the owner has not answered, or undefined. A live guard hit comes first.
export function pendingWarning(view: CallView): PendingWarning | undefined {
  const g = view.card.guard;
  const hit = g?.hits.find((h) => h.response === undefined && !view.answered.includes(h.id));
  if (hit !== undefined) {
    return { kind: 'guard', id: hit.id, said: hit.said, why: hit.why, callBack: hit.why.includes(CALL_BACK_ADVICE) };
  }
  if (view.card.revokeCode !== undefined && !view.answered.includes(PHRASE_WARNING_ID)) {
    return {
      kind: 'phrase',
      id: PHRASE_WARNING_ID,
      said: '',
      why: 'A caller gave a valid access code and asked for money, but did not know the family phrase. The call went to voicemail. The code is not revoked. You can revoke it from the decision log on your owner desk.',
      callBack: false,
    };
  }
  return undefined;
}

// The first match wins. A hidden warning is the one failure that hurts the owner, so it comes first.
export function callStage(view: CallView): CallStage {
  return pendingWarning(view) !== undefined ? 'warning' : baseStage(view);
}

// The stage under a warning: what the owner returns to once the warning is answered.
export function baseStage(view: CallView): Exclude<CallStage, 'warning'> {
  if (view.screening) return 'ghost';
  if (view.over) return 'after';
  const c = view.card;
  if (c.outcome === undefined) return 'your_turn';
  if (c.decision?.action === 'connect' && c.connectedNow) return 'talking';
  return 'after';
}

export type CallChoice = 'connect' | 'voicemail' | 'block';

// The three choices on "Your turn", the likely one first. `action` is the engine's own suggestion.
export function choiceOrder(risk: string, action: string): readonly CallChoice[] {
  if (risk === 'low') return ['connect', 'voicemail', 'block'];
  if (risk === 'high') return action === 'block' ? ['block', 'voicemail', 'connect'] : ['voicemail', 'block', 'connect'];
  return ['voicemail', 'connect', 'block'];
}

// Only blocking can hurt a real caller who is not a scammer, so only Block asks once. Ending the call never does.
export function needsConfirm(choice: string): boolean {
  return choice === 'block';
}
