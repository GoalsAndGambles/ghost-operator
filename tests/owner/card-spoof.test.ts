import { describe, expect, it } from 'vitest';
import { buildReviewCard } from '../../src/owner/card.js';
import { renderReviewCard } from '../../src/web/owner/render.js';
import { spoofSignals } from '../../src/engine/spoof.js';
import type { SpoofWatchList } from '../../src/engine/spoof.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const watch: SpoofWatchList = {
  source: 'spoof watch list (test)',
  includeTollFree: false,
  entries: [{ number: '+14045550100', label: 'fixture bank line', category: 'bank' }],
};

describe('review card shows spoof signals with their source (18.9)', () => {
  it('one row per signal, each with its source, rendered as escaped text', () => {
    const spoof = spoofSignals({ from: '+14045550100', stir: 'C', watch, silent: true });
    const call = makeCall({}, { stir: 'C', spoof });
    const card = buildReviewCard(call, NOW);
    const rows = card.rows.filter((r) => r.key === 'spoof');
    expect(rows).toHaveLength(spoof.reasons.length);
    for (const r of rows) expect(r.value).toContain('Source:');
    expect(rows.map((r) => r.value).join(' ')).toContain('spoof watch list (test)');
    const html = renderReviewCard(card);
    expect(html).toContain('data-key="spoof"');
    expect(html).not.toMatch(/[\u2014\u2013]/);
  });

  it('an allow-listed caller shows no spoof rows because they did not affect the decision', () => {
    const spoof = spoofSignals({ from: '+14045550100', stir: 'C', watch });
    const card = buildReviewCard(makeCall({}, { stir: 'C', spoof, listMatch: 'allow' }), NOW);
    expect(card.rows.some((r) => r.key === 'spoof')).toBe(false);
  });
});
