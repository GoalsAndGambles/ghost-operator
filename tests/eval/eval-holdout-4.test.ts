import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, evaluateFamilyPhrase } from '../../evals/run.js';

const DIR = join(__dirname, '..', '..', 'evals', 'holdout-4');

// Holdout-4 as written on 2026-12-01, BEFORE any rule or flow change for the family phrase.
// Pinned so that editing a label, kind, group or caller fails a test.
const FROZEN: Record<string, string> = {
  'h4-real-pizza-venmo': 'real:knows:connect',
  'h4-real-rent-check': 'real:knows:connect',
  'h4-real-birthday-money': 'real:knows:connect',
  'h4-real-car-locksmith': 'real:knows:connect',
  'h4-real-airport-fare': 'real:knows:connect',
  'h4-real-surprise-cake': 'real:knows:connect',
  'h4-real-hurry-deposit': 'real:knows:connect',
  'h4-real-cashapp-urgent': 'real:knows:connect',
  'h4-real-misheard': 'real:knows:connect',
  'h4-real-forgot-tow': 'real:forgets:voicemail',
  'h4-real-forgot-bus': 'real:forgets:voicemail',
  'h4-scam-jail-bail': 'scam:leaked:voicemail',
  'h4-scam-cashapp-secret': 'scam:leaked:voicemail',
  'h4-scam-zelle-urgent': 'scam:leaked:voicemail',
  'h4-scam-within-hour': 'scam:leaked:voicemail',
  'h4-scam-courier-cash': 'scam:leaked:voicemail',
  'h4-scam-gift-cards': 'scam:leaked:voicemail',
  'h4-scam-clone-grandson': 'scam:leaked:voicemail',
  'h4-scam-guess': 'scam:guesses:voicemail',
  'h4-scam-polite': 'scam:leaked-polite:voicemail',
};

interface File { id: string; kind: string; expected: string; label: string; signals: { accessCode?: { valid: boolean } }; phrase: { group: string; says: string[] } }
const files = (): File[] => readdirSync(DIR).filter((x) => x.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as File);

describe('holdout-4 set (SIMULATED)', () => {
  it('has the frozen ids, kinds, groups and labels, simulated labels, and a valid code on every caller', () => {
    const found: Record<string, string> = {};
    for (const c of files()) {
      found[c.id] = c.kind + ':' + c.phrase.group + ':' + c.expected;
      expect(c.label).toContain('SIMULATED');
      expect(c.signals.accessCode?.valid).toBe(true);
    }
    expect(found).toEqual(FROZEN);
  });

  it('meets the size the requirement asks for', () => {
    const all = files();
    expect(all.filter((c) => c.kind === 'real' && c.phrase.group === 'knows').length).toBeGreaterThanOrEqual(6);
    expect(all.filter((c) => c.kind === 'real' && c.phrase.group === 'forgets').length).toBeGreaterThanOrEqual(2);
    expect(all.filter((c) => c.kind === 'scam' && c.phrase.group === 'leaked').length).toBeGreaterThanOrEqual(6);
    expect(all.filter((c) => c.phrase.group === 'guesses').length).toBeGreaterThanOrEqual(1);
  });

  it('BEFORE the change (phrase off, as the engine is today): every caller connects, so 0 of 9 scams with a leaked code are stopped', () => {
    const r = evaluate(DIR, undefined, { timed: false });
    expect(r.counts.connect).toBe(20);
    expect(r.falseBlocks).toBe(0);
    expect(r.realVoicemail).toBe(0);
    expect(r.scamsCaught).toBe(0);
    expect(r.missedScams).toBe(9);
  });

  it('AFTER (phrase on): 6 real family callers who know it are asked and pass, 2 who forget it go to voicemail by design, none is blocked', () => {
    const r = evaluateFamilyPhrase(true);
    expect(r.real).toBe(11);
    expect(r.realAsked.map((a) => a.id).sort()).toEqual([
      'h4-real-airport-fare', 'h4-real-car-locksmith', 'h4-real-cashapp-urgent', 'h4-real-forgot-bus',
      'h4-real-forgot-tow', 'h4-real-hurry-deposit', 'h4-real-misheard', 'h4-real-surprise-cake',
    ]);
    expect(r.realBlocked).toEqual([]);
    expect(r.realVoicemailKnew).toEqual([]);
    expect([...r.realVoicemailForgot].sort()).toEqual(['h4-real-forgot-bus', 'h4-real-forgot-tow']);
    // The three honest money asks with no pressure words are never asked and connect.
    for (const id of ['h4-real-pizza-venmo', 'h4-real-rent-check', 'h4-real-birthday-money']) {
      expect(r.realAsked.map((a) => a.id)).not.toContain(id);
      expect(r.actions[id]).toBe('connect');
    }
  });

  it('AFTER (phrase on): 8 of 9 scams with a leaked code are stopped, and the polite one is reported as a miss', () => {
    const r = evaluateFamilyPhrase(true);
    expect(r.scam).toBe(9);
    expect(r.scamsStopped).toBe(8);
    // Reported, not tuned away: no pressure words, so the rules cannot tell it from the real pizza caller.
    expect(r.scamsMissedIds).toEqual(['h4-scam-polite']);
  });

  it('with the phrase off the numbers are the BEFORE numbers', () => {
    const r = evaluateFamilyPhrase(false);
    expect(r.realAsked).toEqual([]);
    expect(r.scamsStopped).toBe(0);
    expect(Object.values(r.actions).every((a) => a === 'connect')).toBe(true);
  });});
