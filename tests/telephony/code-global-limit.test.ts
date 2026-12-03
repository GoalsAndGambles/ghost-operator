// Requirement 35.1 to 35.9 on the live call flow: a bot with many numbers cannot guess codes.
// Real server, real flow, signed Twilio requests (tests/helpers/voice-sim.ts). Nothing of the unit under test is mocked.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createOwnerStore } from '../../src/server/store.js';
import { addAccessCode } from '../../src/owner/lists.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { GLOBAL_CODE_PAUSE_MS } from '../../src/engine/code-guard.js';
import { START, Phone, find, spoken, startHarness, type Harness } from '../helpers/voice-sim.js';

const HOUR = 60 * 60 * 1000;
const GOOD6 = '493827';
const GOOD4 = '4821';
const CODES = [
  { name: 'Mom', value: GOOD4 },
  { name: 'Dana', value: GOOD6 },
];

const harnesses: Harness[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
async function boot(opts: Parameters<typeof startHarness>[0] = {}): Promise<Harness> {
  const h = await startHarness({ codes: CODES, ...opts });
  harnesses.push(h);
  return h;
}

let n = 0;
const number = (): string => '+1404556' + String(++n).padStart(4, '0');
const text = (xml: string): string => spoken(xml).join(' ');
const connects = (xml: string): boolean => find(xml, 'Dial').length > 0;
const said = (xml: string, what: string): boolean => text(xml).includes(what);
const DID_NOT_WORK = 'That code did not work';

// One new number dials, types a wrong code, and returns what the caller hears.
async function wrongFromNewNumber(h: Harness, code = '000000'): Promise<string> {
  const p = new Phone(h, number());
  await p.ring();
  return p.digits(code);
}
async function settle(): Promise<void> {
  await new Promise((r) => setTimeout(r, 40));
}

describe('the code prompt takes 4 or 6 digits (Requirement 35.8)', () => {
  it('ends on the pound key and never fixes the digit count', async () => {
    const h = await boot();
    const p = new Phone(h, number());
    const xml = await p.ring();
    const gather = find(xml, 'Gather')[0];
    expect(gather?.attrs['finishOnKey']).toBe('#');
    expect(gather?.attrs['numDigits']).toBeUndefined();
  });

  it('connects a caller with a 4 digit code and a caller with a 6 digit code', async () => {
    const h = await boot();
    const a = new Phone(h, number());
    await a.ring();
    expect(connects(await a.digits(GOOD4))).toBe(true);
    const b = new Phone(h, number());
    await b.ring();
    expect(connects(await b.digits(GOOD6))).toBe(true);
  });
});

describe('many numbers guessing codes (Requirement 35.1 to 35.3)', () => {
  it('10 numbers each trying one wrong code pause code entry for everyone', async () => {
    const h = await boot();
    for (let i = 0; i < 9; i += 1) expect(said(await wrongFromNewNumber(h), DID_NOT_WORK)).toBe(true);
    // Before the 10th wrong entry a correct code still connects.
    const early = new Phone(h, number());
    await early.ring();
    expect(connects(await early.digits(GOOD6))).toBe(true);
    // The 10th wrong entry is checked as usual, then the pause starts.
    expect(said(await wrongFromNewNumber(h), DID_NOT_WORK)).toBe(true);
    expect(h.store.get().codeGuard?.pausedUntil).toBeGreaterThan(h.clock.now);
  });

  it('a correct code during the pause does not skip screening and says nothing about codes', async () => {
    const h = await boot();
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    const holder = new Phone(h, number());
    await holder.ring();
    const xml = await holder.digits(GOOD6);
    expect(connects(xml)).toBe(false);
    expect(find(xml, 'Gather').length).toBe(1);
    const heard = text(xml).toLowerCase();
    expect(heard).not.toContain('code');
    expect(heard).not.toContain('did not work');
    expect(heard).not.toContain('pause');
  });

  it('a spoken code during the pause is dropped, never kept as the caller name', async () => {
    const h = await boot();
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    const holder = new Phone(h, number());
    await holder.ring();
    const xml = await holder.speech('four nine three eight two seven');
    expect(connects(xml)).toBe(false);
    expect(JSON.stringify(h.store.get())).not.toContain('four nine three');
  });

  it('a plain spoken name during the pause is screened like any caller', async () => {
    const h = await boot();
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    const caller = new Phone(h, number());
    await caller.ring();
    const xml = await caller.speech('Maria');
    expect(connects(xml)).toBe(false);
    expect(find(xml, 'Gather').length).toBe(1);
  });

  it('sends the owner exactly one alert for the pause, with no number or code in it', async () => {
    const h = await boot();
    const dialled: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const p = new Phone(h, number());
      dialled.push(p.from);
      await p.ring();
      await p.digits('000000');
    }
    await settle();
    for (let i = 0; i < 12; i += 1) await wrongFromNewNumber(h);
    await settle();
    const codeAlerts = h.alerts.sent.filter((a) => a.kind === 'codes');
    expect(codeAlerts).toHaveLength(1);
    const a = codeAlerts[0];
    expect(a?.body.toLowerCase()).toContain('paused');
    const all = JSON.stringify(a);
    for (const num of dialled) expect(all).not.toContain(num);
    expect(all).not.toContain(GOOD6);
    expect(all).not.toContain(GOOD4);
    expect(all).not.toMatch(/[\u2013\u2014]/);
  });

  it('paused entries are not counted and never extend the pause; the pause ends after the hour', async () => {
    const h = await boot();
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    const until = h.store.get().codeGuard?.pausedUntil ?? 0;
    expect(until).toBe(START + GLOBAL_CODE_PAUSE_MS);
    h.clock.now = START + 30 * 60 * 1000;
    for (let i = 0; i < 20; i += 1) await wrongFromNewNumber(h);
    expect(h.store.get().codeGuard?.pausedUntil).toBe(until);
    h.clock.now = until - 1;
    const stillPaused = new Phone(h, number());
    await stillPaused.ring();
    expect(connects(await stillPaused.digits(GOOD6))).toBe(false);
    h.clock.now = until;
    const after = new Phone(h, number());
    await after.ring();
    expect(connects(await after.digits(GOOD6))).toBe(true);
  });

  it('after the pause 9 more wrong entries do not pause again', async () => {
    const h = await boot();
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    h.clock.now = START + GLOBAL_CODE_PAUSE_MS;
    for (let i = 0; i < 9; i += 1) expect(said(await wrongFromNewNumber(h), DID_NOT_WORK)).toBe(true);
    const holder = new Phone(h, number());
    await holder.ring();
    expect(connects(await holder.digits(GOOD6))).toBe(true);
  });

  it('a lone spoken word that is not a code never counts toward the pause', async () => {
    const h = await boot();
    for (let i = 0; i < 30; i += 1) {
      const p = new Phone(h, number());
      await p.ring();
      await p.speech('Maria');
    }
    expect(h.store.get().codeGuard?.pausedUntil).toBeUndefined();
    expect(h.store.get().codeGuard?.wrongTimes ?? []).toHaveLength(0);
  });
});

describe('the pause survives a restart (Requirement 35.4)', () => {
  it('is read back from the owner file by a new server', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ghost-codeguard-'));
    dirs.push(dir);
    const file = join(dir, 'owner.json');
    const first = createOwnerStore(file);
    const seeded = CODES.reduce((s, c) => {
      const r = addAccessCode(s, c, START);
      return r.ok ? r.state : s;
    }, emptyOwnerState);
    first.set(seeded);
    const h1 = await startHarness({ store: first });
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h1);
    await h1.close();

    const second = createOwnerStore(file);
    expect(second.get().codeGuard?.pausedUntil).toBe(START + GLOBAL_CODE_PAUSE_MS);
    const h2 = await startHarness({ store: second });
    harnesses.push(h2);
    const holder = new Phone(h2, number());
    await holder.ring();
    expect(connects(await holder.digits(GOOD6))).toBe(false);
    h2.clock.now = START + GLOBAL_CODE_PAUSE_MS;
    const later = new Phone(h2, number());
    await later.ring();
    expect(connects(await later.digits(GOOD6))).toBe(true);
  });
});

describe('the per call and per number limits work as before (Requirement 35.5)', () => {
  it('3 wrong codes on one call end code entry for that call, even for the right code', async () => {
    const h = await boot();
    const p = new Phone(h, number());
    await p.ring();
    expect(said(await p.digits('111111'), DID_NOT_WORK)).toBe(true);
    expect(said(await p.digits('222222'), DID_NOT_WORK)).toBe(true);
    expect(said(await p.digits('333333'), 'I cannot take any more codes on this call.')).toBe(true);
    expect(connects(await p.digits(GOOD6))).toBe(false);
  });

  it('3 wrong-code calls from one number lock that number, even for the right code', async () => {
    const h = await boot();
    const from = number();
    for (let i = 0; i < 3; i += 1) {
      const p = new Phone(h, from);
      await p.ring();
      await p.digits('111111');
      await p.digits('222222');
      await p.digits('333333');
    }
    const p = new Phone(h, from);
    await p.ring();
    expect(connects(await p.digits(GOOD6))).toBe(false);
  });
});

describe('worst case guesses a day for a bot with unlimited numbers (Requirement 35.9)', () => {
  it('is 30 checked guesses in the first 24 hours however many numbers it has (the pauses grow, Requirement 36.5)', async () => {
    const h = await boot();
    let checked = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      h.clock.now = START + hour * HOUR;
      for (let i = 0; i < 15; i += 1) {
        if (said(await wrongFromNewNumber(h), DID_NOT_WORK)) checked += 1;
      }
    }
    expect(checked).toBe(30);
  }, 120000);
});
