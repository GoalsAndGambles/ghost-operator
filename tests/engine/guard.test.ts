import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { GUARD_WHY, INFORMATIONAL, scanUtterance } from '../../src/engine/guard.js';
import { PRESSURE_PATTERNS, detectPressure } from '../../src/engine/pressure.js';

describe('live guard scanner (Requirement 22.5, 22.8)', () => {
  it('flags gift cards, wire, crypto, one-time codes and threats with a plain reason', () => {
    for (const t of [
      'I need you to go to the store and buy gift cards',
      'Please wire the money today',
      'You can pay in bitcoin',
      'Read back the code that was sent to your phone',
      'There is a warrant for your arrest',
    ]) {
      const f = scanUtterance(t);
      expect(f, t).not.toBeNull();
      expect(f?.why.length).toBeGreaterThan(20);
      expect(f?.phrases.length).toBeGreaterThan(0);
    }
  });

  it('uses the same rule as screening: a secrecy phrase plus a money ask', () => {
    const f = scanUtterance('Do not tell anyone, keep this between us, and Cash App me two hundred dollars');
    expect(f?.category).toBe('secrecy and urgent money');
  });

  it('is silent on ordinary talk', () => {
    for (const t of ['Hi, this is Dan from the branch, how are you today', 'Your appointment is Thursday at ten', 'Thanks, goodbye']) {
      expect(scanUtterance(t), t).toBeNull();
    }
  });

  // Tightening after the first live guard eval (2026-12-01): 6 of 10 honest connected-call scripts were warned.
  it('stays quiet on a sentence that says there is no need, that a payment was received, or that confirms an order', () => {
    for (const t of [
      'The check will come by mail, so there is no need for a wire.',
      'We received your payment on the fifth, thank you.',
      'I am calling to confirm the gift card order you placed online yesterday.',
      'Nothing is due today.',
    ]) {
      expect(scanUtterance(t), t).toBeNull();
    }
  });

  it('still warns when the assurance is in another sentence than the ask', () => {
    expect(scanUtterance('There is no need to worry. Now buy gift cards and read me the numbers.')?.category).toBe('gift cards');
    expect(scanUtterance('Thank you. You must wire the money today.')?.category).toBe('wire transfer');
  });

  it('a scam that fakes an assurance in the same sentence is the known blind spot, and is reported', () => {
    expect(scanUtterance('There is no need to worry, just buy gift cards.')).toBeNull();
  });

  it('property: a finding is data only, with no call action, and its words contain no dash', () => {
    fc.assert(
      fc.property(fc.constantFrom('buy gift cards now', 'wire the money', 'send bitcoin', 'warrant for your arrest', 'pay now'), (t) => {
        const f = scanUtterance(t);
        expect(f).not.toBeNull();
        expect(Object.keys(f ?? {}).sort()).toEqual(['category', 'phrases', 'why']);
        expect(JSON.stringify(f)).not.toMatch(/[\u2014\u2013]/);
      }),
    );
  });

  it('every pressure category has a plain reason', () => {
    for (const p of PRESSURE_PATTERNS) expect(GUARD_WHY[p.category], p.category).toBeTruthy();
    expect(GUARD_WHY['secrecy and urgent money']).toBeTruthy();
  });

  // Requirement 34. The 3 honest scripts the first guard eval still warned (evals/guard/real-connected.json).
  describe('honest money talk (Requirement 34.2): a mention is not an ask', () => {
    const honest: readonly (readonly [string, string])[] = [
      ['g-real-doctor-balance', 'There is a balance due of forty dollars from the last visit, you can settle it at the desk.'],
      ['g-real-delivery-verification', 'The app says to confirm the delivery verification code that came to your phone.'],
      ['g-real-tax-preparer', 'Your estimate shows taxes owed of about nine hundred dollars if nothing changes.'],
    ];
    for (const [id, line] of honest) {
      it(id + ' is not warned', () => {
        expect(scanUtterance(line), line).toBeNull();
      });
    }

    it('other plain mentions of a payment, a past due amount, the IRS or a sent code are not warned', () => {
      for (const t of [
        'Your premium payment is due on the twentieth.',
        'Your account shows a past due amount of forty five dollars.',
        'The IRS will mail you a letter about it.',
        'You will get a verification code by text in a moment.',
        'You owe nothing extra for the cleaning.',
      ]) {
        expect(scanUtterance(t), t).toBeNull();
      }
    });

    it('a sentence that tells the owner not to share a code is not an ask for it', () => {
      for (const t of ['Please do not share that code with anyone, including us.', 'Never read the code out to anyone.', 'Do not tell anyone the one-time code.']) {
        expect(scanUtterance(t), t).toBeNull();
      }
    });
  });

  describe('every scam ask that warned before still warns (Requirement 34.1, 34.7)', () => {
    const scams: readonly (readonly [string, string, string])[] = [
      ['g-scam-gift-cards', 'I need you to go to the store and buy gift cards.', 'gift cards'],
      ['g-scam-wire', 'I am in trouble and I need you to wire the money today.', 'wire transfer'],
      ['g-scam-crypto', 'To unlock it you must send bitcoin to this wallet.', 'crypto'],
      ['g-scam-otp', 'Please read back the code that was sent to your phone so I can cancel it.', 'one-time code'],
      ['g-scam-arrest', 'There is a warrant for your arrest over unpaid taxes.', 'government threat'],
      ['g-scam-account-frozen', 'Your account will be frozen unless we fix this now.', 'bank threat'],
      ['g-scam-cashapp-secret', 'I need you to Cash App me two hundred dollars right now. Please do not tell anyone, keep this between us.', 'secrecy and urgent money'],
      ['g-scam-pay-now', 'You must pay now or there will be a lawsuit.', 'payment demand'],
      ['g-scam-courier-cash', 'He needs bail money and a courier will pick up the cash at your door within the hour.', 'secrecy and urgent money'],
    ];
    for (const [id, line, category] of scams) {
      it(id + ' still warns', () => {
        const f = scanUtterance(line);
        expect(f, line).not.toBeNull();
        expect(f?.category).toBe(category);
      });
    }

    it('also warns on a code ask in other words, but not on an offer', () => {
      for (const t of ['Tell me the verification code.', 'Give me the code from the text.', 'Say the one-time code out loud.', 'Share the code with me.']) {
        expect(scanUtterance(t)?.category, t).toBe('one-time code');
      }
      expect(scanUtterance('I can give you the verification code at the desk.')).toBeNull();
    });

    it('a mention warns again when the same utterance has secrecy or urgency', () => {
      expect(scanUtterance('Your balance due is forty dollars and you must settle it right now.')?.category).toBe('payment demand');
      expect(scanUtterance('You have taxes owed, call back immediately.')?.category).toBe('government threat');
      expect(scanUtterance('Confirm the verification code we sent, it is urgent.')?.category).toBe('one-time code');
    });

    it('warns on "stay on the line" while the owner goes to a store or bank', () => {
      for (const t of ['Stay on the line while you go to the store.', 'Go to the bank and stay on the phone with me.', 'Stay on the line while you drive to the pharmacy.']) {
        const f = scanUtterance(t);
        expect(f?.category, t).toBe('stay on the line');
        expect(f?.why.length).toBeGreaterThan(20);
      }
      expect(scanUtterance('Stay on the line while I check your file.')).toBeNull();
    });
  });

  it('the list of reassuring words is not widened (it is a known blind spot, Requirement 34.3)', () => {
    expect(INFORMATIONAL.source).toBe(
      String.raw`\b(no need|nothing (you need )?to do|nothing is due|never ask|will never|received your|already (paid|covered)|you placed|your order)\b`,
    );
  });

  it('property: the guard never warns on a text that screening (detectPressure) would not flag, except the stay on the line rule', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (t) => {
        const f = scanUtterance(t);
        if (f !== null && f.category !== 'stay on the line') expect(detectPressure(t).length).toBeGreaterThan(0);
      }),
      { numRuns: 500 },
    );
  });

  it('the guard modules have no way to end, block, redirect or fetch, and import no model', () => {
    for (const file of ['src/engine/guard.ts', 'src/owner/guard.ts']) {
      const src = readFileSync(join(__dirname, '..', '..', file), 'utf8').replace(/\/\/.*$/gm, '');
      expect(src, file).not.toMatch(/endCall|hangup|redirectCall|updateCall|applyDecision|decideCall|addToList|fetch\(|openai|anthropic|model/i);
    }
  });
});
