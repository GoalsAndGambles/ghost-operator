// Requirements 35.12 and 35.17 on the live call flow: a one-time code spends on first use, and the owner text rides on a screened call.
import { afterEach, describe, expect, it } from 'vitest';
import { createOwnerStore } from '../../src/server/store.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { makeOneTimeCode } from '../../src/owner/lists.js';
import { createRecordingOwnerSmsSender, ownerSmsConfigFromEnv } from '../../src/owner/owner-sms.js';
import { GHOST, OWNER, START, Phone, find, spoken, startHarness, type Harness } from '../helpers/voice-sim.js';

const HOUR = 60 * 60 * 1000;
const VALUE = '246810';
let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

let n = 0;
const number = (): string => '+1404557' + String(++n).padStart(4, '0');
const connects = (xml: string): boolean => find(xml, 'Dial').length > 0;

function seeded(expiresIn = '24h') {
  const store = createOwnerStore();
  const made = makeOneTimeCode(emptyOwnerState, { name: 'Plumber', expiresIn }, START, () => Number(VALUE));
  if (!made.ok) throw new Error('setup');
  store.set(made.state);
  return store;
}

describe('a one-time code on the phone', () => {
  it('connects the first caller, marks the code spent, and a second caller is told it did not work', async () => {
    const store = seeded();
    h = await startHarness({ store });
    const first = new Phone(h, number());
    await first.ring();
    expect(connects(await first.digits(VALUE))).toBe(true);
    expect(store.get().codes[0]?.usedAt).toBe(START);
    expect(store.get().calls[first.callId]?.telephony?.codeResult).toBe('valid');
    const second = new Phone(h, number());
    await second.ring();
    const again = await second.digits(VALUE);
    expect(connects(again)).toBe(false);
    expect(spoken(again).join(' ')).toContain('That code did not work');
    // The second use is a wrong code and counts toward the pause on code guessing.
    expect(store.get().codeGuard?.wrongTimes).toHaveLength(1);
    expect(JSON.stringify(store.get())).not.toContain(VALUE);
  });

  it('two calls at the same moment cannot both use it', async () => {
    const store = seeded();
    h = await startHarness({ store });
    const a = new Phone(h, number());
    const b = new Phone(h, number());
    await Promise.all([a.ring(), b.ring()]);
    const [ra, rb] = await Promise.all([a.digits(VALUE), b.digits(VALUE)]);
    expect([connects(ra), connects(rb)].filter(Boolean)).toHaveLength(1);
  });

  it('an expired code fails', async () => {
    const store = seeded('1h');
    h = await startHarness({ store });
    h.clock.now = START + HOUR;
    const p = new Phone(h, number());
    await p.ring();
    expect(connects(await p.digits(VALUE))).toBe(false);
  });
});

describe('the owner text on a screened call (Requirements 35.17 to 35.19)', () => {
  const ENV = { OWNER_SMS_ALERTS: 'true', OWNER_SMS_FROM: '+14045550177', SMS_CARRIER_VERIFICATION: 'approved', OWNER_PHONE_NUMBER: OWNER, GHOST_OPERATOR_NUMBER: GHOST };

  it('sends one text to the owner with the summary and no code value when every setting is on', async () => {
    const sender = createRecordingOwnerSmsSender();
    h = await startHarness({ codes: [{ name: 'Mom', value: '493827' }], ownerSms: ownerSmsConfigFromEnv(ENV), ownerSmsSender: sender });
    const p = new Phone(h, number(), { FromCity: 'FORNEY', FromState: 'TX' });
    await p.ring();
    await p.digits('493827');
    await new Promise((r) => setTimeout(r, 60));
    expect(sender.sent).toHaveLength(1);
    const text = sender.sent[0];
    expect(text?.to).toBe(OWNER);
    expect(text?.from).toBe('+14045550177');
    expect(text?.body).toContain('FORNEY, TX');
    expect(text?.body).toContain('Valid code: Mom');
    expect(text?.body).not.toContain('493827');
  });

  it('sends nothing when the owner text setting is off, even with a sender', async () => {
    const sender = createRecordingOwnerSmsSender();
    h = await startHarness({ codes: [{ name: 'Mom', value: '493827' }], ownerSms: ownerSmsConfigFromEnv({ ...ENV, OWNER_SMS_ALERTS: 'false' }), ownerSmsSender: sender });
    const p = new Phone(h, number());
    await p.ring();
    await p.digits('493827');
    await new Promise((r) => setTimeout(r, 60));
    expect(sender.sent).toHaveLength(0);
  });
});
