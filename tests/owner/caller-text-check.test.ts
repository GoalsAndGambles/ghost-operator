// Requirement 36.8 to 36.12: the caller text check (built, off). Pure module, real code.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkCode, freshCallState, freshNumberState } from '../../src/engine/codes.js';
import {
  CALLER_TEXT_EXPIRY_MS,
  MAX_CALLER_TEXTS_PER_NUMBER_PER_DAY,
  MAX_CALLER_TEXTS_PER_OWNER_PER_DAY,
  callerTextBody,
  callerTextConfigFromEnv,
  decideCallerText,
  isRegistered,
  makeTextCode,
  markRegistered,
  recordCallerText,
} from '../../src/owner/caller-text-check.js';
import { buildCallerSummary } from '../../src/owner/caller-summary.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { getSettings } from '../../src/owner/settings.js';
import type { CallRecord } from '../../src/owner/calls.js';

const NOW = Date.parse('2026-12-02T15:00:00Z');
const CALLER = '+14045550142';
const ENV = {
  CALLER_TEXT_CHECK: 'true',
  CALLER_TEXT_FROM: '+14045550188',
  SMS_CARRIER_VERIFICATION: 'approved',
  GHOST_OPERATOR_NUMBER: '+14045550199',
  OWNER_PHONE_NUMBER: '+14045550111',
};
const ask = (env: Record<string, string | undefined>, over: { sender?: boolean; state?: typeof emptyOwnerState; texted?: boolean; to?: string } = {}) =>
  decideCallerText(callerTextConfigFromEnv(env), {
    state: over.state ?? emptyOwnerState,
    to: over.to ?? CALLER,
    callAlreadyTexted: over.texted ?? false,
    senderExists: over.sender ?? true,
    now: NOW,
  });

describe('off unless every setting is there (Requirement 36.8)', () => {
  it('sends with all settings and a sender', () => {
    const d = ask(ENV);
    expect(d.send).toBe(true);
    if (d.send) {
      expect(d.to).toBe(CALLER);
      expect(d.from).toBe('+14045550188');
    }
  });

  it.each([
    ['CALLER_TEXT_CHECK missing', { CALLER_TEXT_CHECK: undefined }, 'disabled'],
    ['CALLER_TEXT_CHECK not exactly true', { CALLER_TEXT_CHECK: 'TRUE' }, 'disabled'],
    ['CALLER_TEXT_CHECK is 1', { CALLER_TEXT_CHECK: '1' }, 'disabled'],
    ['CALLER_TEXT_FROM missing', { CALLER_TEXT_FROM: undefined }, 'no_sender_number'],
    ['CALLER_TEXT_FROM not a number', { CALLER_TEXT_FROM: 'abc' }, 'bad_sender'],
    ['SMS_CARRIER_VERIFICATION missing', { SMS_CARRIER_VERIFICATION: undefined }, 'not_approved'],
    ['SMS_CARRIER_VERIFICATION pending', { SMS_CARRIER_VERIFICATION: 'pending' }, 'not_approved'],
    ['sender is the Ghost Operator number', { CALLER_TEXT_FROM: '+14045550199' }, 'sender_shared'],
    ['sender is the owner number', { CALLER_TEXT_FROM: '+14045550111' }, 'sender_shared'],
    ['sender is the owner alert sender', { OWNER_SMS_FROM: '+14045550188' }, 'sender_shared'],
  ])('sends nothing when %s', (_name, change, reason) => {
    const d = ask({ ...ENV, ...change });
    expect(d).toEqual({ send: false, reason });
  });

  it('sends nothing when no sender is built', () => {
    expect(ask(ENV, { sender: false })).toEqual({ send: false, reason: 'no_sender' });
  });

  it('property: with any one of the three settings removed, nothing is sent', () => {
    fc.assert(
      fc.property(fc.constantFrom('CALLER_TEXT_CHECK', 'CALLER_TEXT_FROM', 'SMS_CARRIER_VERIFICATION'), (key) => {
        return ask({ ...ENV, [key]: undefined }).send === false;
      }),
    );
  });
});

describe('limits and the text itself (Requirement 36.9)', () => {
  it('1 text per call', () => {
    expect(ask(ENV, { texted: true })).toEqual({ send: false, reason: 'call_limit' });
  });

  it('3 texts per number per day, then none, and a new day starts again', () => {
    expect(MAX_CALLER_TEXTS_PER_NUMBER_PER_DAY).toBe(3);
    let state = emptyOwnerState;
    for (let i = 0; i < 3; i += 1) {
      const d = ask(ENV, { state });
      expect(d.send).toBe(true);
      state = recordCallerText(state, CALLER, NOW + i);
    }
    expect(ask(ENV, { state })).toEqual({ send: false, reason: 'number_limit' });
    expect(ask(ENV, { state, to: '+14045550143' }).send).toBe(true);
    const tomorrow = decideCallerText(callerTextConfigFromEnv(ENV), {
      state,
      to: CALLER,
      callAlreadyTexted: false,
      senderExists: true,
      now: NOW + 24 * 60 * 60 * 1000,
    });
    expect(tomorrow.send).toBe(true);
  });

  it('50 texts per day for the owner', () => {
    expect(MAX_CALLER_TEXTS_PER_OWNER_PER_DAY).toBe(50);
    let state = emptyOwnerState;
    for (let i = 0; i < 50; i += 1) state = recordCallerText(state, '+1404555' + String(1000 + i), NOW);
    expect(ask(ENV, { state, to: '+14045559999' })).toEqual({ send: false, reason: 'owner_limit' });
  });

  it('the text carries the code and no link', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999999 }).map((n) => String(n).padStart(6, '0')), (value) => {
        const body = callerTextBody(value);
        return body.includes(value) && !/https?:|www\.|\.com|\.net|\.org|\/\//i.test(body) && !/[\u2013\u2014]/.test(body);
      }),
    );
  });
});

describe('the code is hashed, expires in 10 minutes and counts as a wrong entry when wrong (Requirement 36.10)', () => {
  it('is 6 digits, and the saved record has no value', () => {
    for (let i = 0; i < 50; i += 1) {
      const { value, record } = makeTextCode(NOW);
      expect(value).toMatch(/^\d{6}$/);
      expect(JSON.stringify(record)).not.toContain(value);
      expect(record.expiresAt).toBe(NOW + CALLER_TEXT_EXPIRY_MS);
    }
    expect(CALLER_TEXT_EXPIRY_MS).toBe(10 * 60 * 1000);
  });

  it('the right value passes until 10 minutes, then fails', () => {
    const { value, record } = makeTextCode(NOW);
    const at = (t: number) => checkCode({ input: value, codes: [record], callState: freshCallState, numberState: freshNumberState, now: t }).outcome.outcome;
    expect(at(NOW + 1000)).toBe('valid');
    expect(at(NOW + CALLER_TEXT_EXPIRY_MS - 1)).toBe('valid');
    expect(at(NOW + CALLER_TEXT_EXPIRY_MS)).toBe('invalid');
  });

  it('a wrong value is a wrong entry for the call and the number', () => {
    const { value, record } = makeTextCode(NOW);
    const wrong = value === '000000' ? '111111' : '000000';
    const r = checkCode({ input: wrong, codes: [record], callState: freshCallState, numberState: freshNumberState, now: NOW });
    expect(r.callState.wrongOnCall).toBe(1);
    expect(r.numberState.wrongTimes).toEqual([NOW]);
  });
});

describe('a confirmed number (Requirement 36.11, 36.12)', () => {
  it('is saved with the number and the time, and nothing else', () => {
    const s = markRegistered(emptyOwnerState, CALLER, NOW);
    expect(isRegistered(s, CALLER)).toBe(true);
    expect(isRegistered(s, '+14045550143')).toBe(false);
    expect(s.callerCheck?.registered).toEqual([{ number: CALLER, at: NOW }]);
    expect(markRegistered(s, CALLER, NOW + 5).callerCheck?.registered).toHaveLength(1);
  });

  it('ring through is off by default', () => {
    expect(getSettings(emptyOwnerState).confirmedRingThrough).toBe(false);
  });

  it('the review card summary says "Number confirmed by text" only for a confirmed number', () => {
    const call = (confirmed: boolean): CallRecord => ({
      id: 'c0123456789abcdef',
      simulated: false,
      receivedAt: NOW,
      holdStartedAt: NOW,
      signals: { from: CALLER, stir: 'not_available' },
      recommendation: { action: 'hold_for_owner', risk: 'medium', reasons: [] },
      transcript: [],
      status: 'waiting',
      telephony: { to: '+14045550199', callSid: 'CA1', ...(confirmed ? { numberConfirmed: true } : {}) },
    } as unknown as CallRecord);
    expect(buildCallerSummary(call(true)).text).toContain('Number confirmed by text');
    expect(buildCallerSummary(call(false)).text).not.toContain('Number confirmed by text');
  });
});

describe('the only place that calls a sender', () => {
  it('caller-text-check.ts calls a sender in one place, dispatchCallerText, and names no Twilio address', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../src/owner/caller-text-check.ts', import.meta.url), 'utf8');
    expect(src.match(/sender\.send\(/g) ?? []).toHaveLength(1);
    expect(src).not.toMatch(/api\.twilio\.com|Messages\.json|fetch\(/);
  });
});
