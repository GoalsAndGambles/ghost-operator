// Tests for src/network/signal.ts
// Requirements: 15.1, 15.2, 15.8
//
// Covers:
//   - sign-then-verify round trip
//   - any changed byte fails verify
//   - replayed signal is rejected
//   - timestamp outside window is rejected
//   - future timestamp beyond skew is rejected
//   - signals never contain the owner's number or transcript fields
//   - property: round-trip holds for arbitrary inputs
//   - property: any mutation of the signal body breaks the signature

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  buildSignal,
  verifySignal,
  hasOnlyAllowedFields,
  SIGNAL_FIELDS,
  canonicalSignal,
} from '../../src/network/signal.js';
import type { Signal, SignalInput, VerifyOptions } from '../../src/network/signal.js';

const INSTALL_KEY = 'test-install-key-abc123';
const NOW = 1_700_000_000_000;

function baseInput(over: Partial<SignalInput> = {}): SignalInput {
  return {
    number: '+12025550100',
    category: 'robocall',
    decision: 'block',
    callerIdRating: 'failed',
    issuedAreaCode: '202',
    carrier: 'AT&T',
    lineType: 'voip',
    hourBucket: 14,
    installId: 'install-pseudo-abc',
    timestamp: NOW,
    nonce: 'aabbccdd11223344',
    ...over,
  };
}

function baseOpts(seenNonces: ReadonlySet<string> = new Set()): VerifyOptions {
  return {
    maxAgeMs: 60_000,
    clockSkewMs: 5_000,
    seenNonces,
  };
}

// --- Unit tests ---

describe('buildSignal', () => {
  it('produces a signal with all required fields', () => {
    const { signal } = buildSignal(baseInput(), INSTALL_KEY);
    expect(signal.number).toBe('+12025550100');
    expect(signal.category).toBe('robocall');
    expect(signal.decision).toBe('block');
    expect(signal.callerIdRating).toBe('failed');
    expect(signal.issuedAreaCode).toBe('202');
    expect(signal.carrier).toBe('AT&T');
    expect(signal.lineType).toBe('voip');
    expect(signal.hourBucket).toBe(14);
    expect(signal.installId).toBe('install-pseudo-abc');
  });

  it('defaults timestamp to now and generates a nonce when not given', () => {
    const before = Date.now();
    const { signal } = buildSignal(
      baseInput({ timestamp: undefined, nonce: undefined }),
      INSTALL_KEY,
    );
    const after = Date.now();
    expect(signal.timestamp).toBeGreaterThanOrEqual(before);
    expect(signal.timestamp).toBeLessThanOrEqual(after);
    expect(typeof signal.nonce).toBe('string');
    expect(signal.nonce.length).toBeGreaterThan(0);
  });

  it('produces a hex signature string', () => {
    const { signature } = buildSignal(baseInput(), INSTALL_KEY);
    expect(typeof signature).toBe('string');
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('two identical inputs produce identical signatures', () => {
    const a = buildSignal(baseInput(), INSTALL_KEY);
    const b = buildSignal(baseInput(), INSTALL_KEY);
    expect(a.signature).toBe(b.signature);
  });

  it('a different install key produces a different signature', () => {
    const a = buildSignal(baseInput(), INSTALL_KEY);
    const b = buildSignal(baseInput(), 'other-key');
    expect(a.signature).not.toBe(b.signature);
  });
});

describe('verifySignal - happy path', () => {
  it('15.8 sign then verify round trip succeeds', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const result = verifySignal(signed, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(true);
  });

  it('round trip succeeds for a counter signal (connect-real)', () => {
    const signed = buildSignal(baseInput({ decision: 'connect-real', counter: true }), INSTALL_KEY);
    const result = verifySignal(signed, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(true);
  });
});

describe('verifySignal - signature failures', () => {
  it('15.8 wrong install key fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const result = verifySignal(signed, 'wrong-key', NOW, baseOpts());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/signature/i);
  });

  it('15.8 changed number field fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const tampered = { ...signed, signal: { ...signed.signal, number: '+19995550000' } };
    const result = verifySignal(tampered, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });

  it('15.8 changed category field fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const tampered = { ...signed, signal: { ...signed.signal, category: 'gift_card_scam' } };
    const result = verifySignal(tampered, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });

  it('15.8 changed decision field fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const tampered = { ...signed, signal: { ...signed.signal, decision: 'voicemail' as const } };
    const result = verifySignal(tampered, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });

  it('15.8 changed callerIdRating field fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const tampered = { ...signed, signal: { ...signed.signal, callerIdRating: 'A' as const } };
    const result = verifySignal(tampered, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });

  it('15.8 changed hourBucket field fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const tampered = { ...signed, signal: { ...signed.signal, hourBucket: 23 } };
    const result = verifySignal(tampered, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });

  it('15.8 changed installId field fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const tampered = { ...signed, signal: { ...signed.signal, installId: 'other-install' } };
    const result = verifySignal(tampered, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });

  it('15.8 flipped signature byte fails verify', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const badSig = signed.signature.slice(0, 60) + (signed.signature[60] === 'a' ? 'b' : 'a') + signed.signature.slice(61);
    const result = verifySignal({ ...signed, signature: badSig }, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });

  it('signature with different length is rejected without panic', () => {
    const signed = buildSignal(baseInput(), INSTALL_KEY);
    const result = verifySignal({ ...signed, signature: 'abc' }, INSTALL_KEY, NOW, baseOpts());
    expect(result.ok).toBe(false);
  });
});

describe('verifySignal - timestamp window (Requirement 15.8)', () => {
  it('signal at the edge of maxAgeMs is accepted', () => {
    const opts = baseOpts();
    const signedOld = buildSignal(baseInput({ timestamp: NOW - opts.maxAgeMs }), INSTALL_KEY);
    expect(verifySignal(signedOld, INSTALL_KEY, NOW, opts).ok).toBe(true);
  });

  it('signal 1 ms older than maxAgeMs is rejected', () => {
    const opts = baseOpts();
    const signedOld = buildSignal(baseInput({ timestamp: NOW - opts.maxAgeMs - 1 }), INSTALL_KEY);
    const result = verifySignal(signedOld, INSTALL_KEY, NOW, opts);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/too old/i);
  });

  it('signal within clockSkewMs in the future is accepted', () => {
    const opts = baseOpts();
    const signedFuture = buildSignal(baseInput({ timestamp: NOW + opts.clockSkewMs }), INSTALL_KEY);
    expect(verifySignal(signedFuture, INSTALL_KEY, NOW, opts).ok).toBe(true);
  });

  it('signal 1 ms beyond clockSkewMs in the future is rejected', () => {
    const opts = baseOpts();
    const signedFuture = buildSignal(baseInput({ timestamp: NOW + opts.clockSkewMs + 1 }), INSTALL_KEY);
    const result = verifySignal(signedFuture, INSTALL_KEY, NOW, opts);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/future/i);
  });
});

describe('verifySignal - replay rejection (Requirement 15.8)', () => {
  it('15.8 replayed signal (nonce already seen) is rejected', () => {
    const signed = buildSignal(baseInput({ nonce: 'replay-nonce-xyz' }), INSTALL_KEY);
    const seen = new Set(['replay-nonce-xyz']);
    const result = verifySignal(signed, INSTALL_KEY, NOW, baseOpts(seen));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/replay/i);
  });

  it('after first accept the caller adds the nonce and a second verify rejects it', () => {
    const signed = buildSignal(baseInput({ nonce: 'unique-once-nonce' }), INSTALL_KEY);
    const seen = new Set<string>();
    const first = verifySignal(signed, INSTALL_KEY, NOW, baseOpts(seen));
    expect(first.ok).toBe(true);
    // Caller is responsible for adding the nonce; simulate that.
    seen.add(signed.signal.nonce);
    const second = verifySignal(signed, INSTALL_KEY, NOW, baseOpts(seen));
    expect(second.ok).toBe(false);
  });
});

describe('hasOnlyAllowedFields (Requirement 15.2)', () => {
  it('a freshly built signal passes hasOnlyAllowedFields', () => {
    const { signal } = buildSignal(baseInput(), INSTALL_KEY);
    expect(hasOnlyAllowedFields(signal)).toBe(true);
  });

  it('a signal with an injected transcript field fails', () => {
    const { signal } = buildSignal(baseInput(), INSTALL_KEY);
    const bad = { ...signal, transcript: 'some text' } as unknown as Signal;
    expect(hasOnlyAllowedFields(bad)).toBe(false);
  });

  it('a signal with an owner number field fails', () => {
    const { signal } = buildSignal(baseInput(), INSTALL_KEY);
    const bad = { ...signal, ownerNumber: '+15555550001' } as unknown as Signal;
    expect(hasOnlyAllowedFields(bad)).toBe(false);
  });

  it('SIGNAL_FIELDS does not include ownerNumber, transcript, recording or voice', () => {
    const forbidden = ['ownerNumber', 'transcript', 'recording', 'voice', 'audio'];
    for (const f of forbidden) {
      expect(SIGNAL_FIELDS).not.toContain(f);
    }
  });
});

// --- Property tests ---

describe('signal.ts property tests', () => {
  const decisionArb = fc.constantFrom(
    'block' as const,
    'voicemail' as const,
    'decoy' as const,
    'connect-real' as const,
  );
  const stirArb = fc.constantFrom(
    'A' as const,
    'B' as const,
    'C' as const,
    'failed' as const,
    'not_available' as const,
  );
  const lineTypeArb = fc.constantFrom(
    'mobile' as const,
    'landline' as const,
    'voip' as const,
    'other' as const,
  );

  // Arbitrary for a phone-like string (not necessarily valid E.164; just a stable string)
  const phoneArb = fc.stringMatching(/^\+1[0-9]{10}$/).map((s) => s);
  // Arbitrary for a hex-like nonce string (16 hex chars)
  const nonceArb = fc.stringMatching(/^[0-9a-f]{16}$/);

  const signalInputArb = fc
    .tuple(
      phoneArb,
      fc.string({ minLength: 1, maxLength: 20 }),
      decisionArb,
      stirArb,
      fc.stringMatching(/^[0-9]{3}$/),
      fc.option(fc.string({ minLength: 1, maxLength: 20 })),
      fc.option(lineTypeArb),
      fc.integer({ min: 0, max: 23 }),
      fc.string({ minLength: 8, maxLength: 32 }),
      fc.option(fc.boolean()),
      fc.integer({ min: 1_600_000_000_000, max: 2_000_000_000_000 }),
      nonceArb,
    )
    .map(
      ([
        number,
        category,
        decision,
        callerIdRating,
        issuedAreaCode,
        carrier,
        lineType,
        hourBucket,
        installId,
        counter,
        timestamp,
        nonce,
      ]): SignalInput => ({
        number,
        category,
        decision,
        callerIdRating,
        issuedAreaCode,
        carrier: carrier ?? undefined,
        lineType: lineType ?? undefined,
        hourBucket,
        installId,
        counter: counter ?? undefined,
        timestamp,
        nonce,
      }),
    );

  it('property: sign-then-verify round-trip always succeeds for any valid input', () => {
    fc.assert(
      fc.property(signalInputArb, fc.string({ minLength: 8, maxLength: 64 }), (input, key) => {
        const signed = buildSignal(input, key);
        const now = input.timestamp ?? Date.now();
        const result = verifySignal(signed, key, now, {
          maxAgeMs: 120_000,
          clockSkewMs: 10_000,
          seenNonces: new Set(),
        });
        return result.ok === true;
      }),
    );
  });

  it('property: any changed byte in any signal field fails verify', () => {
    fc.assert(
      fc.property(
        signalInputArb,
        fc.string({ minLength: 8, maxLength: 64 }),
        // Which field to mutate
        fc.constantFrom(
          'number',
          'category',
          'decision',
          'callerIdRating',
          'issuedAreaCode',
          'hourBucket',
          'installId',
        ) as fc.Arbitrary<
          | 'number'
          | 'category'
          | 'decision'
          | 'callerIdRating'
          | 'issuedAreaCode'
          | 'hourBucket'
          | 'installId'
        >,
        (input, key, field) => {
          const signed = buildSignal(input, key);
          let tampered: Signal;
          if (field === 'hourBucket') {
            tampered = { ...signed.signal, hourBucket: (signed.signal.hourBucket + 1) % 24 };
          } else if (field === 'number') {
            tampered = { ...signed.signal, number: signed.signal.number + 'X' };
          } else if (field === 'category') {
            tampered = { ...signed.signal, category: signed.signal.category + 'Z' };
          } else if (field === 'decision') {
            const alt: Signal['decision'][] = ['block', 'voicemail', 'decoy', 'connect-real'];
            const next = alt.find((d) => d !== signed.signal.decision) ?? 'block';
            tampered = { ...signed.signal, decision: next };
          } else if (field === 'callerIdRating') {
            const alt: Signal['callerIdRating'][] = ['A', 'B', 'C', 'failed', 'not_available'];
            const next = alt.find((v) => v !== signed.signal.callerIdRating) ?? 'A';
            tampered = { ...signed.signal, callerIdRating: next };
          } else if (field === 'issuedAreaCode') {
            tampered = { ...signed.signal, issuedAreaCode: signed.signal.issuedAreaCode + '9' };
          } else {
            // installId
            tampered = { ...signed.signal, installId: signed.signal.installId + 'X' };
          }
          const now = input.timestamp ?? Date.now();
          const result = verifySignal(
            { signal: tampered, signature: signed.signature },
            key,
            now,
            { maxAgeMs: 120_000, clockSkewMs: 10_000, seenNonces: new Set() },
          );
          return result.ok === false;
        },
      ),
    );
  });

  it('property: a replayed signal is always rejected after first use', () => {
    fc.assert(
      fc.property(signalInputArb, fc.string({ minLength: 8, maxLength: 64 }), (input, key) => {
        const signed = buildSignal(input, key);
        const now = input.timestamp ?? Date.now();
        const opts = {
          maxAgeMs: 120_000,
          clockSkewMs: 10_000,
          seenNonces: new Set<string>(),
        };
        const first = verifySignal(signed, key, now, opts);
        if (!first.ok) return true; // Input itself was rejected; replay check not reached.
        opts.seenNonces.add(signed.signal.nonce);
        const second = verifySignal(signed, key, now, opts);
        return second.ok === false;
      }),
    );
  });

  it('property: signals never contain ownerNumber, transcript or recording fields', () => {
    fc.assert(
      fc.property(signalInputArb, fc.string({ minLength: 8 }), (input, key) => {
        const { signal } = buildSignal(input, key);
        return hasOnlyAllowedFields(signal);
      }),
    );
  });

  it('property: canonical form of two identical inputs is identical', () => {
    fc.assert(
      fc.property(signalInputArb, fc.string({ minLength: 8 }), (input, key) => {
        const a = buildSignal(input, key);
        const b = buildSignal(input, key);
        return canonicalSignal(a.signal) === canonicalSignal(b.signal);
      }),
    );
  });
});
