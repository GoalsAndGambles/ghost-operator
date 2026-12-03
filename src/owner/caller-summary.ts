// The caller summary (Requirement 35.14 to 35.16): who called, in a few plain rows, shown first on the review card.
//
// Every row is a fact from the call record: what Twilio sent (number, city and state, forwarded from), what the
// lookups returned (line type, FTC reports), what the engine recorded (caller ID rating, verdict, code result) and
// what the caller said (their name, in quotes). A missing fact says so. The city and state are what Twilio holds for
// the number, so they are labelled that way and never read as where the caller is. Pure and bundle safe: type
// imports only.

import type { CallRecord } from './calls.js';
import type { LineType } from '../engine/types.js';

export type CallerSummaryKey = 'number' | 'city_state' | 'forwarded' | 'caller_id' | 'line' | 'ftc' | 'verdict' | 'code' | 'said' | 'confirmed';

export interface CallerSummaryRow {
  readonly key: CallerSummaryKey;
  readonly label: string;
  readonly value: string;
}

export interface CallerSummary {
  readonly heading: string;
  readonly rows: readonly CallerSummaryRow[];
  // The same rows as one plain block, for a text message or a screen reader.
  readonly text: string;
}

const UNKNOWN = 'unknown';
const LINE_WORDS: Readonly<Record<LineType, string>> = {
  mobile: 'mobile line',
  landline: 'landline',
  voip: 'internet phone line',
  other: 'another kind of phone line',
};

function plain(s: string): string {
  return s.replace(/[\u2014\u2013]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function cityState(city: string | undefined, state: string | undefined): string {
  const c = city === undefined ? '' : plain(city);
  const s = state === undefined ? '' : plain(state);
  if (c === '' && s === '') return UNKNOWN;
  if (s === '') return c + ', state unknown';
  if (c === '') return 'city unknown, ' + s;
  return c + ', ' + s;
}

export function verdictWords(risk: 'low' | 'medium' | 'high'): string {
  return risk === 'high' ? 'Likely a scam' : risk === 'medium' ? 'Not sure' : 'Looks real';
}

export function callerIdWords(stir: CallRecord['signals']['stir']): string {
  if (stir === 'not_available') return 'Caller ID was not checked (no verification came with this call)';
  if (stir === 'failed') return 'Caller ID failed verification. This number may be faked.';
  return 'Caller ID rated ' + stir;
}

export function codeResultWords(call: CallRecord): string {
  const result = call.telephony?.codeResult ?? (call.signals.accessCode?.valid === true ? 'valid' : 'none');
  if (result === 'valid') return 'Valid code: ' + plain(call.signals.accessCode?.name ?? 'unnamed');
  if (result === 'wrong') return 'Wrong code';
  if (result === 'paused') return 'Code entry was paused, so the caller was screened';
  return 'No code given';
}

export function buildCallerSummary(call: CallRecord): CallerSummary {
  const s = call.signals;
  const t = call.telephony;
  const ftc = s.ftc;
  const rows: CallerSummaryRow[] = [
    { key: 'number', label: 'Number', value: s.from },
    { key: 'city_state', label: 'City and state Twilio reports for this number', value: cityState(t?.fromCity, t?.fromState) },
    { key: 'forwarded', label: 'Forwarded from', value: t?.forwardedFrom === undefined || t.forwardedFrom === '' ? 'not given' : plain(t.forwardedFrom) },
    { key: 'caller_id', label: 'Caller ID', value: callerIdWords(s.stir) },
    { key: 'line', label: 'Line type', value: s.lineType === undefined ? UNKNOWN : LINE_WORDS[s.lineType] },
    {
      key: 'ftc',
      label: 'FTC reports',
      value:
        ftc === undefined
          ? 'None found, or the lookup was not available'
          : (ftc.atLeast === true ? 'at least ' : '') + ftc.count + ' unverified consumer reports from ' + plain(ftc.first) + ' to ' + plain(ftc.last),
    },
    { key: 'verdict', label: 'Verdict', value: verdictWords(call.recommendation.risk) },
    { key: 'code', label: 'Access code', value: codeResultWords(call) },
    {
      key: 'said',
      label: 'Name the caller said',
      value: t?.saidName === undefined || plain(t.saidName) === '' ? 'No name given' : '"' + plain(t.saidName).replace(/"/g, "'") + '"',
    },
  ];
  if (t?.numberConfirmed === true) {
    rows.splice(1, 0, { key: 'confirmed', label: 'Number confirmed by text', value: 'Yes. The caller typed a code that was texted to this number.' });
  }
  return {
    heading: 'Who called',
    rows,
    text: rows.map((r) => r.label + ': ' + r.value).join('\n'),
  };
}
