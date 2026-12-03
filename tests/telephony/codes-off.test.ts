// Requirement 37.15: while access codes are off, a code is ignored on calls and in texts; the other switches do what they say.
// Real server, real flow, signed Twilio requests (tests/helpers/voice-sim.ts).
import { afterEach, describe, expect, it } from 'vitest';
import { applySetting } from '../../src/owner/settings.js';
import { setFamilyPhrase } from '../../src/owner/family-phrase.js';
import { ingestText } from '../../src/owner/texts.js';
import { addAccessCode } from '../../src/owner/lists.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import { NO_REPLIES } from '../../src/owner/sms-reply.js';
import { START, Phone, find, spoken, startHarness, type Harness } from '../helpers/voice-sim.js';

const GOOD = '493827';
const harnesses: Harness[] = [];
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.close();
});
async function boot(): Promise<Harness> {
  const h = await startHarness({ codes: [{ name: 'Dana', value: GOOD }] });
  harnesses.push(h);
  return h;
}
function turn(h: Harness, key: string, value: boolean): void {
  const r = applySetting(h.store.get(), key, value);
  if (!r.ok) throw new Error('setup failed');
  h.store.set(r.state);
}
let n = 0;
const number = (): string => '+1404559' + String(++n).padStart(4, '0');
const connects = (xml: string): boolean => find(xml, 'Dial').length > 0;
const text = (xml: string): string => spoken(xml).join(' ');
const hasInterviewQuestion = (xml: string): boolean => find(xml, 'Gather').some((g) => (g.attrs['action'] ?? '').includes('/voice/answer'));

describe('access codes off', () => {
  it('a correct code does not connect and the caller is screened', async () => {
    const h = await boot();
    turn(h, 'codesOn', false);
    const p = new Phone(h, number());
    await p.ring();
    const xml = await p.digits(GOOD);
    expect(connects(xml)).toBe(false);
    expect(hasInterviewQuestion(xml)).toBe(true);
  });

  it('a wrong code is never counted: no per number state, no global count, no pause', async () => {
    const h = await boot();
    turn(h, 'codesOn', false);
    for (let i = 0; i < 15; i += 1) {
      const p = new Phone(h, number());
      await p.ring();
      await p.digits('000000');
    }
    expect(h.store.get().codeNumbers ?? {}).toEqual({});
    expect(h.store.get().codeGuard?.wrongTimes ?? []).toHaveLength(0);
    expect(h.store.get().codeGuard?.pausedUntil).toBeUndefined();
  });

  it('a spoken name still starts the screening, and the prompt asks for a name only', async () => {
    const h = await boot();
    turn(h, 'codesOn', false);
    const p = new Phone(h, number());
    const first = await p.ring();
    expect(text(first)).not.toMatch(/access code/i);
    expect(text(first)).toContain('May I have your name?');
    expect(hasInterviewQuestion(await p.speech('Maria'))).toBe(true);
  });

  it('an allow listed number still connects', async () => {
    const allow = '+14045550777';
    const h = await startHarness({ allow: [allow], codes: [{ name: 'Dana', value: GOOD }] });
    harnesses.push(h);
    turn(h, 'codesOn', false);
    expect(connects(await new Phone(h, allow).ring())).toBe(true);
  });

  it('turned back on, the same code connects again', async () => {
    const h = await boot();
    turn(h, 'codesOn', false);
    turn(h, 'codesOn', true);
    const p = new Phone(h, number());
    await p.ring();
    expect(connects(await p.digits(GOOD))).toBe(true);
  });

  it('a code in a text is not trusted while codes are off, and is not counted', () => {
    const base = addAccessCode(emptyOwnerState, { name: 'Family', value: 'maple1947' }, START);
    if (!base.ok) throw new Error('setup failed');
    const off = applySetting(base.state, 'codesOn', false);
    if (!off.ok) throw new Error('setup failed');
    const r = ingestText(off.state, { id: 'SM0000000001', from: '+14155550123', body: 'code maple1947 call me', now: START }, { replyConfig: NO_REPLIES });
    expect(r.record.trusted).toBeUndefined();
    expect(r.state.textState.codeAttempts).toEqual({});
    const wrong = ingestText(off.state, { id: 'SM0000000002', from: '+14155550123', body: 'code maple0000 call me', now: START }, { replyConfig: NO_REPLIES });
    expect(wrong.state.codeGuard?.wrongTimes ?? []).toHaveLength(0);
  });
});

describe('family phrase off', () => {
  function withPhrase(h: Harness): void {
    const r = setFamilyPhrase(h.store.get() as OwnerState, { question: 'What was the name of our first dog?', answer: 'Biscuit' }, START);
    if (!r.ok) throw new Error('setup failed');
    h.store.set(r.state);
  }

  it('with the phrase on, a valid code is asked what the call is about', async () => {
    const h = await boot();
    withPhrase(h);
    const p = new Phone(h, number());
    await p.ring();
    const xml = await p.digits(GOOD);
    expect(connects(xml)).toBe(false);
    expect(text(xml)).toContain('What is the call about?');
  });

  it('with the phrase switched off, a valid code connects and the saved phrase stays', async () => {
    const h = await boot();
    withPhrase(h);
    turn(h, 'familyPhraseOn', false);
    const p = new Phone(h, number());
    await p.ring();
    expect(connects(await p.digits(GOOD))).toBe(true);
    expect(h.store.get().familyPhrase).toBeDefined();
  });
});
