// The text reply path (task 8.2, Requirements 9.5, 9.6 and 9.7). Pure policy
// plus one dispatch function. SMS_REPLIES_ENABLED is off by default.
//
// A reply is sent only when ALL of these hold:
//   - SMS_REPLIES_ENABLED is exactly "true"
//   - the owner's plan includes screening replies (OWNER_PLAN=screening)
//   - the carrier verification (A2P 10DLC or toll-free) is approved
//     (SMS_CARRIER_VERIFICATION=approved)
//   - the sender is an unknown US number: not allow-listed, not trusted, not on
//     the block list, not opted out with STOP, not already answered today
//   - the text itself shows no red flags (replying to a scam text would only
//     confirm that the number is live)
// Otherwise nothing is sent and the dashboard says "replies pending carrier
// approval". A STOP is permanent: that sender is never texted again.
//
// No real sender exists in this repository. dispatchReply is the only place that
// calls a sender, and it calls one only for a "send" decision. With no sender
// configured nothing can leave, whatever the flags say.

import { isSafeQuestion } from '../engine/questions.js';

export interface SmsReplyConfig {
  readonly enabled: boolean;
  readonly planIncludesReplies: boolean;
  readonly carrierApproved: boolean;
}

export function smsReplyConfigFromEnv(env: Readonly<Record<string, string | undefined>>): SmsReplyConfig {
  return {
    enabled: env['SMS_REPLIES_ENABLED']?.trim() === 'true',
    planIncludesReplies: env['OWNER_PLAN']?.trim() === 'screening',
    carrierApproved: env['SMS_CARRIER_VERIFICATION']?.trim() === 'approved',
  };
}

export const NO_REPLIES: SmsReplyConfig = { enabled: false, planIncludesReplies: false, carrierApproved: false };

export const SMS_PENDING_NOTICE = 'replies pending carrier approval';

// True when any condition of 9.5 is not met, so the dashboard shows the notice.
export function repliesPending(c: SmsReplyConfig): boolean {
  return !(c.enabled && c.planIncludesReplies && c.carrierApproved);
}

// The one question we text. It has no link, asks for nothing sensitive, and
// makes no promise for the owner.
export const SMS_SCREEN_QUESTION =
  'This number screens texts with an automated assistant. Who is this, and what is it about? Reply STOP to opt out.';

export type NoReplyReason =
  | 'stop_keyword'
  | 'opted_out'
  | 'disabled'
  | 'plan'
  | 'not_approved'
  | 'trusted'
  | 'blocked'
  | 'flagged'
  | 'not_a_phone_number'
  | 'already_today';

export type ReplyDecision =
  | { readonly send: true; readonly to: string; readonly body: string }
  | { readonly send: false; readonly reason: NoReplyReason };

export interface ReplyFacts {
  readonly from: string;
  readonly stopKeyword: boolean;
  readonly optedOut: boolean;
  readonly trusted: boolean;
  readonly blocked: boolean;
  readonly flagged: boolean;
  readonly lastReplyDay?: string;
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function decideSmsReply(config: SmsReplyConfig, facts: ReplyFacts, now: number): ReplyDecision {
  if (facts.stopKeyword) return { send: false, reason: 'stop_keyword' };
  if (facts.optedOut) return { send: false, reason: 'opted_out' };
  if (!config.enabled) return { send: false, reason: 'disabled' };
  if (!config.planIncludesReplies) return { send: false, reason: 'plan' };
  if (!config.carrierApproved) return { send: false, reason: 'not_approved' };
  if (facts.blocked) return { send: false, reason: 'blocked' };
  if (facts.trusted) return { send: false, reason: 'trusted' };
  if (!/^\+1[2-9]\d{9}$/.test(facts.from)) return { send: false, reason: 'not_a_phone_number' };
  if (facts.flagged) return { send: false, reason: 'flagged' };
  if (facts.lastReplyDay === utcDay(now)) return { send: false, reason: 'already_today' };
  // The fixed question must always pass the same safety check as the call bank.
  if (!isSafeQuestion(SMS_SCREEN_QUESTION)) return { send: false, reason: 'disabled' };
  return { send: true, to: facts.from, body: SMS_SCREEN_QUESTION };
}

const REASON_TEXT: Readonly<Record<NoReplyReason, string>> = {
  stop_keyword: 'The sender asked to stop, so nothing is sent.',
  opted_out: 'The sender opted out with STOP, so they are never texted again.',
  disabled: 'Text replies are switched off, so nothing is sent.',
  plan: 'The owner plan does not include screening replies, so nothing is sent.',
  not_approved: 'Carrier verification is not approved yet, so nothing is sent.',
  trusted: 'The sender is trusted, so no screening question is needed.',
  blocked: 'The sender is on the block list, so nothing is sent.',
  flagged: 'The text has red flags. Replying could confirm the number is live, so nothing is sent.',
  not_a_phone_number: 'The sender is not a US phone number, so nothing is sent.',
  already_today: 'This sender already got a question today, so nothing more is sent.',
};

export function noReplyText(reason: NoReplyReason): string {
  return REASON_TEXT[reason];
}

// --- Dispatch: the only code that calls a sender ---

export interface SmsSender {
  send(to: string, body: string): Promise<{ readonly ok: boolean }>;
}

export type DispatchStatus = 'sent' | 'failed' | 'no_sender' | 'not_sent';

export async function dispatchReply(sender: SmsSender | undefined, decision: ReplyDecision): Promise<DispatchStatus> {
  if (!decision.send) return 'not_sent';
  if (sender === undefined) return 'no_sender';
  try {
    const r = await sender.send(decision.to, decision.body);
    return r.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}

// A sender that only records what it was asked to send. Used in tests; it is a
// real implementation of the interface, not a mock of this module.
export interface RecordingSmsSender extends SmsSender {
  readonly sent: { readonly to: string; readonly body: string }[];
}

export function createRecordingSmsSender(): RecordingSmsSender {
  const sent: { to: string; body: string }[] = [];
  return {
    sent,
    async send(to, body) {
      sent.push({ to, body });
      return { ok: true };
    },
  };
}
