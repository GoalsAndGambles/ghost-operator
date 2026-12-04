// Owner text commands, the pure part (Requirement 41.2 to 41.7): reading a text and working out what it changes.
//
// The caller ID on a text can be faked, so the owner's number is only the gate to this code. A command counts only with a live
// reference (command-refs.ts); without one the state comes back exactly as it went in. Nothing here reads a family phrase,
// and a code value is returned once, in `Applied.code`, for the email. It is never put in the state, a log or the outcome words.

import type { OwnerAction } from './calls.js';
import { decideCall, type OwnerState } from './state.js';
import { isRefShape, normalizeRef, resolveCommandRef } from './command-refs.js';
import { TEXT_COMMANDS_HELP } from './command-help.js';
import { addToList, makeOneTimeCode } from './lists.js';
import { formatUsNumber } from './alert-facts.js';

export type CodeExpiry = '1h' | '24h';

export type Command =
  | { readonly kind: 'block' | 'allow' | 'voicemail' | 'connect'; readonly ref: string }
  | { readonly kind: 'code'; readonly ref: string; readonly expiresIn: CodeExpiry; readonly once: boolean }
  | { readonly kind: 'help' };

// none: not a command, nothing happens and nothing is counted. invalid: a command word with a bad shape, counted, does nothing.
export type Parsed =
  | { readonly kind: 'none' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'ok'; readonly command: Command };

const REF_WORDS = ['block', 'allow', 'voicemail', 'connect'] as const;

// A phone often adds a full stop or an exclamation mark. Only the end of a word is cleaned.
const clean = (t: string): string => t.replace(/[.!,;:]+$/, '');

export function parseCommand(body: string): Parsed {
  const tokens = body.trim().split(/\s+/).filter((t) => t !== '').map(clean).filter((t) => t !== '');
  const word = tokens[0]?.toLowerCase();
  if (word === undefined) return { kind: 'none' };
  const rest = tokens.slice(1);
  if (word === 'help') return rest.length === 0 ? { kind: 'ok', command: { kind: 'help' } } : { kind: 'none' };
  if ((REF_WORDS as readonly string[]).includes(word)) {
    // A reference may be typed with a space in it, so the rest is joined. Any extra word makes it too long and so invalid.
    const ref = normalizeRef(rest.join(''));
    return isRefShape(ref) ? { kind: 'ok', command: { kind: word as (typeof REF_WORDS)[number], ref } } : { kind: 'invalid' };
  }
  if (word === 'code') {
    const first = rest[0];
    if (first === undefined) return { kind: 'invalid' };
    const ref = normalizeRef(first);
    if (!isRefShape(ref)) return { kind: 'invalid' };
    let expiresIn: CodeExpiry = '24h';
    let once = false;
    for (const opt of rest.slice(1).map((o) => o.toLowerCase())) {
      if (opt === '1h') expiresIn = '1h';
      else if (opt === '1d') expiresIn = '24h';
      else if (opt === 'once') once = true;
      else return { kind: 'invalid' };
    }
    return { kind: 'ok', command: { kind: 'code', ref, expiresIn, once } };
  }
  return { kind: 'none' };
}

export interface Outcome {
  readonly done: boolean;
  readonly words: string;
}

export interface Applied {
  readonly state: OwnerState;
  readonly outcome: Outcome;
  // Act on the live call, as the desk buttons do.
  readonly decide?: { readonly callId: string; readonly action: OwnerAction };
  // For the email only. The value is not kept anywhere else.
  readonly code?: { readonly id: string; readonly value: string; readonly expiresAt: number; readonly once: boolean; readonly expiresIn: CodeExpiry };
}

export function helpWords(): string {
  return TEXT_COMMANDS_HELP.join(' ');
}

// A caller still waiting: on hold, undecided and not left over from a restart (the same window as the waiting list on the desk).
export const STILL_WAITING_MS = 120_000;

const NOT_VALID = 'Nothing was done: that reference is not valid or has expired.';
const nothing = (state: OwnerState, words: string): Applied => ({ state, outcome: { done: false, words } });

export function applyCommand(
  state: OwnerState,
  command: Command,
  now: number,
  pick?: () => number,
): Applied {
  if (command.kind === 'help') return { state, outcome: { done: true, words: helpWords() } };
  const hit = resolveCommandRef(state, command.ref, now);
  if (hit === undefined) return nothing(state, NOT_VALID);
  const call = state.calls[hit.callId];
  if (call === undefined || call.simulated) return nothing(state, 'Nothing was done: that call is no longer here.');
  const number = call.signals.from;
  const shown = formatUsNumber(number);
  const waiting = call.status === 'on_hold' && call.decided === undefined && now - call.holdStartedAt < STILL_WAITING_MS;

  switch (command.kind) {
    case 'block':
    case 'allow': {
      const listed = addToList(state, command.kind, number);
      if (!listed.ok) return nothing(state, 'Nothing was done: that number cannot be put on a list.');
      let next = listed.state;
      let decide: Applied['decide'];
      if (command.kind === 'block' && waiting) {
        // The live caller is moved on exactly as the Block button does.
        const d = decideCall(next, hit.callId, 'block', now, 'owner', true);
        if (d.ok) {
          next = d.state;
          decide = { callId: hit.callId, action: 'block' };
        }
      }
      if (decide === undefined) {
        const c = next.calls[hit.callId];
        if (c !== undefined) {
          next = { ...next, calls: { ...next.calls, [hit.callId]: { ...c, textActions: [...(c.textActions ?? []), { command: command.kind, at: now }] } } };
        }
      }
      return {
        state: next,
        outcome: { done: true, words: 'Done: ' + (command.kind === 'block' ? 'blocked' : 'allowed') + ' ' + shown },
        ...(decide === undefined ? {} : { decide }),
      };
    }
    case 'voicemail':
    case 'connect': {
      if (!waiting) return nothing(state, 'Nothing was done: that caller is no longer waiting.');
      const d = decideCall(state, hit.callId, command.kind, now, 'owner', true);
      if (!d.ok) return nothing(state, 'Nothing was done: that caller is no longer waiting.');
      return {
        state: d.state,
        outcome: { done: true, words: 'Done: ' + (command.kind === 'voicemail' ? 'sent to voicemail' : 'connecting') + ' ' + shown },
        decide: { callId: hit.callId, action: command.kind },
      };
    }
    case 'code': {
      const made = makeOneTimeCode(state, { name: 'Text code', expiresIn: command.expiresIn, oneUse: command.once }, now, pick);
      if (!made.ok) return nothing(state, 'Nothing was done: a code could not be made. Try again.');
      const length = command.expiresIn === '1h' ? '1 hour' : '1 day';
      return {
        state: made.state,
        outcome: { done: true, words: 'Done: made a ' + (command.once ? 'one-time ' : '') + 'code that works for ' + length },
        code: { id: made.code.id, value: made.value, expiresAt: made.expiresAt, once: command.once, expiresIn: command.expiresIn },
      };
    }
  }
}
