import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Action } from '../../src/engine/index.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { HOLD_LIMIT_MS, timeoutAction } from '../../src/owner/calls.js';
import { OWNER, Phone, find, ownerDecide, runInterview, startHarness, verbs, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';

let h: Harness | undefined;
const hh = (): Harness => {
  if (h === undefined) throw new Error('no harness');
  return h;
};
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14155550142';
const NORMAL = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};
const PRESSURE = { ...NORMAL, reason: 'You must pay with gift cards today or you will be arrested' };

async function held(answers: typeof NORMAL = NORMAL, opts: HarnessOptions = {}) {
  h = await startHarness(opts);
  const phone = new Phone(h, CALLER);
  await runInterview(phone, answers);
  return phone;
}

describe('5.5 the 45 second rule (Requirement 6.5)', () => {
  it('starts a 45 second timer when the caller is put on hold', async () => {
    await held();
    expect(HOLD_LIMIT_MS).toBe(45_000);
    expect(h?.timers.scheduled.map((t) => t.ms)).toEqual([45_000]);
  });

  it('with no decision, the recommendation applies: a held caller goes to voicemail, by the rules', async () => {
    const phone = await held();
    await hh().timers.fire();
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    expect(h?.restCalls[0]?.form['Url']).toContain('/voice/route?callId=' + phone.callId);
    const rec = h?.store.get().calls[phone.callId];
    expect(rec?.decided).toMatchObject({ action: 'voicemail', source: 'timeout' });
    expect(find(await phone.step('route'), 'Record')).toHaveLength(1);
    expect(buildReviewCard(rec as NonNullable<typeof rec>, hh().clock.now).outcome).toBe('No answer in 45 seconds, so the rules chose Voicemail.');
  });

  it('a pressure-tactic caller (recommended voicemail) goes to voicemail, never to the owner', async () => {
    const phone = await held(PRESSURE);
    expect(h?.store.get().calls[phone.callId]?.recommendation.action).toBe('voicemail');
    await hh().timers.fire();
    await vi.waitFor(() => expect(h?.store.get().calls[phone.callId]?.decided?.action).toBe('voicemail'));
    expect(h?.restCalls.filter((c) => c.url.endsWith('/Calls.json'))).toHaveLength(0);
  });

  it('connect becomes voicemail, and a hold recommendation becomes voicemail (timeoutAction)', () => {
    expect(timeoutAction('connect')).toBe('voicemail');
    expect(timeoutAction('hold_for_owner')).toBe('voicemail');
    expect(timeoutAction('voicemail')).toBe('voicemail');
    expect(timeoutAction('block')).toBe('block');
    expect(timeoutAction('callback')).toBe('callback');
  });

  it('property: the 45 second rule never connects, whatever was recommended', () => {
    const actions: Action[] = ['connect', 'voicemail', 'callback', 'block', 'hold_for_owner'];
    fc.assert(fc.property(fc.constantFrom(...actions), (a) => {
      expect(timeoutAction(a)).not.toBe('connect');
    }));
  });

  it('a decision by the owner cancels the timer: firing it later changes nothing', async () => {
    const phone = await held();
    await ownerDecide(hh(), phone.callId, 'block');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await hh().timers.fire();
    expect(h?.restCalls).toHaveLength(1);
    expect(h?.store.get().calls[phone.callId]?.decided).toMatchObject({ action: 'block', source: 'owner' });
  });

  it('Connect cancels the timer: the caller is not sent to voicemail while the owner\'s phone rings', async () => {
    const phone = await held();
    await ownerDecide(hh(), phone.callId, 'connect');
    await vi.waitFor(() => expect(h?.restCalls).toHaveLength(1));
    await hh().timers.fire();
    expect(h?.restCalls).toHaveLength(1);
    expect(h?.store.get().calls[phone.callId]?.decided?.action).toBe('connect');
  });

  it('a key press by the caller cancels the timer', async () => {
    const phone = await held();
    await phone.step('hold-key', { Digits: '2' });
    await hh().timers.fire();
    expect(h?.store.get().calls[phone.callId]?.decided).toMatchObject({ action: 'callback', source: 'caller' });
    expect(h?.restCalls).toHaveLength(0);
  });

  it('if the timer is lost, the clock check in the hold loop still applies the rule at 45 seconds', async () => {
    const phone = await held();
    hh().clock.now += 44_000;
    expect(find(await phone.step('hold-wait'), 'Leave')).toHaveLength(0);
    expect(h?.store.get().calls[phone.callId]?.status).toBe('on_hold');
    hh().clock.now += 1_000;
    expect(verbs(await phone.step('hold-wait'))).toEqual(['Leave']);
    expect(h?.store.get().calls[phone.callId]?.decided).toMatchObject({ action: 'voicemail', source: 'timeout' });
    expect(find(await phone.step('after-queue', { QueueResult: 'leave' }), 'Record')).toHaveLength(1);
  });

  it('works the same with HOLD_KEYPRESS=before', async () => {
    const phone = await held(NORMAL, { telephony: { ownerNumber: OWNER, holdKeypress: 'before' } });
    await hh().timers.fire();
    await vi.waitFor(() => expect(h?.store.get().calls[phone.callId]?.decided?.source).toBe('timeout'));
    expect(h?.restCalls).toHaveLength(1);
  });

  it('with no Twilio keys the timer still decides, and the hold loop moves the caller', async () => {
    const phone = await held(NORMAL, { noRest: true });
    await hh().timers.fire();
    expect(h?.store.get().calls[phone.callId]?.decided?.source).toBe('timeout');
    expect(find(await phone.step('hold-wait'), 'Leave')).toHaveLength(1);
  });

  it('the first decision wins whatever the order: owner then timer, or timer then owner', async () => {
    const first = await held();
    await ownerDecide(hh(), first.callId, 'callback');
    await hh().timers.fire();
    expect(h?.store.get().calls[first.callId]?.decided).toMatchObject({ action: 'callback', source: 'owner' });
    await hh().close();
    h = undefined;

    const second = await held();
    await hh().timers.fire();
    await vi.waitFor(() => expect(h?.store.get().calls[second.callId]?.decided?.source).toBe('timeout'));
    expect((await ownerDecide(hh(), second.callId, 'block')).status).toBe(409);
  });

  it('the hold loop offers voicemail and callback on every pass, so the options are never more than one loop away', async () => {
    const phone = await held();
    for (let i = 0; i < 4; i += 1) {
      const xml = await phone.step('hold-wait');
      const g = find(xml, 'Gather')[0];
      expect(Number(g?.attrs['timeout'])).toBeLessThanOrEqual(10);
      expect(find(xml, 'Say').map((n) => n.text).join(' ')).toContain('Press 1 to leave a voicemail');
    }
  });
});
