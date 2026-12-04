// Requirement 45.12 to 45.14: the verdict first on every call stage, formatted numbers, whole why lines, the Report chip in its row.
// Built from the real simulator, the real card and the real renderers.
import { describe, expect, it } from 'vitest';
import { buildReviewCard, type ReviewCard } from '../../src/owner/card.js';
import { runSimCall } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { renderCallScreen, type CallScreenView } from '../../src/web/call/render.js';
import { renderLog } from '../../src/web/owner/render-dashboard.js';
import { renderResultTop } from '../../src/web/simulator/render.js';
import type { LogEntry } from '../../src/owner/lists.js';
import { NOW } from '../helpers/owner-fixtures.js';

const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ');

function cardFor(id: string): { card: ReviewCard; result: ReturnType<typeof runSimCall> } {
  const s = SIM_SCENARIOS.find((x) => x.id === id);
  const result = runSimCall(s!.call!, NOW);
  return { card: buildReviewCard(result.call, NOW + 1000), result };
}

function viewOf(card: ReviewCard, extra: Partial<CallScreenView> = {}): CallScreenView {
  return { card, screening: false, over: false, answered: [], lines: [], secondsLeft: card.secondsLeft, confirming: false, size: 0, ...extra };
}

const afterView = (card: ReviewCard): CallScreenView => viewOf({ ...card, connectedNow: false, decision: { action: 'block', source: 'owner' } }, { over: true });

describe('the call screen leads with the verdict', () => {
  for (const id of ['hard-scam', 'real-sounding']) {
    it(`${id}: the heading is the verdict word with its icon, then the why, then the caller, then the actions`, () => {
      const { card } = cardFor(id);
      const html = renderCallScreen(viewOf(card));
      const heading = /<h2 class="cs-heading[^"]*" id="cs-heading"[^>]*>(.*?)<\/h2>/.exec(html)?.[1] ?? '';
      expect(heading).toContain('cs-verdict-word');
      expect(heading).toContain('<svg');
      const order = ['id="cs-heading"', 'class="cs-why"', 'class="cs-number"', 'class="cs-actions"', 'class="cs-lamp"'].map((k) => html.indexOf(k));
      expect(order.every((i) => i > 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
  }

  it('the why line is the decision\'s first plain reason, not the line type', () => {
    const { card } = cardFor('hard-scam');
    const html = renderCallScreen(viewOf(card));
    const why = /<p class="cs-why">([^<]*)<\/p>/.exec(html)?.[1] ?? '';
    expect(why).toContain('Caller ID verification failed');
    expect(why).not.toMatch(/internet phone line/);
    expect(text(html)).toContain(card.suggestion.reasons[0]!.slice(0, 40));
  });

  it('a likely scam never shows a check mark in the heading, on either stage', () => {
    const { card } = cardFor('hard-scam');
    expect(card.suggestion.risk).toBe('high');
    for (const html of [renderCallScreen(viewOf(card)), renderCallScreen(afterView(card))]) {
      const heading = /<h2 class="cs-heading[^"]*" id="cs-heading"[^>]*>(.*?)<\/h2>/.exec(html)?.[1] ?? '';
      expect(heading).toContain('cs-shape-triangle');
      expect(heading).not.toContain('cs-shape-check');
      expect(heading).not.toContain('cs-shape-done');
    }
  });

  it('the After the call stage leads with the verdict, keeps Done and the lamp words below the buttons', () => {
    const { card } = cardFor('hard-scam');
    const html = renderCallScreen(afterView(card));
    expect(html).toContain('data-stage="after"');
    expect(html.indexOf('cs-verdict-word')).toBeLessThan(html.indexOf('class="cs-why"'));
    expect(html.indexOf('data-act="done"')).toBeLessThan(html.indexOf('class="cs-lamp"'));
    expect(text(html)).toContain('After the call');
  });

  it('shows the caller as a formatted number that never wraps, with the raw number only in an attribute', () => {
    const { card } = cardFor('hard-scam');
    const html = renderCallScreen(viewOf(card));
    expect(html).toContain('data-e164="+14045550155"');
    expect(text(html)).toContain('(404) 555-0155');
    expect(text(html)).not.toMatch(/\+1\d{10}/);
    expect(text(html)).toContain('Number registered in Houston, TX');
  });

  it('draws Simulated as one slim chip, and shows it after the caller line', () => {
    const { card } = cardFor('hard-scam');
    const html = renderCallScreen(viewOf(card));
    expect(html).toContain('class="cs-chip banner-sim"');
    expect(html).not.toContain('Nothing here is real');
    expect(html.indexOf('class="cs-chip banner-sim"')).toBeGreaterThan(html.indexOf('class="cs-number"'));
  });
});

describe('the simulator result leads with the verdict', () => {
  it('has the verdict word first, then the why, the formatted caller and the next step, with the lamp after them', () => {
    const { result } = cardFor('hard-scam');
    const html = renderResultTop(result, 'hard-scam');
    const keys = ['id="verdict-word"', 'class="why-line"', 'class="who-line"', 'class="next-step"', 'class="lamp'].map((k) => html.indexOf(k));
    expect(keys.every((i) => i > 0)).toBe(true);
    expect([...keys].sort((a, b) => a - b)).toEqual(keys);
    expect(html).toContain('(404) 555-0155');
    expect(html).not.toMatch(/>[^<]*\+1\d{10}/);
    expect(html).toContain('Caller ID verification failed');
  });
});

const entry = (over: Partial<LogEntry> = {}): LogEntry => ({
  callId: 'a1', number: '+14045550177', receivedAt: NOW, decidedAt: NOW, action: 'connect', decidedBy: 'rules',
  recommended: 'connect', risk: 'low', reasons: ['r'], reportReady: false, filed: {}, headline: 'We put the call through right away because the caller used a valid access code.', claim: 'unknown', warning: false, ...over,
});

describe('recent calls rows', () => {
  it('keeps the whole why line, adds no ellipsis, and puts the full text in the row', () => {
    const long = 'word '.repeat(60).trim();
    const html = renderLog([entry({ headline: long })]);
    expect(html).toContain(long);
    expect(html).not.toContain('\u2026');
    expect(html).not.toContain('...');
  });

  it('shows the number as (404) 555-0177 in a nowrap element and keeps the raw number in an attribute', () => {
    const html = renderLog([entry()]);
    expect(html).toContain('data-e164="+14045550177"');
    expect(text(html)).toContain('(404) 555-0177');
    expect(text(html)).not.toMatch(/\+1\d{10}/);
  });

  it('draws Report ready as a chip inside its own row, still named "Report ready, tap to file"', () => {
    const html = renderLog([entry({ action: 'block', reportReady: true }), entry({ callId: 'a2' })]);
    const rows = html.split('<li class="call-item">').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('class="chip-report"');
    expect(rows[0]).toContain('data-open-report="a1"');
    expect(rows[0]).toContain('aria-label="Report ready, tap to file"');
    expect(rows[0]).toContain('>Report ready<');
    expect(rows[1]).not.toContain('data-open-report');
  });

  it('says Marked filed on the chip once a report is filed', () => {
    const html = renderLog([entry({ action: 'block', reportReady: true, filed: { ftc: NOW } })]);
    expect(html).toContain('Report (marked filed)');
  });
});
