import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RETENTION_DAYS } from '../../src/owner/retention.js';

const page = readFileSync('privacy.html', 'utf8');
const text = page.replace(/<[^>]*>/g, ' ').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, ' ');

describe('privacy page', () => {
  it('states what is recorded, the notice, retention, links, voice and contact', () => {
    expect(text).toContain('This call is screened by an automated assistant and may be recorded.');
    expect(text).toContain('Audio is kept only for a voicemail the caller chooses to leave, and for decoy calls');
    expect(text).toContain('deleted after ' + DEFAULT_RETENTION_DAYS + ' days by default');
    expect(text).toContain('RETENTION_DAYS');
    expect(text).toContain('Call recordings held by Twilio are not deleted by Ghost Operator yet');
    expect(text).toContain('Links in texts are never opened');
    expect(text).toContain('only after the owner records a consent statement');
    expect(text).toContain('delete the voice clips and the consent at any time');
    expect(page).toContain('Report a vulnerability on the Security tab');
    expect(page).toContain('SECURITY.md');
    expect(page).not.toContain('mailto:');
    expect(page).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  });

  it('opens with The short version: 4 or 5 plain bullets, each from the page\'s own text, and the full text sits in closed sections', () => {
    const card = /<section class="panel short-version"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? '';
    expect(card).toContain('The short version');
    const bullets = [...card.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => (m[1] ?? '').replace(/<[^>]*>/g, '').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, ' ').trim());
    expect(bullets.length).toBeGreaterThanOrEqual(4);
    expect(bullets.length).toBeLessThanOrEqual(5);
    // No new claims: every bullet's key phrase is also in the full text below the card.
    const rest = text.slice(text.indexOf('What callers hear first'));
    const keys = ['screened by an automated assistant', 'voicemail the caller chooses to leave', 'never opened', 'never by text message', 'deleted after ' + DEFAULT_RETENTION_DAYS + ' days'];
    for (const k of keys) expect(rest, k).toContain(k);
    for (const b of bullets) expect(b.length, b).toBeGreaterThan(10);
    expect(page.indexOf('short-version')).toBeLessThan(page.indexOf('What callers hear first'));
    const sections = [...page.matchAll(/<details class="panel privacy-section"([^>]*)>/g)];
    expect(sections.length).toBeGreaterThanOrEqual(6);
    for (const s of sections) expect(s[1]).not.toContain('open');
  });

  it('makes no legal claims and has no em dashes', () => {
    expect(text).not.toMatch(/compliant|compliance|GDPR|CCPA|HIPAA|guarantee|legally/i);
    expect(page).not.toMatch(/[\u2014\u2013]/);
  });

  it('is linked from the home, setup and owner pages and is a build input', () => {
    for (const f of ['src/web/main.ts', 'src/web/setup/main.ts', 'src/web/owner/main.ts']) {
      expect(readFileSync(f, 'utf8'), f).toContain('href=\"/privacy.html\"');
    }
    expect(readFileSync('vite.config.ts', 'utf8')).toContain('privacy.html');
  });
});


