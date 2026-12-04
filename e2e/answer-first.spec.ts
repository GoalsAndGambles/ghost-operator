// Requirement 45, second pass: the verdict first, readable numbers, whole why lines, one demo bar and a short privacy page.
// Measured at 390 x 844. Simulated data only.
import { expect, test, type Page } from '@playwright/test';
import { DESK_PORT } from '../playwright.config';
import { showDetailed } from './phone-view';

const BASE = `http://localhost:${DESK_PORT}`;
const VIEW = { width: 390, height: 844 };
const VERDICT_WORDS = ['Likely a scam', 'Looks real', 'Not sure'];

// The first heading level element that can be seen inside the result, and the why line that follows it.
async function firstHeading(page: Page): Promise<{ text: string; word: string; inView: boolean; whyInView: boolean; whyText: string }> {
  return page.evaluate(() => {
    const out = document.getElementById('output') as HTMLElement;
    const seen = (e: Element): boolean => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    };
    const heads = Array.from(out.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')).filter(seen);
    const h = heads[0] as HTMLElement;
    const why = out.querySelector('.cs-why') as HTMLElement | null;
    const inView = (e: Element | null): boolean => {
      if (e === null) return false;
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    };
    return {
      text: (h.innerText ?? '').trim(),
      word: (h.querySelector('.cs-verdict-word') as HTMLElement | null)?.innerText.trim() ?? '',
      inView: inView(h),
      whyInView: inView(why),
      whyText: why?.innerText ?? '',
    };
  });
}

// Every +1 number in the text nodes of main, hidden text too (attributes and inputs are not text). The report draft in its
// <pre> is the text the owner copies into the official form, so it keeps the raw number on purpose.
async function rawNumbers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const it = document.createTreeWalker(document.querySelector('main') as Element, NodeFilter.SHOW_TEXT);
    for (let n = it.nextNode(); n !== null; n = it.nextNode()) {
      const p = n.parentElement;
      if (p === null || p.closest('pre, script, style, textarea, option')) continue;
      if (/\+1\d{10}/.test(n.nodeValue ?? '')) out.push((n.nodeValue ?? '').trim().slice(0, 60));
    }
    return out;
  });
}

test.describe('answer first at 390 x 844', () => {
  test.use({ viewport: VIEW });

  for (const name of ['Hard scam', 'Real-sounding caller']) {
    test(`simulator after ${name}: the verdict word is the first heading and sits in view with its why line`, async ({ page }) => {
      await page.goto(BASE + '/simulator.html');
      await page.getByRole('button', { name: new RegExp('^' + name.split(' ')[0] as string) }).click();
      await expect(page.locator('#output .cs-verdict-word')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(400);
      const h = await firstHeading(page);
      expect(VERDICT_WORDS).toContain(h.word);
      expect(h.text).toBe(h.word);
      expect(h.inView, 'heading in the viewport').toBe(true);
      expect(h.whyInView, 'why line in the viewport').toBe(true);
      expect(h.whyText.length).toBeGreaterThan(10);
      // The verdict word is large and the heading never shows a check mark for a scam.
      const size = await page.locator('#output .cs-verdict-word').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      expect(size).toBeGreaterThanOrEqual(32);
      if (name === 'Hard scam') {
        expect(h.word).toBe('Likely a scam');
        await expect(page.locator('#output .cs-heading .cs-shape-triangle')).toBeVisible();
        await expect(page.locator('#output .cs-heading .cs-shape-check, #output .cs-heading .cs-shape-done')).toHaveCount(0);
        // The reason that mattered, not the line type.
        expect(h.whyText).toMatch(/Caller ID verification failed/);
        expect(h.whyText).not.toMatch(/internet phone line/);
      }
      // The caller is a formatted number and the Simulated note is one slim line.
      await expect(page.locator('#output .cs-number .phone-num').first()).toHaveText(/^\(\d{3}\) \d{3}-\d{4}$/);
      const chip = await page.locator('#phone-view .cs-chip').first().boundingBox();
      expect(chip?.height ?? 99).toBeLessThanOrEqual(36);
    });
  }

  test('no phone number is shown raw in the simulator (phone view and detailed view with the details open)', async ({ page }) => {
    await page.goto(BASE + '/simulator.html');
    await page.getByRole('button', { name: /^Hard scam/ }).click();
    await expect(page.locator('#output .cs-verdict-word')).toBeVisible({ timeout: 15_000 });
    expect(await rawNumbers(page)).toEqual([]);
    await showDetailed(page);
    await expect(page.locator('#owner-card')).toBeVisible();
    expect(await rawNumbers(page)).toEqual([]);
    // The raw number is still in the data, not lost.
    expect(await page.locator('main [data-e164="+14045550155"]').count()).toBeGreaterThan(0);
  });

  test('desk pages show formatted numbers, and a number never breaks across lines', async ({ page }) => {
    await page.goto(BASE + '/owner.html?demo=1');
    await page.locator('[data-tile="calls"]').click();
    await expect(page.locator('.call-row')).toHaveCount(8);
    expect(await rawNumbers(page)).toEqual([]);
    const bad = await page.locator('.phone-num').evaluateAll((els) =>
      els.filter((e) => {
        const s = getComputedStyle(e);
        const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.3;
        return s.whiteSpace !== 'nowrap' || e.getBoundingClientRect().height > lh * 1.6;
      }).map((e) => e.textContent),
    );
    expect(bad).toEqual([]);
    expect(await page.locator('.phone-num').count()).toBeGreaterThan(0);
  });

  test('recent calls: whole why lines (two lines at most), no ellipsis, and Report ready is a chip inside its row', async ({ page }) => {
    await page.goto(BASE + '/owner.html?demo=1');
    await page.locator('[data-tile="calls"]').click();
    const rows = page.locator('.call-row');
    await expect(rows).toHaveCount(8);
    const texts = await rows.allInnerTexts();
    for (const t of texts) expect(t.trim(), t).not.toMatch(/(\u2026|\.\.\.)$/);
    const whys = await page.locator('.call-why').evaluateAll((els) =>
      els.map((e) => {
        const s = getComputedStyle(e);
        const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.3;
        return { lines: Math.round(e.getBoundingClientRect().height / lh), text: e.textContent ?? '' };
      }),
    );
    for (const w of whys) {
      expect(w.lines, w.text).toBeLessThanOrEqual(2);
      expect(w.text).not.toMatch(/(\u2026|\.\.\.)$/);
    }
    // The full why text is in the row's accessible name.
    const named = await rows.first().evaluate((e) => (e.textContent ?? '').length);
    expect(named).toBeGreaterThan(20);
    // The report chip sits inside the row's list item, small, with the same name.
    const chip = page.getByRole('button', { name: 'Report ready, tap to file' }).first();
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText('Report ready');
    const inRow = await chip.evaluate((e) => e.closest('li.call-item')?.querySelector('.call-row') !== null);
    expect(inRow).toBe(true);
    const box = await chip.boundingBox();
    const row = await chip.evaluate((e) => (e.closest('li.call-item') as HTMLElement).getBoundingClientRect().height);
    expect(box?.height ?? 999).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 999).toBeLessThanOrEqual(60);
    expect(row).toBeGreaterThan(box?.height ?? 0);
    // Same behavior: it opens the report.
    await chip.click();
    await expect(page.getByRole('heading', { name: 'Report ready, tap to file' })).toBeVisible();
  });

  test('the demo banner is one slim bar: the notice on the left, Leave demo on the right, amber with navy text at 7:1', async ({ page }) => {
    await page.goto(BASE + '/owner.html?demo=1');
    const bar = page.locator('.demo-line');
    await expect(bar).toHaveCount(1);
    await expect(bar).toContainText('Demo: made up, nothing saved');
    const leave = bar.getByRole('link', { name: 'Leave demo' });
    await expect(leave).toBeVisible();
    const b = await bar.boundingBox();
    expect(b?.height ?? 999).toBeGreaterThanOrEqual(48);
    expect(b?.height ?? 999).toBeLessThanOrEqual(72);
    expect(b?.width ?? 0).toBeGreaterThanOrEqual(VIEW.width - 40);
    const l = await leave.boundingBox();
    const note = await bar.locator('span').first().boundingBox();
    expect((l?.x ?? 0)).toBeGreaterThan((note?.x ?? 999) + (note?.width ?? 0) - 1);
    expect(l?.height ?? 0).toBeGreaterThanOrEqual(44);
    const ratio = await bar.evaluate((e) => {
      const f = (v: number): number => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      const lum = (css: string): number => {
        const p = (css.match(/rgba?\(([^)]+)\)/)?.[1] ?? '0,0,0').split(',').map((x) => parseFloat(x));
        return 0.2126 * f(p[0] as number) + 0.7152 * f(p[1] as number) + 0.0722 * f(p[2] as number);
      };
      const s = getComputedStyle(e);
      const a = lum(s.backgroundColor);
      const t = lum(s.color);
      return { ratio: (Math.max(a, t) + 0.05) / (Math.min(a, t) + 0.05), bg: s.backgroundColor, bgLum: a };
    });
    expect(ratio.ratio).toBeGreaterThanOrEqual(7);
    // Light amber: a light, warm background (red above blue).
    const rgb = ratio.bg.match(/\d+/g)!.map(Number);
    expect(rgb[0]).toBeGreaterThan(rgb[2] as number);
    expect(ratio.bgLum).toBeGreaterThan(0.7);
  });

  test('Try a made-up call is a full width button with an icon that opens the two demo buttons', async ({ page }) => {
    await page.goto(BASE + '/owner.html?demo=1');
    await page.locator('[data-tile="calls"]').click();
    const btn = page.locator('.incoming > summary').first();
    await expect(btn).toBeVisible();
    await expect(btn).toContainText('Try a made-up call');
    await expect(btn.locator('svg').first()).toBeVisible();
    const box = await btn.boundingBox();
    const parent = await btn.evaluate((e) => (e.parentElement as HTMLElement).getBoundingClientRect().width);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(56);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(parent - 40);
    // It is a button, not a heading.
    expect(await btn.evaluate((e) => e.querySelector('h1, h2, h3, h4') === null)).toBe(true);
    await expect(page.getByRole('button', { name: 'See an incoming call' })).toBeHidden();
    await btn.click();
    await expect(page.getByRole('button', { name: 'See an incoming call' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'See an incoming text' })).toBeVisible();
  });

  test('privacy: a short version first, sections closed, at most 1.6 viewport heights', async ({ page }) => {
    await page.goto(BASE + '/privacy.html');
    const card = page.locator('.short-version');
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { name: 'The short version' })).toBeVisible();
    const n = await card.locator('li').count();
    expect(n).toBeGreaterThanOrEqual(4);
    expect(n).toBeLessThanOrEqual(5);
    await expect(card).toBeInViewport({ ratio: 0.8 });
    const open = await page.locator('details.privacy-section[open]').count();
    expect(open).toBe(0);
    expect(await page.locator('details.privacy-section').count()).toBeGreaterThanOrEqual(6);
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(h).toBeLessThanOrEqual(VIEW.height * 1.6);
    // Every feature stays reachable: a section opens and shows its text.
    await page.locator('details.privacy-section summary').first().click();
    await expect(page.getByText('screened by an automated assistant').first()).toBeVisible();
  });
});
