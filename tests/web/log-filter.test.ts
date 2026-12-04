import { describe, expect, it } from 'vitest';
import { renderLog } from '../../src/web/owner/render-dashboard.js';
import type { LogEntry } from '../../src/owner/lists.js';
import type { Claim } from '../../src/owner/claims.js';

const NOW = 1_800_000_000_000;
const entry = (id: string, claim: Claim, warning = false): LogEntry => ({
  callId: id, number: '+1404555' + id.padStart(4, '0'), receivedAt: NOW, decidedAt: NOW, action: 'voicemail', decidedBy: 'rules',
  recommended: 'voicemail', risk: 'low', reasons: ['r'], reportReady: false, filed: {}, headline: 'h ' + id, claim, warning,
});
const log = [entry('1', 'bank'), entry('2', 'family'), entry('3', 'bank'), entry('4', 'unknown', true), entry('5', 'delivery')];
const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the decision log filter buttons', () => {
  it('are plain buttons with a count each, All first, and not tabs', () => {
    const html = renderLog(log);
    const labels = [...html.matchAll(/data-claim="[a-z]+"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    expect(labels).toEqual(['All (5)', 'Family (1)', 'Bank (2)', 'Delivery (1)', 'Government (0)', 'Unknown (1)']);
    expect(html).not.toContain('role="tab"');
    expect(html).toContain('aria-pressed="true">All');
  });

  it('shows only the chosen claim, says how many are shown, and marks the pressed button', () => {
    const html = renderLog(log, 'bank');
    expect(html).toContain('data-claim="bank" aria-pressed="true"');
    expect(html).toContain('Showing 3 of 5 calls.');
    expect(text(html)).toContain('h 1');
    expect(text(html)).toContain('h 3');
    expect(text(html)).not.toContain('h 2');
    expect(text(html)).not.toContain('h 5');
  });

  it('never hides a call with a warning that is still waiting, and says so', () => {
    for (const f of ['all', 'family', 'bank', 'delivery', 'government', 'unknown'] as const) {
      expect(text(renderLog(log, f)), f).toContain('h 4');
    }
    expect(text(renderLog(log, 'government'))).toContain('A scam warning on this call is still waiting for you.');
  });

  it('shows who they say they are on each call, and nothing when the log is empty', () => {
    expect(text(renderLog(log))).toContain('Bank');
    expect(renderLog([])).not.toContain('data-claim');
  });

  it('draws compact rows: a verdict word and icon, a plain time, one line of why, and the row opens the card', () => {
    const now = NOW + 60_000;
    const html = renderLog([{ ...entry('7', 'bank'), action: 'block' }, entry('8', 'unknown')], 'all', 0, now);
    const rows = html.split('<li class="call-item">').slice(1);
    expect(rows).toHaveLength(2);
    const [r0 = '', r1 = ''] = rows;
    expect(r0).toContain('<button type="button" class="call-row" data-open-card="7">');
    expect(r0).toContain('>Blocked<');
    expect(r1).toContain('>Sent to voicemail<');
    expect(r0).toContain('<svg');
    expect(r0).toMatch(/Today \d{1,2}:\d{2} (AM|PM)/);
    expect(html).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    // An unknown caller is shown by number, a known claim by its label first.
    expect(text(r1)).toContain('(404) 555-0008');
    expect(text(r0)).toContain('Bank');
    expect(text(r0)).not.toContain('+14045550007');
    expect(text(html)).not.toContain('Open card');
  });

  it('keeps the filter as one row of chips, and keeps a long reason whole (CSS clamps it past two lines, no ellipsis in the text)', () => {
    const long = { ...entry('9', 'bank'), headline: 'word '.repeat(60) };
    const html = renderLog([long]);
    expect(html).toContain('<div class="chips">');
    expect(html).not.toContain('<p class="row">');
    const why = /<span class="call-why">([^<]*)<\/span>/.exec(html)?.[1] ?? '';
    expect(why).toBe(long.headline.trim());
    expect(why).not.toContain('\u2026');
  });
});
