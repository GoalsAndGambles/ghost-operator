import { describe, expect, it } from 'vitest';
import { renderSettings, type DashboardData } from '../../src/web/owner/render-dashboard.js';

const base: DashboardData = { log: [], allow: [], block: [], callbacks: [], codes: [], texts: [], sms: { repliesPending: true } };

describe('trusted contact setting (Requirement 23)', () => {
  it('with no contact: a form with labeled name and email, and a plain note when email is not set up', () => {
    const html = renderSettings({ ...base, trusted: { emailReady: false } });
    expect(html).toContain('<h3>Trusted contact</h3>');
    expect(html).toContain('<label for="trusted-name">');
    expect(html).toContain('<label for="trusted-email">');
    expect(html).toContain('Email is not set up on this server, so nothing can be sent to a trusted contact.');
  });

  it('pending: says a confirmation was sent and nothing else is sent until they confirm, with a Remove button', () => {
    const html = renderSettings({ ...base, trusted: { name: '<b>Maria</b>', email: 'maria@example.test', status: 'pending', addedAt: 1, emailReady: true } });
    expect(html).toContain('&lt;b&gt;Maria&lt;/b&gt;');
    expect(html).toMatch(/waiting for them to confirm/i);
    expect(html).toMatch(/nothing else is sent until they confirm/i);
    expect(html).toContain('data-trusted-remove');
    expect(html).not.toContain('data-trusted-demo-confirm');
  });

  it('confirmed: says what they get and what they never get', () => {
    const html = renderSettings({ ...base, trusted: { name: 'Maria', email: 'maria@example.test', status: 'confirmed', addedAt: 1, confirmedAt: 2, emailReady: true } });
    expect(html).toMatch(/Confirmed/);
    expect(html).toMatch(/never what was said/i);
  });

  it('demo: labeled, nothing is emailed, and a sandbox-only confirm button', () => {
    const html = renderSettings({ ...base, trusted: { name: 'Maria', email: 'maria@example.test', status: 'pending', addedAt: 1, emailReady: false, demo: true } });
    expect(html).toMatch(/Demo: no email is sent/);
    expect(html).toContain('data-trusted-demo-confirm');
  });
});
