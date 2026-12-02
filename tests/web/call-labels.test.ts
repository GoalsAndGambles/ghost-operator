// The plain words the call screen uses (Requirement 28.4, 28.5, 28.6, 28.13).
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ENGINE_TERMS, plainChoice, plainGuardLine, plainLamp, plainStatusFor, plainTextVerdict, plainTimeout, plainVerdict, verdictShape,
} from '../../src/web/shared/labels.js';

describe('plainVerdict', () => {
  it('gives the three verdict words from the recorded risk', () => {
    expect(plainVerdict('low')).toBe('Looks real');
    expect(plainVerdict('medium')).toBe('Not sure');
    expect(plainVerdict('high')).toBe('Likely a scam');
  });
  it('never invents a verdict for an unknown risk: it says Not sure', () => {
    expect(plainVerdict('weird')).toBe('Not sure');
  });
  it('gives each verdict its own shape, so color is never the only sign', () => {
    expect(new Set(['low', 'medium', 'high'].map(verdictShape)).size).toBe(3);
  });
});

describe('plainTimeout', () => {
  it('says what the rules do for each timeout action', () => {
    expect(plainTimeout('voicemail', 30)).toBe('If you do nothing, the call goes to voicemail in 30 seconds.');
    expect(plainTimeout('block', 12)).toBe('If you do nothing, the caller is blocked in 12 seconds.');
    expect(plainTimeout('callback', 5)).toBe('If you do nothing, the caller is asked for a callback in 5 seconds.');
  });
  it('says 1 second, not 1 seconds, and a plain line at zero', () => {
    expect(plainTimeout('voicemail', 1)).toContain('in 1 second.');
    expect(plainTimeout('voicemail', 0)).toBe('Time is up. The call is going to voicemail now.');
  });
  it('never says connect: a call is never connected by the clock (property)', () => {
    fc.assert(fc.property(fc.constantFrom('voicemail', 'block', 'callback'), fc.integer({ min: 0, max: 45 }), (a, s) => !/connect|answer/i.test(plainTimeout(a, s))));
  });
});

describe('plainGuardLine', () => {
  it('says the ghost is still listening when the guard runs', () => {
    expect(plainGuardLine({ status: 'running' })).toBe('The ghost is still listening for scam signs.');
  });
  it('says nobody is listening, with the reason, when it is not running', () => {
    expect(plainGuardLine({ status: 'not_running', notRunningWhy: 'cap_reached' })).toBe('Nobody is listening for scam signs on this call: the daily limit for the guard was reached.');
    expect(plainGuardLine({ status: 'not_running', notRunningWhy: 'owner_setting_off' })).toContain('it is off in your settings');
    expect(plainGuardLine({ status: 'not_running' })).toBe('Nobody is listening for scam signs on this call.');
  });
  it('says it is off when there is no guard record', () => {
    expect(plainGuardLine(undefined)).toBe('Nobody is listening for scam signs on this call. The live call guard is off.');
  });
  it('says it finished once the call is over', () => {
    expect(plainGuardLine({ status: 'finished' })).toBe('The ghost listened for scam signs during the call.');
  });
});

describe('the other plain words', () => {
  it('names the three choices and the status of the ghost', () => {
    expect(plainChoice('connect')).toBe('Answer the call');
    expect(plainChoice('voicemail')).toBe('Send to voicemail');
    expect(plainChoice('block')).toBe('Block this number');
    expect(plainLamp('steady')).toBe('Lamp lit: someone is waiting');
  });
  it('reads the stage from the last question asked', () => {
    const bank = [{ slot: 'name', text: 'May I have your name, please?' }, { slot: 'reason', text: 'What is the call about?' }];
    expect(plainStatusFor('Thanks for calling. May I have your name, or your access code?', bank)).toBe('Asking who they are');
    expect(plainStatusFor('May I have your name, please?', bank)).toBe('Asking who they are');
    expect(plainStatusFor('What is the call about?', bank)).toBe('Asking why they are calling');
    expect(plainStatusFor('Something else', bank)).toBe('The ghost is on the line');
    expect(plainStatusFor(undefined, bank)).toBe('The ghost is answering');
  });
  it('gives the text verdict in plain words', () => {
    expect(plainTextVerdict(true)).toBe('Likely a scam');
    expect(plainTextVerdict(false)).toBe('No warning signs found');
  });
  it('lists engine terms that must never reach the screen', () => {
    for (const t of ['hold_for_owner', 'risk high', 'StirVerstat']) expect(ENGINE_TERMS.some((re) => re.test(t)), t).toBe(true);
  });
});
