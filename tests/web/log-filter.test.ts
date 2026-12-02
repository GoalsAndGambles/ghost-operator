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
    expect(text(renderLog(log))).toContain('Says they are: Bank.');
    expect(renderLog([])).not.toContain('data-claim');
  });
});
