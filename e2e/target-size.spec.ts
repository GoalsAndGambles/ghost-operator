// WCAG 2.5.8 target size: every checkbox and radio on every page and state is at least 24x24 px
// and its label is clickable. Simulated data only.
import { expect, test } from '@playwright/test';
import { forEachState } from './states';

for (const size of [{ width: 1280, height: 800 }, { width: 375, height: 812 }]) {
  test(`every checkbox and radio on every page and state is 24x24 px with a clickable label (${size.width}px wide)`, async ({ page }) => {
    await page.setViewportSize(size);
    let seen = 0;
    const bad: string[] = [];
    await forEachState(page, async (where) => {
      const boxes = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]'))
          .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
          .map((el) => {
            const r = el.getBoundingClientRect();
            const lab = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${el.id}"]`) : null);
            return { id: el.id || el.name || el.type, w: r.width, h: r.height, label: lab !== null };
          }));
      for (const b of boxes) {
        seen += 1;
        if (b.w < 24 || b.h < 24) bad.push(`${where} #${b.id} is ${b.w}x${b.h}`);
        if (!b.label) bad.push(`${where} #${b.id} has no label to click`);
      }
    });
    expect(seen).toBeGreaterThan(3);
    expect(bad).toEqual([]);
  });
}
