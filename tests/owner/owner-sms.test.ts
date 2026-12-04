// Requirements 35.17 to 35.19: the owner text alert, built and off. Real modules; the sender only records, like the reply sender.
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import type { CallRecord } from '../../src/owner/calls.js';
import { verifyLinkToken } from '../../src/owner/link-check.js';
import {
  MAX_OWNER_TEXTS_PER_DAY,
  createRecordingOwnerSmsSender,
  decideOwnerSms,
  dispatchOwnerSms,
  notifyOwnerBySms,
  ownerSmsConfigFromEnv,
  type OwnerSmsConfig,
} from '../../src/owner/owner-sms.js';
import { createOwnerStore } from '../../src/server/store.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';
import { withoutLinks } from '../helpers/strip-links.js';

const SECRET = 'link-secret-for-tests-0123456789';
const BASE = 'https://ghost.example.test';
const OWNER = '+14045550111';
const GHOST = '+14045550199';
const FROM = '+14045550177';
const ENV = {
  OWNER_SMS_ALERTS: 'true',
  OWNER_SMS_FROM: FROM,
  SMS_CARRIER_VERIFICATION: 'approved',
  OWNER_PHONE_NUMBER: OWNER,
  GHOST_OPERATOR_NUMBER: GHOST,
};
const ON: OwnerSmsConfig = ownerSmsConfigFromEnv(ENV);
const link = { secret: SECRET, baseUrl: BASE };

function call(id = 'c0000000000000001', over: Partial<CallRecord> = {}): CallRecord {
  // A call that was already decided: the long summary text applies. A held call has its own short text (Requirement 39.12), tested below.
  const base = makeCall({ id, status: 'decided', decided: { action: 'voicemail', at: NOW, source: 'rules' }, ...over }, { stir: 'not_available', accessCode: { valid: true, name: 'Mom' } });
  return { ...base, telephony: { to: GHOST, callSid: 'CA1', forwardedFrom: OWNER, fromCity: 'FORNEY', fromState: 'TX', codeResult: 'valid' } };
}

describe('config from the environment', () => {
  it('is off with an empty environment, and on only with every setting', () => {
    const off = ownerSmsConfigFromEnv({});
    expect(off.enabled).toBe(false);
    expect(decideOwnerSms(off, call(), emptyOwnerState, NOW, link)).toEqual({ send: false, reason: 'disabled' });
    expect(decideOwnerSms(ON, call(), emptyOwnerState, NOW, link).send).toBe(true);
  });

  it('OWNER_SMS_ALERTS counts only when it is exactly "true"', () => {
    for (const v of ['TRUE', 'yes', '1', 'on', '', ' tru']) expect(ownerSmsConfigFromEnv({ ...ENV, OWNER_SMS_ALERTS: v }).enabled).toBe(false);
    expect(ownerSmsConfigFromEnv({ ...ENV, OWNER_SMS_ALERTS: ' true ' }).enabled).toBe(true);
  });
});

describe('with any setting missing nothing is sent (Requirement 35.17)', () => {
  const reasons: [string, Record<string, string | undefined>][] = [
    ['OWNER_SMS_ALERTS', { OWNER_SMS_ALERTS: undefined }],
    ['OWNER_SMS_FROM', { OWNER_SMS_FROM: undefined }],
    ['SMS_CARRIER_VERIFICATION', { SMS_CARRIER_VERIFICATION: 'pending' }],
    ['OWNER_PHONE_NUMBER', { OWNER_PHONE_NUMBER: undefined }],
  ];
  for (const [name, change] of reasons) {
    it('sends nothing without ' + name, async () => {
      const config = ownerSmsConfigFromEnv({ ...ENV, ...change });
      const sender = createRecordingOwnerSmsSender();
      const d = decideOwnerSms(config, call(), emptyOwnerState, NOW, link);
      expect(d.send).toBe(false);
      expect(await dispatchOwnerSms(sender, d)).toBe('not_sent');
      expect(sender.sent).toHaveLength(0);
    });
  }

  it('sends nothing when no sender exists, even with every setting on', async () => {
    const d = decideOwnerSms(ON, call(), emptyOwnerState, NOW, link);
    expect(await dispatchOwnerSms(undefined, d)).toBe('no_sender');
  });

  it('property: any subset of the four settings short of all of them sends nothing', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }), (flags) => {
        fc.pre(!flags.every(Boolean));
        const env: Record<string, string | undefined> = {
          OWNER_SMS_ALERTS: flags[0] ? 'true' : undefined,
          OWNER_SMS_FROM: flags[1] ? FROM : undefined,
          SMS_CARRIER_VERIFICATION: flags[2] ? 'approved' : undefined,
          OWNER_PHONE_NUMBER: flags[3] ? OWNER : undefined,
          GHOST_OPERATOR_NUMBER: GHOST,
        };
        return !decideOwnerSms(ownerSmsConfigFromEnv(env), call(), emptyOwnerState, NOW, link).send;
      }),
    );
  });

  it('never sends from a number used for anything else', () => {
    for (const shared of [GHOST, OWNER]) {
      const config = ownerSmsConfigFromEnv({ ...ENV, OWNER_SMS_FROM: shared });
      expect(decideOwnerSms(config, call(), emptyOwnerState, NOW, link)).toEqual({ send: false, reason: 'sender_shared' });
    }
    expect(decideOwnerSms(ownerSmsConfigFromEnv({ ...ENV, OWNER_SMS_FROM: 'not a number' }), call(), emptyOwnerState, NOW, link)).toEqual({ send: false, reason: 'bad_sender' });
  });

  it('does not text for a simulated call', () => {
    expect(decideOwnerSms(ON, { ...call(), simulated: true }, emptyOwnerState, NOW, link)).toEqual({ send: false, reason: 'simulated' });
  });
});

describe('what is sent, and to whom (Requirement 35.18)', () => {
  it('goes only to the owner saved number, from the separate number', async () => {
    const sender = createRecordingOwnerSmsSender();
    const d = decideOwnerSms(ON, call(), emptyOwnerState, NOW, link);
    expect(d.send && d.to).toBe(OWNER);
    expect(d.send && d.from).toBe(FROM);
    expect(await dispatchOwnerSms(sender, d)).toBe('sent');
    expect(sender.sent).toEqual([{ from: FROM, to: OWNER, body: d.send ? d.body : '' }]);
  });

  it('is short, carries the summary, and has no dash', () => {
    const d = decideOwnerSms(ON, call(), emptyOwnerState, NOW, link);
    if (!d.send) throw new Error('should send');
    expect(d.body.length).toBeLessThanOrEqual(320);
    expect(d.body).toContain('+14045550100');
    expect(d.body).toContain('FORNEY');
    expect(d.body.toLowerCase()).toContain('not checked');
    expect(d.body).not.toMatch(/[\u2013\u2014]/);
    expect(withoutLinks(d.body).toLowerCase()).not.toContain('calling from');
  });

  it('never includes the access code value, whatever the call holds (property)', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{6}$/), (value) => {
        const c = call();
        // The value is not on the record at all; the caller said it as their name, which the flow strips. Even a record that kept it
        // in the said name must not let it out through the text.
        const leaked: CallRecord = { ...c, telephony: { ...c.telephony!, saidName: 'my code is ' + value } };
        const d = decideOwnerSms(ON, leaked, emptyOwnerState, NOW, link);
        return d.send && !d.body.includes(value);
      }),
    );
  });

  it('has exactly one link, the owner desk through the link guard, and the guard token opens the desk', () => {
    const d = decideOwnerSms(ON, call(), emptyOwnerState, NOW, link);
    if (!d.send) throw new Error('should send');
    const urls = d.body.match(/https?:\/\/\S+/g) ?? [];
    expect(urls).toHaveLength(1);
    const url = new URL(urls[0] ?? '');
    expect(url.origin + url.pathname).toBe(BASE + '/check.html');
    const verified = verifyLinkToken(url.searchParams.get('t') ?? '', SECRET, NOW);
    expect(verified.ok && verified.url).toBe(BASE + '/owner.html');
    expect(d.body).not.toContain('#review=');
  });
});

describe('the held caller text (Requirement 39.12, docs/ALERT-COPY.md section 4)', () => {
  const held = (risk: 'low' | 'medium' | 'high', from = '+14045550142'): CallRecord => {
    const c = makeCall({ id: 'c0000000000000009', status: 'on_hold' }, { from, stir: 'A' });
    return { ...c, recommendation: { ...c.recommendation, risk } };
  };
  const linker = { shorten: (): string => 'Abcd2345' };

  it('is the approved wording with the number, the verdict and the short link', () => {
    const d = decideOwnerSms(ON, held('medium'), emptyOwnerState, NOW, { ...link, shortLinks: linker });
    if (!d.send) throw new Error('should send');
    expect(d.body).toBe('Ghost Operator: (404) 555-0142 is on hold. Not sure, Medium risk. Decide: https://ghost.example.test/r/Abcd2345 Voicemail in 45s.');
  });

  it('is at most 160 characters with the longest verdict words, a long number and a 40 character base address', () => {
    const longBase = 'https://ghost-operator.example.test/ab';
    expect(longBase.length).toBeLessThanOrEqual(40);
    for (const number of ['+14045550142', '+4915123456789012', '+1 (404) 555-0142 ext 12345']) {
      for (const risk of ['low', 'medium', 'high'] as const) {
        const d = decideOwnerSms(ON, held(risk, number), emptyOwnerState, NOW, { secret: SECRET, baseUrl: longBase, shortLinks: linker });
        if (!d.send) throw new Error('should send');
        expect(d.body.length, d.body).toBeLessThanOrEqual(160);
        expect(d.body).toContain(longBase + '/r/Abcd2345');
        expect(d.body).not.toMatch(/[\u2013\u2014]|calling from/i);
      }
    }
  });

  it('drops only the voicemail tail, never the link, when the text would be too long', () => {
    const d = decideOwnerSms(ON, held('high', '+1 (404) 555-0142 ext ' + '1'.repeat(18)), emptyOwnerState, NOW, { secret: SECRET, baseUrl: 'https://ghost-operator.example.test/ab', shortLinks: linker });
    if (!d.send) throw new Error('should send');
    expect(d.body.length).toBeLessThanOrEqual(160);
    expect(d.body.endsWith('r/Abcd2345')).toBe(true);
  });

  it('carries no code and no caller words', () => {
    const c = makeCall({ id: 'c0000000000000008', status: 'on_hold' }, { from: '+14045550142', accessCode: { valid: true, name: 'Mom' }, stated: { text: 'my code is maple1947', pressure: [] } });
    const d = decideOwnerSms(ON, c, emptyOwnerState, NOW, { ...link, shortLinks: linker });
    if (!d.send) throw new Error('should send');
    expect(withoutLinks(d.body)).not.toMatch(/maple1947|Mom|code/i);
  });
});

describe('rate limits (Requirement 35.19)', () => {
  it('sends at most one text for a call', async () => {
    const store = createOwnerStore();
    const sender = createRecordingOwnerSmsSender();
    const deps = { config: ON, sender, store, linkSecret: SECRET, baseUrl: BASE, now: () => NOW };
    expect(await notifyOwnerBySms(deps, call('c0000000000000001'))).toBe('sent');
    expect(await notifyOwnerBySms(deps, call('c0000000000000001'))).toBe('not_sent');
    expect(sender.sent).toHaveLength(1);
  });

  it('sends at most 30 a day, and starts again the next day', async () => {
    const store = createOwnerStore();
    const sender = createRecordingOwnerSmsSender();
    let now = NOW;
    const deps = { config: ON, sender, store, linkSecret: SECRET, baseUrl: BASE, now: () => now };
    expect(MAX_OWNER_TEXTS_PER_DAY).toBe(30);
    for (let i = 0; i < 40; i += 1) await notifyOwnerBySms(deps, call('c' + String(i).padStart(16, '0')));
    expect(sender.sent).toHaveLength(30);
    now = NOW + 24 * 60 * 60 * 1000;
    expect(await notifyOwnerBySms(deps, call('cffffffffffffffff'))).toBe('sent');
    expect(sender.sent).toHaveLength(31);
  });

  it('a failed send does not use up the count', async () => {
    const store = createOwnerStore();
    const failing = { async send() { return { ok: false }; } };
    const deps = { config: ON, sender: failing, store, linkSecret: SECRET, baseUrl: BASE, now: () => NOW };
    expect(await notifyOwnerBySms(deps, call())).toBe('failed');
    expect((store.get() as OwnerState).ownerSms?.count ?? 0).toBe(0);
  });

  it('the count is saved in the owner state, so a restart does not reset it', async () => {
    const store = createOwnerStore();
    const sender = createRecordingOwnerSmsSender();
    await notifyOwnerBySms({ config: ON, sender, store, linkSecret: SECRET, baseUrl: BASE, now: () => NOW }, call());
    expect(store.get().ownerSms).toMatchObject({ count: 1 });
  });
});

describe('the only place that calls a sender', () => {
  it('owner-sms.ts calls a sender in one place, dispatchOwnerSms, and names no Twilio address', () => {
    const src = readFileSync(new URL('../../src/owner/owner-sms.ts', import.meta.url), 'utf8');
    expect(src.match(/sender\.send\(/g) ?? []).toHaveLength(1);
    expect(src).not.toMatch(/api\.twilio\.com|Messages\.json|fetch\(/);
  });
});
