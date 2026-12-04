// Requirement 43.13: the safety limits section on the Get help page and in Safety settings.
import { describe, expect, it } from 'vitest';
import { renderSafetyLimits, SAFETY_TITLE } from '../../src/web/owner/render-safety.js';
import { renderHelp } from '../../src/web/owner/render-simple.js';
import { renderSettings, type DashboardData } from '../../src/web/owner/render-dashboard.js';
import { createCapTracker } from '../../src/server/caps.js';
import { createSafetyMeters, DEFAULT_ABUSE_LIMITS, safetyRows } from '../../src/server/abuse-limits.js';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const rows = (() => {
  const meters = createSafetyMeters({ ...DEFAULT_ABUSE_LIMITS, lineCallsPerHour: 1 });
  meters.lineHour.take('line', NOW);
  return safetyRows(meters, createCapTracker(), { ...DEFAULT_ABUSE_LIMITS, lineCallsPerHour: 1 }, NOW);
})();

describe('the safety limits section', () => {
  it('lists every cap in plain words and says when a limit is reached', () => {
    const html = renderSafetyLimits(rows);
    expect(html).toContain(SAFETY_TITLE);
    expect(html).toContain('Calls screened this hour: 1 of 1.');
    expect(html).toContain('Limit reached.');
    expect(html).toContain('Number lookups today: 0 of 200.');
    expect((html.match(/data-safety=/g) ?? []).length).toBe(rows.length);
  });

  it('draws nothing when the server sent no rows (the demo desk)', () => {
    expect(renderSafetyLimits(undefined)).toBe('');
    expect(renderSafetyLimits([])).toBe('');
  });

  it('escapes the words it is given', () => {
    const html = renderSafetyLimits([{ id: '<x>', words: 'a <script>b</script>', used: 0, limit: 1 }]);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<x>');
  });

  it('is on the Get help page of the simple view, ahead of the text commands', () => {
    const html = renderHelp(undefined, rows);
    expect(html.indexOf(SAFETY_TITLE)).toBeGreaterThan(-1);
    expect(html.indexOf(SAFETY_TITLE)).toBeLessThan(html.indexOf('Text commands'));
    expect(renderHelp(undefined)).not.toContain(SAFETY_TITLE);
  });

  it('is in Safety settings of the full view', () => {
    const data = { log: [], allow: [], block: [], callbacks: [], codes: [], texts: [], sms: { repliesPending: false }, safety: rows } as DashboardData;
    expect(renderSettings(data)).toContain(SAFETY_TITLE);
    expect(renderSettings({ ...data, safety: undefined })).not.toContain(SAFETY_TITLE);
  });
});
