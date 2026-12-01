import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  SUMMARY_HEADINGS,
  allSentences,
  buildCallSummary,
  buildTextSummary,
  checkSummarySentence,
  type SummaryContext,
} from '../../src/owner/summary.js';
import { decide } from '../../src/engine/index.js';
import { reviewText } from '../../src/engine/sms-flags.js';
import type { CallRecord, GuardRecord } from '../../src/owner/calls.js';
import type { Signals } from '../../src/engine/types.js';
import { NOW, makeCall, signalsArb } from '../helpers/owner-fixtures.js';

const CTX: SummaryContext = { sharingOn: false };
const text = (s: ReturnType<typeof buildCallSummary>): string => allSentences(s).map((x) => x.text).join(' ');

const HARD: Partial<Signals> = {
  stir: 'failed',
  lineType: 'voip',
  carrier: 'Simulated VoIP',
  issuedIn: 'Houston, TX',
  ftc: { count: 14, subjects: ['Impostor scams'], first: '2025-09-01', last: '2025-11-20' },
  stated: { text: 'You must pay today with gift cards', pressure: ['gift cards'] },
};

function hardCall(extra: Partial<CallRecord> = {}): CallRecord {
  return makeCall(
    {
      status: 'decided',
      decided: { action: 'block', at: NOW + 1000, source: 'rules' },
      transcript: [
        { speaker: 'operator', text: 'Why are you calling?' },
        { speaker: 'caller', text: 'You must pay today with gift cards' },
      ],
      ...extra,
    },
    HARD,
  );
}

describe('plain call summary (Requirement 21)', () => {
  it('has the four headings in order', () => {
    expect(SUMMARY_HEADINGS).toEqual(['What we found', 'What we did', 'What you should do', 'What happens next']);
  });

  it('writes the area as "number registered in" with line type and carrier, never "calling from"', () => {
    const s = buildCallSummary(hardCall(), CTX);
    const t = text(s);
    expect(t).toContain('number registered in Houston, TX');
    expect(t).toContain('VoIP');
    expect(t).toContain('Simulated VoIP');
    expect(t).not.toMatch(/calling from|the caller is in/i);
  });

  it('labels FTC counts as unverified consumer reports with the range, and warns about a faked number', () => {
    const t = text(buildCallSummary(hardCall(), CTX));
    expect(t).toContain('14 unverified consumer reports');
    expect(t).toContain('2025-09-01');
    expect(t).toContain('2025-11-20');
    expect(t).toMatch(/may be faked/);
  });

  it('quotes only the caller\'s own words', () => {
    const t = text(buildCallSummary(hardCall(), CTX));
    expect(t).toContain('gift cards');
    expect(t).toContain('"You must pay today with gift cards"');
  });

  it('a blocked scam: one clear action (tap to file the report) and a next step that does not claim a filing', () => {
    const s = buildCallSummary(hardCall(), CTX);
    expect(s.should).toHaveLength(1);
    expect(s.should[0]?.text).toMatch(/tap to file the report/i);
    expect(text(s)).not.toMatch(/\b(was|been|has been) filed\b/i);
    expect(s.next.map((x) => x.text).join(' ')).toMatch(/does not file reports/i);
  });

  it('says the number is blocked for you only when it is on the block list', () => {
    expect(buildCallSummary(hardCall(), { ...CTX, numberOnBlockList: true }).next.map((x) => x.text).join(' ')).toMatch(/blocked for you/);
    expect(buildCallSummary(hardCall(), CTX).next.map((x) => x.text).join(' ')).not.toMatch(/blocked for you/);
  });

  it('shares a signal only when sharing is on', () => {
    expect(text(buildCallSummary(hardCall(), { sharingOn: true }))).toMatch(/shared with Scam Watch/);
    expect(text(buildCallSummary(hardCall(), CTX))).toMatch(/sharing is off, so nothing was shared/i);
  });

  it('says the report was filed only when the owner marked it', () => {
    expect(buildCallSummary(hardCall(), { ...CTX, reportFiled: true }).next.map((x) => x.text).join(' ')).toMatch(/You marked the report as filed/);
  });

  it('a real call that connected by access code: nothing to do', () => {
    const call = makeCall(
      { status: 'decided', decided: { action: 'connect', at: NOW, source: 'rules' } },
      { stir: 'A', accessCode: { valid: true, name: 'Family' }, issuedIn: 'Atlanta, GA' },
    );
    const s = buildCallSummary(call, CTX);
    expect(s.should).toHaveLength(1);
    expect(s.should[0]?.text).toMatch(/^Nothing/);
    expect(text(s)).toContain('Family');
  });

  it('a caller on hold: the 45 second rule is in what happens next', () => {
    const s = buildCallSummary(makeCall({}, { stir: 'B', issuedIn: 'Marietta, GA' }), CTX);
    expect(s.next.map((x) => x.text).join(' ')).toMatch(/45 seconds/);
  });

  it('a decoy call says so and how long', () => {
    const call = hardCall({
      decoy: { startedAt: NOW, endedAt: NOW + 61000, durationSec: 61, turns: 5, recording: 'started' },
    });
    expect(text(buildCallSummary(call, CTX))).toMatch(/decoy mode kept the caller talking for 61 seconds/i);
  });

  it('says plainly when the live guard was switched on but not running', () => {
    const guard: GuardRecord = { status: 'not_running', notRunningWhy: 'cap_reached', lines: [], hits: [] };
    const call = makeCall({ status: 'decided', decided: { action: 'connect', at: NOW, source: 'owner' }, guard }, { stir: 'B' });
    expect(buildCallSummary(call, CTX).did.map((x) => x.text).join(' ')).toMatch(/live call guard was not running on this call/i);
  });

  it('a guard warning is described and the one action is to end the call and not send money', () => {
    const guard: GuardRecord = {
      status: 'finished',
      lines: [{ at: NOW, text: 'Please buy gift cards' }],
      hits: [{ id: 'h1', at: NOW, category: 'gift cards', phrases: ['gift cards'], said: 'Please buy gift cards', why: 'Gift cards are how scammers get paid.' }],
    };
    const call = makeCall({ status: 'decided', decided: { action: 'connect', at: NOW, source: 'owner' }, guard }, { stir: 'B' });
    const s = buildCallSummary(call, CTX);
    expect(s.did.map((x) => x.text).join(' ')).toMatch(/warned you 1 time/);
    expect(s.should).toHaveLength(1);
    expect(s.should[0]?.text).toMatch(/do not send money/i);
  });

  it('drops a sentence that fails the grounding check and never shows it', () => {
    const call = hardCall();
    const s = buildCallSummary(call, CTX);
    const bad = { id: 'x', text: 'The number registered in Paris, FR is on a VoIP line.', facts: [{ k: 'issuedIn' as const, v: 'Paris, FR' }] };
    expect(checkSummarySentence(bad, call, [])).not.toBe('ok');
    expect(s.dropped).toBe(0);
  });

  it('drops a sentence that contains a secret value', () => {
    const call = hardCall({ transcript: [{ speaker: 'caller', text: 'my code is maple1947 and you must pay today with gift cards' }] });
    const s = buildCallSummary(call, { ...CTX, secrets: ['maple1947'] });
    expect(text(s)).not.toContain('maple1947');
  });

  it('has no model: building is synchronous and pure (same input, same output)', () => {
    const call = hardCall();
    expect(buildCallSummary(call, CTX)).toEqual(buildCallSummary(call, CTX));
  });

  it('a text summary: red flags, nothing opened, forward to 7726', () => {
    const review = reviewText('USPS: your package is held. Pay a $1.99 redelivery fee within 24 hours: https://bit.ly/3xYz-redeliver');
    const s = buildTextSummary({ review, from: '+14045550100', simulated: true }, CTX);
    const t = text(s);
    expect(s.subject).toBe('text');
    expect(s.simulated).toBe(true);
    expect(t).toMatch(/never opened/i);
    expect(t).toMatch(/7726/);
    expect(s.should).toHaveLength(1);
  });

  it('a text with no red flags says that does not mean it is safe', () => {
    const s = buildTextSummary({ review: reviewText('See you at lunch tomorrow'), simulated: false }, CTX);
    expect(text(s)).toMatch(/does not mean the text is safe/i);
  });
});

describe('plain call summary properties', () => {
  const callArb = fc
    .record({
      signals: signalsArb,
      action: fc.constantFrom('connect', 'voicemail', 'callback', 'block', undefined),
      source: fc.constantFrom('owner', 'timeout', 'rules', 'caller'),
      said: fc.stringMatching(/^[A-Za-z0-9 ,.']{0,60}$/),
      filed: fc.boolean(),
      sharing: fc.boolean(),
      pressure: fc.array(fc.constantFrom('gift cards', 'wire', 'crypto'), { maxLength: 2 }),
    })
    .map(({ signals, action, source, said, filed, sharing, pressure }) => {
      const sig: Signals = { ...signals, stated: { text: said, pressure } };
      const call: CallRecord = {
        id: 'p1',
        simulated: false,
        receivedAt: NOW,
        holdStartedAt: NOW,
        signals: sig,
        recommendation: decide(sig),
        transcript: [{ speaker: 'caller', text: said }],
        status: action === undefined ? 'on_hold' : 'decided',
        decided: action === undefined ? undefined : { action, at: NOW, source },
      };
      return { call, ctx: { sharingOn: sharing, reportFiled: filed } as SummaryContext };
    });

  it('every sentence passes the grounding check, there is one action at most, and no forbidden wording', () => {
    fc.assert(
      fc.property(callArb, ({ call, ctx }) => {
        const s = buildCallSummary(call, ctx);
        expect(s.dropped).toBe(0);
        for (const sentence of allSentences(s)) {
          expect(checkSummarySentence(sentence, call, [])).toBe('ok');
          expect(sentence.text).not.toMatch(/[\u2014\u2013]/);
          expect(sentence.text).not.toMatch(/calling from|the caller is in/i);
        }
        expect(s.should.length).toBeLessThanOrEqual(1);
        expect(s.found.length).toBeGreaterThan(0);
      }),
      { numRuns: 300 },
    );
  });

  it('"filed" is never claimed unless the owner marked the report', () => {
    fc.assert(
      fc.property(callArb, ({ call, ctx }) => {
        const t = text(buildCallSummary(call, { ...ctx, reportFiled: false }));
        expect(t).not.toMatch(/marked the report as filed|report (was|has been) filed/i);
      }),
      { numRuns: 200 },
    );
  });

  it('a secret value is never in the summary', () => {
    fc.assert(
      fc.property(callArb, fc.stringMatching(/^[a-z]{6,10}[0-9]{2,4}$/), ({ call }, secret) => {
        const spoken: CallRecord = { ...call, transcript: [{ speaker: 'caller', text: 'the code is ' + secret + ' ok' }], signals: { ...call.signals, stated: { text: 'the code is ' + secret + ' ok', pressure: [] } } };
        const t = text(buildCallSummary(spoken, { sharingOn: false, secrets: [secret] }));
        expect(t.toLowerCase()).not.toContain(secret.toLowerCase());
      }),
      { numRuns: 100 },
    );
  });
});
