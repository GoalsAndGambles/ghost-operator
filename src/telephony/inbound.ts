// What Twilio sends with an incoming call (Requirement 1.2 and 1.3). Pure.
//
// Whether StirVerstat and ForwardedFrom arrive on calls forwarded by the carrier
// is not yet known (task 0, the real phone test). Both are therefore optional:
// a missing StirVerstat is "not available" (never passed, never failed) and a
// missing ForwardedFrom changes nothing.

import type { StirVerstat } from '../engine/types.js';
import { normalizeNumber } from '../owner/lists.js';

export interface InboundCall {
  readonly callSid: string;
  readonly from: string;
  readonly to: string;
  readonly forwardedFrom?: string;
  // The value Twilio sent, unchanged. Absent when Twilio sent none.
  readonly stirVerstat?: string;
  readonly stir: StirVerstat;
  readonly callToken?: string;
  // The city and state Twilio reports for the number (Requirement 35.14). FromZip is not kept: nothing here needs it.
  readonly fromCity?: string;
  readonly fromState?: string;
}

// Twilio values: TN-Validation-Passed-A, -B, -C, TN-Validation-Failed-A, -B, -C
// and No-TN-Validation. "No validation" and anything unknown are "not available",
// because nothing was checked. Only a failed validation is "failed".
export function stirFromVerstat(value: string | undefined): StirVerstat {
  if (value === undefined) return 'not_available';
  const v = value.trim();
  const passed = /^TN-Validation-Passed-([ABC])$/.exec(v);
  if (passed !== null) return passed[1] as 'A' | 'B' | 'C';
  if (/^TN-Validation-Failed-[ABC]$/.test(v)) return 'failed';
  return 'not_available';
}

function clean(v: string | undefined, max: number): string | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  return t === '' ? undefined : t.slice(0, max);
}

export type ParsedInbound = { readonly ok: true; readonly call: InboundCall } | { readonly ok: false; readonly error: string };

export function parseInbound(fields: Readonly<Record<string, string>>): ParsedInbound {
  const callSid = clean(fields['CallSid'], 64);
  const rawFrom = clean(fields['From'], 40);
  if (callSid === undefined || !/^[A-Za-z0-9]{6,64}$/.test(callSid)) return { ok: false, error: 'missing or bad CallSid' };
  if (rawFrom === undefined) return { ok: false, error: 'missing From' };
  const fwd = clean(fields['ForwardedFrom'], 40);
  const verstat = clean(fields['StirVerstat'], 60);
  return {
    ok: true,
    call: {
      callSid,
      from: normalizeNumber(rawFrom) ?? rawFrom,
      to: clean(fields['To'], 40) ?? '',
      forwardedFrom: fwd === undefined ? undefined : (normalizeNumber(fwd) ?? fwd),
      stirVerstat: verstat,
      stir: stirFromVerstat(verstat),
      callToken: clean(fields['CallToken'], 2000),
      fromCity: clean(fields['FromCity'], 60),
      fromState: clean(fields['FromState'], 60),
    },
  };
}
