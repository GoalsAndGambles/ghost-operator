// Requirement 46.3: the alert a trusted contact receives never carries the full caller number.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildTrustedAlert, maskNumber } from '../../src/owner/trusted.js';
import { createOwnerStore } from '../../src/server/store.js';
import { createTrustedService } from '../../src/server/trusted-routes.js';
import { addCall } from '../../src/owner/state.js';
import type { Email } from '../../src/owner/trusted.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';
import { LINK_SECRET } from '../helpers/voice-sim.js';

const FULL = '+14045550177';

function expectMasked(parts: readonly string[], number: string): void {
  const digits = number.replace(/\D/g, '');
  for (const part of parts) {
    expect(part).not.toContain(number);
    expect(part).not.toContain(digits);
    expect(part).not.toContain(digits.slice(1));
    expect(part).not.toContain(digits.slice(1, 8));
  }
}

describe('trusted alert masking', () => {
  it('buildTrustedAlert shows only the masked form, never the full number', () => {
    for (const kind of ['guard', 'blocked'] as const) {
      const a = buildTrustedAlert({ kind, category: 'gift cards', number: FULL, at: NOW, stopUrl: 'https://x.test/trusted/stop?t=1' });
      expectMasked([a.subject, a.text, JSON.stringify(a)], FULL);
      expect(a.text).toContain('Number: ' + maskNumber(FULL));
      expect(maskNumber(FULL)).toBe('+1 *** *** **77');
    }
  });

  it('property: no 10 digit run of the caller number appears in the alert', () => {
    fc.assert(
      fc.property(fc.constantFrom('guard', 'blocked'), fc.stringMatching(/^\+1[2-9][0-9]{9}$/), (kind, number) => {
        const a = buildTrustedAlert({ kind, category: 'crypto', number, at: NOW, stopUrl: 'https://x.test/trusted/stop?t=1' });
        expectMasked([a.subject, a.text], number);
        expect(a.text).toContain('Number: ' + maskNumber(number));
      }),
      { numRuns: 200 },
    );
  });

  it('the service sends the alert with the masked number through the mail sender', async () => {
    const sent: Email[] = [];
    const store = createOwnerStore();
    const svc = createTrustedService({ store, mail: { send: async (_to, email) => void sent.push(email) }, linkSecret: LINK_SECRET, publicBaseUrl: 'https://ghost.example.test', now: () => NOW });
    const call = makeCall({ id: 'tm1', status: 'decided', decided: { action: 'block', at: NOW, source: 'rules' } }, { from: FULL, stir: 'failed', ftc: { count: 9, subjects: [], first: '2025-01-01', last: '2025-02-01' } });
    store.set(addCall(store.get(), call));
    await svc.add('Maria', 'maria@example.test');
    const token = /\/trusted\/confirm\?t=([A-Za-z0-9._-]+)/.exec(sent[0]?.text ?? '')?.[1] ?? '';
    svc.confirm(token);
    await svc.notifyBlock(call);
    expect(sent).toHaveLength(2);
    const alert = sent[1] as Email;
    expectMasked([alert.subject, alert.text], FULL);
    expect(alert.text).toContain('Number: ' + maskNumber(FULL));
  });
});
