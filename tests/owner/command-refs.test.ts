// Command references (Requirement 41.3, 41.4): short, no look-alike characters, one live reference per call, expiring.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { REF_ALPHABET, REF_LENGTH, isRefShape, liveRefOf, makeCommandRef, normalizeRef, resolveCommandRef } from '../../src/owner/command-refs.js';
import { waitingCalls } from '../../src/server/owner-dashboard.js';
import { addCall } from '../../src/owner/state.js';
import { makeCall } from '../helpers/owner-fixtures.js';
import { createShortLinker } from '../../src/owner/short-links.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { NOW } from '../helpers/owner-fixtures.js';

const TTL = 15 * 60 * 1000;

describe('reference alphabet and shape', () => {
  it('has no look-alike characters and 5 places', () => {
    expect(REF_LENGTH).toBe(5);
    for (const bad of ['I', 'L', 'O', '0', '1', 'i', 'l', 'o']) expect(REF_ALPHABET).not.toContain(bad);
    expect(new Set(REF_ALPHABET).size).toBe(REF_ALPHABET.length);
  });

  it('every made reference has the shape, whatever the random source gives', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), (seed) => {
        let n = seed;
        const random = (max: number): number => {
          n = (n * 1103515245 + 12345) % 2147483648;
          return n % max;
        };
        const made = makeCommandRef(emptyOwnerState, 'call-1', NOW + TTL, NOW, random);
        expect(isRefShape(made.ref)).toBe(true);
        expect(made.ref).toHaveLength(5);
      }),
    );
  });

  it('forgives case and spacing when reading input', () => {
    expect(normalizeRef(' k7 4mq ')).toBe('K74MQ');
    expect(normalizeRef('k74mq')).toBe('K74MQ');
  });
});

describe('making and finding references', () => {
  it('gives a call the same live reference every time, so email, push and text agree', () => {
    const a = makeCommandRef(emptyOwnerState, 'call-1', NOW + TTL, NOW);
    const b = makeCommandRef(a.state, 'call-1', NOW + TTL, NOW + 1000);
    expect(b.ref).toBe(a.ref);
    expect(b.state.commandRefs).toHaveLength(1);
  });

  it('a later alert for the same call extends the expiry, never shortens it', () => {
    const a = makeCommandRef(emptyOwnerState, 'call-1', NOW + TTL, NOW);
    const later = makeCommandRef(a.state, 'call-1', NOW + 5 * 60_000 + TTL, NOW + 5 * 60_000);
    expect(later.state.commandRefs?.[0]?.expiresAt).toBe(NOW + 5 * 60_000 + TTL);
    const earlier = makeCommandRef(later.state, 'call-1', NOW + TTL, NOW + 6 * 60_000);
    expect(earlier.state.commandRefs?.[0]?.expiresAt).toBe(NOW + 5 * 60_000 + TTL);
  });

  it('two calls get two different references', () => {
    const a = makeCommandRef(emptyOwnerState, 'call-1', NOW + TTL, NOW);
    const b = makeCommandRef(a.state, 'call-2', NOW + TTL, NOW);
    expect(b.ref).not.toBe(a.ref);
  });

  it('resolves a live reference in any case or spacing, and nothing else', () => {
    const made = makeCommandRef(emptyOwnerState, 'call-1', NOW + TTL, NOW);
    const spaced = made.ref.slice(0, 2).toLowerCase() + ' ' + made.ref.slice(2);
    expect(resolveCommandRef(made.state, made.ref, NOW + 1000)?.callId).toBe('call-1');
    expect(resolveCommandRef(made.state, spaced, NOW + 1000)?.callId).toBe('call-1');
    expect(resolveCommandRef(made.state, 'ZZZZZ', NOW + 1000)).toBeUndefined();
    expect(resolveCommandRef(made.state, '', NOW + 1000)).toBeUndefined();
    expect(resolveCommandRef(made.state, made.ref + 'X', NOW + 1000)).toBeUndefined();
  });

  it('a reference expires with its review link', () => {
    const made = makeCommandRef(emptyOwnerState, 'call-1', NOW + TTL, NOW);
    expect(resolveCommandRef(made.state, made.ref, NOW + TTL - 1)).toBeDefined();
    expect(resolveCommandRef(made.state, made.ref, NOW + TTL)).toBeUndefined();
  });

  it('an expired reference is dropped on the next write, and only the newest 200 are kept', () => {
    let s = makeCommandRef(emptyOwnerState, 'old', NOW + 1000, NOW).state;
    for (let i = 0; i < 205; i += 1) s = makeCommandRef(s, 'call-' + String(i), NOW + 60_000 + TTL, NOW + 60_000).state;
    expect(s.commandRefs?.some((r) => r.callId === 'old')).toBe(false);
    expect(s.commandRefs?.length).toBe(200);
  });

  it('the owner desk waiting list carries the live reference of a waiting caller, and none once it expires', () => {
    const s = makeCommandRef(addCall(emptyOwnerState, makeCall()), 'call-1', NOW + TTL, NOW, () => 0).state;
    expect(waitingCalls(s, NOW + 1000)[0]?.ref).toBe('AAAAA');
    const noRef = waitingCalls(addCall(emptyOwnerState, makeCall()), NOW + 1000)[0];
    expect(noRef).toBeDefined();
    expect(noRef?.ref).toBeUndefined();
    expect(liveRefOf(s, 'call-1', NOW + TTL)).toBeUndefined();
  });

  it('the short linker makes the reference from the same store and expiry as the link', () => {
    let state = emptyOwnerState;
    const store = { get: () => state, set: (s: typeof state) => void (state = s) };
    const linker = createShortLinker(store, () => NOW);
    const ref = linker.reference?.('call-1', NOW + TTL);
    expect(ref).toBeDefined();
    expect(linker.reference?.('call-1', NOW + TTL)).toBe(ref);
    expect(resolveCommandRef(state, ref ?? '', NOW + 1000)?.expiresAt).toBe(NOW + TTL);
  });
});
