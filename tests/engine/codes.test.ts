import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  checkCode,
  constantTimeHashEqual,
  createCode,
  freshCallState,
  freshNumberState,
  hashCode,
  revokeCode,
} from '../../src/engine/codes.js';
import { decide } from '../../src/engine/rules.js';
import { buildReviewText } from '../../src/engine/review.js';
import type { Signals } from '../../src/engine/types.js';

function mkSignals(over: Partial<Signals> = {}): Signals {
  return { from: '+12025550100', stir: 'not_available', ...over };
}

describe('access codes - unit (Requirement 3)', () => {
  it('createCode hashes the value and never stores it', () => {
    const code = createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1' });
    expect(code.hash).toBe(hashCode('1234', 's'));
    expect(code.name).toBe('Family');
    expect(code.id).toBe('c1');
    expect(code.salt).toBe('s');
    expect(JSON.stringify(code)).not.toContain('1234');
  });

  it('3.2 a valid, unexpired, unrevoked code is accepted', () => {
    const code = createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1' });
    const res = checkCode({
      input: '1234',
      codes: [code],
      callState: freshCallState,
      numberState: freshNumberState,
      now: 1000,
    });
    expect(res.outcome.outcome).toBe('valid');
    if (res.outcome.outcome === 'valid') {
      expect(res.outcome.name).toBe('Family');
      expect(res.outcome.codeId).toBe('c1');
    }
  });

  it('wrong code is invalid and bumps the counter', () => {
    const code = createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1' });
    const res = checkCode({
      input: '9999',
      codes: [code],
      callState: freshCallState,
      numberState: freshNumberState,
      now: 1000,
    });
    expect(res.outcome.outcome).toBe('invalid');
    expect(res.callState.wrongOnCall).toBe(1);
  });

  it('expired code is not valid', () => {
    const code = createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1', expiresAt: 500 });
    const res = checkCode({
      input: '1234',
      codes: [code],
      callState: freshCallState,
      numberState: freshNumberState,
      now: 1000,
    });
    expect(res.outcome.outcome).not.toBe('valid');
  });

  it('revoked code is not valid', () => {
    const code = revokeCode(
      createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1' }),
      1000,
    );
    const res = checkCode({
      input: '1234',
      codes: [code],
      callState: freshCallState,
      numberState: freshNumberState,
      now: 2000,
    });
    expect(res.outcome.outcome).not.toBe('valid');
  });

  it('constant-time compare rejects mismatched hashes', () => {
    expect(constantTimeHashEqual('a'.repeat(64), 'b'.repeat(64))).toBe(false);
    expect(constantTimeHashEqual('a'.repeat(64), 'a'.repeat(64))).toBe(true);
    expect(constantTimeHashEqual('a'.repeat(64), 'a'.repeat(32))).toBe(false);
  });

  it('3.3 after 3 wrong codes on a call, no input is accepted on that call', () => {
    const code = createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1' });
    let cs = freshCallState;
    let ns = freshNumberState;
    for (let i = 0; i < 3; i++) {
      const res = checkCode({
        input: '0000',
        codes: [code],
        callState: cs,
        numberState: ns,
        now: 1000 + i,
      });
      cs = res.callState;
      ns = res.numberState;
    }
    expect(cs.callLocked).toBe(true);
    const res = checkCode({
      input: '1234',
      codes: [code],
      callState: cs,
      numberState: ns,
      now: 1000,
    });
    expect(res.outcome.outcome).not.toBe('valid');
    expect(res.outcome.outcome).toBe('call_locked');
  });

  it('3.4 after 3 wrong-code calls in 24h, the number is locked out', () => {
    const code = createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1' });
    let ns = freshNumberState;
    for (let call = 0; call < 3; call++) {
      const res = checkCode({
        input: '0000',
        codes: [code],
        callState: freshCallState,
        numberState: ns,
        now: 1000 + call * 1000,
      });
      ns = res.numberState;
    }
    const res = checkCode({
      input: '1234',
      codes: [code],
      callState: freshCallState,
      numberState: ns,
      now: 5000,
    });
    expect(res.outcome.outcome).toBe('number_locked');
  });

  it('3.4 wrong calls older than 24h do not lock the number', () => {
    const code = createCode({ name: 'Family', value: '1234', salt: 's', id: 'c1' });
    const day = 24 * 60 * 60 * 1000;
    let ns = freshNumberState;
    ns = checkCode({ input: '0000', codes: [code], callState: freshCallState, numberState: ns, now: 0 }).numberState;
    ns = checkCode({ input: '0000', codes: [code], callState: freshCallState, numberState: ns, now: 1000 }).numberState;
    const res = checkCode({
      input: '0000',
      codes: [code],
      callState: freshCallState,
      numberState: ns,
      now: day + 2000,
    });
    expect(res.outcome.outcome).not.toBe('number_locked');
  });
});

describe('access codes - property tests', () => {
  it('3.2 the correct value is valid; any other value is not', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1000, max: 999999 }), (n) => {
        const value = String(n);
        const code = createCode({ name: 'Family', value, salt: 's', id: 'c1' });
        const ok = checkCode({
          input: value,
          codes: [code],
          callState: freshCallState,
          numberState: freshNumberState,
          now: 1000,
        });
        if (ok.outcome.outcome !== 'valid') return false;
        const wrong = checkCode({
          input: value + 'x',
          codes: [code],
          callState: freshCallState,
          numberState: freshNumberState,
          now: 1000,
        });
        return wrong.outcome.outcome !== 'valid';
      }),
    );
  });

  it('3.5 no code value appears in the check result, decide reasons, or review text', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1000, max: 999999 }), (n) => {
        const value = String(n);
        const code = createCode({ name: 'Family', value, salt: 's', id: 'codeid' });
        const res = checkCode({
          input: value,
          codes: [code],
          callState: freshCallState,
          numberState: freshNumberState,
          now: 1000,
        });
        if (JSON.stringify(res).includes(value)) return false;
        const signals = mkSignals({ accessCode: { valid: true, name: 'Family' } });
        const d = decide(signals);
        if (d.reasons.some((r) => r.includes(value))) return false;
        const review = buildReviewText(signals);
        return !review.includes(value);
      }),
    );
  });

  it('3.3 after 3 wrong codes on a call, no input is accepted as a code on that call', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 8 }),
        fc.integer({ min: 1000, max: 999999 }),
        (wrongs, n) => {
          const value = String(n);
          const code = createCode({ name: 'Family', value, salt: 's', id: 'c1' });
          let cs = freshCallState;
          let ns = freshNumberState;
          for (let i = 0; i < wrongs; i++) {
            const res = checkCode({
              input: '0000',
              codes: [code],
              callState: cs,
              numberState: ns,
              now: 1000 + i,
            });
            cs = res.callState;
            ns = res.numberState;
          }
          const res = checkCode({
            input: value,
            codes: [code],
            callState: cs,
            numberState: ns,
            now: 1000,
          });
          return res.outcome.outcome !== 'valid';
        },
      ),
    );
  });
});
