// Spoofing and number-cycling signals (task 15, Requirement 18). Pure.
//
// Background and sources: docs/SCAM-TACTICS.md. Every signal here adds risk with
// a plain-language reason and the source of the fact. No signal blocks a call,
// and nothing here lowers risk below neutral: an A caller ID rating adds
// nothing (Requirement 18.2). The allow list and a valid access code are
// handled by decide() before these signals are read.
//
// The data (spoof watch list, NANPA table, carrier tags) arrives as plain
// values. Reading the files lives in src/lookup/spoof-config.ts, so this module
// does no I/O and imports only engine types.

import type { LineType, SpoofReason, SpoofResult, StirVerstat } from './types.js';

// --- Data shapes ---

export interface WatchEntry {
  readonly number: string;
  readonly label: string;
  readonly category: string;
}

export interface SpoofWatchList {
  readonly source: string;
  readonly entries: readonly WatchEntry[];
  // Toll-free numbers are on the list only when the owner turns this on.
  readonly includeTollFree: boolean;
}

export interface NanpaTable {
  // Where the table came from, shown on the review card. A fixture says so.
  readonly source: string;
  readonly fixture: boolean;
  // Area code -> exchanges assigned. An area code that is absent is not covered,
  // and a number in it gets no "not assigned" signal.
  readonly assigned: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface CarrierTag {
  readonly carrier: string;
  readonly kind: 'fcc_order' | 'rmd_removed';
}

export interface CarrierTags {
  readonly source: string;
  readonly tags: readonly CarrierTag[];
}

export interface BurstInfo {
  readonly scope: 'number' | 'exchange' | 'carrier';
  readonly installs: number;
  readonly simulated?: boolean;
}

export interface SpoofInput {
  readonly from: string;
  readonly stir: StirVerstat;
  readonly lineType?: LineType;
  readonly carrier?: string;
  readonly ownerNumber?: string;
  readonly watch?: SpoofWatchList;
  readonly nanpa?: NanpaTable;
  readonly carrierTags?: CarrierTags;
  readonly burst?: BurstInfo;
  // True when the caller said nothing through the screening questions.
  readonly silent?: boolean;
}

// --- Weights and thresholds ---

// Points per signal. A caller ID rating of A or B adds nothing.
export const SPOOF_WEIGHTS = {
  stir_failed: 2,
  stir_c: 1,
  stir_missing: 1,
  watch_list: 2,
  unassigned_block: 2,
  carrier_tag: 2,
  neighbor: 1,
  burst: 2,
  silent: 2,
} as const;

// 1 or 2 points raise risk to medium; 3 or more raise it to high.
export const SPOOF_HIGH_AT = 3;
// decide() sends an unknown caller to voicemail (never block) at this many points.
export const SPOOF_VOICEMAIL_AT = 3;

export const TOLL_FREE_AREA_CODES: ReadonlySet<string> = new Set(['800', '833', '844', '855', '866', '877', '888']);

// --- Number helpers ---

// Digits only. Ten digits get +1; eleven starting with 1 get +. Anything
// shorter (911, 711) stays as plain digits. Returns '' for text with no digits.
export function normalizeDigits(value: string): string {
  const d = value.replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d.startsWith('1')) return '+' + d;
  return d;
}

// North American number split: area code (NPA), exchange (NXX), or undefined.
export function splitNanp(number: string): { npa: string; nxx: string } | undefined {
  const n = normalizeDigits(number);
  if (!/^\+1\d{10}$/.test(n)) return undefined;
  return { npa: n.slice(2, 5), nxx: n.slice(5, 8) };
}

function sameExchange(a: string, b: string): boolean {
  const x = splitNanp(a);
  const y = splitNanp(b);
  return x !== undefined && y !== undefined && x.npa === y.npa && x.nxx === y.nxx;
}

export function isTollFree(number: string): boolean {
  const p = splitNanp(number);
  return p !== undefined && TOLL_FREE_AREA_CODES.has(p.npa);
}

export function findWatchEntry(from: string, watch: SpoofWatchList): WatchEntry | undefined {
  const n = normalizeDigits(from);
  if (n === '') return undefined;
  const hit = watch.entries.find((e) => normalizeDigits(e.number) === n);
  if (hit !== undefined) return hit;
  if (watch.includeTollFree && isTollFree(from)) {
    return { number: n, label: 'a toll-free number', category: 'toll_free' };
  }
  return undefined;
}

// True when the number's area code is covered by the table and its exchange is
// not assigned in it. An uncovered area code returns false (unknown, no signal).
export function isUnassignedBlock(number: string, table: NanpaTable): boolean {
  const p = splitNanp(number);
  if (p === undefined) return false;
  const exchanges = table.assigned.get(p.npa);
  if (exchanges === undefined) return false;
  return !exchanges.has(p.nxx);
}

export function findCarrierTag(carrier: string | undefined, tags: CarrierTags): CarrierTag | undefined {
  if (carrier === undefined) return undefined;
  const c = carrier.trim().toLowerCase();
  if (c === '') return undefined;
  return tags.tags.find((t) => t.carrier.trim().toLowerCase() === c);
}

// Silent caller (Requirement 18.8): every screening answer is empty.
export function isSilentInterview(answers: Readonly<Record<string, string>>): boolean {
  const values = Object.values(answers);
  return values.length > 0 && values.every((v) => v.trim() === '');
}

// --- The signals ---

const STIR_SOURCE = 'caller ID verification header (StirVerstat)';

function scopeText(b: BurstInfo): string {
  switch (b.scope) {
    case 'number':
      return 'this number';
    case 'exchange':
      return 'numbers with the same area code and exchange';
    case 'carrier':
      return 'numbers on the same carrier';
  }
}

export function spoofSignals(input: SpoofInput): SpoofResult {
  const reasons: SpoofReason[] = [];
  const add = (id: keyof typeof SPOOF_WEIGHTS, text: string, source: string): void => {
    reasons.push({ id, text, source, weight: SPOOF_WEIGHTS[id] });
  };

  // 18.1: failed, missing or C raises risk. 18.2: A (and B) add nothing.
  if (input.stir === 'failed') {
    add('stir_failed', 'Caller ID verification failed, so the number may be faked.', STIR_SOURCE);
  } else if (input.stir === 'C') {
    add('stir_c', 'Caller ID verification is C: the carrier has no direct relationship with this caller.', STIR_SOURCE);
  } else if (input.stir === 'not_available') {
    add(
      'stir_missing',
      'Caller ID verification is not available. This is common and is not a failure on its own, but it adds a little risk.',
      STIR_SOURCE,
    );
  }

  // 18.3: a number on the spoof watch list is always screened.
  let screenRequired = false;
  if (input.watch !== undefined) {
    const hit = findWatchEntry(input.from, input.watch);
    if (hit !== undefined) {
      screenRequired = true;
      const note =
        input.stir === 'A'
          ? ' An A rating does not make it safe, because scammers can show A on a faked number.'
          : '';
      add(
        'watch_list',
        'The number matches your spoof watch list (' + hit.label + '). Scammers fake numbers like this, so the call is always screened.' + note,
        input.watch.source,
      );
    }
  }

  // 18.4: the area code and exchange are not assigned in the NANPA table.
  if (input.nanpa !== undefined && isUnassignedBlock(input.from, input.nanpa)) {
    const p = splitNanp(input.from);
    add(
      'unassigned_block',
      'Number block not assigned: ' + (p === undefined ? 'this block' : p.npa + '-' + p.nxx) + ' is not assigned in the NANPA table.',
      input.nanpa.source,
    );
  }

  // 18.5: non-fixed VoIP on a carrier named in an FCC order or removed from the RMD.
  if (input.carrierTags !== undefined && input.lineType === 'voip') {
    const tag = findCarrierTag(input.carrier, input.carrierTags);
    if (tag !== undefined) {
      add(
        'carrier_tag',
        tag.kind === 'fcc_order'
          ? 'Carrier named in FCC orders (' + tag.carrier + '), on a non-fixed VoIP line.'
          : 'Carrier removed from the Robocall Mitigation Database (' + tag.carrier + '), on a non-fixed VoIP line.',
        input.carrierTags.source,
      );
    }
  }

  // 18.6: same area code and exchange as the owner's number. Mild.
  if (input.ownerNumber !== undefined && sameExchange(input.from, input.ownerNumber)) {
    add(
      'neighbor',
      'Neighbor match: same area code and exchange as your number. Mild risk only, because real neighbors call too.',
      'comparison with your own number',
    );
  }

  // 18.7: a burst of reports.
  if (input.burst !== undefined && input.burst.installs > 0) {
    add(
      'burst',
      'Burst: ' + input.burst.installs + ' Ghost Operator users reported ' + scopeText(input.burst) + ' in the last 24 hours.',
      input.burst.simulated === true ? 'Scam Exchange (simulated network data)' : 'Scam Exchange',
    );
  }

  // 18.8: silence through the screening questions.
  if (input.silent === true) {
    add('silent', 'Silent caller: said nothing through the screening questions.', 'screening interview');
  }

  const risk = reasons.reduce((sum, r) => sum + r.weight, 0);
  return { risk, reasons, screenRequired };
}

// One line for the card and the decision reasons: the reason and its source.
export function formatSpoofReason(r: SpoofReason): string {
  return r.text + ' (source: ' + r.source + ')';
}
