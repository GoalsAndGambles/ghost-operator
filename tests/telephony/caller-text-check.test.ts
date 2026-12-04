// Requirement 36.8 to 36.12 on the live call flow. Real server, real flow, signed Twilio requests. The only stand in is the
// text sender, which is outside I/O: it records what it was asked to send (as the owner text alert tests do).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callerTextConfigFromEnv, createRecordingCallerTextSender, type RecordingCallerTextSender } from '../../src/owner/caller-text-check.js';
import { setConfirmedRingThrough } from '../../src/owner/settings.js';
import { START, Phone, find, spoken, startHarness, type Harness } from '../helpers/voice-sim.js';
import { DEFAULT_ABUSE_LIMITS } from '../../src/server/abuse-limits.js';

const HOUR = 60 * 60 * 1000;
const ENV = {
  CALLER_TEXT_CHECK: 'true',
  CALLER_TEXT_FROM: '+14045550188',
  SMS_CARRIER_VERIFICATION: 'approved',
  GHOST_OPERATOR_NUMBER: '+14045550199',
  OWNER_PHONE_NUMBER: '+14045550111',
};
const GOOD = '493827';

const harnesses: Harness[] = [];
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.close();
  vi.restoreAllMocks();
});

let n = 0;
const number = (): string => '+1404558' + String(++n).padStart(4, '0');
const text = (xml: string): string => spoken(xml).join(' ');
const connects = (xml: string): boolean => find(xml, 'Dial').length > 0;
const hasInterviewQuestion = (xml: string): boolean => find(xml, 'Gather').some((g) => (g.attrs['action'] ?? '').includes('/voice/answer'));
const asksTextCode = (xml: string): boolean => find(xml, 'Gather').some((g) => (g.attrs['action'] ?? '').includes('/voice/textcode'));
const codeFrom = (body: string): string => /\b(\d{6})\b/.exec(body)?.[1] ?? '';

async function boot(env: Record<string, string | undefined> = ENV, withSender = true): Promise<{ h: Harness; sender: RecordingCallerTextSender }> {
  const sender = createRecordingCallerTextSender();
  const h = await startHarness({
    codes: [{ name: 'Dana', value: GOOD }],
    // The texted code lasts 10 minutes, longer than the 5 minute screening limit (Requirement 43.5, still in force), so a long limit is used to test its expiry.
    limits: { ...DEFAULT_ABUSE_LIMITS, callSeconds: 3600 },
    callerText: { config: callerTextConfigFromEnv(env), ...(withSender ? { sender } : {}) },
  });
  harnesses.push(h);
  return { h, sender };
}
async function settle(): Promise<void> {
  await new Promise((r) => setTimeout(r, 30));
}

describe('off unless everything is set (Requirement 36.8)', () => {
  it.each([
    ['CALLER_TEXT_CHECK missing', { ...ENV, CALLER_TEXT_CHECK: undefined }, true],
    ['CALLER_TEXT_FROM missing', { ...ENV, CALLER_TEXT_FROM: undefined }, true],
    ['SMS_CARRIER_VERIFICATION not approved', { ...ENV, SMS_CARRIER_VERIFICATION: 'pending' }, true],
    ['sender is the Ghost Operator number', { ...ENV, CALLER_TEXT_FROM: '+14045550199' }, true],
    ['no sender is built', ENV, false],
  ])('%s: nothing is sent and the call goes on to the screening questions', async (_n, env, withSender) => {
    const { h, sender } = await boot(env, withSender);
    const p = new Phone(h, number());
    await p.ring();
    const xml = await p.speech('Maria from the clinic');
    expect(sender.sent).toHaveLength(0);
    expect(asksTextCode(xml)).toBe(false);
    expect(hasInterviewQuestion(xml)).toBe(true);
  });

  it('with no callerText option at all, nothing is sent', async () => {
    const h = await startHarness({ codes: [{ name: 'Dana', value: GOOD }] });
    harnesses.push(h);
    const p = new Phone(h, number());
    await p.ring();
    expect(hasInterviewQuestion(await p.speech('Maria'))).toBe(true);
  });

  it('a caller with a code, a silent caller and a caller who types a wrong code are not texted', async () => {
    const { h, sender } = await boot();
    const a = new Phone(h, number());
    await a.ring();
    expect(connects(await a.digits(GOOD))).toBe(true);
    const b = new Phone(h, number());
    await b.ring();
    await b.step('code', {}, { silent: '1' });
    const c = new Phone(h, number());
    await c.ring();
    await c.digits('000000');
    expect(sender.sent).toHaveLength(0);
  });
});

describe('a caller who says a name is texted a code (Requirement 36.8, 36.9)', () => {
  it('sends one text to the number the call came from, with no link, and asks for the code', async () => {
    const { h, sender } = await boot();
    const from = number();
    const p = new Phone(h, from);
    await p.ring();
    const xml = await p.speech('Maria from the clinic');
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]?.to).toBe(from);
    expect(sender.sent[0]?.from).toBe('+14045550188');
    const body = sender.sent[0]?.body ?? '';
    expect(body).toMatch(/\b\d{6}\b/);
    expect(body).not.toMatch(/https?:|www\.|\.com|\/\//i);
    expect(asksTextCode(xml)).toBe(true);
    expect(text(xml)).not.toContain(codeFrom(body));
    expect(xml).not.toContain(codeFrom(body));
  });

  it('the right code confirms the number, does not connect, and the screening goes on with the name', async () => {
    const { h, sender } = await boot();
    const from = number();
    const p = new Phone(h, from);
    await p.ring();
    await p.speech('Maria from the clinic');
    const xml = await p.step('textcode', { Digits: codeFrom(sender.sent[0]?.body ?? '') });
    expect(connects(xml)).toBe(false);
    expect(hasInterviewQuestion(xml)).toBe(true);
    expect(h.store.get().callerCheck?.registered.map((r) => r.number)).toEqual([from]);
    expect(h.store.get().codeGuard?.wrongTimes ?? []).toHaveLength(0);
  });

  it('silence or pound skips the check and the screening goes on', async () => {
    const { h, sender } = await boot();
    const p = new Phone(h, number());
    await p.ring();
    await p.speech('Maria');
    const xml = await p.step('textcode', {});
    expect(hasInterviewQuestion(xml)).toBe(true);
    expect(h.store.get().callerCheck?.registered ?? []).toHaveLength(0);
    expect(sender.sent).toHaveLength(1);
  });

  it('a wrong text code counts as a wrong code entry for the call, the number and everyone', async () => {
    const { h, sender } = await boot();
    const from = number();
    const p = new Phone(h, from);
    await p.ring();
    await p.speech('Maria');
    const right = codeFrom(sender.sent[0]?.body ?? '');
    const wrong = right === '000000' ? '111111' : '000000';
    const xml = await p.step('textcode', { Digits: wrong });
    expect(text(xml)).toContain('That code did not work');
    expect(asksTextCode(xml)).toBe(true);
    expect(h.store.get().codeNumbers?.[from]?.wrongTimes).toHaveLength(1);
    expect(h.store.get().codeGuard?.wrongTimes).toHaveLength(1);
    expect(h.store.get().callerCheck?.registered ?? []).toHaveLength(0);
    // 1 text per call: a wrong try never sends another.
    expect(sender.sent).toHaveLength(1);
  });

  it('3 wrong text codes lock the number, so the right text code no longer works', async () => {
    const { h, sender } = await boot();
    const from = number();
    const p = new Phone(h, from);
    await p.ring();
    await p.speech('Maria');
    const right = codeFrom(sender.sent[0]?.body ?? '');
    const wrong = right === '000000' ? '111111' : '000000';
    await p.step('textcode', { Digits: wrong });
    await p.step('textcode', { Digits: wrong });
    const third = await p.step('textcode', { Digits: wrong });
    expect(hasInterviewQuestion(third)).toBe(true);
    const after = await p.step('textcode', { Digits: right });
    expect(h.store.get().callerCheck?.registered ?? []).toHaveLength(0);
    expect(connects(after)).toBe(false);
    // The number is locked for later calls too: no text is sent.
    const again = new Phone(h, from);
    await again.ring();
    expect(asksTextCode(await again.speech('Maria'))).toBe(false);
    expect(sender.sent).toHaveLength(1);
  });

  it('a code typed after 10 minutes fails', async () => {
    const { h, sender } = await boot();
    const p = new Phone(h, number());
    await p.ring();
    await p.speech('Maria');
    h.clock.now = START + 10 * 60 * 1000;
    const xml = await p.step('textcode', { Digits: codeFrom(sender.sent[0]?.body ?? '') });
    expect(text(xml)).toContain('That code did not work');
    expect(h.store.get().callerCheck?.registered ?? []).toHaveLength(0);
  });

  it('the code value is never stored or logged', async () => {
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
    }
    const { h, sender } = await boot();
    const p = new Phone(h, number());
    await p.ring();
    const first = await p.speech('Maria');
    const value = codeFrom(sender.sent[0]?.body ?? '');
    const ok = await p.step('textcode', { Digits: value });
    await settle();
    const everything = JSON.stringify(h.store.get()) + first + ok + logs.join('\n');
    expect(everything).not.toContain(value);
    expect(logs.join('\n')).not.toContain(value);
  });

  it('3 texts per number per day, and a fourth call is not texted', async () => {
    const { h, sender } = await boot();
    const from = number();
    for (let i = 0; i < 3; i += 1) {
      const p = new Phone(h, from);
      await p.ring();
      expect(asksTextCode(await p.speech('Maria'))).toBe(true);
    }
    const fourth = new Phone(h, from);
    await fourth.ring();
    const xml = await fourth.speech('Maria');
    expect(asksTextCode(xml)).toBe(false);
    expect(hasInterviewQuestion(xml)).toBe(true);
    expect(sender.sent).toHaveLength(3);
  });

  it('50 texts a day for the owner', async () => {
    const { h, sender } = await boot();
    h.store.set({ ...h.store.get(), callerCheck: { day: '2026-11-30', ownerCount: 50, perNumber: {}, registered: [] } });
    const p = new Phone(h, number());
    await p.ring();
    expect(asksTextCode(await p.speech('Maria'))).toBe(false);
    expect(sender.sent).toHaveLength(0);
  });

  it('a failed send gives the count back and the call goes on', async () => {
    const { h } = await boot();
    const failing = { sent: [] as never[], send: async () => ({ ok: false }) };
    harnesses.pop();
    await h.close();
    const h2 = await startHarness({ codes: [{ name: 'Dana', value: GOOD }], callerText: { config: callerTextConfigFromEnv(ENV), sender: failing } });
    harnesses.push(h2);
    const p = new Phone(h2, number());
    await p.ring();
    const xml = await p.speech('Maria');
    expect(asksTextCode(xml)).toBe(false);
    expect(hasInterviewQuestion(xml)).toBe(true);
    expect(h2.store.get().callerCheck?.ownerCount ?? 0).toBe(0);
  });

  it('no text while code entry is paused for everyone', async () => {
    const { h, sender } = await boot();
    h.store.set({ ...h.store.get(), codeGuard: { wrongTimes: [], pausedUntil: START + HOUR } });
    const p = new Phone(h, number());
    await p.ring();
    expect(hasInterviewQuestion(await p.speech('Maria'))).toBe(true);
    expect(sender.sent).toHaveLength(0);
  });
});

describe('a confirmed number on a later call (Requirement 36.11, 36.12)', () => {
  async function confirmed(): Promise<{ h: Harness; from: string }> {
    const { h, sender } = await boot();
    const from = number();
    const p = new Phone(h, from);
    await p.ring();
    await p.speech('Maria');
    await p.step('textcode', { Digits: codeFrom(sender.sent[0]?.body ?? '') });
    return { h, from };
  }

  it('is not texted again, still screened, and not rung through by default', async () => {
    const { h, from } = await confirmed();
    const p = new Phone(h, from);
    const first = await p.ring();
    expect(connects(first)).toBe(false);
    const xml = await p.speech('Maria');
    expect(asksTextCode(xml)).toBe(false);
    expect(hasInterviewQuestion(xml)).toBe(true);
  });

  it('rings through when the owner chose it', async () => {
    const { h, from } = await confirmed();
    h.store.set(setConfirmedRingThrough(h.store.get(), true));
    const p = new Phone(h, from);
    expect(connects(await p.ring())).toBe(true);
  });

  it('still screens a confirmed number whose caller ID failed verification', async () => {
    const { h, from } = await confirmed();
    h.store.set(setConfirmedRingThrough(h.store.get(), true));
    const p = new Phone(h, from);
    expect(connects(await p.ring({ StirVerstat: 'TN-Validation-Failed-A' }))).toBe(false);
  });

  it('still blocks a confirmed number on the block list', async () => {
    const { h, from } = await confirmed();
    h.store.set(setConfirmedRingThrough(h.store.get(), true));
    const { addToList } = await import('../../src/owner/lists.js');
    const added = addToList(h.store.get(), 'block', from);
    if (added.ok) h.store.set(added.state);
    const p = new Phone(h, from);
    const xml = await p.ring();
    expect(connects(xml)).toBe(false);
    expect(text(xml)).toContain('cannot take your call');
  });
});
