import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { emptyOwnerState } from '../../src/owner/state.js';
import type { OwnerState } from '../../src/owner/state.js';
import { addAccessCode, addToList } from '../../src/owner/lists.js';
import { ingestText, listTexts, redactCode, reviewPasted } from '../../src/owner/texts.js';
import type { IngestContext, TextLookup } from '../../src/owner/texts.js';
import { NO_REPLIES } from '../../src/owner/sms-reply.js';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const SENDER = '+14155550123';
const ctx: IngestContext = { replyConfig: NO_REPLIES };

const withCode = (value = 'maple1947'): OwnerState => {
  const r = addAccessCode(emptyOwnerState, { name: 'Family', value }, NOW);
  if (!r.ok) throw new Error('setup failed');
  return r.state;
};
const withList = (list: 'allow' | 'block', n = SENDER): OwnerState => {
  const r = addToList(emptyOwnerState, list, n);
  if (!r.ok) throw new Error('setup failed');
  return r.state;
};

let n = 0;
const text = (body: string, from = SENDER, now = NOW) => ({ id: 'SM' + String(++n).padStart(10, '0'), from, body, now });

describe('ingestText (9.1, 9.3, 9.4)', () => {
  it('stores an unknown sender\'s scam text with red flags, links as plain domains, and no trust', () => {
    const r = ingestText(emptyOwnerState, text('USPS: package held. Pay a fee within 24 hours: https://bit.ly/3xYz-redeliver'), ctx);
    expect(r.record.suspicious).toBe(true);
    expect(r.record.review.domains).toEqual(['bit.ly']);
    expect(r.record.trusted).toBeUndefined();
    expect(r.notifyOwner).toBe(false);
    expect(r.state.texts[r.record.id]).toBe(r.record);
    expect(listTexts(r.state)).toHaveLength(1);
  });

  it('marks an allow-listed sender trusted and asks to notify the owner', () => {
    const r = ingestText(withList('allow'), text('Running ten minutes late'), ctx);
    expect(r.record.trusted).toEqual({ via: 'allow_list' });
    expect(r.notifyOwner).toBe(true);
  });

  it('a valid access code written as "code <value>" makes the text trusted, and the value is cut out', () => {
    const state = withCode();
    const r = ingestText(state, text('Hi it is Sam, code: maple1947, call me back'), ctx);
    expect(r.record.trusted).toEqual({ via: 'access_code', name: 'Family' });
    expect(r.notifyOwner).toBe(true);
    expect(r.record.body).toBe('Hi it is Sam, code [removed], call me back');
    expect(JSON.stringify(r.state.texts)).not.toContain('maple1947');
    expect(JSON.stringify(r.state.textState)).not.toContain('maple1947');
  });

  it('a wrong code is not trusted, and the wrong try is still cut out of the stored text', () => {
    const r = ingestText(withCode(), text('code maple0000 please'), ctx);
    expect(r.record.trusted).toBeUndefined();
    expect(r.record.body).toBe('code [removed] please');
    expect(r.state.textState.codeAttempts[SENDER]?.wrongCallTimestamps).toHaveLength(1);
  });

  it('ordinary words are never counted as code tries', () => {
    const r = ingestText(withCode(), text('hello, your package arrived, please confirm'), ctx);
    expect(r.state.textState.codeAttempts).toEqual({});
  });

  it('three texts with wrong codes lock that sender out for the day, even with the right code (3.4)', () => {
    let s = withCode();
    for (let i = 0; i < 3; i++) s = ingestText(s, text('code wrong' + i + 'abc'), ctx).state;
    const r = ingestText(s, text('code maple1947'), ctx);
    expect(r.record.trusted).toBeUndefined();
    // A different sender is not locked.
    const other = ingestText(s, text('code maple1947', '+14155550999'), ctx);
    expect(other.record.trusted?.via).toBe('access_code');
  });

  it('an expired or revoked code does not make a text trusted', () => {
    const r = addAccessCode(emptyOwnerState, { name: 'Temp', value: 'tempcode1', expiresAt: NOW + 1000 }, NOW);
    if (!r.ok) throw new Error('setup');
    expect(ingestText(r.state, text('code tempcode1', SENDER, NOW + 2000), ctx).record.trusted).toBeUndefined();
    expect(ingestText(r.state, text('code tempcode1', SENDER, NOW + 500), ctx).record.trusted?.via).toBe('access_code');
  });

  it('a block-listed sender is recorded as blocked and no code is checked', () => {
    const state = { ...withCode(), ...withList('block') };
    const r = ingestText({ ...state, codes: withCode().codes }, text('code maple1947'), ctx);
    expect(r.record.blocked).toBe(true);
    expect(r.record.trusted).toBeUndefined();
    expect(r.notifyOwner).toBe(false);
  });

  it('adds red flags from the lookups on the sender and on numbers in the text, and keeps missing markers', () => {
    const sender: TextLookup = {
      facts: { ftc: { count: 4, subjects: ['x'], first: '2026-11-01', last: '2026-11-20', atLeast: true }, watchList: { reason: 'Medicare impostor pattern', source: 'scam-watch' } },
      missing: ['caller name'],
    };
    const numbersInText = [{ number: '+12065550142', lookup: { facts: { ftc: { count: 2, subjects: [], first: '2026-11-02', last: '2026-11-03' } }, missing: [] } }];
    const r = ingestText(emptyOwnerState, text('call 206-555-0142 about your refund'), { ...ctx, sender, numbersInText });
    const flags = r.record.lookupFlags.map((f) => f.text).join(' | ');
    expect(flags).toContain('at least 4 unverified consumer reports');
    expect(flags).toContain('Scam Watch watch list (Medicare impostor pattern)');
    expect(flags).toContain('The number +12065550142 in the text has 2 unverified consumer reports');
    expect(r.record.suspicious).toBe(true);
    expect(r.record.sender?.missing).toEqual(['caller name']);
  });

  it('a trusted sender with red flags keeps both: trusted and the flags', () => {
    const r = ingestText(withList('allow'), text('pay now at https://bit.ly/x'), ctx);
    expect(r.record.trusted?.via).toBe('allow_list');
    expect(r.record.suspicious).toBe(true);
  });

  it('the same message id is stored once', () => {
    const t = text('hello');
    const first = ingestText(emptyOwnerState, t, ctx);
    const again = ingestText(first.state, t, ctx);
    expect(again.duplicate).toBe(true);
    expect(again.state).toBe(first.state);
    expect(again.notifyOwner).toBe(false);
  });

  it('STOP opts the sender out for good, once, with no flags and no alert', () => {
    const a = ingestText(emptyOwnerState, text('STOP'), ctx);
    expect(a.record.stop).toBe(true);
    expect(a.state.textState.optOuts).toEqual([SENDER]);
    expect(a.notifyOwner).toBe(false);
    const b = ingestText(a.state, text('stop'), ctx);
    expect(b.state.textState.optOuts).toEqual([SENDER]);
    const later = ingestText(b.state, text('START'), ctx);
    expect(later.state.textState.optOuts).toEqual([SENDER]);
  });

  it('long texts are cut to a safe length', () => {
    const r = ingestText(emptyOwnerState, text('x'.repeat(5000)), ctx);
    expect(r.record.body.length).toBeLessThanOrEqual(1600);
  });
});

describe('paste-in review is the same review (9.3)', () => {
  it('gives the same flags and domains as a received text with no lookups, and stores nothing', () => {
    const body = 'FedEx: parcel on hold, act now https://fedex-redelivery.top/track or call 206-555-0142';
    const pasted = reviewPasted(body, []);
    const received = ingestText(emptyOwnerState, text(body), ctx).record;
    expect(pasted.review).toEqual(received.review);
    expect(pasted.advice.join(' ')).toContain('Nothing was opened, fetched or previewed');
    expect(pasted.advice.join(' ')).toContain('7726');
  });

  it('cuts an access code out of pasted text and adds lookup flags', () => {
    const pasted = reviewPasted('code maple1947 call 206-555-0142', [
      { number: '+12065550142', lookup: { facts: { watchList: { reason: 'r', source: 'scam-watch' } }, missing: [] } },
    ]);
    expect(JSON.stringify(pasted)).not.toContain('maple1947');
    expect(pasted.suspicious).toBe(true);
  });
});

describe('text screening properties', () => {
  it('property: an access code value never appears in stored texts or counters', () => {
    const value = fc.stringMatching(/^[A-Za-z0-9]{6,12}$/);
    fc.assert(
      fc.property(value, fc.string({ maxLength: 30 }), fc.string({ maxLength: 30 }), (code, before, after) => {
        const state = withCode(code);
        const r = ingestText(state, text(before + ' code: ' + code + ' ' + after), ctx);
        expect(JSON.stringify(r.state.texts)).not.toContain(code);
        expect(JSON.stringify(r.state.textState)).not.toContain(code);
        expect(redactCode(before + ' code ' + code).text).not.toContain(code);
      }),
      { numRuns: 200 },
    );
  });

  it('property: any text is stored once per id, never throws, and a blocked sender is never trusted', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), fc.boolean(), (body, blocked) => {
        const state = blocked ? withList('block') : emptyOwnerState;
        const t = text(body);
        const r = ingestText(state, t, ctx);
        expect(Object.keys(r.state.texts)).toEqual([t.id]);
        if (blocked) expect(r.record.trusted).toBeUndefined();
        if (r.record.stop) expect(r.state.textState.optOuts).toContain(SENDER);
      }),
      { numRuns: 200 },
    );
  });

  it('property: an unlisted sender without a valid code is never trusted', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (body) => {
        const r = ingestText(withCode('maple1947'), text(body.replace(/maple1947/gi, 'nope')), ctx);
        expect(r.record.trusted).toBeUndefined();
        expect(r.notifyOwner).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});

describe('bugfix: every copy of an access code is removed (bugfix-code-redaction)', () => {
  it('regression: seed 99131481 path 10:22, the code twice in one text', () => {
    const r = ingestText(withCode('length'), text(' code: length length'), ctx);
    expect(r.record.body).toBe(' code [removed] [removed]');
    expect(JSON.stringify(r.state.texts)).not.toContain('length');
    expect(JSON.stringify(r.state.textState)).not.toContain('length');
    expect(redactCode(' code length length').text).not.toContain('length');
  });

  it('removes copies in any case and inside other words', () => {
    const out = redactCode('code Maple1947 and MAPLE1947 or maple1947x').text;
    expect(out.toLowerCase()).not.toContain('maple1947');
  });

  it('removes the value of a second "code" word too, and still reports the first value', () => {
    const out = redactCode('code abcd1234 then code: wxyz9876');
    expect(out.value).toBe('abcd1234');
    expect(out.text).not.toMatch(/abcd1234|wxyz9876/i);
  });

  it('pasted text is cleaned the same way', () => {
    expect(JSON.stringify(reviewPasted('code maple1947 maple1947 MAPLE1947', []))).not.toMatch(/maple1947/i);
  });
});
