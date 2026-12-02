// Requirements 35.7, 35.10 and 35.13 on the owner desk page: pure HTML, real renderer.
import { describe, expect, it } from 'vitest';
import { renderCodes, type DashboardData } from '../../src/web/owner/render-dashboard.js';
import { SIX_DIGIT_NOTE } from '../../src/owner/lists.js';

const base: DashboardData = { log: [], allow: [], block: [], callbacks: [], codes: [], texts: [], sms: { repliesPending: true } };
const NOW = Date.parse('2026-12-02T15:00:00Z');

describe('the Access codes tab', () => {
  it('asks for exactly 6 digits for a new code, and shows the note only when the server sends one', () => {
    const plain = renderCodes(base);
    expect(plain).toContain('exactly 6 digits');
    expect(plain).not.toContain('code-note');
    const noted = renderCodes({ ...base, codeNote: SIX_DIGIT_NOTE });
    expect(noted).toContain('code-note');
    expect(noted).toContain('6 digit code is much harder to guess');
    expect(noted).not.toMatch(/[\u2013\u2014]/);
  });

  it('offers the one-time code form with 1 hour, 24 hours (selected) and 7 days', () => {
    const html = renderCodes(base);
    expect(html).toContain('Make a one-time code');
    expect(html).toContain('<option value="1h">1 hour</option>');
    expect(html).toContain('<option value="24h" selected>24 hours</option>');
    expect(html).toContain('<option value="7d">7 days</option>');
  });

  it('shows the share line once, escaped, with a copy button, only when it is handed in', () => {
    expect(renderCodes(base)).not.toContain('otc-line');
    const shown = renderCodes(base, {
      oneTime: { name: '<b>Sam</b>', value: '482913', shareLine: 'Call +14045550199 and type 482913 when asked.', expiresAt: NOW, oneUse: true },
    });
    expect(shown).toContain('Call +14045550199 and type 482913 when asked.');
    expect(shown).toContain('data-otc-copy');
    expect(shown).not.toContain('<b>Sam</b>');
    expect(shown).not.toMatch(/[\u2013\u2014]/);
  });

  it('lists a one-time code with expiry and used or not, and never a value', () => {
    const codes = [
      { id: 'a', name: 'Plumber', status: 'active' as const, expiresAt: NOW + 3600_000, temporary: true, used: false },
      { id: 'b', name: 'Courier', status: 'used' as const, expiresAt: NOW + 3600_000, temporary: true, used: true },
    ];
    const html = renderCodes({ ...base, codes });
    expect(html).toContain('One-time');
    expect(html).toContain('Not used yet');
    expect(html).toContain('>Used<');
    expect(html).toContain('Expires');
    expect(html.match(/data-revoke=/g)).toHaveLength(1);
  });
});
