// Tests for the network rules in the engine (Requirements 16.1 to 16.4).
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decide, isNetworkHighConfidence } from '../../src/engine/rules.js';
import type { NetworkFlag, Signals } from '../../src/engine/types.js';

function mk(over: Partial<Signals> = {}): Signals {
  return { from: '+12025550100', stir: 'not_available', ...over };
}

const flagged = (installs = 5, simulated?: boolean): NetworkFlag => ({
  flagged: true,
  installs,
  categories: ['charity'],
  simulated,
});

const stirArb = fc.constantFrom('A', 'B', 'C', 'failed', 'not_available');

describe('network rules (unit)', () => {
  it('16.1 flagged caller goes to voicemail with the install count in the reason', () => {
    const d = decide(mk({ network: flagged(5) }));
    expect(d.action).toBe('voicemail');
    expect(d.reasons.join(' ')).toContain(
      'reported by 5 other Ghost Operator users in the last 14 days',
    );
    expect(d.risk).not.toBe('low');
  });

  it('16.4 simulated network data is labeled simulated in the reason', () => {
    const d = decide(mk({ network: flagged(5, true) }));
    expect(d.reasons.join(' ')).toContain('simulated');
  });

  it('real network data is not labeled simulated', () => {
    const d = decide(mk({ network: flagged(5) }));
    expect(d.reasons.join(' ')).not.toContain('simulated');
  });

  it('an unflagged network result changes nothing', () => {
    const base = decide(mk({}));
    const withNet = decide(mk({ network: { flagged: false, installs: 1, categories: [] } }));
    expect(withNet).toEqual(base);
  });

  it('16.1 allow list still connects a flagged number', () => {
    expect(decide(mk({ listMatch: 'allow', network: flagged() })).action).toBe('connect');
  });

  it('16.1 a valid access code still connects a flagged number', () => {
    const d = decide(mk({ accessCode: { valid: true, name: 'Family' }, network: flagged() }));
    expect(d.action).toBe('connect');
  });

  it('16.3 a flag alone does not block', () => {
    expect(decide(mk({ stir: 'failed', network: flagged(20) })).action).not.toBe('block');
  });

  it('16.2 flagged plus pressure plus decoy on is high confidence', () => {
    const s = mk({ network: flagged(), stated: { text: 'x', pressure: ['gift cards'] } });
    expect(isNetworkHighConfidence(s, true)).toBe(true);
  });

  it('16.2 decoy off, no pressure, or no flag is not high confidence', () => {
    const pressure = { text: 'x', pressure: ['gift cards'] };
    expect(isNetworkHighConfidence(mk({ network: flagged(), stated: pressure }), false)).toBe(
      false,
    );
    expect(isNetworkHighConfidence(mk({ network: flagged() }), true)).toBe(false);
    expect(isNetworkHighConfidence(mk({ stated: pressure }), true)).toBe(false);
  });
});

describe('network rules (properties)', () => {
  const netArb = fc.record({
    flagged: fc.boolean(),
    installs: fc.integer({ min: 0, max: 50 }),
    categories: fc.array(fc.string({ maxLength: 8 }), { maxLength: 3 }),
    simulated: fc.option(fc.boolean(), { nil: undefined }),
  });

  it('16.3 network flags alone never yield block', () => {
    fc.assert(
      fc.property(netArb, fc.constantFrom('A', 'B', 'C', 'not_available'), (network, stir) => {
        return decide(mk({ network, stir })).action !== 'block';
      }),
    );
  });

  it('allow-listed callers are never sent to voicemail by a network flag', () => {
    fc.assert(
      fc.property(netArb, stirArb, (network, stir) => {
        return decide(mk({ listMatch: 'allow', network, stir })).action === 'connect';
      }),
    );
  });

  it('valid-code callers are never sent to voicemail by a network flag', () => {
    fc.assert(
      fc.property(netArb, stirArb, (network, stir) => {
        const d = decide(mk({ accessCode: { valid: true, name: 'x' }, network, stir }));
        return d.action === 'connect';
      }),
    );
  });

  it('a flag never changes the decision of a caller already blocked', () => {
    fc.assert(
      fc.property(netArb, (network) => {
        return decide(mk({ listMatch: 'block', network })).action === 'block';
      }),
    );
  });

  it('a flag never turns a connect into anything else for allow list or code', () => {
    fc.assert(
      fc.property(netArb, fc.boolean(), (network, useCode) => {
        const s = useCode
          ? mk({ accessCode: { valid: true, name: 'x' }, network })
          : mk({ listMatch: 'allow', network });
        return isNetworkHighConfidence(s, true) === false;
      }),
    );
  });
});

describe('structure rule', () => {
  it('src/engine imports nothing from src/network', () => {
    const dir = join(process.cwd(), 'src', 'engine');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
      const text = readFileSync(join(dir, f), 'utf8');
      expect(text).not.toMatch(/from ['"]\.\.\/network\//);
    }
  });
});
