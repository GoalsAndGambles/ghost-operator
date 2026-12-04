// Requirement 45: one light, senior-first look on every page, measured at a 390 x 844 phone. Simulated data only.
import { expect, test, type Page } from '@playwright/test';
import { DESK_PORT } from '../playwright.config';

const BASE = `http://localhost:${DESK_PORT}`;
const VIEW = { width: 390, height: 844 };

const PAGES: readonly { name: string; path: string }[] = [
  { name: 'home', path: '/' },
  { name: 'simulator', path: '/simulator.html' },
  { name: 'desk', path: '/owner.html?demo=1' },
  { name: 'check', path: '/check.html' },
  { name: 'practice', path: '/practice.html' },
  { name: 'setup', path: '/setup.html' },
  { name: 'privacy', path: '/privacy.html' },
  { name: 'pitch', path: '/pitch.html' },
  { name: 'not found', path: '/no-such-line.html' },
];

const SERIF = /georgia|times|serif|garamond|palatino|cambria/i;

function height(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollHeight);
}

// Relative luminance of the first opaque background found from the element up to the root.
async function luminanceOfPage(page: Page): Promise<{ body: number; main: number }> {
  return page.evaluate(() => {
    const lum = (css: string): number => {
      const m = css.match(/rgba?\(([^)]+)\)/);
      if (!m) return 1;
      const p = (m[1] as string).split(',').map((x) => parseFloat(x));
      const f = (v: number): number => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(p[0] as number) + 0.7152 * f(p[1] as number) + 0.0722 * f(p[2] as number);
    };
    const opaque = (el: Element | null): string => {
      for (let e = el; e !== null; e = e.parentElement) {
        const c = getComputedStyle(e).backgroundColor;
        const a = c.match(/rgba\([^)]*,\s*([\d.]+)\)/);
        if (c !== 'transparent' && !(a && parseFloat(a[1] as string) === 0)) return c;
      }
      return 'rgb(255, 255, 255)';
    };
    return { body: lum(opaque(document.body)), main: lum(opaque(document.querySelector('main') ?? document.body)) };
  });
}

// #e0e0e0 has a relative luminance of about 0.745.
const LIGHT_ENOUGH = 0.745;

test.describe('light senior-first look at 390 x 844', () => {
  test.use({ viewport: VIEW });

  for (const p of PAGES) {
    test(`${p.name}: light background, no serif font, body text 18 px or more`, async ({ page }) => {
      await page.goto(BASE + p.path);
      await page.waitForTimeout(500);
      const l = await luminanceOfPage(page);
      expect(l.body, `${p.name} body background`).toBeGreaterThanOrEqual(LIGHT_ENOUGH);
      expect(l.main, `${p.name} main background`).toBeGreaterThanOrEqual(LIGHT_ENOUGH);
      const serif = await page.evaluate((re) => {
        const rx = new RegExp(re, 'i');
        const bad: string[] = [];
        document.querySelectorAll('body, body *').forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          const ff = getComputedStyle(el).fontFamily;
          // Generic sans-serif contains the word serif, so test the first family name and any bare serif keyword.
          const first = (ff.split(',')[0] ?? '').trim();
          if (rx.test(first) || ff.split(',').some((f) => f.trim().toLowerCase() === 'serif')) bad.push(el.tagName + ': ' + ff);
        });
        return bad.slice(0, 5);
      }, SERIF.source);
      expect(serif, `${p.name} serif fonts`).toEqual([]);
      const small = await page.evaluate(() => {
        const bad: string[] = [];
        document.querySelectorAll('main *').forEach((el) => {
          const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
          const r = el.getBoundingClientRect();
          if (!own || r.width === 0 || r.height === 0) return;
          if (el.closest('svg, code, pre, .visually-hidden, .tile-help')) return;
          const size = parseFloat(getComputedStyle(el).fontSize);
          if (size < 17.99) bad.push((el.textContent ?? '').trim().slice(0, 30) + ' ' + size + 'px');
        });
        return bad.slice(0, 8);
      });
      expect(small, `${p.name} text under 18 px`).toEqual([]);
    });
  }

  test('simulator before playing is at most 2.2 viewport heights, tiles are two columns', async ({ page }) => {
    await page.goto(BASE + '/simulator.html');
    await expect(page.locator('.scenario-card')).toHaveCount(12);
    expect(await height(page)).toBeLessThanOrEqual(VIEW.height * 2.2);
    const lefts = await page.locator('.scenario-card').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().left))).size);
    expect(lefts).toBe(2);
    await expect(page.locator('#own-caller')).toBeHidden();
    // The full title is still the accessible name, and the caption is the description.
    const tile = page.getByRole('button', { name: 'Hard scam (failed caller ID, gift cards, arrest threat)', exact: true });
    await expect(tile).toBeVisible();
    await expect(tile).toHaveAccessibleDescription(/scary one/);
  });

  test('simulator: after Hard scam the verdict word is in view without more scrolling, details closed', async ({ page }) => {
    await page.goto(BASE + '/simulator.html');
    await page.getByRole('button', { name: /^Hard scam/ }).click();
    const word = page.locator('#output [data-stage="after"] .cs-verdict-word');
    await expect(word).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(300);
    await expect(word).toBeInViewport({ ratio: 1 });
    // The next step is on the first screen too.
    await expect(page.locator('#output [data-stage="after"]').getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
    // The long summary is behind See the details, closed by default.
    const details = page.locator('#output [data-stage="after"] details.cs-details');
    await expect(details).not.toHaveAttribute('open', '');
    await details.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#output [data-stage="after"] .plain-summary')).toBeVisible();
  });

  test('simulator detailed view: lamp, verdict, guide line, why and next step first; the rest behind See the details', async ({ page }) => {
    await page.goto(BASE + '/simulator.html');
    await page.getByRole('button', { name: /^Hard scam/ }).click();
    await page.locator('#view-toggle').click();
    const word = page.locator('#verdict-word');
    await expect(word).toHaveText('Blocked', { timeout: 15_000 });
    await expect(word).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#decision .guide-line')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#decision .lamp')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#decision .why-line')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#decision .next-step')).toBeInViewport({ ratio: 1 });
    const details = page.locator('#see-details');
    await expect(details).not.toHaveAttribute('open', '');
    await expect(page.locator('#owner-card')).toBeHidden();
    await details.locator('summary').click();
    await expect(page.locator('#owner-card')).toBeVisible();
    await expect(page.locator('.plain-summary').first()).toBeVisible();
  });

  test('recent calls: 8 demo rows fit in 2 viewport heights, plain times, chips never break words', async ({ page }) => {
    await page.goto(BASE + '/owner.html?demo=1');
    await page.locator('[data-tile="calls"]').click();
    const rows = page.locator('.call-row');
    await expect(rows).toHaveCount(8);
    expect(await height(page)).toBeLessThanOrEqual(VIEW.height * 2);
    const text = (await page.locator('.call-list').innerText());
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(text).toMatch(/(Today|Yesterday|[A-Z][a-z]{2} \d{1,2},) \d{1,2}:\d{2} (AM|PM)/);
    const chips = page.locator('.claim-filter button');
    expect(await chips.count()).toBeGreaterThanOrEqual(6);
    const wrapped = await chips.evaluateAll((els) => els.filter((e) => {
      const s = getComputedStyle(e);
      const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.3;
      const inner = e.getBoundingClientRect().height - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) - parseFloat(s.borderTopWidth) - parseFloat(s.borderBottomWidth);
      return inner > lh * 1.6 || s.whiteSpace !== 'nowrap';
    }).map((e) => e.textContent));
    expect(wrapped).toEqual([]);
    const strip = await page.locator('.claim-filter .chips').evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth, ox: getComputedStyle(e).overflowX }));
    expect(strip.ox).toBe('auto');
    // A tap on the row opens the full card.
    await rows.first().click();
    await expect(page.locator('article.card, .review-card, #review-card').first()).toBeVisible();
  });

  test('the call screen text is 20 px and the buttons are 56 px or taller', async ({ page }) => {
    await page.goto(BASE + '/simulator.html');
    await page.getByRole('button', { name: /^Real-sounding/ }).click();
    const turn = page.locator('#output [data-stage="your_turn"]');
    await expect(turn).toBeVisible({ timeout: 15_000 });
    const m = await turn.evaluate((root) => {
      const hs = Array.from(root.querySelectorAll<HTMLElement>('.cs-heading, .cs-verdict-word')).map((h) => parseFloat(getComputedStyle(h).fontSize));
      const bs = Array.from(root.querySelectorAll<HTMLElement>('.cs-actions .cs-btn')).map((b) => b.getBoundingClientRect().height);
      return { body: parseFloat(getComputedStyle(root).fontSize), hs, bs };
    });
    expect(m.body).toBeGreaterThanOrEqual(19.99);
    for (const h of m.hs) expect(h).toBeGreaterThanOrEqual(28);
    for (const b of m.bs) expect(b).toBeGreaterThanOrEqual(56);
  });
});
