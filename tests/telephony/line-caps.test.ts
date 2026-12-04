// Requirement 43.3 to 43.6: the line-wide and per-number call caps, the busy line, call length and bounded speech loops.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ABUSE_LIMITS, abuseLimitsFromEnv, createSafetyMeters, type AbuseLimits } from '../../src/server/abuse-limits.js';
import { BUSY_LINE, DECOY_MAX_MS, TIME_UP_LINE } from '../../src/telephony/flow.js';
import { Phone, START, find, ownerDecide, runInterview, spoken, startHarness, verbs, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';

let h: Harness | undefined;
const hh = (): Harness => {
  if (h === undefined) throw new Error('no harness');
  return h;
};
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const HOUR = 3_600_000;
const num = (i: number): string => '+1404555' + String(1000 + i);
const lim = (change: Partial<AbuseLimits>): AbuseLimits => ({ ...DEFAULT_ABUSE_LIMITS, ...change });
const NORMAL = { target: 'The owner', reason: 'A dentist appointment on Friday', source: 'Your front desk', callback: 'four oh four five five five zero one four two' };

async function start(change: Partial<AbuseLimits>, extra: HarnessOptions = {}): Promise<Harness> {
  h = await startHarness({ limits: lim(change), ...extra });
  return h;
}

const isBusy = (xml: string): boolean => spoken(xml).includes(BUSY_LINE);
const nothingElse = (xml: string): void => {
  expect(find(xml, 'Gather').every((g) => g.attrs['input'] === 'dtmf')).toBe(true);
  expect(find(xml, 'Enqueue')).toHaveLength(0);
  expect(find(xml, 'Record')).toHaveLength(0);
  expect(find(xml, 'Dial')).toHaveLength(0);
  expect(verbs(xml).at(-1)).toBe('Hangup');
};

describe('line-wide calls an hour (43.3)', () => {
  it('below the cap a call is screened as before; at the cap the busy line; the next hour passes again', async () => {
    await start({ lineCallsPerHour: 3 });
    for (let i = 0; i < 3; i += 1) {
      const xml = await new Phone(hh(), num(i)).ring();
      expect(isBusy(xml)).toBe(false);
      expect(find(xml, 'Gather').some((g) => g.attrs['input'] === 'dtmf speech')).toBe(true);
    }
    const phone = new Phone(hh(), num(9));
    const busy = await phone.ring();
    expect(spoken(busy)).toEqual([BUSY_LINE]);
    nothingElse(busy);
    // The counter resets when the hour ends.
    hh().clock.now = START + HOUR;
    expect(isBusy(await new Phone(hh(), num(10)).ring())).toBe(false);
  });

  it('a call over the cap starts no lookup, stores no call and sends no alert', async () => {
    let lookups = 0;
    const twilio = { has: () => false, lookup: async () => { lookups += 1; return { facts: {}, cached: false }; } };
    await start({ lineCallsPerHour: 1 }, { lookups: { twilio } });
    await new Phone(hh(), num(1)).ring();
    await vi.waitFor(() => expect(lookups).toBe(1));
    const phone = new Phone(hh(), num(2));
    await phone.ring();
    await new Promise((r) => setTimeout(r, 30));
    expect(lookups).toBe(1);
    expect(hh().store.get().calls[phone.callId]).toBeUndefined();
    expect(hh().alerts.sent).toHaveLength(0);
  });

  it('speech typed or said on a busy call is ignored, and a wrong keypad code only hangs up', async () => {
    await start({ lineCallsPerHour: 1 }, { codes: [{ name: 'Mom', value: '4821' }] });
    await new Phone(hh(), num(1)).ring();
    const phone = new Phone(hh(), num(2));
    await phone.ring();
    const spokenCode = await phone.step('code', { SpeechResult: 'four eight two one' }, { busy: '1' });
    expect(spoken(spokenCode)).toEqual([BUSY_LINE]);
    nothingElse(spokenCode);
    const wrong = await phone.step('code', { Digits: '9999' }, { busy: '1' });
    expect(spoken(wrong)).toEqual([BUSY_LINE]);
    nothingElse(wrong);
  });

  it('a valid access code still connects at the cap, and so does an allow-listed number; the block list still blocks', async () => {
    await start({ lineCallsPerHour: 1, lineCallsPerDay: 1 }, { allow: ['+14045550150'], block: ['+14045550151'], codes: [{ name: 'Mom', value: '4821' }] });
    await new Phone(hh(), num(1)).ring();
    const coded = new Phone(hh(), num(2));
    expect(isBusy(await coded.ring())).toBe(true);
    const connected = await coded.step('code', { Digits: '4821' }, { busy: '1' });
    expect(find(connected, 'Dial')).toHaveLength(1);
    expect(spoken(connected)).not.toContain(BUSY_LINE);
    expect(hh().store.get().calls[coded.callId]?.decided).toMatchObject({ action: 'connect' });
    expect(find(await new Phone(hh(), '+14045550150').ring(), 'Dial')).toHaveLength(1);
    expect(spoken(await new Phone(hh(), '+14045550151').ring())).toContain('We cannot take your call. Goodbye.');
  });
});

describe('line-wide calls a day (43.3)', () => {
  it('passes below, turns away at the cap even in a new hour, and resets the next day', async () => {
    await start({ lineCallsPerDay: 2 });
    expect(isBusy(await new Phone(hh(), num(1)).ring())).toBe(false);
    hh().clock.now += 2 * HOUR;
    expect(isBusy(await new Phone(hh(), num(2)).ring())).toBe(false);
    hh().clock.now += 2 * HOUR;
    expect(isBusy(await new Phone(hh(), num(3)).ring())).toBe(true);
    hh().clock.now = Date.parse('2026-12-01T00:00:00Z');
    expect(isBusy(await new Phone(hh(), num(4)).ring())).toBe(false);
  });
});

describe('calls from one number a day (43.4)', () => {
  it('the 21st call in a day from one number hears the busy line; another number is not affected; the line count is not used up', async () => {
    const meters = createSafetyMeters(lim({}));
    await start({}, { meters });
    for (let i = 0; i < 20; i += 1) {
      // Spread over hours so the hourly limit of 10 is not what stops the number.
      hh().clock.now = START + Math.floor(i / 5) * HOUR;
      expect(isBusy(await new Phone(hh(), num(5)).ring())).toBe(false);
    }
    hh().clock.now = START + 4 * HOUR;
    const busy = await new Phone(hh(), num(5)).ring();
    expect(isBusy(busy)).toBe(true);
    expect(meters.lineDay.used('line', hh().clock.now)).toBe(20);
    expect(isBusy(await new Phone(hh(), num(6)).ring())).toBe(false);
  });

  it('keeps the hourly limit: the 11th call in an hour goes to voicemail, not the busy line', async () => {
    await start({});
    for (let i = 0; i < 10; i += 1) await new Phone(hh(), num(7)).ring();
    const phone = new Phone(hh(), num(7));
    const xml = await phone.ring();
    expect(isBusy(xml)).toBe(false);
    const after = await phone.speech('Dana');
    expect(find(after, 'Record')).toHaveLength(1);
  });
});

describe('call length (43.5)', () => {
  it('the connected owner conversation carries the connected cap (14400), not the 300 second screening cap', async () => {
    expect(DEFAULT_ABUSE_LIMITS.connectedSeconds).toBe(14_400);
    await start({}, { allow: ['+14045550150'] });
    const dial = find(await new Phone(hh(), '+14045550150').ring(), 'Dial')[0];
    expect(dial?.attrs['timeLimit']).toBe('14400');
    const phone = new Phone(hh(), num(1));
    await phone.ring();
    // Even late in the screening time, the owner leg keeps the full connected cap.
    hh().clock.now += 250_000;
    const accept = await phone.step('owner-accept', { Digits: '1' }, { mode: 'queue' });
    expect(find(accept, 'Dial')[0]?.attrs['timeLimit']).toBe('14400');
  });

  it('the connected cap follows CAP_CONNECTED_SECONDS and is not tied to the call cap', async () => {
    await start({ connectedSeconds: 7200, callSeconds: 60 }, { allow: ['+14045550150'] });
    expect(find(await new Phone(hh(), '+14045550150').ring(), 'Dial')[0]?.attrs['timeLimit']).toBe('7200');
  });

  it('a bridged call is not ended after the screening cap, even hours in', async () => {
    await start({}, { telephony: { ownerNumber: '+14045550111' } });
    const phone = new Phone(hh(), num(7));
    await phone.ring();
    await phone.step('owner-accept', { Digits: '1' }, { mode: 'queue' });
    hh().clock.now += 3 * 3_600_000;
    expect(spoken(await phone.step('dial-done'))).not.toContain(TIME_UP_LINE);
  });

  it('the Connect call to the owner is placed with the connected TimeLimit', async () => {
    await start({}, { telephony: { ownerNumber: '+14045550111' } });
    const phone = new Phone(hh(), num(2));
    await runInterview(phone, NORMAL);
    await ownerDecide(hh(), phone.callId, 'connect');
    await vi.waitFor(() => expect(hh().restCalls).toHaveLength(1));
    expect(hh().restCalls[0]?.form['TimeLimit']).toBe('14400');
  });

  it('the voicemail recording is cut to the time left in the call, never under 10 seconds', async () => {
    await start({ callSeconds: 100 });
    const phone = new Phone(hh(), num(3));
    await phone.ring();
    hh().clock.now += 60_000;
    const early = await phone.step('code', {}, { silent: '1' });
    expect(find(early, 'Record').length === 0 || Number(find(early, 'Record')[0]?.attrs['maxLength']) <= 40).toBe(true);
    const direct = new Phone(hh(), num(4));
    await direct.ring();
    hh().clock.now += 95_000;
    // 5 seconds left: the recording asks for 10 at least. The callback is not past its limit yet.
    const xml = await direct.step('route');
    expect(Number(find(xml, 'Record')[0]?.attrs['maxLength'])).toBe(10);
  });

  it('a call past its limit is answered with a goodbye and hung up at its next callback', async () => {
    await start({ callSeconds: 60 });
    const phone = new Phone(hh(), num(5));
    await phone.ring();
    hh().clock.now += 61_000;
    const xml = await phone.speech('Dana');
    expect(spoken(xml)).toEqual([TIME_UP_LINE]);
    expect(verbs(xml)).toEqual(['Say', 'Hangup']);
    // A later webhook of the same call changes nothing.
    expect(spoken(await phone.step('answer', { SpeechResult: 'hello' }))).toEqual([TIME_UP_LINE]);
  });

  it('a caller waiting on hold past the call limit leaves the queue and is hung up', async () => {
    await start({ callSeconds: 60 });
    const phone = new Phone(hh(), num(6));
    await runInterview(phone, NORMAL);
    hh().clock.now += 61_000;
    expect(verbs(await phone.step('hold-wait'))).toEqual(['Leave']);
    expect(spoken(await phone.step('after-queue', { QueueResult: 'leave' }))).toEqual([TIME_UP_LINE]);
  });

  it('the decoy limit is 3 minutes and never longer than the call limit', () => {
    expect(DECOY_MAX_MS).toBe(180_000);
    expect(DEFAULT_ABUSE_LIMITS.callSeconds).toBe(300);
  });

  it('screening and hold still end at 300 seconds by default', async () => {
    await start({});
    const phone = new Phone(hh(), num(8));
    await phone.ring();
    hh().clock.now += 299_000;
    expect(spoken(await phone.speech('Dana'))).not.toContain(TIME_UP_LINE);
    hh().clock.now += 2_000;
    expect(spoken(await phone.speech('Dana'))).toEqual([TIME_UP_LINE]);
  });

  it('CAP_CONNECTED_SECONDS is read from the environment within 30 to 14400 and otherwise ignored', () => {
    expect(abuseLimitsFromEnv({ CAP_CONNECTED_SECONDS: '7200' }).connectedSeconds).toBe(7200);
    expect(abuseLimitsFromEnv({ CAP_CONNECTED_SECONDS: '14401' }).connectedSeconds).toBe(14_400);
    expect(abuseLimitsFromEnv({ CAP_CONNECTED_SECONDS: '10' }).connectedSeconds).toBe(14_400);
    expect(abuseLimitsFromEnv({ CAP_CALL_SECONDS: '600' }).callSeconds).toBe(600);
  });
});

describe('speech loops are bounded (43.6)', () => {
  it('a caller who never says a word reaches voicemail in a bounded number of steps', async () => {
    await start({});
    const phone = new Phone(hh(), num(8));
    let xml = await phone.ring();
    let steps = 0;
    while (find(xml, 'Record').length === 0 && steps < 40) {
      steps += 1;
      const g = find(xml, 'Gather')[0];
      const action = g?.attrs['action'] ?? '';
      const route = /\/voice\/([a-z-]+)/.exec(action)?.[1] ?? 'answer';
      xml = await phone.step(route, {}, { silent: '1' });
    }
    expect(find(xml, 'Record')).toHaveLength(1);
    // The code prompt and its one retry, at most 6 questions with one retry each, then the one voice check question and its one repeat.
    expect(steps).toBeLessThanOrEqual(2 + 6 * 2 + 2);
  });
});
