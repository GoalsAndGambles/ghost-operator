// Requirement 46.4: keyMatches is a constant time compare that never throws and rejects empty input.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { keyMatches } from '../../src/server/http-util.js';

const KEY = 'plain words fixture for the compare test';

describe('keyMatches', () => {
  it('accepts an equal key', () => {
    expect(keyMatches(KEY, KEY)).toBe(true);
  });

  it('rejects a different key of the same length', () => {
    expect(keyMatches(KEY.slice(0, -1) + 'X', KEY)).toBe(false);
  });

  it('rejects different lengths without throwing, short, long and past the pad size', () => {
    expect(keyMatches(KEY.slice(0, 5), KEY)).toBe(false);
    expect(keyMatches(KEY + 'x', KEY)).toBe(false);
    expect(keyMatches('a'.repeat(300), 'a'.repeat(256))).toBe(false);
    expect(keyMatches('a'.repeat(256), 'a'.repeat(300))).toBe(false);
  });

  it('rejects two long keys that differ only after the first 256 bytes', () => {
    expect(keyMatches('a'.repeat(300) + 'x', 'a'.repeat(300) + 'y')).toBe(false);
    expect(keyMatches('a'.repeat(300) + 'x', 'a'.repeat(300) + 'x')).toBe(true);
  });

  it('rejects undefined and empty input, and an empty or missing expected key', () => {
    expect(keyMatches(undefined, KEY)).toBe(false);
    expect(keyMatches('', KEY)).toBe(false);
    expect(keyMatches('', '')).toBe(false);
    expect(keyMatches(KEY, '')).toBe(false);
    expect(keyMatches(KEY, undefined)).toBe(false);
    expect(keyMatches(undefined, undefined)).toBe(false);
  });

  it('property: true only for identical non-empty strings, and it never throws', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.string({ maxLength: 400 }), (a, b) => {
        expect(keyMatches(a, b)).toBe(a === b && b.length > 0);
      }),
      { numRuns: 300 },
    );
  });
});
