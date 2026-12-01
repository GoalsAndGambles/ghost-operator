// Wording and display fixes found in the "Friendly at first, then asks for gift cards" scenario
// (Requirement 26.18 to 26.21). Engine decisions are untouched: these tests only read what the real
// simulator returns and what the real render functions show.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { runSimCall, type SimCallInput } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { renderVerdict, verdictFor, guideLine } from '../../src/web/simulator/render.js';
import { allSentences, buildCallSummary, checkSummarySentence } from '../../src/owner/summary.js';
import { assessScam } from '../../src/engine/scam.js';
import type { LineType } from '../../src/engine/types.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

function scenarioInput(id: string): SimCallInput {
  const s = SIM_SCENARIOS.find((x) => x.id === id);
  if (s?.call === undefined) throw new Error('missing scenario ' + id);
  return s.call;
}

const stripTags = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('verdict panel shows the state the call ended in (26.18)', () => {
  const friendly = runSimCall(scenarioInput('friendly-then-gift-cards'), NOW, 'sim-polish');

  it('is connected, not held, after the owner connects and the guard warns', () => {
    expect(friendly.decision.action).toBe('hold_for_owner');
    expect(friendly.call.decided).toMatchObject({ action: 'connect', source: 'owner' });
    const v = verdictFor(friendly);
    expect(v.word).toBe('Connected');
    expect(v.css).toBe('verdict-connect');
    expect(v.lampText).toMatch(/live guard warning/i);
    const html = renderVerdict(friendly, 'friendly-then-gift-cards');
    expect(html).toContain('>Connected<');
    expect(html).not.toContain('Held for you');
    expect(html).not.toContain('waiting on hold');
    expect(stripTags(html)).not.toMatch(/Caller is on hold|rules do after 45 seconds/);
    expect(stripTags(html)).toMatch(/live guard warning/i);
  });

  it('the ghost line says the guard heard a scam sign, and never claims the call is held', () => {
    const line = guideLine(friendly);
    expect(line).toMatch(/scam sign/i);
    expect(line).not.toMatch(/waiting|kept them on the line/i);
  });

  it('a call that is still held for the owner keeps the held verdict', () => {
    const held = runSimCall(scenarioInput('real-sounding'), NOW, 'sim-held');
    expect(verdictFor(held).word).toBe('Held for you');
    expect(verdictFor(held).lampText).toMatch(/waiting on hold/);
  });

  it('the other scenarios keep their verdict words', () => {
    const words: Record<string, string> = { 'valid-code': 'Connected', 'hard-scam': 'Blocked', 'voice-clone': 'Voicemail', 'soft-scam': 'Held for you' };
    for (const [id, word] of Object.entries(words)) {
      expect(verdictFor(runSimCall(scenarioInput(id), NOW, 'x')).word).toBe(word);
    }
  });
});

describe('decoy note is true when the guard warned later (26.19)', () => {
  const friendly = runSimCall(scenarioInput('friendly-then-gift-cards'), NOW, 'sim-polish');

  it('says the tactic was not heard during screening, and that the guard heard one later', () => {
    expect(friendly.decoy.wouldEngage).toBe(false);
    expect(friendly.decoy.note).toContain('during screening');
    expect(friendly.decoy.note).toMatch(/live call guard/i);
    expect(friendly.decoy.note).not.toMatch(/was heard, so the caller might be real/);
  });

  it('a call with no guard warning does not mention the guard', () => {
    const doctor = runSimCall(scenarioInput('real-sounding'), NOW, 'sim-doctor');
    expect(doctor.decoy.note).toContain('during screening');
    expect(doctor.decoy.note).not.toMatch(/live call guard/i);
  });

  it('the engine wording says during screening, and its decision does not change', () => {
    const a = assessScam(friendly.signals, true);
    expect(a.highConfidence).toBe(false);
    expect(a.why).toBe('No pressure tactic was heard during screening, so the caller might be real.');
  });
});

describe('line type wording in the plain summary (26.20)', () => {
  const PHRASE: Record<LineType, string> = {
    landline: 'a landline',
    mobile: 'a mobile line',
    voip: 'an internet phone line',
    other: 'another kind of phone line',
  };

  function summaryText(lineType: LineType, issuedIn: string | undefined): string {
    const call = makeCall({ status: 'decided', decided: { action: 'block', at: NOW + 1000, source: 'rules' } }, { lineType, carrier: 'Simulated Telecom', ...(issuedIn !== undefined ? { issuedIn } : {}) });
    return allSentences(buildCallSummary(call, { sharingOn: false })).map((s) => s.text).join(' ');
  }

  it('uses the plain phrase for every line type, with and without an area', () => {
    for (const lt of ['landline', 'mobile', 'voip', 'other'] as const) {
      expect(summaryText(lt, 'Marietta, GA')).toContain('registered in Marietta, GA, on ' + PHRASE[lt] + ' with Simulated Telecom.');
      expect(summaryText(lt, undefined)).toContain('This number is ' + PHRASE[lt] + ' with Simulated Telecom.');
    }
  });

  it('never writes "a landline line" or "an other line"', () => {
    for (const lt of ['landline', 'mobile', 'voip', 'other'] as const) {
      const t = summaryText(lt, 'Marietta, GA');
      expect(t).not.toMatch(/landline line/i);
      expect(t).not.toMatch(/a VoIP line|an other line|a other line/i);
    }
  });

  it('the friendly scenario summary reads "on a landline"', () => {
    const r = runSimCall(scenarioInput('friendly-then-gift-cards'), NOW, 'sim-polish');
    const t = allSentences(r.plainSummary).map((s) => s.text).join(' ');
    expect(t).toContain('on a landline with Simulated Telecom');
    expect(t).not.toContain('landline line');
  });

  it('property: every line type and area gives a sentence that passes the grounding check and never says "calling from"', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<LineType>('landline', 'mobile', 'voip', 'other'),
        fc.option(fc.constantFrom('Marietta, GA', 'Houston, TX', 'Tampa, FL'), { nil: undefined }),
        (lt, area) => {
          const call = makeCall({ status: 'decided', decided: { action: 'block', at: NOW + 1000, source: 'rules' } }, { lineType: lt, carrier: 'Simulated Telecom', ...(area !== undefined ? { issuedIn: area } : {}) });
          const s = buildCallSummary(call, { sharingOn: false });
          expect(s.dropped).toBe(0);
          for (const sentence of allSentences(s)) {
            expect(checkSummarySentence(sentence, call, [])).toBe('ok');
            expect(sentence.text).not.toMatch(/calling from|landline line/i);
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});
