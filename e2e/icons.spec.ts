// App icon and manifest checks against the built server (not the Vite dev server).
// Every page links the icons and the manifest, and every linked file loads with the right type.
import { expect, test } from '@playwright/test';
// The voice-port server is the same built server; using it keeps these checks off the
// bare server's simulator rate limit (30 a minute) that simulator.spec.ts relies on.
import { VOICE_PORT } from '../playwright.config';

const BASE = `http://localhost:${VOICE_PORT}`;
const PAGES = ['/', '/simulator.html', '/setup.html', '/owner.html', '/privacy.html', '/404.html'];

interface Link { rel: string; href: string; type: string | null; sizes: string | null }

for (const path of PAGES) {
  test(`${path} links the icons, the manifest and a theme color, and each file loads`, async ({ page, request }) => {
    await page.goto(`${BASE}${path}`);
    const links: Link[] = await page.evaluate(() =>
      Array.from(document.head.querySelectorAll('link')).map((l) => ({
        rel: l.getAttribute('rel') ?? '', href: l.getAttribute('href') ?? '', type: l.getAttribute('type'), sizes: l.getAttribute('sizes'),
      })));
    const find = (rel: string, href: string): Link | undefined => links.find((l) => l.rel === rel && l.href === href);
    const ico = find('icon', '/favicon.ico');
    expect(ico?.sizes).toBe('any');
    expect(find('icon', '/icons/icon-32.png')?.type).toBe('image/png');
    expect(find('apple-touch-icon', '/apple-touch-icon.png')).toBeDefined();
    expect(find('manifest', '/manifest.webmanifest')).toBeDefined();
    expect(await page.locator('head meta[name="theme-color"]').getAttribute('content')).toBe('#0a1b17');

    const expected: Record<string, RegExp> = {
      '/favicon.ico': /^image\/x-icon$/,
      '/icons/icon-32.png': /^image\/png$/,
      '/apple-touch-icon.png': /^image\/png$/,
      '/manifest.webmanifest': /^application\/manifest\+json$/,
    };
    for (const [href, type] of Object.entries(expected)) {
      const res = await request.get(`${BASE}${href}`);
      expect(res.status(), href).toBe(200);
      expect(res.headers()['content-type'], href).toMatch(type);
    }
  });
}

test('the manifest names the app, uses both icon sizes and does not claim maskable', async ({ request }) => {
  const res = await request.get(`${BASE}/manifest.webmanifest`);
  const m = await res.json();
  expect(m.name).toBe('Ghost Operator');
  expect(m.short_name).toBe('Ghost Operator');
  expect(m.start_url).toBe('/');
  expect(m.display).toBe('standalone');
  expect(m.background_color).toBe('#080c09');
  expect(m.theme_color).toBe('#0a1b17');
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512']);
  for (const i of m.icons) {
    expect(i.purpose).toBe('any');
    expect((await request.get(`${BASE}${i.src}`)).status()).toBe(200);
  }
});
