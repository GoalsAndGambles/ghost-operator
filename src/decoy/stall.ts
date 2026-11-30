// The stall bank and the line picker for decoy mode (task 12.2, Requirements
// 13.4 and 13.5). Pure: no I/O, no clock, no network. Lines are picked by code
// (no model), and every line passes the decoy line checker (check.ts) at load
// time and again at the moment it is picked, so a line that cannot be spoken
// safely is never spoken.
//
// The decoy only stalls. The picker never looks at what the caller said, so it
// cannot echo a card number or agree to anything the scammer asks.

import { decoyCheck, type DecoyCheckOptions } from './check.js';

export type StallIntent = 'stall' | 'mishear' | 'ask_back' | 'wander_off' | 'end';

export const STALL_INTENTS: readonly StallIntent[] = ['stall', 'mishear', 'ask_back', 'wander_off', 'end'];
// The order the decoy cycles through while it talks.
export const TURN_INTENTS: readonly Exclude<StallIntent, 'end'>[] = ['stall', 'mishear', 'ask_back', 'wander_off'];

export interface StallLine {
  readonly id: string;
  readonly intent: StallIntent;
  readonly text: string;
  // The id the owner's recorded clip has (task 13). Unused until then.
  readonly clip: string;
}

export interface StallBank {
  readonly lines: readonly StallLine[];
}

export type StallLoad = { readonly ok: true; readonly bank: StallBank } | { readonly ok: false; readonly error: string };

const fail = (error: string): StallLoad => ({ ok: false, error });

// Validate a parsed stall bank. One bad line refuses the whole bank.
export function parseStallBank(raw: unknown): StallLoad {
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as Record<string, unknown>)['lines'])) {
    return fail('The stall bank needs a "lines" list.');
  }
  const lines: StallLine[] = [];
  const ids = new Set<string>();
  for (const item of (raw as { lines: unknown[] }).lines) {
    if (typeof item !== 'object' || item === null) return fail('Each stall line must be an object.');
    const r = item as Record<string, unknown>;
    const { id, intent, text, clip } = r;
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) return fail('A stall line has a bad id.');
    if (ids.has(id)) return fail('Stall line id "' + id + '" is used twice.');
    if (typeof intent !== 'string' || !(STALL_INTENTS as readonly string[]).includes(intent)) return fail('Stall line "' + id + '" has an unknown intent.');
    if (typeof text !== 'string') return fail('Stall line "' + id + '" has no text.');
    if (typeof clip !== 'string' || !/^[a-z0-9-]{1,40}$/.test(clip)) return fail('Stall line "' + id + '" has a bad clip id.');
    const checked = decoyCheck(text);
    if (!checked.ok) return fail('Stall line "' + id + '" fails the decoy line checker: ' + checked.reason + '.');
    ids.add(id);
    lines.push({ id, intent: intent as StallIntent, text, clip });
  }
  for (const intent of STALL_INTENTS) {
    if (!lines.some((l) => l.intent === intent)) return fail('The stall bank has no "' + intent + '" line.');
  }
  return { ok: true, bank: { lines } };
}

// The intent for a turn: the first line is always a stall, then the bank cycles.
export function intentForTurn(turn: number): Exclude<StallIntent, 'end'> {
  if (turn <= 0) return 'stall';
  return TURN_INTENTS[turn % TURN_INTENTS.length] ?? 'stall';
}

function safe(line: StallLine, options: DecoyCheckOptions): boolean {
  return decoyCheck(line.text, options).ok;
}

// Pick the line for this turn. It prefers a line not used yet in this call, and
// falls back to the least recently used one. Returns undefined when no line of
// the right intent passes the checker (the caller then ends the call politely).
export function pickStallLine(
  bank: StallBank,
  usedIds: readonly string[],
  turn: number,
  rand: () => number,
  options: DecoyCheckOptions = {},
): StallLine | undefined {
  const intent = intentForTurn(turn);
  const candidates = bank.lines.filter((l) => l.intent === intent && safe(l, options));
  if (candidates.length === 0) return undefined;
  const fresh = candidates.filter((l) => !usedIds.includes(l.id));
  if (fresh.length > 0) return fresh[Math.min(fresh.length - 1, Math.floor(rand() * fresh.length))];
  // All used: the one used longest ago.
  return [...candidates].sort((a, b) => usedIds.lastIndexOf(a.id) - usedIds.lastIndexOf(b.id))[0];
}

// The polite line that ends a decoy call.
export function pickEndLine(bank: StallBank, rand: () => number, options: DecoyCheckOptions = {}): StallLine | undefined {
  const candidates = bank.lines.filter((l) => l.intent === 'end' && safe(l, options));
  if (candidates.length === 0) return undefined;
  return candidates[Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))];
}
