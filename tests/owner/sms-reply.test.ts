import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  NO_REPLIES,
  SMS_PENDING_NOTICE,
  SMS_SCREEN_QUESTION,
  createRecordingSmsSender,
  decideSmsReply,
  dispatchReply,
  noReplyText,
  repliesPending,
  smsReplyConfigFromEnv,
  utcDay,
} from '../../src/owner/sms-reply.js';
import type { ReplyFacts, SmsReplyConfig } from '../../src/owner/sms-reply.js';
import { isSafeQuestion } from '../../src/engine/questions.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { ingestText, recordReplyOutcome } from '../../src/owner/texts.js';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const ON: SmsReplyConfig = { enabled: true, planIncludesReplies: true, carrierApproved: true };
const facts = (o: Partial<ReplyFacts> = {}): ReplyFacts => ({
  from: '+14155550123', stopKeyword: false, optedOut: false, trusted: false, blocked: false, flagged: false, ...o,
});

describe('configuration (9.5, 9.6)', () => {
  it('is off by default and only the exact word "true" turns replies on', () => {
    expect(smsReplyConfigFromEnv({})).toEqual(NO_REPLIES);
    for (const v of ['TRUE', '1', 'yes', 'on', ' false ', '']) expect(smsReplyConfigFromEnv({ SMS_REPLIES_ENABLED: v }).enabled).toBe(false);
    expect(smsReplyConfigFromEnv({ SMS_REPLIES_ENABLED: 'true' }).enabled).toBe(true);
    expect(smsReplyConfigFromEnv({ OWNER_PLAN: 'forwarding' }).planIncludesReplies).toBe(false);
    expect(smsReplyConfigFromEnv({ OWNER_PLAN: 'screening' }).planIncludesReplies).toBe(true);
    expect(smsReplyConfigFromEnv({ SMS_CARRIER_VERIFICATION: 'pending' }).carrierApproved).toBe(false);
    expect(smsReplyConfigFromEnv({ SMS_CARRIER_VERIFICATION: 'approved' }).carrierApproved).toBe(true);
  });

  it('shows "replies pending carrier approval" whenever any condition is missing', () => {
    expect(SMS_PENDING_NOTICE).toBe('replies pending carrier approval');
    expect(repliesPending(NO_REPLIES)).toBe(true);
    expect(repliesPending({ ...ON, enabled: false })).toBe(true);
    expect(repliesPending({ ...ON, planIncludesReplies: false })).toBe(true);
    expect(repliesPending({ ...ON, carrierApproved: false })).toBe(true);
    expect(repliesPending(ON)).toBe(false);
  });
});

describe('decideSmsReply', () => {
  it('sends one short screening question to an unknown clean sender when every condition holds', () => {
    const d = decideSmsReply(ON, facts(), NOW);
    expect(d).toEqual({ send: true, to: '+14155550123', body: SMS_SCREEN_QUESTION });
  });

  it('each missing condition means no text, and says which', () => {
    expect(decideSmsReply({ ...ON, enabled: false }, facts(), NOW)).toEqual({ send: false, reason: 'disabled' });
    expect(decideSmsReply({ ...ON, planIncludesReplies: false }, facts(), NOW)).toEqual({ send: false, reason: 'plan' });
    expect(decideSmsReply({ ...ON, carrierApproved: false }, facts(), NOW)).toEqual({ send: false, reason: 'not_approved' });
  });

  it('never replies to trusted, blocked, flagged, opted out, non-US or STOP senders', () => {
    expect(decideSmsReply(ON, facts({ trusted: true }), NOW)).toEqual({ send: false, reason: 'trusted' });
    expect(decideSmsReply(ON, facts({ blocked: true }), NOW)).toEqual({ send: false, reason: 'blocked' });
    expect(decideSmsReply(ON, facts({ flagged: true }), NOW)).toEqual({ send: false, reason: 'flagged' });
    expect(decideSmsReply(ON, facts({ optedOut: true }), NOW)).toEqual({ send: false, reason: 'opted_out' });
    expect(decideSmsReply(ON, facts({ stopKeyword: true }), NOW)).toEqual({ send: false, reason: 'stop_keyword' });
    for (const from of ['12345', '+442071838750', 'ALERTS', '+1555', '']) {
      expect(decideSmsReply(ON, facts({ from }), NOW)).toEqual({ send: false, reason: 'not_a_phone_number' });
    }
  });

  it('allows at most one question per sender per day', () => {
    expect(decideSmsReply(ON, facts({ lastReplyDay: utcDay(NOW) }), NOW)).toEqual({ send: false, reason: 'already_today' });
    expect(decideSmsReply(ON, facts({ lastReplyDay: utcDay(NOW - 24 * 60 * 60 * 1000) }), NOW).send).toBe(true);
  });

  it('the question is safe: short, no link, no dash, no sensitive ask, no promise, mentions STOP', () => {
    expect(isSafeQuestion(SMS_SCREEN_QUESTION)).toBe(true);
    expect(SMS_SCREEN_QUESTION.length).toBeLessThanOrEqual(160);
    expect(SMS_SCREEN_QUESTION).not.toMatch(/https?:|www\.|\.com|[\u2014\u2013]/i);
    expect(SMS_SCREEN_QUESTION).not.toMatch(/password|card|ssn|code|promise|will call you/i);
    expect(SMS_SCREEN_QUESTION).toContain('STOP');
    for (const r of ['stop_keyword', 'opted_out', 'disabled', 'plan', 'not_approved', 'trusted', 'blocked', 'flagged', 'not_a_phone_number', 'already_today'] as const) {
      expect(noReplyText(r)).not.toMatch(/[\u2014\u2013]/);
    }
  });
});

describe('dispatchReply is the only code that calls a sender', () => {
  it('calls the sender only for a send decision, and reports failures without throwing', async () => {
    const rec = createRecordingSmsSender();
    expect(await dispatchReply(rec, { send: false, reason: 'disabled' })).toBe('not_sent');
    expect(rec.sent).toEqual([]);
    expect(await dispatchReply(undefined, { send: true, to: '+14155550123', body: 'b' })).toBe('no_sender');
    expect(await dispatchReply(rec, { send: true, to: '+14155550123', body: 'b' })).toBe('sent');
    expect(rec.sent).toEqual([{ to: '+14155550123', body: 'b' }]);
    expect(await dispatchReply({ send: async () => ({ ok: false }) }, { send: true, to: '+1', body: 'b' })).toBe('failed');
    expect(await dispatchReply({ send: async () => Promise.reject(new Error('down')) }, { send: true, to: '+1', body: 'b' })).toBe('failed');
  });

  it('no code in src can send a text except through dispatchReply (no real sender, no Twilio messages API)', () => {
    const root = fileURLToPath(new URL('../../src', import.meta.url));
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk(root);
    expect(files.some((f) => f.replace(/\\/g, '/').endsWith('src/telephony/rest.ts'))).toBe(true);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      // The Twilio Calls API is used by the live call path (task 5), only through src/telephony/rest.ts.
      // That file may not touch any messaging endpoint, and no other file may name the API host.
      const isCallsAdapter = f.replace(/\\/g, '/').endsWith('src/telephony/rest.ts');
      if (!isCallsAdapter) expect(src, f).not.toMatch(/api\.twilio\.com/);
      expect(src, f).not.toMatch(/Messages\.json|messages\.create|\/Messages/);
      // The owner text alert (Requirement 35.17) has its own dispatch function in owner-sms.ts, pinned to one call site in owner-sms.test.ts.
      // The caller text check (Requirement 36.8) has its own dispatch function in caller-text-check.ts, pinned in caller-text-check.test.ts.
        if (!f.endsWith('sms-reply.ts') && !f.endsWith('owner-sms.ts') && !f.endsWith('caller-text-check.ts')) expect(src, f).not.toMatch(/\bsender\.send\(|smsSender\.send\(/);
    }
  });
});

describe('STOP and the daily limit through ingestText (9.7)', () => {
  const sendCtx = { replyConfig: ON };
  let n = 0;
  const t = (body: string, now = NOW, from = '+14155550123') => ({ id: 'SM' + String(++n).padStart(12, '0'), from, body, now });

  it('a clean text from an unknown sender gets one question; the second text the same day does not; the next day does', () => {
    const a = ingestText(emptyOwnerState, t('Hi, I am calling about the room'), sendCtx);
    expect(a.reply.send).toBe(true);
    const sent = recordReplyOutcome(a.state, a.record.id, 'sent', NOW);
    expect(sent.textState.lastReplyDay['+14155550123']).toBe(utcDay(NOW));
    const b = ingestText(sent, t('Are you there?'), sendCtx);
    expect(b.reply).toEqual({ send: false, reason: 'already_today' });
    const c = ingestText(b.state, t('Following up', NOW + 25 * 60 * 60 * 1000), sendCtx);
    expect(c.reply.send).toBe(true);
  });

  it('a failed or missing sender does not use up the sender\'s question for the day', () => {
    const a = ingestText(emptyOwnerState, t('Hello about the room'), sendCtx);
    const failed = recordReplyOutcome(a.state, a.record.id, 'failed', NOW);
    expect(failed.textState.lastReplyDay).toEqual({});
    expect(failed.texts[a.record.id]?.reply.status).toBe('failed');
    const none = recordReplyOutcome(a.state, a.record.id, 'no_sender', NOW);
    expect(none.texts[a.record.id]?.reply.why).toContain('No text sender');
  });

  it('after STOP the sender is never texted again, with every condition on, even after START or a new day', () => {
    const stop = ingestText(emptyOwnerState, t('STOP'), sendCtx);
    expect(stop.reply).toEqual({ send: false, reason: 'stop_keyword' });
    const clean = ingestText(stop.state, t('Hello again about the room', NOW + 3 * 24 * 60 * 60 * 1000), sendCtx);
    expect(clean.reply).toEqual({ send: false, reason: 'opted_out' });
    const start = ingestText(clean.state, t('START', NOW + 4 * 24 * 60 * 60 * 1000), sendCtx);
    expect(start.reply.send).toBe(false);
    const later = ingestText(start.state, t('Please reply', NOW + 40 * 24 * 60 * 60 * 1000), sendCtx);
    expect(later.reply).toEqual({ send: false, reason: 'opted_out' });
    // Another sender is not affected.
    expect(ingestText(later.state, t('Hello about the room', NOW, '+14155550777'), sendCtx).reply.send).toBe(true);
  });

  it('a text with red flags gets no reply, because replying would confirm the number is live', () => {
    const a = ingestText(emptyOwnerState, t('Pay now https://bit.ly/abc within 24 hours'), sendCtx);
    expect(a.reply).toEqual({ send: false, reason: 'flagged' });
  });

  it('a flag from a lookup also stops the reply', () => {
    const a = ingestText(emptyOwnerState, t('Hello about the room'), {
      ...sendCtx,
      sender: { facts: { watchList: { reason: 'x', source: 'scam-watch' } }, missing: [] },
    });
    expect(a.reply).toEqual({ send: false, reason: 'flagged' });
  });
});

describe('with SMS_REPLIES_ENABLED false, no code path sends an SMS (design: Tests)', () => {
  const configArb = fc.record({ enabled: fc.boolean(), planIncludesReplies: fc.boolean(), carrierApproved: fc.boolean() });
  const bodyArb = fc.oneof(
    fc.string({ maxLength: 60 }),
    fc.constantFrom('STOP', 'hello', 'Hi I am Sam about the room', 'code maple1947', 'https://bit.ly/x pay now', 'START'),
  );
  const senderArb = fc.constantFrom('+14155550123', '+14155550777', '+12065550100', '12345', '+442071838750');

  it('property: for any config where a condition is missing, nothing reaches the sender', async () => {
    await fc.assert(
      fc.asyncProperty(configArb, fc.array(fc.tuple(senderArb, bodyArb), { minLength: 1, maxLength: 6 }), async (config, msgs) => {
        const rec = createRecordingSmsSender();
        let state = emptyOwnerState;
        let i = 0;
        for (const [from, body] of msgs) {
          const r = ingestText(state, { id: 'SMp' + String(++i).padStart(10, '0'), from, body, now: NOW }, { replyConfig: config });
          state = r.state;
          await dispatchReply(rec, r.reply);
        }
        if (!(config.enabled && config.planIncludesReplies && config.carrierApproved)) expect(rec.sent).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it('property: even with everything on, a sender is never texted twice a day, never after STOP, and only the one fixed question is sent', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.tuple(senderArb, bodyArb), { minLength: 1, maxLength: 10 }), async (msgs) => {
        const rec = createRecordingSmsSender();
        let state = emptyOwnerState;
        const stopped = new Set<string>();
        let i = 0;
        for (const [from, body] of msgs) {
          const before = rec.sent.length;
          const id = 'SMq' + String(++i).padStart(10, '0');
          const r = ingestText(state, { id, from, body, now: NOW }, { replyConfig: ON });
          state = r.state;
          const status = await dispatchReply(rec, r.reply);
          if (status === 'sent') state = recordReplyOutcome(state, id, 'sent', NOW);
          if (r.record.stop) stopped.add(from);
          if (stopped.has(from)) expect(rec.sent.length).toBe(before);
        }
        const perSender = new Map<string, number>();
        for (const s of rec.sent) {
          perSender.set(s.to, (perSender.get(s.to) ?? 0) + 1);
          expect(s.body).toBe(SMS_SCREEN_QUESTION);
          expect(s.to).toMatch(/^\+1[2-9]\d{9}$/);
        }
        for (const c of perSender.values()) expect(c).toBe(1);
      }),
      { numRuns: 200 },
    );
  });
});
