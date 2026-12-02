import { describe, expect, it } from 'vitest';
import { renderMonth } from '../../src/web/owner/render-month.js';
import { buildMonthReport } from '../../src/owner/month-report.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { ENGINE_TERMS } from '../../src/web/shared/labels.js';

const NOW = 1_800_000_000_000;
const text = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('This month', () => {
  it('shows a sentence per count and says so when there is nothing', () => {
    const t = text(renderMonth(buildMonthReport(emptyOwnerState, NOW), { demo: false }));
    expect(t).toContain('This month');
    expect(t).toContain('The ghost answered no calls this month.');
    expect(t).toContain('No red flags were seen this month.');
    expect(t).toContain('counted from what Ghost Operator stored');
  });

  it('shows the demo version from the seeded data, labeled simulated, with the top three flags', () => {
    const report = buildMonthReport(seedDemoState(NOW), NOW);
    const html = renderMonth(report, { demo: true });
    const t = text(html);
    expect(t).toContain('Simulated');
    expect(report.callsAnswered).toBeGreaterThan(0);
    expect(t).toContain('The ghost answered ' + report.callsAnswered + ' calls this month.');
    expect(html.match(/class="month-flag"/g)?.length).toBe(report.topFlags.length);
    expect(report.topFlags.length).toBeGreaterThan(0);
    expect(report.topFlags.length).toBeLessThanOrEqual(3);
    // Every number on the page is a count from the report.
    const allowed = new Set([report.callsAnswered, report.scamsStopped, report.warnings, report.linksChecked, report.sitesApproved, report.days, ...report.topFlags.map((f) => f.count)]);
    for (const n of t.match(/\d+/g) ?? []) expect(allowed.has(Number(n)), n).toBe(true);
  });

  it('has a print button and a print friendly container, and no engine terms or em dash', () => {
    const html = renderMonth(buildMonthReport(seedDemoState(NOW), NOW), { demo: true });
    expect(html).toContain('data-print');
    expect(html).toContain('class="month"');
    for (const re of ENGINE_TERMS) expect(text(html)).not.toMatch(re);
    expect(html).not.toContain('\u2014');
  });

  it('escapes the flag labels', () => {
    const r = { ...buildMonthReport(emptyOwnerState, NOW), topFlags: [{ label: '<b>x</b>', count: 1 }] };
    expect(renderMonth(r, { demo: false })).not.toContain('<b>x</b>');
  });
});
