// The owner text commands, pure part (Requirement 41.2 to 41.7): parsing and what each command changes.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { applyCommand, helpWords, parseCommand, type Command } from '../../src/owner/text-commands.js';
import { REF_ALPHABET, makeCommandRef } from '../../src/owner/command-refs.js';
import { addAccessCode, addToList, decisionLog } from '../../src/owner/lists.js';
import { addCall, emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import { createCode, constantTimeHashEqual, hashCode } from '../../src/engine/codes.js';
import { holdsValue } from '../helpers/holds-value.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

const TTL = 15 * 60 * 1000;
// A reference of five A: the random source returns 0 every time.
const REF = 'AAAAA';

function withCall(over: Parameters<typeof makeCall>[0] = {}): OwnerState {
  const s = addCall(emptyOwnerState, makeCall(over));
  return makeCommandRef(s, 'call-1', NOW + TTL, NOW, () => 0).state;
}
const cmd = (word: string, ref = REF): Command => ({ kind: word as 'block', ref });

describe('parseCommand', () => {
  it('reads each command, forgiving case and spacing', () => {
    expect(parseCommand('block aaaaa')).toEqual({ kind: 'ok', command: { kind: 'block', ref: REF } });
    expect(parseCommand('  ALLOW    AA AAA ')).toEqual({ kind: 'ok', command: { kind: 'allow', ref: REF } });
    expect(parseCommand('Voicemail aaaaa.')).toEqual({ kind: 'ok', command: { kind: 'voicemail', ref: REF } });
    expect(parseCommand('connect AAAAA!')).toEqual({ kind: 'ok', command: { kind: 'connect', ref: REF } });
    expect(parseCommand('help')).toEqual({ kind: 'ok', command: { kind: 'help' } });
  });

  it('reads CODE with its options in any order, one day and not once by default', () => {
    expect(parseCommand('CODE AAAAA')).toEqual({ kind: 'ok', command: { kind: 'code', ref: REF, expiresIn: '24h', once: false } });
    expect(parseCommand('code aaaaa 1h once')).toEqual({ kind: 'ok', command: { kind: 'code', ref: REF, expiresIn: '1h', once: true } });
    expect(parseCommand('CODE AAAAA ONCE 1D')).toEqual({ kind: 'ok', command: { kind: 'code', ref: REF, expiresIn: '24h', once: true } });
  });

  it('a command word with a bad shape is invalid, and a text that is no command is none', () => {
    for (const body of ['BLOCK', 'BLOCK AAAAA please', 'BLOCK 00000', 'CODE AAAAA 7d', 'CODE AAAAA now', 'CODE', 'ALLOW AAAAA AAAAA']) {
      expect(parseCommand(body).kind).toBe('invalid');
    }
    for (const body of ['', 'hello', 'thanks!', 'PHRASE blue heron', 'FAMILY blue heron', 'unblock AAAAA']) {
      expect(parseCommand(body).kind).toBe('none');
    }
  });

  it('a family phrase tacked on to a command makes it invalid: no command takes a phrase', () => {
    expect(parseCommand('BLOCK AAAAA blue heron').kind).toBe('invalid');
    expect(parseCommand('CODE AAAAA 1h blue heron').kind).toBe('invalid');
  });
});

describe('BLOCK and ALLOW', () => {
  it('BLOCK on a waiting caller blocks the number and decides the call as the Block button does, by text', () => {
    const r = applyCommand(withCall(), cmd('block'), NOW + 1000);
    expect(r.outcome.done).toBe(true);
    expect(r.outcome.words).toBe('Done: blocked (404) 555-0100');
    expect(r.state.block).toContain('+14045550100');
    expect(r.state.calls['call-1']?.decided).toMatchObject({ action: 'block', source: 'owner', viaText: true });
    expect(r.decide).toEqual({ callId: 'call-1', action: 'block' });
    expect(decisionLog(r.state)[0]?.byText).toBe('Decided by text');
  });

  it('BLOCK after the call is decided still blocks the number, and the log says so', () => {
    const decided = withCall({ status: 'decided', decided: { action: 'voicemail', at: NOW + 500, source: 'timeout' } });
    const r = applyCommand(decided, cmd('block'), NOW + 1000);
    expect(r.state.block).toContain('+14045550100');
    expect(r.decide).toBeUndefined();
    expect(r.state.calls['call-1']?.decided?.action).toBe('voicemail');
    expect(decisionLog(r.state)[0]?.byText).toBe('Number blocked by text');
  });

  it('ALLOW puts the number on the allow list, takes it off the block list, and does not connect a waiting caller', () => {
    const blocked = addToList(withCall(), 'block', '+14045550100');
    expect(blocked.ok).toBe(true);
    const r = applyCommand(blocked.ok ? blocked.state : emptyOwnerState, cmd('allow'), NOW + 1000);
    expect(r.outcome.words).toBe('Done: allowed (404) 555-0100');
    expect(r.state.allow).toContain('+14045550100');
    expect(r.state.block).not.toContain('+14045550100');
    expect(r.decide).toBeUndefined();
    expect(r.state.calls['call-1']?.status).toBe('on_hold');
  });
});

describe('VOICEMAIL and CONNECT', () => {
  it('act only while the caller is waiting, and decide as the desk does', () => {
    const v = applyCommand(withCall(), cmd('voicemail'), NOW + 1000);
    expect(v.outcome.words).toBe('Done: sent to voicemail (404) 555-0100');
    expect(v.decide).toEqual({ callId: 'call-1', action: 'voicemail' });
    expect(v.state.calls['call-1']?.decided).toMatchObject({ action: 'voicemail', viaText: true });
    const c = applyCommand(withCall(), cmd('connect'), NOW + 1000);
    expect(c.outcome.words).toBe('Done: connecting (404) 555-0100');
    expect(c.decide).toEqual({ callId: 'call-1', action: 'connect' });
  });

  it('do nothing on a call that is no longer waiting', () => {
    const decided = withCall({ status: 'decided', decided: { action: 'voicemail', at: NOW + 500, source: 'timeout' } });
    for (const word of ['voicemail', 'connect']) {
      const r = applyCommand(decided, cmd(word), NOW + 1000);
      expect(r.outcome.done).toBe(false);
      expect(r.outcome.words).toContain('no longer waiting');
      expect(r.state).toBe(decided);
      expect(r.decide).toBeUndefined();
    }
  });
});

describe('a command without a live reference does nothing', () => {
  it('unknown, wrong and expired references leave the state exactly as it was', () => {
    const s = withCall();
    for (const word of ['block', 'allow', 'voicemail', 'connect']) {
      const wrong = applyCommand(s, cmd(word, 'BBBBB'), NOW + 1000);
      expect(wrong.state).toBe(s);
      expect(wrong.outcome.done).toBe(false);
      expect(wrong.decide).toBeUndefined();
      const expired = applyCommand(s, cmd(word), NOW + TTL);
      expect(expired.state).toBe(s);
      expect(expired.outcome.words).toContain('not valid or has expired');
    }
    const code = applyCommand(s, { kind: 'code', ref: 'BBBBB', expiresIn: '24h', once: true }, NOW + 1000);
    expect(code.state).toBe(s);
    expect(code.code).toBeUndefined();
  });

  it('a reference for a call that is gone does nothing', () => {
    const s = makeCommandRef(emptyOwnerState, 'gone', NOW + TTL, NOW, () => 0).state;
    const r = applyCommand(s, cmd('block'), NOW + 1000);
    expect(r.state).toBe(s);
    expect(r.outcome.done).toBe(false);
  });

  it('property: any reference that is not live changes nothing', () => {
    const s = withCall();
    const refArb = fc.stringMatching(new RegExp('^[' + REF_ALPHABET + ']{5}$')).filter((r) => r !== REF);
    fc.assert(
      fc.property(refArb, fc.constantFrom('block', 'allow', 'voicemail', 'connect'), (ref, word) => {
        const r = applyCommand(s, cmd(word, ref), NOW + 1000);
        expect(r.state).toBe(s);
        expect(r.decide).toBeUndefined();
        expect(r.code).toBeUndefined();
      }),
    );
  });
});

describe('CODE', () => {
  const live = (): OwnerState => withCall();

  it('makes a one-time or a temporary code like the desk, and gives the value only in the result for the email', () => {
    const once = applyCommand(live(), { kind: 'code', ref: REF, expiresIn: '1h', once: true }, NOW + 1000);
    expect(once.code?.value).toMatch(/^\d{6}$/);
    const rec = once.state.codes.find((c) => c.id === once.code?.id);
    expect(rec).toMatchObject({ temporary: true, oneTime: true, expiresAt: NOW + 1000 + 3_600_000, length: 6 });
    expect(constantTimeHashEqual(hashCode(once.code?.value ?? '', rec?.salt ?? ''), rec?.hash ?? '')).toBe(true);
    const many = applyCommand(live(), { kind: 'code', ref: REF, expiresIn: '24h', once: false }, NOW + 1000);
    const rec2 = many.state.codes.find((c) => c.id === many.code?.id);
    expect(rec2?.oneTime).toBeUndefined();
    expect(rec2?.expiresAt).toBe(NOW + 1000 + 24 * 3_600_000);
  });

  it('the value is in no state, no log entry and no outcome text', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999_999 }), (n) => {
        const r = applyCommand(live(), { kind: 'code', ref: REF, expiresIn: '1h', once: true }, NOW + 1000, () => n);
        const value = String(n).padStart(6, '0');
        expect(r.code?.value).toBe(value);
        expect(holdsValue(r.state, value)).toBe(false);
        expect(holdsValue(decisionLog(r.state), value)).toBe(false);
        expect(r.outcome.words).not.toContain(value);
        expect(r.outcome.words).not.toContain(REF);
      }),
    );
  });

  it('a value a live code already uses is not made again', () => {
    const taken = addAccessCode(live(), { name: 'Mum', value: '123456' }, NOW);
    expect(taken.ok).toBe(true);
    const base = taken.ok ? taken.state : emptyOwnerState;
    const picks = [123456, 123456, 654321];
    const r = applyCommand(base, { kind: 'code', ref: REF, expiresIn: '1h', once: true }, NOW + 1000, () => picks.shift() ?? 1);
    expect(r.code?.value).toBe('654321');
    expect(createCode({ name: 'x', value: '123456' }).length).toBe(6);
  });
});

describe('HELP', () => {
  it('changes nothing and lists the commands without any reference', () => {
    const s = withCall();
    const r = applyCommand(s, { kind: 'help' }, NOW + 1000);
    expect(r.state).toBe(s);
    expect(r.outcome.words).toBe(helpWords());
    for (const word of ['BLOCK', 'ALLOW', 'VOICEMAIL', 'CONNECT', 'CODE', 'HELP']) expect(helpWords()).toContain(word);
    expect(helpWords()).not.toContain(REF);
    expect(helpWords()).not.toMatch(/phrase/i);
    expect(helpWords()).not.toContain('\u2014');
  });
});
