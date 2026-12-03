// Requirement 36.1 to 36.7 on the live call flow: 3 chances in total for each number, saved in the owner file, and
// pauses that grow. Real server, real flow, signed Twilio requests. Nothing of the unit under test is mocked.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createOwnerStore } from '../../src/server/store.js';
import { addAccessCode } from '../../src/owner/lists.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { START, Phone, find, spoken, startHarness, type Harness } from '../helpers/voice-sim.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const GOOD = '493827';
const CODES = [{ name: 'Dana', value: GOOD }];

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
const number = (): string => '+1404557' + String(++n).padStart(4, '0');
const text = (xml: string): string => spoken(xml).join(' ');
const connects = (xml: string): boolean => find(xml, 'Dial').length > 0;
const DID_NOT_WORK = 'That code did not work';
async function settle(): Promise<void> {
  await new Promise((r) => setTimeout(r, 40));
}
async function wrongFromNewNumber(h: Harness): Promise<void> {
  const p = new Phone(h, number());
  await p.ring();
  await p.digits('000000');
}

describe('3 chances in total for each number (Requirement 36.1, 36.2)', () => {
  it('2 wrong on call one and 1 wrong on call two lock the number, and it is never told', async () => {
    const h = await boot();
    const from = number();
    const one = new Phone(h, from);
    await one.ring();
    expect(text(await one.digits('111111'))).toContain(DID_NOT_WORK);
    expect(text(await one.digits('222222'))).toContain(DID_NOT_WORK);
    const two = new Phone(h, from);
    await two.ring();
    await two.digits('333333');
    const three = new Phone(h, from);
    await three.ring();
    const xml = await three.digits(GOOD);
    expect(connects(xml)).toBe(false);
    expect(find(xml, 'Gather').length).toBe(1);
    const heard = text(xml).toLowerCase();
    expect(heard).not.toContain('lock');
    expect(heard).not.toContain('too many');
  });

  it('a correct code on the first try, or after one wrong try, still connects', async () => {
    const h = await boot();
    const a = new Phone(h, number());
    await a.ring();
    expect(connects(await a.digits(GOOD))).toBe(true);
    const b = new Phone(h, number());
    await b.ring();
    await b.digits('111111');
    expect(connects(await b.digits(GOOD))).toBe(true);
  });

  it('the lock survives a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ghost-pernumber-'));
    dirs.push(dir);
    const file = join(dir, 'owner.json');
    const first = createOwnerStore(file);
    const seeded = CODES.reduce((s, c) => {
      const r = addAccessCode(s, c, START);
      return r.ok ? r.state : s;
    }, emptyOwnerState);
    first.set(seeded);
    const from = number();
    const h1 = await startHarness({ store: first });
    const one = new Phone(h1, from);
    await one.ring();
    await one.digits('111111');
    await one.digits('222222');
    const two = new Phone(h1, from);
    await two.ring();
    await two.digits('333333');
    await h1.close();

    const second = createOwnerStore(file);
    const h2 = await startHarness({ store: second });
    harnesses.push(h2);
    const again = new Phone(h2, from);
    await again.ring();
    expect(connects(await again.digits(GOOD))).toBe(false);
    // Another number is not locked.
    const other = new Phone(h2, number());
    await other.ring();
    expect(connects(await other.digits(GOOD))).toBe(true);
  });

  it('is unlocked 24 hours after the third wrong entry', async () => {
    const h = await boot();
    const from = number();
    for (let i = 0; i < 3; i += 1) {
      const p = new Phone(h, from);
      await p.ring();
      await p.digits('111111');
    }
    h.clock.now = START + DAY - 1;
    const early = new Phone(h, from);
    await early.ring();
    expect(connects(await early.digits(GOOD))).toBe(false);
    h.clock.now = START + DAY + 1000;
    const later = new Phone(h, from);
    await later.ring();
    expect(connects(await later.digits(GOOD))).toBe(true);
  });

  it('keeps no code value in the saved state', async () => {
    const h = await boot();
    const p = new Phone(h, number());
    await p.ring();
    await p.digits('654321');
    expect(JSON.stringify(h.store.get().codeNumbers)).not.toContain('654321');
    expect(Object.keys(h.store.get().codeNumbers ?? {})).toHaveLength(1);
  });
});

describe('pauses that grow (Requirement 36.5, 36.6)', () => {
  const codeAlerts = (h: Harness): string[] => h.alerts.sent.filter((a) => a.kind === 'codes').map((a) => a.body);

  it('1 hour, then 4 hours, then 24 hours, then 24 hours; one alert each, saying how long', async () => {
    const h = await boot();
    const expected = [HOUR, 4 * HOUR, DAY, DAY];
    const words = ['1 hour', '4 hours', '24 hours', '24 hours'];
    for (let step = 0; step < expected.length; step += 1) {
      const startedAt = h.clock.now;
      for (let i = 0; i < 12; i += 1) await wrongFromNewNumber(h);
      await settle();
      expect(h.store.get().codeGuard?.pausedUntil).toBe(startedAt + (expected[step] ?? 0));
      const bodies = codeAlerts(h);
      expect(bodies).toHaveLength(step + 1);
      expect(bodies[step]).toContain('for ' + words[step]);
      h.clock.now = h.store.get().codeGuard?.pausedUntil ?? h.clock.now;
    }
  }, 120000);

  it('goes back to 1 hour after 7 quiet days', async () => {
    const h = await boot();
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    h.clock.now = h.store.get().codeGuard?.pausedUntil ?? h.clock.now;
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    expect(h.store.get().codeGuard?.pausedUntil).toBe(h.clock.now + 4 * HOUR);
    h.clock.now += 7 * DAY + HOUR;
    const startedAt = h.clock.now;
    for (let i = 0; i < 10; i += 1) await wrongFromNewNumber(h);
    await settle();
    expect(h.store.get().codeGuard?.pausedUntil).toBe(startedAt + HOUR);
    expect(codeAlerts(h).at(-1)).toContain('for 1 hour');
  }, 60000);

  it('worst case for a bot with unlimited numbers: 30 checked guesses in the first 24 hours, 10 a day after', async () => {
    const h = await boot();
    const perDay: number[] = [0, 0, 0, 0];
    const checked = async (): Promise<boolean> => {
      const p = new Phone(h, number());
      await p.ring();
      return text(await p.digits('000000')).includes(DID_NOT_WORK);
    };
    // The bot tries 12 numbers at the start of every hour for 4 days.
    for (let hour = 0; hour < 96; hour += 1) {
      h.clock.now = START + hour * HOUR;
      for (let i = 0; i < 12; i += 1) if (await checked()) perDay[Math.floor(hour / 24)] = (perDay[Math.floor(hour / 24)] ?? 0) + 1;
    }
    expect(perDay[0]).toBe(30);
    expect(perDay.slice(1).every((d) => d === 10)).toBe(true);
  }, 600000);
});
