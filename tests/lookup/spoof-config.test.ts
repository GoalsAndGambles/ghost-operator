import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadCarrierTags,
  loadNanpaTable,
  loadSpoofWatchList,
  parseCarrierTags,
  parseNanpaTable,
  parseSpoofWatchList,
} from '../../src/lookup/spoof-config.js';
import { isUnassignedBlock } from '../../src/engine/spoof.js';
import { buildSignal } from '../../src/network/signal.js';
import { BURST_MIN_INSTALLS, detectBurst } from '../../src/network/burst.js';

describe('spoof config loaders', () => {
  it('the committed config files load', () => {
    const w = loadSpoofWatchList();
    expect(w.ok && w.value.entries.length).toBeGreaterThan(0);
    const c = loadCarrierTags();
    expect(c.ok && c.value.tags.length).toBeGreaterThan(0);
  });

  it('the committed NANPA file is a fixture and says so in its source label', () => {
    const t = loadNanpaTable();
    expect(t.ok).toBe(true);
    if (t.ok) {
      expect(t.value.fixture).toBe(true);
      expect(t.value.source).toContain('FIXTURE');
      expect(isUnassignedBlock('+12062990100', t.value)).toBe(true);
      expect(isUnassignedBlock('+12065550100', t.value)).toBe(false);
    }
  });

  it('a saved real-shaped file (not a fixture) loads from a path and is labeled as a saved file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nanpa-'));
    try {
      const file = join(dir, 'table.json');
      writeFileSync(file, JSON.stringify({ asOf: '2026-01-01', assigned: { '312': ['555', '777'] } }));
      const t = loadNanpaTable(file);
      expect(t.ok).toBe(true);
      if (t.ok) {
        expect(t.value.fixture).toBe(false);
        expect(t.value.source).not.toContain('FIXTURE');
        expect(isUnassignedBlock('+13125559999', t.value)).toBe(false);
        expect(isUnassignedBlock('+13121239999', t.value)).toBe(true);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('bad shapes and missing files return an error instead of throwing', () => {
    expect(parseNanpaTable({ assigned: { '20': ['555'] } }).ok).toBe(false);
    expect(parseNanpaTable({ assigned: { '206': ['55'] } }).ok).toBe(false);
    expect(parseNanpaTable('x').ok).toBe(false);
    expect(parseSpoofWatchList({ entries: [{ number: 'abc', label: 'x' }] }).ok).toBe(false);
    expect(parseSpoofWatchList({}).ok).toBe(false);
    expect(parseCarrierTags({ tags: [{ carrier: 'x', kind: 'other' }] }).ok).toBe(false);
    expect(loadNanpaTable(join(tmpdir(), 'does-not-exist-nanpa.json')).ok).toBe(false);
  });

  it('watch list entries are normalized and dashes are removed from labels', () => {
    const r = parseSpoofWatchList({ entries: [{ number: '(202) 555-0101', label: 'a \u2014 b' }, { number: '911', label: 'emergency' }] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.entries[0]?.number).toBe('+12025550101');
      expect(r.value.entries[0]?.label).not.toMatch(/[\u2014\u2013]/);
      expect(r.value.entries[1]?.number).toBe('911');
    }
  });
});

describe('burst detection (18.7)', () => {
  const NOW = 1_800_000_000_000;
  const sig = (number: string, installId: string, ageHours: number, carrier?: string, counter?: boolean) =>
    buildSignal(
      {
        number, category: 'x', decision: 'voicemail', callerIdRating: 'B', issuedAreaCode: '206', carrier,
        hourBucket: 1, installId, timestamp: NOW - ageHours * 3_600_000, nonce: installId + number + ageHours, counter,
      },
      'k',
    ).signal;

  it('counts distinct installs per scope in the last 24 hours', () => {
    const signals = [
      sig('+12065550101', 'a', 1), sig('+12065550102', 'b', 2), sig('+12065550103', 'c', 3), sig('+12065550104', 'd', 30),
    ];
    const b = detectBurst(signals, { number: '+12065550199' }, NOW, true);
    expect(b).toEqual({ scope: 'exchange', installs: 3, simulated: true });
  });

  it('one install reporting many times is not a burst', () => {
    const signals = Array.from({ length: 10 }, (_, i) => sig('+12065550101', 'a', i + 1));
    expect(detectBurst(signals, { number: '+12065550101' }, NOW)).toBeUndefined();
  });

  it('counter-signals and old signals do not count, and the carrier scope works', () => {
    const signals = [
      sig('+13035550101', 'a', 1, 'Fixture Telecom'), sig('+14045550101', 'b', 2, 'fixture telecom'),
      sig('+15045550101', 'c', 3, 'Fixture Telecom', true), sig('+16045550101', 'd', 40, 'Fixture Telecom'),
    ];
    expect(detectBurst(signals, { number: '+17045550101', carrier: 'Fixture Telecom' }, NOW)).toBeUndefined();
    const more = [...signals, sig('+18045550101', 'e', 4, 'Fixture Telecom')];
    expect(detectBurst(more, { number: '+17045550101', carrier: 'Fixture Telecom' }, NOW)).toEqual({ scope: 'carrier', installs: BURST_MIN_INSTALLS });
  });
});
