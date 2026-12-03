// Requirement 37.15: the owner text alert switch and the caller text check switch. The environment settings still have to be
// met; the switch only lets the owner turn a working text off. Real server and flow; the senders only record.
import { afterEach, describe, expect, it } from 'vitest';
import { createRecordingOwnerSmsSender, ownerSmsConfigFromEnv } from '../../src/owner/owner-sms.js';
import { callerTextConfigFromEnv, createRecordingCallerTextSender } from '../../src/owner/caller-text-check.js';
import { applySetting } from '../../src/owner/settings.js';
import { GHOST, OWNER, Phone, find, startHarness, type Harness } from '../helpers/voice-sim.js';

const ENV = {
  OWNER_SMS_ALERTS: 'true',
  OWNER_SMS_FROM: '+14045550177',
  SMS_CARRIER_VERIFICATION: 'approved',
  OWNER_PHONE_NUMBER: OWNER,
  GHOST_OPERATOR_NUMBER: GHOST,
  CALLER_TEXT_CHECK: 'true',
  CALLER_TEXT_FROM: '+14045550188',
};
const ALLOWED = '+14045550123';
const harnesses: Harness[] = [];
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.close();
});
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 60));
function turn(h: Harness, key: string, value: boolean): void {
  const r = applySetting(h.store.get(), key, value);
  if (!r.ok) throw new Error('setup failed');
  h.store.set(r.state);
}

describe('the owner text alert switch', () => {
  async function boot() {
    const sender = createRecordingOwnerSmsSender();
    const h = await startHarness({ allow: [ALLOWED], ownerSms: ownerSmsConfigFromEnv(ENV), ownerSmsSender: sender });
    harnesses.push(h);
    return { h, sender };
  }

  it('sends one text per screened call while the switch is on', async () => {
    const { h, sender } = await boot();
    await new Phone(h, ALLOWED).ring();
    await settle();
    expect(sender.sent).toHaveLength(1);
  });

  it('sends nothing while the switch is off', async () => {
    const { h, sender } = await boot();
    turn(h, 'ownerSmsAlerts', false);
    await new Phone(h, ALLOWED).ring();
    await settle();
    expect(sender.sent).toHaveLength(0);
  });
});

describe('the caller text check switch', () => {
  it('texts a caller who says a name while on, and not while off', async () => {
    const sender = createRecordingCallerTextSender();
    const h = await startHarness({ callerText: { config: callerTextConfigFromEnv(ENV), sender } });
    harnesses.push(h);
    turn(h, 'callerTextCheck', false);
    const off = new Phone(h, '+14045558801');
    await off.ring();
    const xml = await off.speech('Maria');
    expect(sender.sent).toHaveLength(0);
    expect(find(xml, 'Gather').some((g) => (g.attrs['action'] ?? '').includes('/voice/answer'))).toBe(true);
    turn(h, 'callerTextCheck', true);
    const on = new Phone(h, '+14045558802');
    await on.ring();
    await on.speech('Maria');
    expect(sender.sent).toHaveLength(1);
  });
});
