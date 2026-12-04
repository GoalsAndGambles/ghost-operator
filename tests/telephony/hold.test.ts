import { afterEach, describe, expect, it } from 'vitest';
import type { HoldKeypress } from '../../src/telephony/config.js';
import { HOLD_INTRO, HOLD_MENU, HOLD_OPTIONS } from '../../src/telephony/flow.js';
import { OWNER, Phone, find, runInterview, spoken, startHarness, verbs, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';
import { withoutLinks } from '../helpers/strip-links.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const CALLER = '+14045550142';
const NORMAL = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};

function harness(mode: HoldKeypress, extra: HarnessOptions = {}): Promise<Harness> {
  return startHarness({ telephony: { ownerNumber: OWNER, holdKeypress: mode }, ...extra });
}

async function toHold(from = CALLER, extra: Record<string, string> = {}) {
  if (h === undefined) throw new Error('no harness');
  const phone = new Phone(h, from, extra);
  const run = await runInterview(phone, NORMAL);
  return { phone, run };
}

describe('5.3 hold queue, HOLD_KEYPRESS=during (the default)', () => {
  it('places the caller in a queue named after the call, with a wait URL and an action URL', async () => {
    h = await harness('during');
    const { phone, run } = await toHold();
    expect(verbs(run.final)).toEqual(['Say', 'Enqueue']);
    expect(spoken(run.final)).toEqual([HOLD_INTRO]);
    const q = find(run.final, 'Enqueue')[0];
    expect(q?.text).toBe(phone.callId);
    expect(q?.attrs['waitUrl']).toContain('/voice/hold-wait?callId=' + phone.callId);
    expect(q?.attrs['action']).toContain('/voice/after-queue?callId=' + phone.callId);
    const rec = h.store.get().calls[phone.callId];
    expect(rec?.status).toBe('on_hold');
    expect(rec?.holdStartedAt).toBe(h.clock.now);
  });

  it('puts the keypad menu inside the hold loop, every loop, so options are always offered', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    for (let i = 0; i < 3; i += 1) {
      const xml = await phone.step('hold-wait');
      const g = find(xml, 'Gather')[0];
      expect(g?.attrs['numDigits']).toBe('1');
      expect(g?.attrs['action']).toContain('/voice/hold-key?callId=' + phone.callId);
      expect(g?.attrs['action']).not.toContain('menu=1');
      expect(spoken(xml).join(' ')).toContain(HOLD_OPTIONS);
      // The loop is short and repeats itself until the caller leaves the queue.
      expect(Number(g?.attrs['timeout'])).toBeLessThanOrEqual(10);
      expect(verbs(xml).at(-1)).toBe('Redirect');
      expect(find(xml, 'Redirect')[0]?.text).toContain('/voice/hold-wait?callId=' + phone.callId);
    }
  });

  it('plays the hold music when HOLD_MUSIC_URL is set', async () => {
    // The music link is a setting of the telephony config (HOLD_MUSIC_URL).
    h = await startHarness({ telephony: { ownerNumber: OWNER, holdKeypress: 'during', holdMusicUrl: 'https://cdn.example/loop.mp3' } });
    const { phone } = await toHold();
    const xml = await phone.step('hold-wait');
    expect(find(xml, 'Play')[0]?.text).toBe('https://cdn.example/loop.mp3');
  });

  it('press 1 leaves the queue and the caller reaches voicemail; the choice is the caller\'s decision', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    const key = await phone.step('hold-key', { Digits: '1' });
    expect(verbs(key)).toEqual(['Leave']);
    const out = await phone.step('after-queue', { QueueResult: 'leave' });
    expect(find(out, 'Record')).toHaveLength(1);
    expect(find(out, 'Record')[0]?.attrs['maxLength']).toBe('120');
    expect(h.store.get().calls[phone.callId]?.decided).toMatchObject({ action: 'voicemail', source: 'caller' });
  });

  it('press 2 requests a callback and is recorded on the callback list', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    expect(verbs(await phone.step('hold-key', { Digits: '2' }))).toEqual(['Leave']);
    const out = await phone.step('after-queue', { QueueResult: 'leave' });
    expect(spoken(out).join(' ')).toContain('call you back');
    const state = h.store.get();
    expect(state.calls[phone.callId]?.decided).toMatchObject({ action: 'callback', source: 'caller' });
    expect(state.callbacks).toHaveLength(1);
    expect(state.callbacks[0]?.number).toBe('+14045550142');
  });

  it('any other key keeps the caller on hold', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    const xml = await phone.step('hold-key', { Digits: '7' });
    expect(verbs(xml)).toEqual(['Redirect']);
    expect(h.store.get().calls[phone.callId]?.status).toBe('on_hold');
  });

  it('when the queue ended because the caller hung up or was bridged, nothing more is spoken or recorded', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    expect(verbs(await phone.step('after-queue', { QueueResult: 'hangup' }))).toEqual([]);
    expect(verbs(await phone.step('after-queue', { QueueResult: 'bridged' }))).toEqual(['Hangup']);
  });

  it('a queue that ends in an error or unknown state still sends the caller to voicemail, never a silent drop', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    for (const r of ['error', 'system-error', 'queue-full', 'leave', 'something-new']) {
      expect(find(await phone.step('after-queue', { QueueResult: r }), 'Record')).toHaveLength(1);
    }
  });
});

describe('5.3 hold queue, HOLD_KEYPRESS=before', () => {
  it('plays the keypad menu first, then queues the caller; the hold loop has no keypad', async () => {
    h = await harness('before');
    const { phone, run } = await toHold();
    expect(verbs(run.final)).toEqual(['Say', 'Gather', 'Enqueue']);
    const g = find(run.final, 'Gather')[0];
    expect(g?.attrs['numDigits']).toBe('1');
    expect(g?.attrs['action']).toContain('/voice/hold-key?callId=' + phone.callId + '&menu=1');
    expect(g?.children[0]?.text).toBe(HOLD_MENU);
    const wait = await phone.step('hold-wait');
    expect(find(wait, 'Gather')).toHaveLength(0);
    expect(verbs(wait).at(-1)).toBe('Redirect');
  });

  it('press 1 in the menu goes straight to voicemail (the caller is not in the queue yet)', async () => {
    h = await harness('before');
    const { phone } = await toHold();
    const out = await phone.step('hold-key', { Digits: '1' }, { menu: '1' });
    expect(find(out, 'Record')).toHaveLength(1);
    expect(find(out, 'Leave')).toHaveLength(0);
    expect(h.store.get().calls[phone.callId]?.decided).toMatchObject({ action: 'voicemail', source: 'caller' });
  });

  it('press 2 in the menu requests a callback', async () => {
    h = await harness('before');
    const { phone } = await toHold();
    const out = await phone.step('hold-key', { Digits: '2' }, { menu: '1' });
    expect(spoken(out).join(' ')).toContain('call you back');
    expect(h.store.get().callbacks).toHaveLength(1);
  });

  it('any other key in the menu queues the caller', async () => {
    h = await harness('before');
    const { phone } = await toHold();
    const out = await phone.step('hold-key', { Digits: '9' }, { menu: '1' });
    expect(find(out, 'Enqueue')).toHaveLength(1);
    expect(h.store.get().calls[phone.callId]?.status).toBe('on_hold');
  });
});

describe('5.3 both settings, with and without StirVerstat and ForwardedFrom', () => {
  const variants: readonly Record<string, string>[] = [
    {},
    { StirVerstat: 'TN-Validation-Passed-A' },
    { ForwardedFrom: OWNER },
    { StirVerstat: 'TN-Validation-Failed-A', ForwardedFrom: OWNER },
  ];
  for (const mode of ['during', 'before'] as const) {
    for (const [i, extra] of variants.entries()) {
      it(mode + ', variant ' + String(i + 1) + ': the caller is held and the owner is alerted', async () => {
        h = await harness(mode);
        const { phone, run } = await toHold(CALLER, extra);
        expect(find(run.final, 'Enqueue')).toHaveLength(1);
        expect(find(run.final, 'Gather').length).toBe(mode === 'before' ? 1 : 0);
        const rec = h.store.get().calls[phone.callId];
        expect(rec?.status).toBe('on_hold');
        expect(rec?.signals.stir).toBe(extra['StirVerstat']?.includes('Passed-A') ? 'A' : extra['StirVerstat'] === undefined ? 'not_available' : 'failed');
      });
    }
  }

  it('an invalid HOLD_KEYPRESS value behaves as "during"', async () => {
    const { holdKeypressFromEnv } = await import('../../src/telephony/config.js');
    expect(holdKeypressFromEnv('after')).toBe('during');
  });
});

describe('5.3 the owner is alerted with a link only', () => {
  it('sends one alert with a signed review link; only the email detail names the number', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.alerts.sent).toHaveLength(1);
    const alert = h.alerts.sent[0];
    expect(alert?.url).toMatch(/\/r\/[A-Za-z2-9]{8}$/);
    // Push shows this on a lock screen: no caller words, name or call id. The number is in the body (approved wording, 39.11).
    const pushText = JSON.stringify({ title: alert?.title, body: alert?.body, url: alert?.url });
    expect(withoutLinks(pushText)).not.toContain(CALLER);
    expect(withoutLinks(pushText)).not.toContain('dentist');
    expect(withoutLinks(pushText)).not.toContain(phone.callId);
    // The facts hold the number and what the stored call says, and never an access code value.
    expect(alert?.facts?.number).toBe(CALLER);
    expect(alert?.facts?.accessCode).toBe('none');
    expect(Object.keys(alert?.facts ?? {})).not.toContain('recommendation');
  });

  it('an alert that fails does not stop the hold', async () => {
    h = await harness('during');
    h.alerts.failNext(5);
    const { phone, run } = await toHold();
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
    expect(h.store.get().calls[phone.callId]?.status).toBe('on_hold');
  });
});

describe('5.3 hold wait for a call that is gone', () => {
  it('leaves the queue so the action URL can offer voicemail', async () => {
    h = await harness('during');
    const { phone } = await toHold();
    const xml = await phone.step('hold-wait', {}, { callId: 'c0000000000000000' });
    expect(verbs(xml)).toEqual(['Leave']);
  });
});
