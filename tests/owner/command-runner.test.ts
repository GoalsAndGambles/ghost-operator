// The command runner (Requirement 41.1, 41.4 to 41.9, 41.11): dedupe, rate limit, the live call, the email, and the
// outbound text that stays off. Real runner, real store and real limiter; only the mail channel and the sender are
// recorders (outside I/O).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCommandRunner, decideCommandReply, type OwnerMailer } from '../../src/owner/command-runner.js';
import { makeCommandRef } from '../../src/owner/command-refs.js';
import { createRateLimiter } from '../../src/server/rate-limit.js';
import { createOwnerStore } from '../../src/server/store.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { NO_REPLIES, createRecordingSmsSender, type SmsReplyConfig } from '../../src/owner/sms-reply.js';
import { decisionLog } from '../../src/owner/lists.js';
import type { OwnerAction } from '../../src/owner/calls.js';
import { holdsValue } from '../helpers/holds-value.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

const TTL = 15 * 60 * 1000;
const REF = 'AAAAA';
const OWNER = '+12125550177';
const GHOST = '+14045550100';

function setup(opts: { mail?: boolean; mailFails?: boolean; clock?: { now: number }; replyConfig?: SmsReplyConfig } = {}) {
  const store = createOwnerStore();
  store.set(makeCommandRef(addCall(emptyOwnerState, makeCall()), 'call-1', NOW + TTL, NOW, () => 0).state);
  const clock = opts.clock ?? { now: NOW + 1000 };
  const sent: { subject: string; text: string }[] = [];
  const mail: OwnerMailer | undefined =
    opts.mail === false
      ? undefined
      : {
          available: () => true,
          async send(subject, text) {
            if (opts.mailFails === true) return false;
            sent.push({ subject, text });
            return true;
          },
        };
  const decisions: { callId: string; action: OwnerAction }[] = [];
  const sender = createRecordingSmsSender();
  const runner = createCommandRunner({
    store,
    now: () => clock.now,
    onDecision: async (callId, action) => void decisions.push({ callId, action }),
    mail,
    limiter: createRateLimiter(10, 3_600_000),
    replyConfig: opts.replyConfig ?? NO_REPLIES,
    sender,
    ghostNumber: GHOST,
    ownerNumber: OWNER,
  });
  let n = 0;
  const run = (body: string, sid?: string) => runner.run(sid ?? 'SM' + String((n += 1)).padStart(30, '0'), body);
  return { store, run, sent, decisions, sender, clock };
}

afterEach(() => vi.restoreAllMocks());

describe('a valid command', () => {
  it('BLOCK blocks, tells the live flow, and emails the result with no reference in it', async () => {
    const t = setup();
    await t.run('block ' + REF);
    expect(t.store.get().block).toContain('+14045550100');
    expect(t.decisions).toEqual([{ callId: 'call-1', action: 'block' }]);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.subject).toBe('Done: blocked (404) 555-0100');
    expect(t.sent[0]?.text).toContain('Done: blocked (404) 555-0100');
    expect(JSON.stringify(t.sent)).not.toContain(REF);
    expect(decisionLog(t.store.get())[0]?.byText).toBe('Decided by text');
  });

  it('no text is sent back while replies are off, even with a sender present', async () => {
    const t = setup();
    await t.run('allow ' + REF);
    expect(t.sender.sent).toEqual([]);
  });

  it('the text reply is built: it goes only to the owner number, with the result words, when all four conditions hold', async () => {
    const t = setup({ replyConfig: { enabled: true, planIncludesReplies: true, carrierApproved: true } });
    await t.run('allow ' + REF);
    expect(t.sender.sent).toEqual([{ to: OWNER, body: 'Done: allowed (404) 555-0100' }]);
  });

  it('a repeated delivery of the same message id runs once', async () => {
    const t = setup();
    await t.run('block ' + REF, 'SM' + '1'.repeat(30));
    await t.run('block ' + REF, 'SM' + '1'.repeat(30));
    expect(t.sent).toHaveLength(1);
    expect(t.decisions).toHaveLength(1);
  });
});

describe('a command that does nothing', () => {
  it('a wrong reference changes nothing and the email says why', async () => {
    const t = setup();
    const before = t.store.get();
    await t.run('block BBBBB');
    expect(t.store.get()).toBe(before);
    expect(t.decisions).toEqual([]);
    expect(t.sent[0]?.text).toContain('Nothing was done');
    expect(t.sent[0]?.text).toContain('not valid or has expired');
  });

  it('an expired reference changes nothing', async () => {
    const t = setup({ clock: { now: NOW + TTL + 1 } });
    const before = t.store.get();
    await t.run('block ' + REF);
    expect(t.store.get()).toBe(before);
    expect(t.decisions).toEqual([]);
  });

  it('a text that is not a command is ignored: no change, no email, not counted', async () => {
    const t = setup();
    const before = t.store.get();
    for (let i = 0; i < 15; i += 1) await t.run('thanks, see you later');
    expect(t.store.get()).toBe(before);
    expect(t.sent).toEqual([]);
    await t.run('block ' + REF);
    expect(t.decisions).toHaveLength(1);
  });

  it('HELP sends the command list by email and changes nothing', async () => {
    const t = setup();
    const before = t.store.get();
    await t.run('help');
    expect(t.store.get()).toBe(before);
    expect(t.sent[0]?.text).toContain('BLOCK');
    expect(t.sent[0]?.text).not.toContain(REF);
  });
});

describe('the limit of 10 commands an hour', () => {
  it('counts every command word, valid or not, and the 11th does nothing', async () => {
    const t = setup();
    for (let i = 0; i < 10; i += 1) await t.run('block BBBBB');
    await t.run('block ' + REF);
    expect(t.store.get().block).toEqual([]);
    expect(t.decisions).toEqual([]);
    expect(t.sent.some((m) => m.text.includes('Too many text commands this hour'))).toBe(true);
  });

  it('says so once for each hour, not for every extra text', async () => {
    const t = setup();
    for (let i = 0; i < 25; i += 1) await t.run('block BBBBB');
    expect(t.sent.filter((m) => m.text.includes('Too many text commands this hour'))).toHaveLength(1);
  });

  it('the next hour works again', async () => {
    const t = setup();
    for (let i = 0; i < 11; i += 1) await t.run('block BBBBB');
    t.clock.now = NOW + 3_700_000;
    t.store.set(makeCommandRef(t.store.get(), 'call-1', t.clock.now + TTL, t.clock.now, () => 0).state);
    await t.run('block ' + REF);
    expect(t.store.get().block).toContain('+14045550100');
  });
});

describe('CODE', () => {
  it('the value is only in the email to the owner, never in a text, a log or the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => undefined));
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const t = setup({ replyConfig: { enabled: true, planIncludesReplies: true, carrierApproved: true } });
    await t.run('code ' + REF + ' 1h once');
    const mailed = t.sent.map((m) => m.subject + '\n' + m.text).join('\n');
    const value = /\b(\d{6})\b/.exec(mailed)?.[1];
    expect(value).toBeDefined();
    expect(t.sent[0]?.text).toContain('Call ' + GHOST + ' and type ' + value + ' when asked.');
    expect(t.sent[0]?.subject).not.toContain(value ?? 'x');
    expect(holdsValue(t.store.get(), value ?? 'x')).toBe(false);
    expect(holdsValue(decisionLog(t.store.get()), value ?? 'x')).toBe(false);
    expect(holdsValue(t.sender.sent, value ?? 'x')).toBe(false);
    const printed = [...spies.flatMap((s) => s.mock.calls), ...write.mock.calls].map((c) => String(c[0])).join('\n');
    expect(printed).not.toContain(value ?? 'x');
    expect(t.store.get().codes.filter((c) => c.temporary === true)).toHaveLength(1);
  });

  it('with no owner email channel no code is made', async () => {
    const t = setup({ mail: false });
    await t.run('code ' + REF);
    expect(t.store.get().codes).toEqual([]);
  });

  it('when the email fails the code is revoked', async () => {
    const t = setup({ mailFails: true });
    await t.run('code ' + REF);
    const made = t.store.get().codes;
    expect(made).toHaveLength(1);
    expect(made[0]?.revokedAt).toBeDefined();
  });
});

describe('no family phrase by text', () => {
  it('a text with a phrase in it does nothing and no output holds it', async () => {
    const t = setup();
    const before = t.store.get();
    await t.run('block ' + REF + ' blue heron');
    await t.run('phrase blue heron');
    expect(t.store.get()).toBe(before);
    expect(JSON.stringify(t.sent)).not.toMatch(/blue heron/i);
  });
});

describe('decideCommandReply', () => {
  const on: SmsReplyConfig = { enabled: true, planIncludesReplies: true, carrierApproved: true };
  it('needs every condition and a sender, and goes only to the owner number', () => {
    expect(decideCommandReply(on, OWNER, 'Done: allowed', true)).toEqual({ send: true, to: OWNER, body: 'Done: allowed' });
    expect(decideCommandReply(on, OWNER, 'Done: allowed', false).send).toBe(false);
    for (const off of [{ ...on, enabled: false }, { ...on, planIncludesReplies: false }, { ...on, carrierApproved: false }, NO_REPLIES]) {
      expect(decideCommandReply(off, OWNER, 'Done: allowed', true).send).toBe(false);
    }
    expect(decideCommandReply(on, undefined, 'Done: allowed', true).send).toBe(false);
  });
});
