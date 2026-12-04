// Short review links (Requirement 39.7 to 39.10). Real module, real crypto source.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { emptyOwnerState } from '../../src/owner/state.js';
import {
  MAX_SHORT_LINKS,
  SHORT_CODE_ALPHABET,
  SHORT_CODE_LENGTH,
  createShortLinker,
  isShortCode,
  makeShortLink,
  newShortCode,
  resolveShortLink,
  shortUrl,
} from '../../src/owner/short-links.js';

const NOW = 1_800_000_000_000;
const TTL = 15 * 60 * 1000;

describe('short codes', () => {
  it('are 8 characters from a URL-safe alphabet with no look-alike characters', () => {
    expect(SHORT_CODE_LENGTH).toBe(8);
    expect(SHORT_CODE_ALPHABET).toMatch(/^[A-Za-z0-9]+$/);
    for (const bad of ['0', 'O', 'o', '1', 'l', 'I', 'i']) expect(SHORT_CODE_ALPHABET).not.toContain(bad);
    for (let i = 0; i < 200; i++) expect(isShortCode(newShortCode())).toBe(true);
  });

  it('come from the cryptographic source by default: 2000 codes are all different', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) seen.add(newShortCode());
    expect(seen.size).toBe(2000);
  });

  it('use every character of the alphabet when the random source is uniform', () => {
    let n = 0;
    const code = newShortCode(() => n++ % SHORT_CODE_ALPHABET.length);
    expect(code).toBe(SHORT_CODE_ALPHABET.slice(0, 8));
  });

  it('isShortCode refuses anything of the wrong shape', () => {
    for (const bad of ['', 'abc', 'ABCDEFG', 'ABCDEFGHJ', 'ABCDEFG0', 'ABCDEF-H', 'ABCD EFG', '../etc/x', 'ABCDEFG\n']) expect(isShortCode(bad)).toBe(false);
  });
});

describe('makeShortLink and resolveShortLink', () => {
  it('maps a code to the call id and the expiry, and stops at the expiry', () => {
    const r = makeShortLink(emptyOwnerState, 'call-1', NOW + TTL, NOW);
    expect(resolveShortLink(r.state, r.code, NOW + 1)).toEqual({ callId: 'call-1', expiresAt: NOW + TTL });
    expect(resolveShortLink(r.state, r.code, NOW + TTL - 1)).toBeDefined();
    expect(resolveShortLink(r.state, r.code, NOW + TTL)).toBeUndefined();
  });

  it('gives undefined for an unknown code and for a code of the wrong shape', () => {
    const r = makeShortLink(emptyOwnerState, 'call-1', NOW + TTL, NOW);
    expect(resolveShortLink(r.state, 'AAAAAAAA', NOW)).toBeUndefined();
    expect(resolveShortLink(r.state, r.code + 'x', NOW)).toBeUndefined();
    expect(resolveShortLink(emptyOwnerState, r.code, NOW)).toBeUndefined();
  });

  it('retries a code that is already in use', () => {
    const first = makeShortLink(emptyOwnerState, 'call-1', NOW + TTL, NOW, () => 0);
    let calls = 0;
    const second = makeShortLink(first.state, 'call-2', NOW + TTL, NOW, () => (calls++ < SHORT_CODE_LENGTH ? 0 : 1));
    expect(second.code).not.toBe(first.code);
    expect(resolveShortLink(second.state, first.code, NOW)?.callId).toBe('call-1');
    expect(resolveShortLink(second.state, second.code, NOW)?.callId).toBe('call-2');
  });

  it('drops expired codes when a new one is made, and keeps at most the limit', () => {
    let state = emptyOwnerState;
    const old = makeShortLink(state, 'old', NOW + 1000, NOW);
    state = old.state;
    const later = NOW + 2000;
    const fresh = makeShortLink(state, 'new', later + TTL, later);
    expect(fresh.state.shortLinks?.map((l) => l.callId)).toEqual(['new']);
    let s = emptyOwnerState;
    for (let i = 0; i < MAX_SHORT_LINKS + 20; i++) s = makeShortLink(s, 'c' + String(i), NOW + TTL, NOW).state;
    expect(s.shortLinks?.length).toBe(MAX_SHORT_LINKS);
    // The newest one is kept.
    expect(s.shortLinks?.at(-1)?.callId).toBe('c' + String(MAX_SHORT_LINKS + 19));
  });

  it('property: every code made resolves to its own call until its expiry, and never to another', () => {
    fc.assert(
      fc.property(fc.array(fc.stringMatching(/^[a-z0-9]{1,12}$/), { minLength: 1, maxLength: 20 }), (ids) => {
        let state = emptyOwnerState;
        const made: { code: string; id: string }[] = [];
        for (const id of ids) {
          const r = makeShortLink(state, id, NOW + TTL, NOW);
          state = r.state;
          made.push({ code: r.code, id });
        }
        return made.every((m) => resolveShortLink(state, m.code, NOW)?.callId === m.id && resolveShortLink(state, m.code, NOW + TTL) === undefined);
      }),
      { numRuns: 50 },
    );
  });
});

describe('createShortLinker', () => {
  it('saves the code in the owner store, so a store read back later still has it (a restart)', () => {
    let state = emptyOwnerState;
    const store = { get: () => state, set: (s: typeof state) => void (state = s) };
    const linker = createShortLinker(store, () => NOW);
    const code = linker.shorten('call-9', NOW + TTL);
    // A new process reads the same saved state.
    const saved = JSON.parse(JSON.stringify(state)) as typeof state;
    expect(resolveShortLink(saved, code, NOW + 5)).toEqual({ callId: 'call-9', expiresAt: NOW + TTL });
  });

  it('shortUrl joins the base address and the code with no double slash', () => {
    expect(shortUrl('https://ghost.example.test/', 'Abcd2345')).toBe('https://ghost.example.test/r/Abcd2345');
  });
});
