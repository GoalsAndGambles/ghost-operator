// What an owner alert says about a call (Requirement 39.4), and the plain words for it.
//
// Every value is a fact from the stored call record: what Twilio sent (number, city and state of the number's records), what the
// lookups returned (name, FTC count), what the engine recorded (caller ID rating, risk) and what the caller said. The access code
// is only a flag (given or none): its value, its name and its id never enter this type. Pure; type imports only apart from the
// spoken code remover.

import type { CallRecord } from './calls.js';
import type { Risk } from '../engine/types.js';
import { removeSpokenCode } from './guard.js';

export type AlertCallerId = 'passed' | 'failed' | 'not_checked';

export interface AlertFacts {
  // The number as stored (usually +1 and ten digits). Shown through formatUsNumber.
  readonly number?: string;
  // The name the caller name lookup returned. It can be wrong.
  readonly name?: string;
  // The city and state the phone company lists for the number. Never where anyone is.
  readonly city?: string;
  readonly state?: string;
  readonly callerId?: AlertCallerId;
  // The FTC count. Absent when the lookup gave none, so the line is left out rather than saying "None found" without knowing.
  readonly ftcCount?: number;
  // What the caller said they wanted, with any spoken code removed, at most 200 characters.
  readonly reason?: string;
  readonly accessCode?: 'given' | 'none';
  readonly risk?: Risk;
  // The live call guard: the plain reason the phrase is a scam sign. Our own words, not the caller's.
  readonly tactic?: string;
}

export const MAX_REASON_CHARS = 200;

export function verdictWordsFor(risk: Risk): string {
  return risk === 'high' ? 'Likely a scam' : risk === 'medium' ? 'Not sure' : 'Looks safe';
}

export function riskWord(risk: Risk): string {
  return risk === 'high' ? 'High' : risk === 'medium' ? 'Medium' : 'Low';
}

// (404) 555-0142 for a US number, anything else as it was given.
export function formatUsNumber(raw: string): string {
  const given = raw.trim();
  const m = /^(?:\+1|1)?(\d{3})(\d{3})(\d{4})$/.exec(given);
  if (m === null) return given;
  // A bare ten digit run or +1 with ten digits. An eleven digit run that does not start with 1 is not a US number.
  if (!/^(\+1|1)?\d{10}$/.test(given)) return given;
  return '(' + m[1] + ') ' + m[2] + '-' + m[3];
}

function plain(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u2014\u2013]/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanValue(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const v = plain(text);
  return v === '' ? undefined : v;
}

// What they said, as one short line that is safe to put inside quotation marks.
export function cleanReason(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const v = plain(removeSpokenCode(text)).replace(/"/g, "'");
  if (v === '') return undefined;
  return v.length > MAX_REASON_CHARS ? v.slice(0, MAX_REASON_CHARS).trimEnd() : v;
}

export function alertFactsFromCall(call: CallRecord): AlertFacts {
  const s = call.signals;
  const t = call.telephony;
  const name = cleanValue(s.callerName);
  const city = cleanValue(t?.fromCity);
  const state = cleanValue(t?.fromState);
  const reason = cleanReason(s.stated?.text);
  return {
    number: s.from,
    ...(name === undefined ? {} : { name }),
    ...(city === undefined ? {} : { city }),
    ...(state === undefined ? {} : { state }),
    callerId: s.stir === 'failed' ? 'failed' : s.stir === 'not_available' ? 'not_checked' : 'passed',
    ...(s.ftc === undefined ? {} : { ftcCount: s.ftc.count }),
    ...(reason === undefined ? {} : { reason }),
    accessCode: s.accessCode?.valid === true ? 'given' : 'none',
    risk: call.recommendation.risk,
  };
}
