// Review card view model (Requirements 6.2, 2.5). It reads top to bottom as the
// switchboard UI steering says: caller ID verification, line type and carrier,
// caller name, number issued in, FTC complaints (unverified), what the caller
// said, the suggested decision with reasons, then the four buttons.
//
// Every fact comes from the call's signals or the caller's own words. Missing
// facts say so. Type-only engine imports keep this bundle-safe for the browser.

import type { CallRecord, DecisionSource, LampState, OwnerAction } from './calls.js';
import { OWNER_ACTIONS, holdRemainingMs, lampState, timeoutAction } from './calls.js';
import { isConnectedNow } from './call-stage.js';
import { buildCallSummary, type PlainSummary, type SummaryContext } from './summary.js';
import { buildCallerSummary, type CallerSummary } from './caller-summary.js';

export interface CardRow {
  readonly key:
    | 'caller_id'
    | 'line'
    | 'name'
    | 'issued'
    | 'ftc'
    | 'said'
    | 'network'
    | 'spoof'
    | 'bot'
    | 'watch'
    | 'list_code';
  readonly label: string;
  readonly value: string;
  // Extra warning line shown under the value.
  readonly warning?: string;
}

export interface ReviewCard {
  readonly callId: string;
  readonly simulated: boolean;
  readonly callerNumber: string;
  readonly rows: readonly CardRow[];
  readonly said: readonly string[];
  readonly suggestion: { readonly action: string; readonly risk: string; readonly reasons: readonly string[] };
  readonly buttons: readonly { readonly action: OwnerAction; readonly label: string; readonly enabled: boolean }[];
  readonly lamp: LampState;
  readonly lampLabel: string;
  readonly crackedLamp: boolean;
  readonly secondsLeft: number;
  readonly outcome?: string;
  // For the call screen (Requirement 28): what was recorded, whether the call is still connected, and what the 45 second rule will do.
  readonly decision?: { readonly action: OwnerAction; readonly source: DecisionSource };
  readonly connectedNow: boolean;
  readonly timeoutAction: OwnerAction;
  // Who called, in a few rows, shown first on the card (Requirement 35.14 and 35.15).
  readonly callerSummary: CallerSummary;
  // The plain four-part summary (Requirement 21).
  readonly summary: PlainSummary;
  // Set when a caller with a valid code was asked the family phrase and did not know it (Requirement 27.7). One tap revokes the code.
  readonly revokeCode?: { readonly id: string; readonly name: string };
  // The live call guard (Requirement 22), when it was switched on for this call.
  readonly guard?: {
    readonly status: string;
    readonly notRunningWhy?: string;
    readonly hits: readonly { readonly id: string; readonly at: number; readonly category: string; readonly said: string; readonly why: string; readonly response?: 'end' | 'known' }[];
    readonly unanswered: boolean;
  };
}

const NOT_AVAILABLE = 'not available';

const BUTTON_LABELS: Readonly<Record<OwnerAction, string>> = {
  connect: 'Connect',
  voicemail: 'Voicemail',
  callback: 'Callback',
  block: 'Block',
};

const LAMP_LABELS: Readonly<Record<LampState, string>> = {
  dark: 'Lamp dark: no call waiting',
  steady: 'Lamp lit: caller waiting on hold',
  blink_slow: 'Lamp blinking: time is running out',
  blink_fast: 'Lamp blinking fast: under 10 seconds left',
};

function plain(text: string): string {
  return text.replace(/[\u2014\u2013]/g, ' ');
}

export function outcomeText(call: CallRecord): string | undefined {
  if (call.decided === undefined) return undefined;
  const by =
    call.decided.source === 'owner'
      ? 'You chose'
      : call.decided.source === 'rules'
        ? 'The rules decided right away, without holding the caller:'
        : call.decided.source === 'caller'
          ? 'The caller chose'
          : 'No answer in 45 seconds, so the rules chose';
  const labels: Readonly<Record<OwnerAction, string>> = {
    connect: 'Connect',
    voicemail: 'Voicemail',
    callback: 'Callback',
    block: 'Block',
  };
  const notes: string[] = [by + ' ' + labels[call.decided.action] + '.'];
  if (call.decoy !== undefined) {
    const secs = call.decoy.durationSec;
    notes.push('Decoy mode kept the caller talking for ' + secs + (secs === 1 ? ' second.' : ' seconds.') + ' A report draft is ready.');
  }
  if (call.voicemail !== undefined) {
    notes.push('The caller left a voicemail of ' + call.voicemail.durationSec + (call.voicemail.durationSec === 1 ? ' second.' : ' seconds.'));
  }
  if (call.liveNote !== undefined) notes.push(plain(call.liveNote));
  return notes.join(' ');
}

function revokeFor(call: CallRecord): { revokeCode?: { id: string; name: string } } {
  const s = call.signals;
  const o = s.familyPhrase?.outcome;
  if (s.accessCode?.valid !== true || s.accessCode.id === undefined || (o !== 'failed' && o !== 'no_answer' && o !== 'locked')) return {};
  return { revokeCode: { id: s.accessCode.id, name: plain(s.accessCode.name) } };
}

export function buildReviewCard(call: CallRecord, now: number, summaryCtx: SummaryContext = { sharingOn: false }): ReviewCard {
  const s = call.signals;
  const rows: CardRow[] = [];

  // 1. Caller ID verification, first, with the faked-number warning (Req 2.5).
  rows.push({
    key: 'caller_id',
    label: 'Caller ID verification',
    value: s.stir === 'not_available' ? NOT_AVAILABLE : s.stir === 'failed' ? 'failed' : 'rated ' + s.stir,
    warning:
      s.stir === 'failed'
        ? 'Caller ID failed verification. This number may be faked, so the lookups below may describe someone else.'
        : undefined,
  });

  // 2. Line type and carrier.
  const line = [s.lineType, s.carrier ? plain(s.carrier) : undefined].filter((x) => x !== undefined);
  rows.push({
    key: 'line',
    label: 'Line type and carrier',
    value: line.length > 0 ? line.join(', ') : NOT_AVAILABLE,
  });

  // 3. Caller name, only what the lookup returned.
  rows.push({
    key: 'name',
    label: 'Caller name (from lookup)',
    value: s.callerName ? plain(s.callerName) : NOT_AVAILABLE,
  });

  // 4. Area, never "calling from".
  rows.push({
    key: 'issued',
    label: 'Number issued in',
    value: s.issuedIn ? plain(s.issuedIn) : NOT_AVAILABLE,
  });

  // 5. FTC complaints with the label, count and date range.
  rows.push({
    key: 'ftc',
    label: 'FTC complaints',
    value: s.ftc
      ? (s.ftc.atLeast === true ? 'at least ' : '') + s.ftc.count +
        ' unverified consumer reports from ' +
        s.ftc.first +
        ' to ' +
        s.ftc.last +
        (s.ftc.subjects.length > 0 ? '. Subjects: ' + s.ftc.subjects.map(plain).join(', ') : '')
      : NOT_AVAILABLE,
  });

  if (s.watchList) {
    rows.push({ key: 'watch', label: 'Scam Watch', value: 'on the watch list (' + plain(s.watchList.reason) + ')' });
  }
  if (s.network?.flagged === true) {
    rows.push({
      key: 'network',
      label: 'Scam network',
      value:
        'reported by ' +
        s.network.installs +
        ' other Ghost Operator users in the last 14 days' +
        (s.network.simulated === true ? ' (simulated network data)' : ''),
    });
  }
  // 18.9: every spoof signal with its source. Not shown for an allow-listed or
  // valid-code caller, because those signals did not affect the decision.
  if (s.spoof !== undefined && s.listMatch !== 'allow' && s.accessCode?.valid !== true) {
    for (const r of s.spoof.reasons) {
      rows.push({ key: 'spoof', label: 'Spoofing signal', value: plain(r.text) + ' Source: ' + plain(r.source) + '.' });
    }
  }
  // 20.7: the bot check as a score with reasons, never a verdict. Exempt callers have none.
  if (s.bot !== undefined && !s.bot.exempt && s.listMatch !== 'allow' && s.accessCode?.valid !== true) {
    rows.push({
      key: 'bot',
      label: 'Voice bot check (a score, not a verdict)',
      value:
        s.bot.score + ' of 100, ' + s.bot.band + '. ' +
        (s.bot.reasons.length > 0 ? s.bot.reasons.map(plain).join(' ') : 'No bot-like signals.') +
        ' Challenge: ' + s.bot.challenge.replace('_', ' ') + '.',
    });
  }
  if (s.listMatch || s.accessCode) {
    rows.push({
      key: 'list_code',
      label: 'List or access code',
      value: [
        s.listMatch ? 'on your ' + s.listMatch + ' list' : undefined,
        s.accessCode ? 'access code used: ' + plain(s.accessCode.name) : undefined,
      ]
        .filter((x) => x !== undefined)
        .join('; '),
    });
  }

  // 6. What the caller said, their own words only.
  const said = call.transcript.filter((t) => t.speaker === 'caller').map((t) => plain(t.text));

  const lamp = lampState(call, now);
  return {
    callId: call.id,
    simulated: call.simulated,
    callerNumber: call.signals.from,
    rows,
    said,
    suggestion: {
      action: call.recommendation.action,
      risk: call.recommendation.risk,
      reasons: call.recommendation.reasons.map(plain),
    },
    buttons: OWNER_ACTIONS.map((action) => ({
      action,
      label: BUTTON_LABELS[action],
      enabled: call.status === 'on_hold',
    })),
    lamp,
    lampLabel: LAMP_LABELS[lamp],
    crackedLamp: s.stir === 'failed',
    secondsLeft: Math.ceil(holdRemainingMs(call, now) / 1000),
    outcome: outcomeText(call),
    ...(call.decided === undefined ? {} : { decision: { action: call.decided.action, source: call.decided.source } }),
    connectedNow: isConnectedNow(call, now),
    timeoutAction: timeoutAction(call.recommendation.action),
    callerSummary: buildCallerSummary(call),
    summary: buildCallSummary(call, summaryCtx),
    ...revokeFor(call),
    guard:
      call.guard === undefined
        ? undefined
        : {
            status: call.guard.status,
            ...(call.guard.notRunningWhy === undefined ? {} : { notRunningWhy: call.guard.notRunningWhy }),
            hits: call.guard.hits.map((h) => ({ id: h.id, at: h.at, category: h.category, said: plain(h.said), why: plain(h.why), response: h.response?.kind })),
            unanswered: call.guard.hits.some((h) => h.response === undefined),
          },
  };
}
