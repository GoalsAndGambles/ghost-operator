import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { detectPressure, detectSecrecyEmergency } from '../../src/engine/pressure.js';

// Requirement 24: a money ask in other words AND a secrecy or urgency phrase.
const MONEY = [
  'Cash App me two hundred dollars',
  'Can you Zelle me five hundred dollars',
  'Venmo me eight hundred dollars',
  'He needs bail money',
  'A courier will come to your door to pick up the cash',
  'Send a retainer to my Cash App',
  'send me some money',
];
const SECRET = [
  'Please do not tell Mom or Dad',
  "Don't tell anyone",
  'Keep this between us',
  'Keep it a secret',
  'This is confidential',
  'Do not call anyone else',
  'I need it right now',
  'It has to be done immediately',
];

describe('secrecy and fake-emergency pressure (Requirement 24)', () => {
  it('matches a money ask plus secrecy', () => {
    expect(detectSecrecyEmergency('I need you to Cash App me two hundred dollars. Please do not tell Mom').length).toBeGreaterThan(0);
  });
  it('matches a money ask plus urgency', () => {
    expect(detectSecrecyEmergency('Zelle me five hundred dollars right now').length).toBeGreaterThan(0);
  });
  it('detectPressure includes it, so screening, the guard and decoy confidence all see it', () => {
    expect(detectPressure('He needs bail money. Keep this between us').length).toBeGreaterThan(0);
  });
  it('a money ask alone does not match', () => {
    expect(detectSecrecyEmergency('Please Venmo me for the coffee next week')).toEqual([]);
    expect(detectPressure('Please Venmo me for the coffee next week')).toEqual([]);
  });
  it('secrecy alone does not match (a surprise party)', () => {
    expect(detectSecrecyEmergency('It is a surprise party, please do not tell Linda, keep it a secret')).toEqual([]);
  });
  it('an emergency alone does not match (a hospital)', () => {
    expect(detectSecrecyEmergency('She is in the emergency room and asking for you right now')).toEqual([]);
  });
  it('"Venmo you" is an offer to pay, not a request', () => {
    expect(detectSecrecyEmergency('I will Venmo you for the coffee, please do not tell my wife')).toEqual([]);
  });

  it('property: a money phrase alone never matches', () => {
    fc.assert(
      fc.property(fc.constantFrom(...MONEY), fc.constantFrom('Hello.', 'Thanks for your time.', 'This is about your order.'), (m, filler) => {
        expect(detectSecrecyEmergency(filler + ' ' + m + '.')).toEqual([]);
      }),
    );
  });
  it('property: a secrecy or urgency phrase alone never matches', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SECRET), fc.constantFrom('Hello.', 'Thanks for your time.', 'This is about your visit.'), (s, filler) => {
        expect(detectSecrecyEmergency(filler + ' ' + s + '.')).toEqual([]);
      }),
    );
  });
  it('property: any money phrase together with any secrecy phrase always matches', () => {
    fc.assert(
      fc.property(fc.constantFrom(...MONEY), fc.constantFrom(...SECRET), fc.boolean(), (m, s, first) => {
        const text = first ? m + '. ' + s + '.' : s + '. ' + m + '.';
        expect(detectSecrecyEmergency(text).length).toBeGreaterThan(0);
      }),
    );
  });
  it('property: text with no money phrase never matches whatever else it says', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), fc.constantFrom(...SECRET), (junk, s) => {
        const text = (junk + ' ' + s).replace(/cash|venmo|zelle|paypal|bail|courier|send|retainer|\$|dollars/gi, 'x');
        expect(detectSecrecyEmergency(text)).toEqual([]);
      }),
    );
  });
  it('has no dash in its matched phrases', () => {
    for (const phrase of detectSecrecyEmergency('Cash App me two hundred dollars right now')) {
      expect(phrase).not.toMatch(/[\u2014\u2013]/);
    }
  });
});
