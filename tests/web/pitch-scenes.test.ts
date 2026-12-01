// The pitch scenes are data (Requirement 26.3, 26.6, 26.17). These tests read that data.
import { describe, expect, it } from 'vitest';
import { CRITERIA, MAX_TOTAL_MS, MIN_TOTAL_MS, SCENES, TOTAL_MS, simulatorRequestBudget } from '../../src/web/pitch/scenes.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';

describe('pitch scenes', () => {
  it('has 11 scenes in order, with unique ids and numbers 1 to 11', () => {
    expect(SCENES).toHaveLength(11);
    expect(SCENES.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(11);
  });

  it('names the scenes the request asks for, in order', () => {
    expect(SCENES.map((s) => s.id)).toEqual([
      'problem', 'idea', 'real-caller', 'scam-call', 'voice-clone', 'gift-cards', 'scam-text', 'owner-desk', 'honest-numbers', 'built-with-kiro', 'not-done',
    ]);
  });

  it('uses only the five judging criteria, at least one per scene, and covers all five', () => {
    expect(CRITERIA).toEqual(['Potential Impact', 'Technological Implementation', 'Design', 'Innovation', 'Presentation']);
    for (const s of SCENES) {
      expect(s.criteria.length).toBeGreaterThanOrEqual(1);
      for (const c of s.criteria) expect(CRITERIA).toContain(c);
    }
    const used = new Set(SCENES.flatMap((s) => s.criteria));
    expect([...used].sort()).toEqual([...CRITERIA].sort());
  });

  it('maps the criteria the request names', () => {
    const by = (id: string) => SCENES.find((s) => s.id === id)?.criteria ?? [];
    expect(by('problem')).toEqual(['Potential Impact']);
    expect(by('real-caller')).toEqual(['Design', 'Potential Impact']);
    expect(by('scam-call')).toEqual(['Potential Impact', 'Innovation']);
    expect(by('voice-clone')).toEqual(['Innovation']);
    expect(by('gift-cards')).toEqual(['Innovation', 'Potential Impact']);
    expect(by('owner-desk')).toEqual(['Design']);
    expect(by('honest-numbers')).toEqual(['Technological Implementation']);
    expect(by('built-with-kiro')).toEqual(['Technological Implementation']);
  });

  it('plays for about 2 minutes 20 seconds and never over 2 minutes 50 seconds', () => {
    expect(TOTAL_MS).toBe(SCENES.reduce((n, s) => n + s.durationMs, 0));
    expect(MAX_TOTAL_MS).toBe(170_000);
    expect(TOTAL_MS).toBeLessThanOrEqual(MAX_TOTAL_MS);
    expect(TOTAL_MS).toBeGreaterThanOrEqual(MIN_TOTAL_MS);
    expect(Math.abs(TOTAL_MS - 140_000)).toBeLessThanOrEqual(10_000);
    for (const s of SCENES) expect(s.durationMs).toBeGreaterThanOrEqual(8_000);
    expect(SCENES.find((s) => s.id === 'not-done')?.durationMs).toBeGreaterThanOrEqual(12_000);
  });

  it('scenes 3 to 7 name real simulator scenario ids, and no other scene does', () => {
    const ids = new Set(SIM_SCENARIOS.map((s) => s.id));
    for (const s of SCENES) {
      if (s.number >= 3 && s.number <= 7) {
        expect(s.simScenarios.length).toBeGreaterThanOrEqual(1);
        for (const id of s.simScenarios) expect(ids.has(id)).toBe(true);
      } else {
        expect(s.simScenarios).toEqual([]);
      }
    }
    expect(SCENES.find((s) => s.id === 'real-caller')?.simScenarios).toEqual(['real-sounding']);
    expect(SCENES.find((s) => s.id === 'scam-call')?.simScenarios).toEqual(['hard-scam']);
    expect(SCENES.find((s) => s.id === 'voice-clone')?.simScenarios).toEqual(['voice-clone', 'valid-code', 'leaked-code']);
    expect(SCENES.find((s) => s.id === 'gift-cards')?.simScenarios).toEqual(['friendly-then-gift-cards']);
    expect(SCENES.find((s) => s.id === 'scam-text')?.simScenarios).toEqual(['text-scam']);
  });

  it('every scene that shows a call, a text or the desk is marked simulated', () => {
    for (const s of SCENES) {
      if ((s.number >= 3 && s.number <= 8) || s.id === 'honest-numbers') expect(s.simulated).toBe(true);
    }
  });

  it('one play-through makes at most 8 simulator requests (7 plus the leaked code scene), far under the 30 a minute limit', () => {
    expect(simulatorRequestBudget()).toBe(8);
    expect(simulatorRequestBudget()).toBeLessThan(30);
  });

  it('titles are plain: no em dash and no "calling from"', () => {
    for (const s of SCENES) {
      expect(s.title).not.toMatch(/[\u2014\u2013]|calling from/i);
      expect(s.title.length).toBeGreaterThan(5);
    }
  });
});
