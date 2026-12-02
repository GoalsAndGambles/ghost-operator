// WCAG contrast of every visible text element in the simulator scenario grid, after a card
// is selected. Normal text needs 4.5:1. The page has one theme (dark); it is also checked
// under both prefers-color-scheme values so a future light theme cannot slip by.
// Simulated data only.
import { expect, test, type Page } from '@playwright/test';
// The voice-port server is the same built server; using it keeps these checks off the
// bare server's simulator rate limit (30 a minute) that simulator.spec.ts relies on.
import { VOICE_PORT } from '../playwright.config';
import { forEachState } from './states';

const BASE = `http://localhost:${VOICE_PORT}`;
const MIN = 4.5;

interface Sample { label: string; card: string; selected: boolean; fg: string; bg: string; size: number }

// Reads colors in the browser; contrast math is done here in Node (WCAG 2.x relative luminance).
async function sample(page: Page): Promise<Sample[]> {
  return page.evaluate(() => {
    const out: { label: string; card: string; selected: boolean; fg: string; bg: string; size: number }[] = [];
    const opaqueBg = (el: Element | null): string => {
      for (let e = el; e; e = e.parentElement) {
        const c = getComputedStyle(e).backgroundColor;
        const m = c.match(/rgba?\(([^)]+)\)/);
        if (m && (m[1] as string).split(',').length === 3) return c;
        if (m && Number((m[1] as string).split(',')[3]) === 1) return c;
      }
      return 'rgb(8, 12, 9)';
    };
    for (const card of Array.from(document.querySelectorAll('.scenario-grid .scenario-card'))) {
      const selected = card.getAttribute('aria-pressed') === 'true';
      const cardName = card.getAttribute('data-scenario') ?? '?';
      for (const el of Array.from(card.querySelectorAll('*'))) {
        const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (!own || r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
        out.push({
          label: `${cardName} .${(el.getAttribute('class') ?? el.tagName).split(' ')[0]}`,
          card: cardName, selected, fg: cs.color, bg: opaqueBg(el), size: parseFloat(cs.fontSize),
        });
      }
    }
    return out;
  });
}

function rgb(s: string): [number, number, number] {
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error('unsupported color ' + s);
  const p = (m[1] as string).split(',').map((x) => parseFloat(x));
  return [p[0] as number, p[1] as number, p[2] as number];
}
function lum([r, g, b]: [number, number, number]): number {
  const f = (v: number): number => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(fg: string, bg: string): number {
  const a = lum(rgb(fg)), b = lum(rgb(bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const scheme of ['dark', 'light'] as const) {
  test(`simulator scenario grid text meets 4.5:1 on selected and unselected cards (prefers-color-scheme: ${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${BASE}/simulator.html`);
    await expect(page.locator('.scenario-card')).toHaveCount(12);
    await page.locator('.scenario-card[data-scenario="valid-code"]').click();
    await expect(page.locator('.scenario-card[data-scenario="valid-code"]')).toHaveAttribute('aria-pressed', 'true');
    const samples = await sample(page);

    // The tag must be measured on both a selected and an unselected card.
    const tags = samples.filter((s) => s.label.endsWith('.tag'));
    expect(tags.some((t) => t.selected)).toBe(true);
    expect(tags.some((t) => !t.selected)).toBe(true);
    expect(samples.length).toBeGreaterThan(14);

    const failures = samples
      .map((s) => ({ ...s, ratio: contrast(s.fg, s.bg) }))
      .filter((s) => s.ratio < MIN)
      .map((s) => `${s.label} selected=${s.selected} ${s.fg} on ${s.bg} = ${s.ratio.toFixed(2)}:1`);
    expect(failures).toEqual([]);
  });
}

// Every visible text element on the judge demo desk, on every tab, with the report draft and a review card
// open. Disabled controls are exempt under WCAG, so they are skipped. Fictional data only.
interface PageSample { label: string; fg: string; bg: string; size: number }

async function samplePage(page: Page, where: string): Promise<PageSample[]> {
  return page.evaluate((tab) => {
    const out: { label: string; fg: string; bg: string; size: number }[] = [];
    const opaqueBg = (el: Element | null): string => {
      for (let e = el; e; e = e.parentElement) {
        const c = getComputedStyle(e).backgroundColor;
        const m = c.match(/rgba?\(([^)]+)\)/);
        if (m && (m[1] as string).split(',').length === 3) return c;
        if (m && Number((m[1] as string).split(',')[3]) === 1) return c;
      }
      return 'rgb(8, 12, 9)';
    };
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!own || r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (el.closest('[disabled], [aria-disabled="true"], script, style, noscript')) continue;
      out.push({ label: `${tab} ${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ')[0]} "${(el.textContent ?? '').trim().slice(0, 30)}"`, fg: cs.color, bg: opaqueBg(el), size: parseFloat(cs.fontSize) });
    }
    return out;
  }, where);
}

for (const scheme of ['dark', 'light'] as const) {
  test(`demo desk pages meet 4.5:1 on every tab, the card and the report draft (prefers-color-scheme: ${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${BASE}/owner.html`);
    const all: PageSample[] = await samplePage(page, 'owner-entry');
    await page.goto(`${BASE}/owner.html?demo=1`);
    await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
    await page.getByRole('button', { name: /Report ready, tap to file/ }).first().click();
    await expect(page.getByText('Made-up call. Do not file this.')).toBeVisible();
    await page.getByRole('button', { name: 'Open card' }).first().click();
    await expect(page.getByText('Simulated call.').first()).toBeVisible();
    all.push(...(await samplePage(page, 'log')));
    for (const [name, ready] of [
      ['Texts', 'Texts'], ['Allow and block', 'Allow and block lists'], ['Callbacks', 'Callback list'],
      ['Access codes', 'Access codes'], ['Scam network', 'Last 7 days'], ['Your voice', 'Step 1. Consent'],
    ] as const) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.getByRole('heading', { name: ready }).first()).toBeVisible();
      all.push(...(await samplePage(page, name)));
    }
    expect(all.length).toBeGreaterThan(80);
    const failures = all
      .map((s) => ({ ...s, ratio: contrast(s.fg, s.bg) }))
      .filter((s) => s.ratio < MIN)
      .map((s) => `${s.label} ${s.fg} on ${s.bg} = ${s.ratio.toFixed(2)}:1`);
    expect(failures).toEqual([]);
  });
}

// Every visible text element on every page and state, measured against its real background.
for (const scheme of ['dark', 'light'] as const) {
  test(`every visible text element on every page and state meets 4.5:1 (prefers-color-scheme: ${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const all: PageSample[] = [];
    const states = await forEachState(page, async (where) => { all.push(...(await samplePage(page, where))); });
    expect(states).toBeGreaterThanOrEqual(14);
    expect(all.length).toBeGreaterThan(300);
    const failures = all
      .map((s) => ({ ...s, ratio: contrast(s.fg, s.bg) }))
      .filter((s) => s.ratio < MIN)
      .map((s) => `${s.label} ${s.fg} on ${s.bg} = ${s.ratio.toFixed(2)}:1`);
    expect(failures).toEqual([]);
  });
}
