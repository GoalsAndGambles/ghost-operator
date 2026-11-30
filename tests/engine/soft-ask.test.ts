import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { decide, detectSoftAsk } from '../../src/engine/index.js';
import type { Signals } from '../../src/engine/types.js';

function mk(text: string, over: Partial<Signals> = {}): Signals {
  return { from: '+12025550100', stir: 'not_available', stated: { text, pressure: [] }, ...over };
}

const ASK = 'We need to confirm your date of birth to release it';
const stirArb = fc.constantFrom('A', 'B', 'C', 'failed', 'not_available') as fc.Arbitrary<Signals['stir']>;
const notAArb = fc.constantFrom('B', 'C', 'failed', 'not_available') as fc.Arbitrary<Signals['stir']>;

describe('soft ask rule: confirm personal details, voicemail only with a second risk signal', () => {
  it('matches asks for personal details', () => {
    for (const t of [
      'we need to verify your information to process it',
      'we need to confirm your details to release it',
      'can you confirm your Medicare number',
      'I just need your date of birth and address',
      'I must confirm your identity before I say more',
      'I will confirm your account details to apply it',
    ]) {
      expect(detectSoftAsk(t), t).not.toEqual([]);
    }
  });

  it('does not match asks that real callers make', () => {
    for (const t of [
      'I want to confirm your mailing address to send it again',
      'I need to verify the parcel number you wrote on the form',
      'we need to confirm the service address you wrote on it',
      'I want to confirm the model so I grab the right one',
      'we are calling to confirm a recent charge on your card',
      'your new member card is being mailed to the address on file',
    ]) {
      expect(detectSoftAsk(t), t).toEqual([]);
    }
  });

  it('a soft ask alone is a warning: the call is held, whatever the caller ID', () => {
    for (const stir of ['A', 'B', 'C', 'not_available'] as const) {
      const d = decide(mk(ASK, { stir }));
      expect(d.action).toBe('hold_for_owner');
      expect(d.reasons.join(' ')).toContain('Warning');
      expect(d.reasons.join(' ')).toContain('confirm your date of birth');
    }
  });

  it('a soft ask plus failed caller ID, FTC reports, a network flag, a scam topic or a spoof signal goes to voicemail with both reasons', () => {
    const ftc = { count: 1, subjects: ['x'], first: '2026-01-01', last: '2026-02-01' };
    const spoof = { screenRequired: false, risk: 2, reasons: [{ id: 'watch_list', text: 'on the spoof watch list', source: 'x', weight: 2 }] };
    const cases: Partial<Signals>[] = [
      { stir: 'failed' },
      { ftc },
      { network: { flagged: true, installs: 3, categories: [] } },
      { spoof },
    ];
    for (const over of cases) {
      const d = decide(mk(ASK, over));
      expect(d.action).toBe('voicemail');
      expect(d.reasons.join(' ')).toContain('confirm your date of birth');
      expect(d.reasons.join(' ')).toContain('second risk signal');
    }
    const topic = decide(mk('You won a prize, we need to confirm your date of birth'));
    expect(topic.action).toBe('voicemail');
  });

  it('caller ID not available, C, and the neighbor or caller ID spoof signals are not a second signal', () => {
    const spoof = { screenRequired: false, risk: 2, reasons: [{ id: 'stir_missing', text: 'caller ID not available', source: 'x', weight: 1 }, { id: 'neighbor', text: 'neighbor', source: 'x', weight: 1 }] };
    expect(decide(mk(ASK, { stir: 'C', spoof })).action).toBe('hold_for_owner');
    expect(decide(mk(ASK, { stir: 'not_available', spoof })).action).toBe('hold_for_owner');
  });

  it('property: a soft ask with no second signal never yields voicemail from the soft ask, whatever the caller ID', () => {
    fc.assert(
      fc.property(stirArb.filter((s) => s !== 'failed'), (stir) => {
        expect(decide(mk(ASK, { stir })).action).toBe('hold_for_owner');
      }),
    );
  });

  it('property: a soft ask with a second signal never yields block or connect', () => {
    fc.assert(
      fc.property(notAArb, fc.string(), (stir, extra) => {
        const d = decide(mk(extra + ' ' + ASK, { stir, network: { flagged: true, installs: 3, categories: [] } }));
        expect(d.action).toBe('voicemail');
      }),
    );
  });
  it('property: a soft ask alone never yields block, whatever the caller ID', () => {
    fc.assert(
      fc.property(stirArb, fc.string(), (stir, extra) => {
        expect(decide(mk(extra + ' ' + ASK, { stir })).action).not.toBe('block');
      }),
    );
  });

  it('property: an allow-listed number always connects, a valid code always connects, a block-listed number is still blocked', () => {
    fc.assert(
      fc.property(stirArb, fc.string(), (stir, extra) => {
        const text = extra + ' ' + ASK;
        expect(decide(mk(text, { stir, listMatch: 'allow' })).action).toBe('connect');
        expect(decide(mk(text, { stir, accessCode: { valid: true, name: 'Test' } })).action).toBe('connect');
        expect(decide(mk(text, { stir, listMatch: 'block' })).action).toBe('block');
      }),
    );
  });

  it('property: text without a soft ask never changes the rules-only decision', () => {
    const safeWord = fc.constantFrom('hello', 'pharmacy', 'school', 'pickup', 'order', 'appointment', 'tuesday', 'your', 'the', 'mailing', 'address', 'confirm');
    fc.assert(
      fc.property(stirArb, fc.array(safeWord, { maxLength: 12 }), (stir, words) => {
        const text = words.join(' ');
        fc.pre(detectSoftAsk(text).length === 0);
        expect(decide(mk(text, { stir })).action).toBe(decide(mk('', { stir })).action);
      }),
    );
  });
});