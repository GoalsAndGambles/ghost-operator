import { afterEach, describe, expect, it } from 'vitest';
import { createCapTracker, DEFAULT_LIMITS } from '../../src/server/caps.js';
import { createRateLimiter } from '../../src/server/rate-limit.js';
import { CALLS_PER_HOUR } from '../../src/telephony/flow.js';
import { Phone, START, find, runInterview, spoken, startHarness, verbs, type Harness } from '../helpers/voice-sim.js';

let h: Harness | undefined;
const hh = (): Harness => {
  if (h === undefined) throw new Error('no harness');
  return h;
};
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14045550142';
const NORMAL = { target: 'The owner', reason: 'A dentist appointment on Friday', source: 'Your front desk', callback: 'four oh four five five five zero one four two' };

function usedUpMinutes() {
  const caps = createCapTracker({ ...DEFAULT_LIMITS, minutes: 1 });
  caps.tryConsume('minutes', 1, START);
  return caps;
}

describe('7 daily caps in the live call path (Requirement 11.1)', () => {
  it('with the minutes cap used up, an unknown caller says a name and goes straight to voicemail, with no hold and no alert', async () => {
    h = await startHarness({ caps: usedUpMinutes() });
    // The cap is checked against the harness clock, so use up today's minutes at that time too.
    hh().caps.tryConsume('minutes', 1, hh().clock.now);
    const phone = new Phone(h, CALLER);
    const run = await runInterview(phone, NORMAL);
    expect(run.questions).toEqual([]);
    expect(find(run.final, 'Enqueue')).toHaveLength(0);
    expect(find(run.final, 'Record')).toHaveLength(1);
    const rec = hh().store.get().calls[phone.callId];
    expect(rec?.decided).toMatchObject({ action: 'voicemail', source: 'rules' });
    expect(rec?.liveNote).toContain('minutes cap');
    await new Promise((r) => setTimeout(r, 20));
    expect(hh().alerts.sent).toHaveLength(0);
  });

  it('a spent cap never stops an allow-listed number, a valid code or the block list', async () => {
    h = await startHarness({ allow: ['+14045550150'], block: ['+14045550151'], codes: [{ name: 'Mom', value: '4821' }] });
    hh().caps.tryConsume('minutes', DEFAULT_LIMITS.minutes, hh().clock.now);
    expect(find(await new Phone(h, '+14045550150').ring(), 'Dial')).toHaveLength(1);
    const blocked = await new Phone(h, '+14045550151').ring();
    expect(spoken(blocked)[1]).toBe('We cannot take your call. Goodbye.');
    const coded = new Phone(h, CALLER);
    await coded.ring();
    expect(find(await coded.digits('4821'), 'Dial')).toHaveLength(1);
  });

  it('with the cap spent and a pressure tactic said, the decoy does not start either', async () => {
    h = await startHarness({
      telephony: { ownerNumber: '+14045550111', decoyOn: true },
      networkSource: async (n) => ({ number: n, flagged: true, installs: 4, categories: ['x'], areaCode: null, simulated: true }),
    });
    hh().caps.tryConsume('minutes', DEFAULT_LIMITS.minutes, hh().clock.now);
    const phone = new Phone(h, CALLER);
    await runInterview(phone, { ...NORMAL, reason: 'pay with gift cards or you will be arrested' });
    expect(hh().store.get().calls[phone.callId]?.decoy).toBeUndefined();
  });

  it('call minutes are counted against the daily cap as the call goes on', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    hh().clock.now += 60_000;
    await phone.speech('Dana');
    expect(hh().caps.used('minutes', hh().clock.now)).toBeCloseTo(1, 1);
    hh().clock.now += 30_000;
    await phone.step('answer', { SpeechResult: 'The owner' });
    expect(hh().caps.used('minutes', hh().clock.now)).toBeCloseTo(1.5, 1);
  });

  it('a call that crosses the cap in the middle is not cut off; the next one is sent to voicemail', async () => {
    h = await startHarness({ caps: createCapTracker({ ...DEFAULT_LIMITS, minutes: 5 }) });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    hh().clock.now += 90_000;
    const next = await phone.speech('Dana');
    expect(find(next, 'Gather')).toHaveLength(1);
    // Use the rest of the cap.
    hh().caps.tryConsume('minutes', 3.5, hh().clock.now);
    hh().clock.now += 90_000;
    const later = new Phone(h, '+14045550143');
    const run = await runInterview(later, NORMAL);
    expect(find(run.final, 'Record')).toHaveLength(1);
  });

  it('a bridged call adds its length to the minutes used', async () => {
    h = await startHarness({ allow: [CALLER] });
    const phone = new Phone(h, CALLER);
    await phone.ring();
    const before = hh().caps.used('minutes', hh().clock.now);
    await phone.step('dial-done', { DialCallStatus: 'completed', DialCallDuration: '120' });
    expect(hh().caps.used('minutes', hh().clock.now) - before).toBeCloseTo(2, 1);
  });
});

describe('7 one number calling again and again', () => {
  it('after ' + String(CALLS_PER_HOUR) + ' calls in an hour, that number goes straight to voicemail; other numbers are not affected', async () => {
    h = await startHarness();
    for (let i = 0; i < CALLS_PER_HOUR; i += 1) await new Phone(h, CALLER).ring();
    const phone = new Phone(h, CALLER);
    const run = await runInterview(phone, NORMAL);
    expect(find(run.final, 'Record')).toHaveLength(1);
    expect(hh().store.get().calls[phone.callId]?.liveNote).toContain('times in an hour');
    const other = await runInterview(new Phone(h, '+14045550188'), NORMAL);
    expect(find(other.final, 'Enqueue')).toHaveLength(1);
  });

  it('an allow-listed number is never limited', async () => {
    h = await startHarness({ allow: [CALLER] });
    for (let i = 0; i < CALLS_PER_HOUR + 3; i += 1) expect(find(await new Phone(h, CALLER).ring(), 'Dial')).toHaveLength(1);
  });

  it('uses a limiter that can be given in (so it is testable and never a global)', () => {
    const l = createRateLimiter(2, 1000);
    expect([l.take('a', 0), l.take('a', 1), l.take('a', 2), l.take('a', 1001)]).toEqual([true, true, false, true]);
  });
});

describe('7 every webhook answers with TwiML even on odd input', () => {
  it('unknown ids, empty fields and repeated posts never throw', async () => {
    h = await startHarness();
    const phone = new Phone(h, CALLER);
    await phone.ring();
    for (const route of ['code', 'answer', 'hold-wait', 'hold-key', 'after-queue', 'route', 'callback-confirm', 'dial-done', 'decoy-turn']) {
      const xml = await phone.step(route, {}, { callId: 'not-a-call-id' });
      expect(xml.startsWith('<?xml')).toBe(true);
      expect(verbs(xml).length).toBeGreaterThanOrEqual(0);
    }
  });
});
