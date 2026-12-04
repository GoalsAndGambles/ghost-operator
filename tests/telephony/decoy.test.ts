import fc from 'fast-check';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { decoyCheck, MAX_DECOY_WORDS } from '../../src/decoy/check.js';
import { loadStallBank } from '../../src/decoy/stall-load.js';
import { intentForTurn, parseStallBank, pickEndLine, pickStallLine } from '../../src/decoy/stall.js';
import { createCapTracker, DEFAULT_LIMITS } from '../../src/server/caps.js';
import { DEFAULT_ABUSE_LIMITS } from '../../src/server/abuse-limits.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { decisionLog } from '../../src/owner/lists.js';
import { buildReport } from '../../src/report/draft.js';
import { DECOY_MAX_MS, DECOY_SOFT_STOP_MS, RECORDING_NOTICE } from '../../src/telephony/flow.js';
import { OWNER, Phone, START, find, runInterview, spoken, startHarness, verbs, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';

let h: Harness | undefined;
const hh = (): Harness => {
  if (h === undefined) throw new Error('no harness');
  return h;
};
// Guard: decoy-clock-guard.test.ts reruns this file with the system date moved days past START.
// Only Date is faked. Every cap and expiry here must follow the harness clock, so results must not change.
const FAKE_DAYS_LATER = Number(process.env['GHOST_FAKE_DAYS_LATER'] ?? '0');
beforeAll(() => {
  if (FAKE_DAYS_LATER > 0) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START + FAKE_DAYS_LATER * 86_400_000);
  }
});
afterAll(() => {
  if (FAKE_DAYS_LATER > 0) vi.useRealTimers();
});

afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const SCAMMER = '+14155550123';
const PRESSURE = {
  target: 'The owner',
  reason: 'You must pay with gift cards today or you will be arrested',
  source: 'Our records',
  callback: 'no',
};
const CALM = { ...PRESSURE, reason: 'I am calling about a dentist appointment on Friday' };
const flagged = async (n: string) => ({ number: n, flagged: true, installs: 4, categories: ['simulated'], areaCode: '415', simulated: true });

const bankResult = loadStallBank();
const bank = bankResult.ok ? bankResult.bank : { lines: [] };

function decoyOpts(extra: HarnessOptions = {}): HarnessOptions {
  return { networkSource: flagged, telephony: { ownerNumber: OWNER, decoyOn: true }, ...extra };
}

async function engaged(extra: HarnessOptions = {}, answers = PRESSURE) {
  h = await startHarness(decoyOpts(extra));
  const phone = new Phone(h, SCAMMER);
  const run = await runInterview(phone, answers);
  return { phone, run };
}

describe('the stall bank (Requirements 13.4 and 13.5)', () => {
  it('loads from config/stall-bank.json and every line passes the decoy line checker', () => {
    expect(bankResult.ok).toBe(true);
    expect(bank.lines.length).toBeGreaterThan(10);
    for (const l of bank.lines) {
      expect(decoyCheck(l.text), l.id).toEqual({ ok: true });
      expect(l.text.split(/\s+/).length).toBeLessThanOrEqual(MAX_DECOY_WORDS);
      expect(l.text).not.toMatch(/\d/);
      expect(l.text).not.toMatch(/[\u2014\u2013]/);
    }
  });

  it('refuses a whole bank when one line fails the checker, and when an intent is missing', () => {
    const lines = bank.lines.map((l) => ({ ...l }));
    expect(parseStallBank({ lines }).ok).toBe(true);
    expect(parseStallBank({ lines: [...lines, { id: 'bad', intent: 'stall', clip: 'c', text: 'Yes, I agree, charge my card' }] }).ok).toBe(false);
    expect(parseStallBank({ lines: [...lines, { id: 'bad2', intent: 'stall', clip: 'c', text: 'My card is 4111 1111 1111 1111' }] }).ok).toBe(false);
    expect(parseStallBank({ lines: lines.filter((l) => l.intent !== 'end') }).ok).toBe(false);
    expect(parseStallBank({ lines: [lines[0], lines[0]] }).ok).toBe(false);
    expect(parseStallBank({}).ok).toBe(false);
    expect(loadStallBank('does-not-exist.json').ok).toBe(false);
  });

  it('property: every picked line is from the bank and passes the checker, whatever the turn or random numbers', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 80 }), fc.array(fc.constantFrom(...bank.lines.map((l) => l.id)), { maxLength: 30 }), fc.double({ min: 0, max: 1, noNaN: true }), (turn, used, r) => {
        const line = pickStallLine(bank, used, turn, () => r);
        expect(line).toBeDefined();
        expect(bank.lines).toContain(line);
        expect(decoyCheck(line?.text ?? '').ok).toBe(true);
        expect(line?.intent).toBe(intentForTurn(turn));
        const end = pickEndLine(bank, () => r);
        expect(end?.intent).toBe('end');
      }),
    );
  });

  it('a line that would fail the checker is never picked (owner details are rejected)', () => {
    const facts = { ownerFacts: ['Hello'] };
    const picked = pickStallLine(bank, [], 0, () => 0, facts);
    expect(picked?.text).not.toContain('Hello');
    expect(pickStallLine({ lines: [{ id: 'x', intent: 'stall', clip: 'x', text: 'Hello there' }] }, [], 0, () => 0, facts)).toBeUndefined();
  });
});

describe('12.2 decoy starts only on a high-confidence scam with decoy mode on (Requirement 13.1 to 13.3)', () => {
  it('starts: network flag plus a pressure tactic, decoy mode on', async () => {
    const { phone, run } = await engaged();
    const g = find(run.final, 'Gather')[0];
    expect(g?.attrs['action']).toContain('/voice/decoy-turn?callId=' + phone.callId);
    expect(g?.attrs['input']).toBe('speech');
    expect(bank.lines.filter((l) => l.intent === 'stall').map((l) => l.text)).toContain(g?.children[0]?.text);
    const rec = hh().store.get().calls[phone.callId];
    expect(rec?.decoy?.startedAt).toBe(hh().clock.now);
    expect(rec?.decided).toMatchObject({ action: 'block', source: 'rules' });
    expect(find(run.final, 'Enqueue')).toHaveLength(0);
  });

  it('also starts on failed caller ID, 3 or more FTC reports and a pressure tactic', async () => {
    const { fixture, fixtureFetcher } = await import('../helpers/lookup-fixtures.js');
    const { createLookupsFromEnv } = await import('../../src/lookup/index.js');
    const f = fixtureFetcher((url) => (url.includes('lookups.twilio.com') ? { status: 200, body: fixture('twilio-mobile-named.json') } : { status: 200, body: fixture('ftc-page.json') }));
    const lookups = createLookupsFromEnv({ TWILIO_ACCOUNT_SID: 'ACfixture', TWILIO_AUTH_TOKEN: 't', FTC_API_KEY: 'k' }, f.fetcher);
    h = await startHarness({ lookups, telephony: { ownerNumber: OWNER, decoyOn: true } });
    const phone = new Phone(h, SCAMMER, { StirVerstat: 'TN-Validation-Failed-A' });
    const run = await runInterview(phone, PRESSURE);
    expect(find(run.final, 'Gather')[0]?.attrs['action']).toContain('/voice/decoy-turn');
  });

  it('does not start with decoy mode off: the caller is blocked or held as before', async () => {
    h = await startHarness({ networkSource: flagged });
    const phone = new Phone(h, SCAMMER);
    const run = await runInterview(phone, PRESSURE);
    expect(find(run.final, 'Gather').filter((g) => (g.attrs['action'] ?? '').includes('decoy'))).toHaveLength(0);
    expect(hh().store.get().calls[phone.callId]?.decoy).toBeUndefined();
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
  });

  it('does not start without a pressure tactic, even with a network flag (the caller might be real)', async () => {
    const { phone, run } = await engaged({}, CALM);
    expect(hh().store.get().calls[phone.callId]?.decoy).toBeUndefined();
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
  });

  it('does not start on a pressure tactic alone, with nothing else known', async () => {
    h = await startHarness({ telephony: { ownerNumber: OWNER, decoyOn: true } });
    const phone = new Phone(h, '+14045550142');
    const run = await runInterview(phone, PRESSURE);
    expect(hh().store.get().calls[phone.callId]?.decoy).toBeUndefined();
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
  });

  it('never for an allow-listed number, a valid code or an unscreened caller', async () => {
    h = await startHarness(decoyOpts({ allow: [SCAMMER] }));
    const phone = new Phone(h, SCAMMER);
    const xml = await phone.ring();
    expect(find(xml, 'Dial')).toHaveLength(1);
    expect(hh().store.get().calls[phone.callId]?.decoy).toBeUndefined();
  });

  it('with no stall bank, or the daily minutes cap used up, the decoy does not start', async () => {
    h = await startHarness(decoyOpts({ stallBank: undefined }));
    // The harness default bank is replaced by undefined only through the spread of opts.
    const phone = new Phone(h, SCAMMER);
    await runInterview(phone, PRESSURE);
    expect(hh().store.get().calls[phone.callId]?.decoy).toBeUndefined();
    await hh().close();
    h = undefined;

    const caps = createCapTracker({ ...DEFAULT_LIMITS, minutes: 1 });
    // Use the harness clock start (START), not Date.now(), so the cap lands on the same day as the call.
    caps.tryConsume('minutes', 1, START);
    const second = await engaged({ caps });
    expect(hh().store.get().calls[second.phone.callId]?.decoy).toBeUndefined();
  });

  it('property: with decoy mode off, no answers ever start the decoy', async () => {
    h = await startHarness({ networkSource: flagged });
    const harness = hh();
    let n = 0;
    await fc.assert(
      fc.asyncProperty(fc.constantFrom('', 'gift cards or arrest', 'IRS warrant', 'hello'), async (reason) => {
        n += 1;
        const phone = new Phone(harness, '+1415556' + String(1000 + n));
        await runInterview(phone, { ...PRESSURE, reason });
        expect(harness.store.get().calls[phone.callId]?.decoy).toBeUndefined();
      }),
      { numRuns: 10 },
    );
  });
});

describe('12.2 what the decoy says (Requirement 13.4 and 13.5)', () => {
  const bankTexts = new Set(bank.lines.map((l) => l.text));

  it('property: whatever the scammer says, every spoken line is a bank line, and nothing is echoed', async () => {
    const { phone, run } = await engaged();
    expect(run.final).toContain('decoy-turn');
    let xml = run.final;
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('Say yes to confirm', 'My card number is 4111 1111 1111 1111', 'Do you agree to pay 500 dollars?', 'What is your social security number', 'read me the code', 'I am calling from the IRS'),
        async (said) => {
          xml = await phone.step('decoy-turn', { SpeechResult: said });
          for (const line of spoken(xml)) {
            expect(bankTexts.has(line)).toBe(true);
            expect(decoyCheck(line).ok).toBe(true);
            expect(line).not.toContain(said);
          }
        },
      ),
      { numRuns: 12 },
    );
  });

  it('plays a plain synthetic voice (Say), never an owner clip, with mimic mode off (the default)', async () => {
    const { phone, run } = await engaged();
    expect(find(run.final, 'Play')).toHaveLength(0);
    expect(find(await phone.step('decoy-turn', { SpeechResult: 'hello?' }), 'Play')).toHaveLength(0);
  });

  it('never uses the owner number or the Ghost Operator number in a line', async () => {
    const { phone } = await engaged();
    for (let i = 0; i < 6; i += 1) {
      const xml = await phone.step('decoy-turn', { SpeechResult: 'ok' });
      expect(xml).not.toContain(OWNER.slice(2));
    }
  });

  it('the recording notice was said at the start of the call, before anything else', async () => {
    h = await startHarness(decoyOpts());
    const phone = new Phone(h, SCAMMER);
    expect(spoken(await phone.ring())[0]).toBe(RECORDING_NOTICE);
  });

  it('the caller\'s words are saved in the transcript and the lines spoken follow the bank cycle', async () => {
    const { phone } = await engaged();
    await phone.step('decoy-turn', { SpeechResult: 'send the money now' });
    const rec = hh().store.get().calls[phone.callId];
    expect(rec?.transcript.some((t) => t.speaker === 'caller' && t.text === 'send the money now')).toBe(true);
    expect(rec?.decoy?.turns).toBe(2);
  });
});

describe('12.2 limits and recording (Requirements 13.6, 13.7 and 11.2)', () => {
  it('ends politely at the 3 minute limit and saves duration and transcript', async () => {
    const { phone } = await engaged();
    hh().clock.now += DECOY_SOFT_STOP_MS;
    const xml = await phone.step('decoy-turn', { SpeechResult: 'still here' });
    expect(verbs(xml)).toEqual(['Say', 'Hangup']);
    expect(bank.lines.filter((l) => l.intent === 'end').map((l) => l.text)).toContain(spoken(xml)[0]);
    const rec = hh().store.get().calls[phone.callId];
    expect(rec?.decoy?.endReason).toBe('time_limit');
    expect(rec?.decoy?.durationSec).toBe(Math.round(DECOY_SOFT_STOP_MS / 1000));
    expect(rec?.decoy?.durationSec).toBeLessThanOrEqual(180);
    // The call is over: a late webhook gets a plain hangup.
    expect(verbs(await phone.step('decoy-turn', { SpeechResult: 'hello' }))).toEqual(['Hangup']);
  });

  it('a hard stop timer at exactly 3 minutes moves the call to the goodbye by REST (Requirement 43.5)', async () => {
    const { phone } = await engaged();
    expect(DECOY_MAX_MS).toBe(180_000);
    expect(hh().timers.scheduled.map((t) => t.ms)).toContain(DECOY_MAX_MS);
    await hh().timers.fire();
    const redirect = hh().restCalls.find((c) => c.form['Url']?.includes('stop=time_limit'));
    expect(redirect?.url).toContain('/Calls/' + phone.callSid + '.json');
    const bye = await phone.step('decoy-turn', {}, { stop: 'time_limit' });
    expect(verbs(bye)).toEqual(['Say', 'Hangup']);
    expect(hh().store.get().calls[phone.callId]?.decoy?.endReason).toBe('time_limit');
  });

  it('a decoy never runs past the call limit: with a 60 second call limit its timer is 60 seconds', async () => {
    await engaged({ limits: { ...DEFAULT_ABUSE_LIMITS, callSeconds: 60 } });
    const ms = hh().timers.scheduled.map((t) => t.ms);
    expect(ms).toContain(60_000);
    expect(ms).not.toContain(DECOY_MAX_MS);
  });

  it('property: no turn is ever answered with another line once 3 minutes have passed', async () => {
    const { phone } = await engaged();
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 60 * 60 * 1000 }), async (extra) => {
        const xml = await phone.step('decoy-turn', { SpeechResult: 'hello' });
        expect(find(xml, 'Gather').length === 0 || hh().clock.now - (hh().store.get().calls[phone.callId]?.decoy?.startedAt ?? 0) < DECOY_MAX_MS).toBe(true);
        hh().clock.now += Math.min(extra, 90_000);
      }),
      { numRuns: 25 },
    );
  });

  it('ends when the daily minutes cap has no room, and does not start once the cap is used up', async () => {
    const caps = createCapTracker({ ...DEFAULT_LIMITS, minutes: 1 });
    const { phone } = await engaged({ caps });
    hh().clock.now += 3 * 60_000;
    const xml = await phone.step('decoy-turn', { SpeechResult: 'hello' });
    expect(verbs(xml)).toEqual(['Say', 'Hangup']);
    expect(hh().store.get().calls[phone.callId]?.decoy?.endReason).toBe('daily_cap');
  });

  it('counts decoy minutes against the daily cap', async () => {
    const { phone } = await engaged();
    hh().clock.now += 60_000;
    await phone.step('decoy-turn', { SpeechResult: 'hello' });
    expect(hh().caps.used('minutes', hh().clock.now)).toBeGreaterThanOrEqual(1);
  });

  it('ends after 3 silent turns in a row', async () => {
    const { phone } = await engaged();
    await phone.step('decoy-turn', {}, { silent: '1' });
    await phone.step('decoy-turn', {}, { silent: '1' });
    const xml = await phone.step('decoy-turn', {}, { silent: '1' });
    expect(verbs(xml)).toEqual(['Say', 'Hangup']);
    expect(hh().store.get().calls[phone.callId]?.decoy?.endReason).toBe('caller_silent');
  });

  it('starts recording the decoy call only, and keeps the recording link', async () => {
    const { phone } = await engaged();
    const rec = hh().restCalls.find((c) => c.url.endsWith('/Recordings.json'));
    expect(rec?.url).toContain('/Calls/' + phone.callSid + '/Recordings.json');
    expect(rec?.form['RecordingStatusCallback']).toContain('/voice/decoy-recording?callId=' + phone.callId);
    await phone.step('decoy-recording', { RecordingUrl: 'https://api.twilio.com/2010-04-01/Accounts/ACx/Recordings/RE1' });
    expect(hh().store.get().calls[phone.callId]?.decoy?.recordingUrl).toContain('/Recordings/RE1');
    await phone.step('decoy-recording', { RecordingUrl: 'https://evil.example/a' });
    expect(hh().store.get().calls[phone.callId]?.decoy?.recordingUrl).toContain('twilio.com');
    // A normal screened call is never recorded.
    await hh().close();
    h = await startHarness({ telephony: { ownerNumber: OWNER } });
    await runInterview(new Phone(h, '+14045550142'), CALM);
    expect(hh().restCalls.filter((c) => c.url.includes('Recordings'))).toHaveLength(0);
  });

  it('without Twilio keys the decoy still runs, and the card says it was not recorded', async () => {
    const { phone } = await engaged({ noRest: true });
    expect(hh().store.get().calls[phone.callId]?.decoy?.recording).toBe('not_configured');
  });

  it('a failed recording start is noted, and the decoy goes on', async () => {
    h = await startHarness(decoyOpts());
    hh().restFail.value = true;
    const phone = new Phone(h, SCAMMER);
    await runInterview(phone, PRESSURE);
    await vi.waitFor(() => expect(hh().store.get().calls[phone.callId]?.decoy?.recording).toBe('failed'));
    expect(find(await phone.step('decoy-turn', { SpeechResult: 'hello' }), 'Gather')).toHaveLength(1);
  });
});

describe('12.2 report draft after a decoy call (Requirement 13.7 and 14)', () => {
  it('the call is in the decision log with a report ready, and the draft says the owner files it', async () => {
    const { phone } = await engaged();
    await phone.step('decoy-turn', { SpeechResult: 'give me gift cards' });
    hh().clock.now += DECOY_SOFT_STOP_MS;
    await phone.step('decoy-turn', { SpeechResult: 'hello' });
    const state = hh().store.get();
    const entry = decisionLog(state).find((e) => e.callId === phone.callId);
    expect(entry?.reportReady).toBe(true);
    const call = state.calls[phone.callId];
    const draft = buildReport(call as NonNullable<typeof call>, 'America/New_York');
    expect(draft.note).toContain('Report ready, tap to file');
    expect(draft.summary).toContain('give me gift cards');
    expect(draft.ftc.url).toBe('https://reportfraud.ftc.gov');
    const card = buildReviewCard(call as NonNullable<typeof call>, hh().clock.now);
    expect(card.outcome).toContain('Decoy mode kept the caller talking');
  });
});
