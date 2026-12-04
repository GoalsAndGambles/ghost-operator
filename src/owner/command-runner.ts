// Runs one owner text command (Requirement 41): the side effects around the pure parts in text-commands.ts.
//
// Order: skip a repeated message id, read the text (a text that is no command is ignored and not counted), count it against the
// limit of 10 an hour, work out the change, save it, act on the live call as the desk buttons do, then tell the owner by email.
// No text is sent: the reply by text is built behind the same four conditions as every other reply and stays off.
//
// Nothing here logs. A code value goes to the owner mail channel and nowhere else; when that send fails the code is revoked.

import { revokeAccessCode, oneTimeShareLine } from './lists.js';
import type { OwnerAction } from './calls.js';
import type { OwnerState } from './state.js';
import { TEXT_COMMANDS_HELP, TEXT_COMMANDS_TITLE } from './command-help.js';
import { applyCommand, parseCommand, type Applied } from './text-commands.js';
import { dispatchReply, type ReplyDecision, type SmsReplyConfig, type SmsSender } from './sms-reply.js';

export const MAX_COMMANDS_PER_HOUR = 10;
export const COMMAND_WINDOW_MS = 60 * 60 * 1000;
const SEEN_MAX = 500;

// The owner's own mail address, behind the Email alerts switch. `available` is false when no mail can go.
export interface OwnerMailer {
  available(): boolean;
  send(subject: string, text: string): Promise<boolean>;
}

export interface CommandRunnerDeps {
  readonly store: { get(): OwnerState; set(state: OwnerState): void };
  readonly now: () => number;
  // Acts on the live call, as the desk buttons do. Not awaited.
  readonly onDecision?: (callId: string, action: OwnerAction) => Promise<void>;
  readonly mail?: OwnerMailer;
  readonly limiter: { take(key: string, now: number): boolean };
  readonly replyConfig: SmsReplyConfig;
  readonly sender?: SmsSender;
  // For the share line of a code email.
  readonly ghostNumber?: string;
  readonly ownerNumber: string;
}

export interface CommandRunner {
  run(sid: string, body: string): Promise<void>;
}

// The reply by text (Requirement 41.11): the same four conditions as every reply, a sender, and only the owner's number.
export function decideCommandReply(config: SmsReplyConfig, ownerNumber: string | undefined, body: string, senderExists: boolean): ReplyDecision {
  if (!config.enabled || !config.planIncludesReplies || !config.carrierApproved || !senderExists || ownerNumber === undefined) {
    return { send: false, reason: 'disabled' };
  }
  return { send: true, to: ownerNumber, body };
}

const LIMIT_WORDS = 'Too many text commands this hour. Nothing was done. Try again in an hour, or use your desk.';

function subjectFor(words: string, done: boolean): string {
  return done ? words : 'Nothing was done';
}

function codeEmail(a: NonNullable<Applied['code']>, ghostNumber: string | undefined): { subject: string; text: string } {
  const length = a.expiresIn === '1h' ? '1 hour' : '1 day';
  return {
    subject: 'Your Ghost Operator access code',
    text: [
      'You asked for a code by text.',
      '',
      'Your code: ' + a.value,
      a.once ? 'It works one time, for up to ' + length + '.' : 'It works for ' + length + '.',
      oneTimeShareLine(ghostNumber, a.value),
      '',
      'This email is the only place the code is shown. Ghost Operator never texts a code.',
      'Revoke it any time on the Access codes tab of your owner desk.',
    ].join('\n'),
  };
}

export function createCommandRunner(deps: CommandRunnerDeps): CommandRunner {
  const seen = new Map<string, true>();
  let limitNoticeAt: number | undefined;

  const tell = async (subject: string, text: string): Promise<boolean> => {
    if (deps.mail === undefined || !deps.mail.available()) return false;
    try {
      return await deps.mail.send(subject, text);
    } catch {
      return false;
    }
  };

  return {
    async run(sid, body) {
      if (seen.has(sid)) return;
      seen.set(sid, true);
      if (seen.size > SEEN_MAX) {
        const oldest = seen.keys().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      const parsed = parseCommand(body);
      if (parsed.kind === 'none') return;
      const now = deps.now();

      if (!deps.limiter.take('owner-command', now)) {
        if (limitNoticeAt === undefined || now - limitNoticeAt >= COMMAND_WINDOW_MS) {
          limitNoticeAt = now;
          await tell('Too many text commands', LIMIT_WORDS);
        }
        return;
      }
      if (parsed.kind === 'invalid') {
        await tell('Nothing was done', 'Nothing was done: I did not understand that. Text HELP to Ghost Operator for the commands.');
        return;
      }
      if (parsed.command.kind === 'help') {
        await tell('Ghost Operator ' + TEXT_COMMANDS_TITLE.toLowerCase(), [TEXT_COMMANDS_TITLE, '', ...TEXT_COMMANDS_HELP].join('\n'));
        return;
      }
      // A code is made only when its email can go: the value has no other place to be shown.
      if (parsed.command.kind === 'code' && (deps.mail === undefined || !deps.mail.available())) return;

      const applied = applyCommand(deps.store.get(), parsed.command, now);
      if (applied.state !== deps.store.get()) deps.store.set(applied.state);

      if (applied.decide !== undefined && deps.onDecision !== undefined) {
        void deps.onDecision(applied.decide.callId, applied.decide.action).catch(() => undefined);
      }

      if (applied.code !== undefined) {
        const email = codeEmail(applied.code, deps.ghostNumber);
        const ok = await tell(email.subject, email.text);
        if (!ok) {
          const revoked = revokeAccessCode(deps.store.get(), applied.code.id, deps.now());
          if (revoked.ok) deps.store.set(revoked.state);
        }
        return;
      }

      await tell(subjectFor(applied.outcome.words, applied.outcome.done), applied.outcome.words);
      const reply = decideCommandReply(deps.replyConfig, deps.ownerNumber, applied.outcome.words, deps.sender !== undefined);
      await dispatchReply(deps.sender, reply);
    },
  };
}
