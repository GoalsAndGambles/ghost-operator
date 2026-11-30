import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { envValue } from '../../src/server/index.js';

describe('envValue: a blank variable counts as not set', () => {
  it('returns undefined for a missing, empty or blank value', () => {
    expect(envValue({}, 'EXCHANGE_DATA_FILE')).toBeUndefined();
    expect(envValue({ EXCHANGE_DATA_FILE: '' }, 'EXCHANGE_DATA_FILE')).toBeUndefined();
    expect(envValue({ EXCHANGE_DATA_FILE: '   ' }, 'EXCHANGE_DATA_FILE')).toBeUndefined();
  });

  it('property: any value with a visible character comes back unchanged', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }).filter((s) => s.trim() !== ''), (v) => {
        expect(envValue({ X: v }, 'X')).toBe(v);
      }),
    );
  });
});
