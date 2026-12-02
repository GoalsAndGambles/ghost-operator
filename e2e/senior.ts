// Senior size checks shared by the link guard, practice and email check specs (Requirements 29, 30, 31): the same rules the
// call screen spec measures. 20 px body text, 32 px headings, 64 px full width buttons, 16 px between them, no sideways scroll.
import { expect, type Page } from '@playwright/test';

export interface Measured {
  buttons: { label: string; w: number; h: number; top: number; bottom: number; boxW: number }[];
  minFont: number;
  headings: { text: string; size: number }[];
  scrollX: number;
}

export async function measure(page: Page, hostSel: string): Promise<Measured> {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel) as HTMLElement;
    const buttons = Array.from(root.querySelectorAll<HTMLElement>('.cs-actions .cs-btn')).filter((b) => b.offsetParent !== null);
    let minFont = 999;
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      const r = el.getBoundingClientRect();
      if (!own || r.width === 0 || r.height === 0) continue;
      minFont = Math.min(minFont, parseFloat(getComputedStyle(el).fontSize));
    }
    const headings = Array.from(root.querySelectorAll<HTMLElement>('.cs-heading, .cs-verdict-word'))
      .filter((h) => h.offsetParent !== null)
      .map((h) => ({ text: (h.textContent ?? '').trim(), size: parseFloat(getComputedStyle(h).fontSize) }));
    return {
      buttons: buttons.map((b) => {
        const r = b.getBoundingClientRect();
        const box = (b.closest('.cs-actions') ?? b.parentElement ?? b).getBoundingClientRect();
        return { label: (b.textContent ?? '').trim(), w: r.width, h: r.height, top: r.top, bottom: r.bottom, boxW: box.width };
      }),
      minFont,
      headings,
      scrollX: document.documentElement.scrollWidth - window.innerWidth,
    };
  }, hostSel);
}

export function expectSenior(m: Measured, where: string, opts: { buttons: boolean } = { buttons: true }): void {
  expect(m.scrollX, `${where}: horizontal scroll`).toBeLessThanOrEqual(0);
  expect(m.minFont, `${where}: smallest text`).toBeGreaterThanOrEqual(19.99);
  for (const h of m.headings) expect(h.size, `${where}: heading "${h.text}"`).toBeGreaterThanOrEqual(31.99);
  if (opts.buttons) expect(m.buttons.length, `${where}: has buttons`).toBeGreaterThan(0);
  for (const b of m.buttons) {
    expect(b.h, `${where}: "${b.label}" height`).toBeGreaterThanOrEqual(63.9);
    expect(Math.abs(b.w - b.boxW), `${where}: "${b.label}" is full width of its column`).toBeLessThanOrEqual(1);
  }
  const sorted = [...m.buttons].sort((a, b) => a.top - b.top);
  for (let i = 1; i < sorted.length; i++) {
    const gap = (sorted[i] as { top: number }).top - (sorted[i - 1] as { bottom: number }).bottom;
    if (gap > -1 && gap < 200) expect(gap, `${where}: gap before "${(sorted[i] as { label: string }).label}"`).toBeGreaterThanOrEqual(15.9);
  }
}

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  return errors;
}

export const SIZES = [
  { name: '375 by 812', width: 375, height: 812 },
  { name: '812 by 375 (landscape)', width: 812, height: 375 },
  { name: '1280 by 720', width: 1280, height: 720 },
] as const;
