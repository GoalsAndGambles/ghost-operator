import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderSummary } from '../../src/web/shared/summary.js';
import { renderReviewCard } from '../../src/web/owner/render.js';
import { renderLog } from '../../src/web/owner/render-dashboard.js';
import { renderTextResult } from '../../src/web/simulator/render.js';
import { buildCallSummary, SUMMARY_HEADINGS } from '../../src/owner/summary.js';
import { buildReviewCard } from '../../src/owner/card.js';
import { runSimText } from '../../src/server/simulator.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

describe('plain summary rendering (Requirement 21.9)', () => {
  const call = makeCall(
    { simulated: true, status: 'decided', decided: { action: 'block', at: NOW, source: 'rules' } },
    { stir: 'failed', issuedIn: 'Houston, TX', callerName: '<b>x</b>', stated: { text: '<script>alert(1)</script> gift cards', pressure: ['gift cards'] } },
  );

  it('shows the four headings in order, labels simulated, and escapes everything', () => {
    const html = renderSummary(buildCallSummary(call, { sharingOn: false }));
    let at = -1;
    for (const h of SUMMARY_HEADINGS) {
      const i = html.indexOf(h);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(html).toContain('Simulated');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>x</b>');
  });

  it('is on the review card (simulator, owner page and demo desk all use it)', () => {
    const html = renderReviewCard(buildReviewCard(call, NOW));
    expect(html).toContain('class="plain-summary"');
    expect(html).toContain('What we found');
  });

  it('is on a simulated text result', () => {
    const r = runSimText('Pay the fee now https://bit.ly/abc123');
    if (!r.ok) throw new Error('expected ok');
    expect(renderTextResult(r.value)).toContain('What we found');
  });

  it('puts the headline in the decision log entry, escaped', () => {
    const html = renderLog([
      { callId: 'c', number: '+14045550100', receivedAt: NOW, decidedAt: NOW, action: 'block', decidedBy: 'owner', recommended: 'block', risk: 'high', reasons: ['r'], reportReady: false, filed: {}, headline: 'You chose <i>to block</i>.', claim: 'unknown', warning: false },
    ]);
    expect(html).toContain('You chose &lt;i&gt;to block&lt;/i&gt;.');
  });

  it('the summary uses 20 px type or larger', () => {
    const css = readFileSync(join(__dirname, '..', '..', 'src', 'web', 'shared', 'switchboard.css'), 'utf8');
    const block = /\.plain-summary p[^{]*\{[^}]*\}/.exec(css)?.[0] ?? '';
    const m = /font-size:\s*([\d.]+)(rem|px)/.exec(block);
    expect(m).not.toBeNull();
    const px = m?.[2] === 'rem' ? Number(m[1]) * 18 : Number(m?.[1]);
    expect(px).toBeGreaterThanOrEqual(20);
  });
});
