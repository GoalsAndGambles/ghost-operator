// Rebuilds public/icons/ghost-mascot-96.png from the ghost() SVG in src/web/shared/icons.ts.
// Run: npm run mascot-png   (uses the installed Google Chrome through Playwright, no new dependency)
// The PNG is 96 by 96 with a transparent background. The email header shows it at 48 by 48.
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { ghost } from '../src/web/shared/icons.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const MASCOT_FILE = join(ROOT, 'public', 'icons', 'ghost-mascot-96.png');
const SIZE = 96;

const svg = ghost('mascot').replace('width="120" height="120"', `width="${SIZE}" height="${SIZE}"`);
const page_html = `<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`;

mkdirSync(dirname(MASCOT_FILE), { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
  await page.setContent(page_html);
  await page.screenshot({ path: MASCOT_FILE, omitBackground: true, clip: { x: 0, y: 0, width: SIZE, height: SIZE } });
} finally {
  await browser.close();
}
console.log('wrote ' + MASCOT_FILE);
